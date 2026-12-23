import type { NestExpressApplication } from '@nestjs/platform-express';
import { REQUEST_MESSAGES, type AppNotification, type ChairRequestView, type NotificationsResponse, type WaitingChairRequest } from '@galgalook/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, loginAs } from '../../test/app.ts';
import { clearTestDatabase, testDatabaseUrl } from '../../test/db.ts';
import { createPrismaClient } from '../prisma/create-client.ts';
import { seedCatalogs, seedDemoData } from '../seed/seed.ts';

const url = testDatabaseUrl();
const prisma = createPrismaClient(url);
let app: NestExpressApplication;
let physio: Awaited<ReturnType<typeof loginAs>>;
let otherPhysio: Awaited<ReturnType<typeof loginAs>>;
let manager: Awaited<ReturnType<typeof loginAs>>;
let board: Awaited<ReturnType<typeof loginAs>>;
let counter = 0;

beforeAll(async () => {
  app = await createTestApp();
});
beforeEach(async () => {
  await clearTestDatabase(prisma, url);
  await seedCatalogs(prisma);
  await seedDemoData(prisma);
  physio = await loginAs(app, prisma, 'physio', 'physiotherapist');
  otherPhysio = await loginAs(app, prisma, 'physio two', 'physiotherapist');
  manager = await loginAs(app, prisma, 'manager', 'physio_manager');
  board = await loginAs(app, prisma, 'board', 'management');
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

async function newPatient(active = true) {
  const department = await prisma.department.findUniqueOrThrow({ where: { name: 'ספיר' } });
  return prisma.patient.create({ data: { firstName: `בקשה ${++counter}`, lastName: 'המתנה', departmentId: department.id, active, presence: active ? 'present' : 'left' } });
}
const catalog = async () => ({
  model: await prisma.wheelchairModel.findUniqueOrThrow({ where: { name: 'TIS' } }),
  size: await prisma.seatSize.findFirstOrThrow({ where: { widthCm: 45, depthCm: 45 } }),
});
const bell = async (agent: typeof physio) => (await agent.get('/notifications')).body as NotificationsResponse;
const ofKind = (r: NotificationsResponse, kind: AppNotification['kind']) => r.items.filter((n) => n.kind === kind);

/** `urgent` = urgency 9 (counted as "דחופה"); otherwise the default 3 ("רגיל"). */
async function request(agent: typeof physio, patientId: string, urgent: boolean | number = false) {
  const { model, size } = await catalog();
  const urgency = typeof urgent === 'number' ? urgent : urgent ? 9 : undefined;
  const res = await agent.post('/chair-requests', { patientId, modelId: model.id, seatSizeId: size.id, urgency, note: 'צריך משענת גבוהה' });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as ChairRequestView;
}

/** An OLD request in the removed state "הוזמן" (2026-12-17) – only the database can have one now. */
const makeOrdered = (id: string) =>
  prisma.chairRequest.update({ where: { id }, data: { status: 'ordered', orderedAt: new Date(), statusChangedAt: new Date(), statusChangedById: manager.user.id } });

/** A new ready TIS 45X45 chair in מחסן מבואה (matching the requests above), optionally for a chosen request. */
async function newChair(requestId?: string) {
  const { model, size } = await catalog();
  const storage = await prisma.location.findUniqueOrThrow({ where: { name: 'מחסן מבואה' } });
  const res = await physio.post('/wheelchairs', {
    modelId: model.id, seatSizeId: size.id, condition: 'ready', storageLocationId: storage.id,
    manufacturer: '', serialNumber: '', acquisitionDate: '', footrestType: '', armrestType: '', accessoryIds: [], notes: '', requestId,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as { id: string };
}

describe('chair requests (waiting list)', () => {
  it('who sees what: a physiotherapist only their own; manager and management all, most urgent first then oldest', async () => {
    const a = await request(physio, (await newPatient()).id);
    const b = await request(otherPhysio, (await newPatient()).id, true);
    const c = await request(physio, (await newPatient()).id);
    expect(((await physio.get('/chair-requests')).body as ChairRequestView[]).map((r) => r.id)).toEqual([a.id, c.id]);
    expect(((await manager.get('/chair-requests')).body as ChairRequestView[]).map((r) => r.id)).toEqual([b.id, a.id, c.id]);
    expect(((await board.get('/chair-requests')).body as ChairRequestView[]).length).toBe(3);
    expect(a).toMatchObject({ status: 'open', modelName: 'TIS', seatSizeLabel: '45X45', urgency: 3, answered: false, note: 'צריך משענת גבוהה', requestedBy: { fullName: 'physio' } });
  });

  it('urgency 1–10 (default 3 = "רגיל"): sorted by urgency, then oldest; out of range refused; "דחופה" from 5 (דחוף + דחוף מאוד)', async () => {
    const { model, size } = await catalog();
    const low = await request(physio, (await newPatient()).id, 2);
    const eight = await request(physio, (await newPatient()).id, 8);
    const ten = await request(physio, (await newPatient()).id, 10);
    const seven = await request(physio, (await newPatient()).id, 7);
    expect(((await manager.get('/chair-requests')).body as ChairRequestView[]).map((r) => r.urgency)).toEqual([10, 8, 7, 2]);
    expect([low.urgency, eight.urgency, ten.urgency, seven.urgency]).toEqual([2, 8, 10, 7]);
    expect((await manager.get('/dashboard')).body).toMatchObject({ openRequests: 4, urgentRequests: 3 });
    const plain = await request(physio, (await newPatient()).id);
    expect(plain.urgency).toBe(3);
    for (const urgency of [0, 11, 5.5]) {
      const res = await physio.post('/chair-requests', { patientId: (await newPatient()).id, modelId: model.id, seatSizeId: size.id, urgency });
      expect(res.status).toBe(400);
    }
  });

  it('"answered": open + no notification = not answered; a status change or a matching-chair notification = answered; shown on the patient', async () => {
    const p1 = await newPatient();
    const p2 = await newPatient();
    const r1 = await request(physio, p1.id);
    const r2 = await request(physio, p2.id);
    const patients = async () => (await physio.get('/patients')).body as Array<{ id: string; activeRequest: { id: string; answered: boolean; status: string; urgency: number } | null }>;
    expect((await patients()).find((p) => p.id === p1.id)!.activeRequest).toMatchObject({ id: r1.id, answered: false, status: 'open', urgency: 3 });
    // An old "הוזמן" request is still shown as it is.
    await makeOrdered(r1.id);
    expect((await patients()).find((p) => p.id === p1.id)!.activeRequest).toMatchObject({ answered: true, status: 'ordered' });
    // A new chair chosen for r1 ("התקבל"); none is left over, so r2 hears nothing yet.
    await newChair(r1.id);
    const list = (await physio.get('/chair-requests?status=all')).body as ChairRequestView[];
    expect(list.find((r) => r.id === r1.id)!.status).toBe('received');
    expect(list.find((r) => r.id === r1.id)!.answered).toBe(true);
    expect(list.find((r) => r.id === r2.id)!.answered).toBe(false);
    // "המחלקות שלי" filter of the list.
    const sapir = await prisma.department.findUniqueOrThrow({ where: { name: 'ספיר' } });
    const ruby = await prisma.department.findUniqueOrThrow({ where: { name: 'אודם' } });
    expect(((await physio.get(`/chair-requests?status=all&department=${sapir.id}`)).body as ChairRequestView[]).length).toBe(2);
    expect(((await physio.get(`/chair-requests?department=${ruby.id}`)).body as ChairRequestView[]).length).toBe(0);
  });

  it('dashboard (4e): active requests + urgent count – a physiotherapist counts only their own', async () => {
    await request(physio, (await newPatient()).id, true);
    await request(otherPhysio, (await newPatient()).id);
    const cancelled = await request(otherPhysio, (await newPatient()).id, true);
    await otherPhysio.post(`/chair-requests/${cancelled.id}/status`, { status: 'cancelled' });
    expect((await manager.get('/dashboard')).body).toMatchObject({ openRequests: 2, urgentRequests: 1 });
    expect((await board.get('/dashboard')).body).toMatchObject({ openRequests: 2, urgentRequests: 1 });
    expect((await physio.get('/dashboard')).body).toMatchObject({ openRequests: 1, urgentRequests: 1 });
    expect((await otherPhysio.get('/dashboard')).body).toMatchObject({ openRequests: 1, urgentRequests: 0 });
  });

  it('refuses: a patient who left, a second active request, management', async () => {
    const left = await newPatient(false);
    const { model, size } = await catalog();
    const res = await physio.post('/chair-requests', { patientId: left.id, modelId: model.id, seatSizeId: size.id });
    expect(res.status).toBe(409);
    expect(res.body.message).toBe(REQUEST_MESSAGES.patientLeft);
    const p = await newPatient();
    await request(physio, p.id);
    const again = await physio.post('/chair-requests', { patientId: p.id, modelId: model.id, seatSizeId: size.id });
    expect(again.status).toBe(409);
    expect(again.body.message).toBe(REQUEST_MESSAGES.alreadyActive);
    expect((await board.post('/chair-requests', { patientId: p.id, modelId: model.id, seatSizeId: size.id })).status).toBe(403);
  });

  it('statuses: the manager marks "התקבל" by hand (requester notified); the requester may only cancel; "הוזמן" is gone', async () => {
    const r = await request(physio, (await newPatient()).id);
    expect((await physio.post(`/chair-requests/${r.id}/status`, { status: 'received' })).status).toBe(403);
    // Another physiotherapist does not even see it.
    expect((await otherPhysio.post(`/chair-requests/${r.id}/status`, { status: 'cancelled' })).status).toBe(404);

    expect((await manager.post(`/chair-requests/${r.id}/status`, { status: 'ordered' })).status).toBe(400);
    expect((await manager.post(`/chair-requests/${r.id}/status`, { status: 'received' })).body).toMatchObject({ status: 'received', statusChangedBy: 'manager' });
    const changed = ofKind(await bell(physio), 'chair_request_status');
    expect(changed.map((n) => n.requestStatus)).toEqual(['received']);
    expect(changed[0]).toMatchObject({ subject: { fullName: 'manager' }, request: { modelName: 'TIS', seatSizeLabel: '45X45' } });
    // Received is final.
    const late = await manager.post(`/chair-requests/${r.id}/status`, { status: 'cancelled' });
    expect(late.status).toBe(409);
    expect(late.body.message).toBe(REQUEST_MESSAGES.badTransition);

    // The requester cancels their own: no notification to themselves.
    const own = await request(physio, (await newPatient()).id);
    expect((await physio.post(`/chair-requests/${own.id}/status`, { status: 'cancelled' })).body.status).toBe('cancelled');
    expect(ofKind(await bell(physio), 'chair_request_status').length).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: { startsWith: 'chair_request.' } } })).toBeGreaterThanOrEqual(4);
  });

  it('"כיסא מתאים התפנה": a matching chair returned fine notifies the requester and every manager – never assigned', async () => {
    const { model, size } = await catalog();
    const waiting = await newPatient();
    const r = await request(physio, waiting.id, true);
    // A matching chair is assigned to someone else, then comes back fine.
    const holder = await newPatient();
    const storage = await prisma.location.findUniqueOrThrow({ where: { name: 'מחסן מבואה' } });
    const chair = await prisma.wheelchair.create({ data: { modelId: model.id, seatSizeId: size.id, storageLocationId: storage.id } });
    expect((await physio.post('/assignments', { wheelchairId: chair.id, patientId: holder.id })).status).toBe(200);
    expect(ofKind(await bell(physio), 'matching_chair')).toHaveLength(0);
    expect((await physio.post(`/wheelchairs/${chair.id}/return`, { storageLocationId: storage.id, condition: 'ready' })).status).toBe(200);

    const [mine] = ofKind(await bell(physio), 'matching_chair');
    expect(mine).toMatchObject({ request: { id: r.id, urgency: 9, patientDisplayName: expect.any(String), patientChair: null, active: true }, chair: { id: chair.id, locationName: 'מחסן מבואה', stillAvailable: true } });
    expect(ofKind(await bell(manager), 'matching_chair')).toHaveLength(1);
    expect(ofKind(await bell(otherPhysio), 'matching_chair')).toHaveLength(0);
    expect((await prisma.wheelchair.findUniqueOrThrow({ where: { id: chair.id }, include: { assignments: { where: { endedAt: null } } } })).assignments).toHaveLength(0);
    expect(((await manager.get('/chair-requests')).body as ChairRequestView[])[0]!.matchingAvailable).toBeGreaterThan(0);

    // Assigned to the waiting patient: since 2026-12-08 assigning never marks the request "התקבל" (a sent
    // receiveRequestId is ignored); the bell says the chair is no longer available.
    const assign = await physio.post('/assignments', { wheelchairId: chair.id, patientId: waiting.id, receiveRequestId: r.id });
    expect(assign.status).toBe(200);
    expect(((await physio.get('/chair-requests?status=all')).body as ChairRequestView[]).find((x) => x.id === r.id)?.status).toBe('open');
    // No longer available: the notice disappears from the bell (after the 4R review; the row stays).
    expect(ofKind(await bell(manager), 'matching_chair')).toHaveLength(0);
  });

  it('a finished repair and a new chair also notify; a non-matching size does not', async () => {
    const { model, size } = await catalog();
    await request(physio, (await newPatient()).id);
    const storage = await prisma.location.findUniqueOrThrow({ where: { name: 'מחסן מבואה' } });
    const other = await prisma.seatSize.findFirstOrThrow({ where: { widthCm: 40 } });
    const body = (seatSizeId: string) => ({
      modelId: model.id, seatSizeId, condition: 'ready', storageLocationId: storage.id,
      manufacturer: '', serialNumber: '', acquisitionDate: '', footrestType: '', armrestType: '', accessoryIds: [], notes: '',
    });
    expect((await physio.post('/wheelchairs', body(other.id))).status).toBe(201);
    expect(ofKind(await bell(physio), 'matching_chair')).toHaveLength(0);
    const created = await physio.post('/wheelchairs', body(size.id));
    expect(ofKind(await bell(physio), 'matching_chair')).toHaveLength(1);

    await physio.post(`/wheelchairs/${created.body.id}/repairs`, { note: 'בדיקה' });
    await physio.post(`/wheelchairs/${created.body.id}/repairs/close`, {});
    expect(ofKind(await bell(physio), 'matching_chair')).toHaveLength(2);
  });

  it('one chair → ONE notification per person, about their most urgent / oldest matching request', async () => {
    const { model, size } = await catalog();
    await request(physio, (await newPatient()).id);
    const urgent = await request(physio, (await newPatient()).id, true);
    const storage = await prisma.location.findUniqueOrThrow({ where: { name: 'מחסן מבואה' } });
    const res = await physio.post('/wheelchairs', {
      modelId: model.id, seatSizeId: size.id, condition: 'ready', storageLocationId: storage.id,
      manufacturer: '', serialNumber: '', acquisitionDate: '', footrestType: '', armrestType: '', accessoryIds: [], notes: '',
    });
    expect(res.status).toBe(201);
    const mine = ofKind(await bell(physio), 'matching_chair');
    expect(mine).toHaveLength(1);
    expect(mine[0]!.request?.id).toBe(urgent.id);
    expect(ofKind(await bell(manager), 'matching_chair')).toHaveLength(1);
  });

  it('the bell shows only what still matters: a status notice disappears once read, a matching chair once taken (rows kept)', async () => {
    const cancelled = await request(physio, (await newPatient()).id);
    await manager.post(`/chair-requests/${cancelled.id}/status`, { status: 'cancelled' });
    const [notice] = ofKind(await bell(physio), 'chair_request_status');
    expect(notice).toBeTruthy();
    await physio.post(`/notifications/${notice!.id}/read`);
    expect(ofKind(await bell(physio), 'chair_request_status')).toHaveLength(0);
    expect(await prisma.notification.count({ where: { kind: 'chair_request_status' } })).toBe(1);

    // A new chair chosen for a request: "הכיסא שביקשת הגיע" – shown while the chair is available; gone once taken.
    const r = await request(physio, (await newPatient()).id);
    const chair = await newChair(r.id);
    expect(ofKind(await bell(physio), 'requested_chair_arrived')).toHaveLength(1);
    const unreadBefore = (await bell(physio)).unread;
    expect((await physio.post('/assignments', { wheelchairId: chair.id, patientId: (await newPatient()).id })).status).toBe(200);
    const after = await bell(physio);
    expect(ofKind(after, 'requested_chair_arrived')).toHaveLength(0);
    expect(after.unread).toBe(unreadBefore - 1);
    expect(await prisma.notification.count({ where: { kind: 'requested_chair_arrived' } })).toBe(1);
  });

  it('the active request of a patient for the chair picker (model + size only)', async () => {
    const p = await newPatient();
    expect((await physio.get(`/patients/${p.id}/active-request`)).body).toEqual({});
    const r = await request(otherPhysio, p.id);
    expect((await physio.get(`/patients/${p.id}/active-request`)).body).toMatchObject({ id: r.id, modelName: 'TIS', seatSizeLabel: '45X45' });
    expect((await board.get(`/patients/${p.id}/active-request`)).status).toBe(403);
  });
});

describe('the full request flow (2026-12-08)', () => {
  it('a new request tells the physio manager in the bell (not the requester, not "מנהל/ת מוסד" – 2026-12-17); gone once it is no longer "פתוחה"', async () => {
    const r = await request(physio, (await newPatient()).id, 8);
    const [forManager] = ofKind(await bell(manager), 'new_chair_request');
    expect(forManager).toMatchObject({ subject: { fullName: physio.user.fullName }, request: { id: r.id, urgency: 8, status: 'open' } });
    expect(ofKind(await bell(board), 'new_chair_request')).toHaveLength(0);
    expect(ofKind(await bell(physio), 'new_chair_request')).toHaveLength(0);
    expect(ofKind(await bell(otherPhysio), 'new_chair_request')).toHaveLength(0);
    // "התקבל" by hand only by the physio manager (not "מנהל/ת מוסד"); the requester may cancel their own.
    expect((await physio.post(`/chair-requests/${r.id}/status`, { status: 'received' })).status).toBe(403);
    expect((await board.post(`/chair-requests/${r.id}/status`, { status: 'received' })).status).toBe(403);
    expect((await manager.post(`/chair-requests/${r.id}/status`, { status: 'received' })).status).toBe(200);
    expect(ofKind(await bell(manager), 'new_chair_request')).toHaveLength(0);
  });

  it('new chairs answer the requests CHOSEN for them (2026-12-17) – an open one or an old "הוזמן"; the others stay as they are', async () => {
    const { model, size } = await catalog();
    const storage = await prisma.location.findUniqueOrThrow({ where: { name: 'מחסן מבואה' } });
    const open = await request(physio, (await newPatient()).id, 3);
    const old = await request(otherPhysio, (await newPatient()).id, 9);
    const notChosen = await request(physio, (await newPatient()).id, 10);
    await makeOrdered(old.id);

    // Whoever adds chairs sees the waiting requests – "מנהל/ת מוסד" too.
    const waiting = (await board.get('/chair-requests/waiting')).body as WaitingChairRequest[];
    expect(waiting.map((w) => w.id)).toEqual([notChosen.id, old.id, open.id]);
    expect(waiting[0]).toMatchObject({ modelId: model.id, seatSizeId: size.id, departmentName: 'ספיר', urgency: 10, note: 'צריך משענת גבוהה' });

    const add = (requestIds: string[], quantity = 3, seatSizeId = size.id) =>
      board.post('/wheelchair-additions', {
        idempotencyKey: `flow-${Date.now()}-${Math.random()}`,
        storageLocationId: storage.id,
        receivedOn: '2026-12-08',
        lines: [{ modelId: model.id, seatSizeId, quantity, requestIds }],
      });
    const chairsBefore = await prisma.wheelchair.count();
    // More requests than chairs, or a request of another size → refused, nothing added.
    expect((await add([open.id, old.id], 1)).status).toBe(400);
    const otherSize = await prisma.seatSize.findFirstOrThrow({ where: { widthCm: 40 } });
    expect((await add([open.id], 1, otherSize.id)).body.message).toBe(REQUEST_MESSAGES.noChairForRequest);
    expect(await prisma.wheelchair.count()).toBe(chairsBefore);

    const res = await add([open.id, old.id]);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.requestsReceived).toBe(2);
    const status = async (id: string) => (await prisma.chairRequest.findUniqueOrThrow({ where: { id } })).status;
    expect(await status(open.id)).toBe('received');
    expect(await status(old.id)).toBe('received');
    expect(await status(notChosen.id)).toBe('open');

    // The requesters: "הכיסא שביקשת הגיע" with the chair (offered for assigning); the third chair → "כיסא מתאים התפנה".
    const [arrived] = ofKind(await bell(physio), 'requested_chair_arrived');
    expect(arrived).toMatchObject({ request: { id: open.id, status: 'received' }, chair: { stillAvailable: true } });
    expect(ofKind(await bell(otherPhysio), 'requested_chair_arrived')).toHaveLength(1);
    expect(ofKind(await bell(physio), 'matching_chair')[0]).toMatchObject({ request: { id: notChosen.id } });
    const audit = await prisma.auditLog.findMany({ where: { action: 'chair_request.status_changed', entityId: { in: [open.id, old.id] } } });
    expect(audit.filter((a) => (a.after as { via?: string }).via === 'addition')).toHaveLength(2);
    // The same addition read again keeps its count.
    expect((await physio.get(`/wheelchair-additions/${res.body.id}`)).body.requestsReceived).toBe(2);

    // A request that was answered meanwhile cannot be chosen again.
    const again = await add([open.id]);
    expect(again.status).toBe(409);
    expect(again.body.message).toBe(REQUEST_MESSAGES.notWaiting);

    // Assigning the chair: no status change (already "התקבל"); the notice disappears once the chair is taken.
    expect((await physio.post('/assignments', { wheelchairId: arrived!.chair!.id, patientId: arrived!.request!.patientId })).status).toBe(200);
    expect(ofKind(await bell(physio), 'requested_chair_arrived')).toHaveLength(0);
  });

  it('chairs from a file: the request chosen in the import', async () => {
    const { model, size } = await catalog();
    const storage = await prisma.location.findUniqueOrThrow({ where: { name: 'מחסן מבואה' } });
    const r = await request(physio, (await newPatient()).id);
    const row = { line: 2, modelId: model.id, seatSizeId: size.id, storageLocationId: storage.id, manufacturer: null, serialNumber: null, acquisitionDate: null, notes: null };
    const res = await physio.post('/wheelchair-imports', { fileName: 'כיסאות.csv', rows: [row], requestIds: [r.id] });
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    expect(res.body.requestsReceived).toBe(1);
    expect((await prisma.chairRequest.findUniqueOrThrow({ where: { id: r.id } })).status).toBe('received');
  });

  it('a single new chair (the full form): only the chosen request; without a choice nothing is marked', async () => {
    const r = await request(physio, (await newPatient()).id);
    await newChair();
    expect((await prisma.chairRequest.findUniqueOrThrow({ where: { id: r.id } })).status).toBe('open');
    await newChair(r.id);
    expect((await prisma.chairRequest.findUniqueOrThrow({ where: { id: r.id } })).status).toBe('received');
    expect(ofKind(await bell(physio), 'requested_chair_arrived')).toHaveLength(1);
  });
});
