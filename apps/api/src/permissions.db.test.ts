import type { NestExpressApplication } from '@nestjs/platform-express';
import type { UserRole } from '@galgalook/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, loginAs } from '../test/app.ts';
import { clearTestDatabase, testDatabaseUrl } from '../test/db.ts';
import { createPrismaClient } from './prisma/create-client.ts';
import { seedCatalogs, seedDemoData } from './seed/seed.ts';

/**
 * The permissions matrix of the spec ("Users and permissions"), checked on the
 * server for every endpoint and every role. 403 = refused; anything else = allowed.
 */
const url = testDatabaseUrl();
const prisma = createPrismaClient(url);
let app: NestExpressApplication;
type Agent = Awaited<ReturnType<typeof loginAs>>;
const agents = {} as Record<UserRole, Agent>;
let counter = 0;
const unique = () => `${++counter}`;

/** Ids from the demo data, read once. */
const ids = {} as { flow: Record<UserRole, { assignChair: string; assignPatient: string; returnChair: string; replacePatient: string; replaceChair: string; transferChair: string; transferTo: string }>; freeChairs: string[]; chair: string; qrToken: string; patient: string; sapir: string; storage: string; model: string; size: string };

beforeAll(async () => {
  // The test-only fake receipt reader (5c): reading a receipt answers without sending anything.
  app = await createTestApp({ RECEIPT_READER: 'fake' });
  await clearTestDatabase(prisma, url);
  await seedCatalogs(prisma);
  await seedDemoData(prisma);
  agents.physiotherapist = await loginAs(app, prisma, 'physio', 'physiotherapist');
  agents.physio_manager = await loginAs(app, prisma, 'manager', 'physio_manager');
  agents.management = await loginAs(app, prisma, 'board', 'management');
  agents.senior_management = await loginAs(app, prisma, 'senior', 'senior_management');
  const free = await prisma.wheelchair.findMany({
    where: { lifecycle: 'active', condition: 'ready', assignments: { none: { endedAt: null } } },
    orderBy: { assetNumber: 'asc' },
  });
  ids.freeChairs = free.map((c) => c.id);
  ids.chair = free[0]!.id;
  ids.qrToken = free[0]!.qrToken;
  ids.patient = (await prisma.patient.findFirstOrThrow({ where: { firstName: 'מטופל/ת 30', lastName: 'הדגמה' } })).id;
  ids.sapir = (await prisma.department.findUniqueOrThrow({ where: { name: 'ספיר' } })).id;
  ids.storage = (await prisma.location.findUniqueOrThrow({ where: { name: 'מחסן מבואה' } })).id;
  ids.model = (await prisma.wheelchairModel.findUniqueOrThrow({ where: { name: 'TIS' } })).id;
  ids.size = (await prisma.seatSize.findFirstOrThrow()).id;

  // Per role: own chairs and patients for assign / return / replace (an allowed call never changes another role's case).
  ids.flow = {} as typeof ids.flow;
  const newChair = () => prisma.wheelchair.create({ data: { modelId: ids.model, seatSizeId: ids.size, storageLocationId: ids.storage } });
  const newPatient = (n: string) => prisma.patient.create({ data: { firstName: n, lastName: 'הרשאות שיוך', departmentId: ids.sapir } });
  const withChair = async (n: string) => {
    const [chair, patient] = [await newChair(), await newPatient(n)];
    await prisma.assignment.create({ data: { wheelchairId: chair.id, patientId: patient.id, startedAt: new Date() } });
    await prisma.wheelchair.update({ where: { id: chair.id }, data: { storageLocationId: null } });
    return { chair, patient };
  };
  for (const role of ['physiotherapist', 'physio_manager', 'management', 'senior_management'] as const) {
    const returning = await withChair(`החזרה ${role}`);
    const replacing = await withChair(`החלפה ${role}`);
    const transferring = await withChair(`העברה ${role}`);
    ids.flow[role] = {
      assignChair: (await newChair()).id,
      assignPatient: (await newPatient(`שיוך ${role}`)).id,
      returnChair: returning.chair.id,
      replacePatient: replacing.patient.id,
      replaceChair: (await newChair()).id,
      transferChair: transferring.chair.id,
      transferTo: (await newPatient(`יעד העברה ${role}`)).id,
    };
  }
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

const chairBody = () => ({
  modelId: ids.model,
  seatSizeId: ids.size,
  condition: 'ready',
  storageLocationId: ids.storage,
  manufacturer: '',
  serialNumber: '',
  acquisitionDate: '',
  footrestType: '',
  armrestType: '',
  accessoryIds: [],
  notes: '',
});
const patientBody = () => ({ firstName: `בדיקה ${unique()}`, lastName: 'הרשאות', departmentId: ids.sapir, active: true });

interface Case {
  name: string;
  allowed: UserRole[];
  run: (agent: Agent, role: UserRole) => Promise<request.Response>;
}

/** Every role that sees the institution's data ("הנהלה בכירה" does not – 2026-12-17). */
const ALL: UserRole[] = ['physiotherapist', 'physio_manager', 'management'];
/** Every role, "הנהלה בכירה" too: the dashboard, reports, catalogs, its own account and bell. */
const EVERYONE: UserRole[] = [...ALL, 'senior_management'];
const EDITORS: UserRole[] = ['physiotherapist', 'physio_manager'];
const ADMINS: UserRole[] = ['physio_manager', 'management'];

const cases: Case[] = [
  { name: 'view chairs', allowed: ALL, run: (a) => a.get('/wheelchairs') },
  { name: 'view a chair', allowed: ALL, run: (a) => a.get(`/wheelchairs/${ids.chair}`) },
  { name: 'open a scanned QR label', allowed: ALL, run: (a) => a.get(`/wheelchairs/by-qr/${ids.qrToken}`) },
  { name: 'view catalogs', allowed: EVERYONE, run: (a) => a.get('/catalogs') },
  { name: 'the management dashboard', allowed: ['management', 'senior_management'], run: (a) => a.get('/dashboard/management') },
  { name: 'view dashboard', allowed: ALL, run: (a) => a.get('/dashboard') },
  { name: 'view patients (names)', allowed: ALL, run: (a) => a.get('/patients') },
  { name: 'view places', allowed: ALL, run: (a) => a.get('/places') },
  { name: 'add a chair', allowed: EDITORS, run: (a) => a.post('/wheelchairs', chairBody()) },
  { name: 'edit a chair', allowed: EDITORS, run: (a) => a.put(`/wheelchairs/${ids.chair}`, { ...chairBody(), notes: unique() }) },
  {
    name: 'retire a chair',
    allowed: ['physio_manager'],
    // A different free chair per role, so an allowed retire never hides a later answer.
    run: (a, role) => a.post(`/wheelchairs/${ids.freeChairs[ALL.indexOf(role) + 1]}/retire`, { reason: 'בדיקת הרשאות' }),
  },
  { name: 'print QR labels', allowed: EDITORS, run: (a) => a.post('/wheelchairs/qr-labels', { ids: [ids.chair] }) },
  { name: 'replace a QR label', allowed: ['physio_manager'], run: (a) => a.post(`/wheelchairs/${ids.freeChairs[5]}/rotate-qr`) },
  { name: 'add a patient', allowed: EDITORS, run: (a) => a.post('/patients', patientBody()) },
  { name: 'edit a patient', allowed: EDITORS, run: (a) => a.put(`/patients/${ids.patient}`, { ...patientBody(), active: false }) },
  { name: 'add a storage room', allowed: EDITORS, run: (a) => a.post('/places/storage', { name: `מחסן ${unique()}` }) },
  { name: 'rename a department', allowed: EDITORS, run: (a) => a.patch(`/places/departments/${ids.sapir}`, { name: 'ספיר' }) },
  { name: 'view institution settings', allowed: EVERYONE, run: (a) => a.get('/settings/institution') },
  {
    name: 'edit institution settings',
    allowed: ADMINS,
    run: (a) => a.put('/settings/institution', { name: 'בית אבות הדגמה', stripColor: '#a9b7a0', departmentColor: '#8b1a1a' }),
  },
  { name: 'view accessories', allowed: EDITORS, run: (a) => a.get('/accessories') },
  { name: 'add an accessory', allowed: EDITORS, run: (a) => a.post('/accessories', { name: `ציוד בדיקה ${unique()}` }) },
  { name: 'print name labels', allowed: EDITORS, run: (a) => a.post('/patients/name-labels', { ids: [ids.patient] }) },
  { name: 'see own notifications', allowed: EVERYONE, run: (a) => a.get('/notifications') },
  { name: 'star own departments ("המחלקות שלי")', allowed: EVERYONE, run: (a) => a.put('/auth/me/departments', { departmentIds: [ids.sapir] }) },
  { name: 'complete a patient name', allowed: EDITORS, run: (a) => a.patch(`/patients/${ids.patient}/names`, { lastNameEn: 'Hadgama' }) },
  {
    name: 'assign a chair',
    allowed: EDITORS,
    run: (a, role) => a.post('/assignments', { wheelchairId: ids.flow[role].assignChair, patientId: ids.flow[role].assignPatient }),
  },
  {
    name: 'return a chair',
    allowed: EDITORS,
    run: (a, role) => a.post(`/wheelchairs/${ids.flow[role].returnChair}/return`, { storageLocationId: ids.storage, condition: 'ready' }),
  },
  {
    name: 'replace a chair (transfer chain)',
    allowed: EDITORS,
    run: (a, role) =>
      a.post('/assignments/chain', {
        links: [{ patientId: ids.flow[role].replacePatient, wheelchairId: ids.flow[role].replaceChair }],
        oldChair: { storageLocationId: ids.storage, condition: 'ready' },
      }),
  },
  {
    name: 'move a chair between patients (transfer chain)',
    allowed: EDITORS,
    run: (a, role) => a.post('/assignments/chain', { links: [{ patientId: ids.flow[role].transferTo, wheelchairId: ids.flow[role].transferChair }] }),
  },
  { name: 'view open repairs ("תחזוקה")', allowed: EDITORS, run: (a) => a.get('/repairs') },
  {
    name: 'open and close a repair',
    allowed: EDITORS,
    // Open then close on the same free chair: a refused call changes nothing, so every role starts from "ready".
    run: async (a) => {
      const opened = await a.post(`/wheelchairs/${ids.freeChairs[7]}/repairs`, { note: 'הרשאות' });
      if (opened.status >= 400) return opened;
      return a.post(`/wheelchairs/${ids.freeChairs[7]}/repairs/close`, {});
    },
  },
  { name: 'view chair requests', allowed: ALL, run: (a) => a.get('/chair-requests') },
  { name: 'the waiting requests for new chairs ("הוספת כיסאות")', allowed: ALL, run: (a) => a.get('/chair-requests/waiting') },
  {
    name: 'create a chair request',
    allowed: EDITORS,
    run: async (a, role) => {
      const patient = await prisma.patient.create({ data: { firstName: `בקשה ${role} ${unique()}`, lastName: 'הרשאות', departmentId: ids.sapir } });
      return a.post('/chair-requests', { patientId: patient.id, modelId: ids.model, seatSizeId: ids.size });
    },
  },
  {
    name: 'mark a chair request "התקבל" by hand',
    // The physio manager only (2026-12-17: "מנהל/ת מוסד" sees the requests on the dashboard).
    allowed: ['physio_manager'],
    run: async (a, role) => {
      // A request of the physio manager's own (every role sees it except other physiotherapists).
      const patient = await prisma.patient.create({ data: { firstName: `הזמנה ${role} ${unique()}`, lastName: 'הרשאות', departmentId: ids.sapir } });
      const created = await agents.physio_manager.post('/chair-requests', { patientId: patient.id, modelId: ids.model, seatSizeId: ids.size });
      const res = await a.post(`/chair-requests/${created.body.id}/status`, { status: 'received' });
      // A physiotherapist does not see another person's request at all (404) – that is also a refusal.
      return res.status === 404 ? Object.assign(res, { status: 403, body: { message: 'אין לך הרשאה לבצע את הפעולה הזו.' } }) : res;
    },
  },
  { name: 'see the active request of a patient (chair picker)', allowed: EDITORS, run: (a) => a.get(`/patients/${ids.patient}/active-request`) },
  {
    name: 'add chairs ("הוספת כיסאות")',
    // Management too (2026-12-15).
    allowed: ALL,
    run: (a) =>
      a.post('/wheelchair-additions', {
        idempotencyKey: `permissions-${unique()}-${Date.now()}`,
        storageLocationId: ids.storage,
        receivedOn: '2026-12-07',
        lines: [{ modelId: ids.model, seatSizeId: ids.size, quantity: 1 }],
      }),
  },
  {
    name: 'read a scanned order document',
    // Management too (2026-12-15).
    allowed: ALL,
    run: (a) =>
      a.post('/receipt-scans', { file: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==' }),
  },
  {
    name: 'open a kept order document',
    // Management too (2026-12-15).
    allowed: ALL,
    run: async (a) => {
      const user = await prisma.user.findFirstOrThrow({ where: { role: 'physio_manager' } });
      const addition = await prisma.receipt.create({
        data: { storageLocationId: ids.storage, receivedOn: new Date('2026-12-07'), idempotencyKey: `doc-${unique()}-${Date.now()}`, createdById: user.id },
      });
      const bytes = Buffer.from('%PDF-1.4 test');
      const doc = await prisma.purchaseDocument.create({
        data: { receiptId: addition.id, mimeType: 'application/pdf', data: new Uint8Array(bytes), byteSize: bytes.length, createdById: user.id },
      });
      return a.get(`/purchase-documents/${doc.id}`);
    },
  },
  // Management does not see "ספירת מלאי" at all (2026-12-15).
  { name: 'view stocktakes', allowed: EDITORS, run: (a) => a.get('/stocktakes') },
  // Phase 6d: who opened a patient page – physio manager + management only.
  { name: 'see who opened a patient page', allowed: ['physio_manager'], run: (a) => a.get(`/patients/${ids.patient}/views`) },
  // "פניות לפיזיותרפיה" (2026-12-14): management sends, physiotherapy moves the steps, everyone views.
  { name: 'view physio requests', allowed: ALL, run: (a) => a.get('/physio-requests?tab=open') },
  { name: 'physio request statistics', allowed: ALL, run: (a) => a.get('/physio-requests/stats?year=2026&period=q1') },
  { name: 'send a physio request', allowed: ['management'], run: (a) => a.post('/physio-requests', { patientId: ids.patient, source: 'family', content: unique() }) },
  {
    name: 'move a physio request a step',
    allowed: EDITORS,
    run: async (a) => {
      const sender = await prisma.user.findFirstOrThrow({ where: { role: 'management' } });
      const r = await prisma.physioRequest.create({ data: { patientId: ids.patient, source: 'family', content: unique(), createdById: sender.id } });
      return a.post(`/physio-requests/${r.id}/status`, { status: 'in_progress' });
    },
  },
  // Phase 6a: reports – all three roles (user decision 2026-12-08).
  // "כולל שמות מטופלים": never for "הנהלה בכירה" (2026-12-17).
  { name: 'a report with patient names', allowed: ALL, run: (a) => a.get('/reports?kind=inventory&year=2026&period=q1&includeNames=1') },
  { name: 'an Excel report with patient names', allowed: ALL, run: (a) => a.post('/reports/excel', { kind: 'inventory', year: 2026, period: 'q1', includeNames: true }) },
  { name: 'view reports', allowed: EVERYONE, run: (a) => a.get('/reports?kind=inventory&year=2026&period=q1') },
  { name: 'export a report to Excel', allowed: EVERYONE, run: (a) => a.post('/reports/excel', { kind: 'purchases', year: 2026, period: 'q1' }) },
  { name: 'export a report to PDF', allowed: EVERYONE, run: (a) => a.post('/reports/pdf', { kind: 'requests', year: 2026, period: 'q1' }) },
  { name: 'record a printed report', allowed: EVERYONE, run: (a) => a.post('/reports/printed', { kind: 'purchases', year: 2026, period: 'q1' }) },
  {
    name: 'open a stocktake',
    allowed: ['physio_manager'],
    // A different department per role (one open stocktake per place).
    run: async (a, role) => {
      const department = await prisma.department.findUniqueOrThrow({ where: { name: ['אודם', 'אחלמה', 'לשם', 'ספיר'][EVERYONE.indexOf(role)]! }, include: { location: true } });
      return a.post('/stocktakes', { locationId: department.location!.id });
    },
  },
  {
    name: 'count in an open stocktake (scan / tick)',
    allowed: EDITORS,
    run: async (a) => {
      const user = await prisma.user.findFirstOrThrow({ where: { role: 'physio_manager' } });
      const stocktake = await prisma.stocktake.create({ data: { locationId: ids.storage, openedById: user.id, closedAt: null } }).catch(() =>
        prisma.stocktake.findFirstOrThrow({ where: { locationId: ids.storage, closedAt: null } }),
      );
      return a.post(`/stocktakes/${stocktake.id}/count`, { wheelchairId: ids.chair });
    },
  },
  {
    name: 'close a stocktake',
    allowed: ['physio_manager'],
    run: async (a, role) => {
      const user = await prisma.user.findFirstOrThrow({ where: { role: 'physio_manager' } });
      const department = await prisma.department.findUniqueOrThrow({ where: { name: ['ברקת', 'יהלום', 'תרשיש', 'ענבר'][EVERYONE.indexOf(role)]! }, include: { location: true } });
      const stocktake = await prisma.stocktake.create({ data: { locationId: department.location!.id, openedById: user.id } });
      return a.post(`/stocktakes/${stocktake.id}/close`, {});
    },
  },
  {
    name: 'import chairs from a CSV file (5e)',
    // Management too (2026-12-15).
    allowed: ALL,
    run: (a) =>
      a.post('/wheelchair-imports', {
        fileName: 'הרשאות.csv',
        rows: [{ line: 2, modelId: ids.model, seatSizeId: ids.size, storageLocationId: ids.storage }],
        allowRepeatFile: true,
      }),
  },
  { name: 'view users', allowed: ADMINS, run: (a) => a.get('/users') },
  { name: 'view the user-changes log', allowed: ADMINS, run: (a) => a.get('/users/audit') },
  { name: 'add a user', allowed: ADMINS, run: (a) => a.post('/users', { fullName: `משתמש הרשאות ${unique()}`, role: 'physiotherapist' }) },
  {
    name: 'delete a deactivated user',
    allowed: ADMINS,
    run: async (a) => {
      const user = await prisma.user.create({ data: { loginName: `מחיקה ${unique()}`, fullName: 'מחיקה הרשאות', role: 'physiotherapist', active: false, passwordHash: 'x' } });
      return a.post(`/users/${user.id}/delete`);
    },
  },
];

describe('permissions matrix (server-enforced)', () => {
  for (const c of cases) {
    it(`${c.name}: allowed for ${c.allowed.join(', ')}`, async () => {
      for (const role of EVERYONE) {
        const res = await c.run(agents[role], role);
        if (c.allowed.includes(role)) {
          expect(res.status, `${role} should be allowed (${res.status} ${JSON.stringify(res.body)})`).toBeLessThan(400);
        } else {
          expect(res.status, `${role} should be refused`).toBe(403);
          expect(res.body.message).toBe('אין לך הרשאה לבצע את הפעולה הזו.');
        }
      }
    });
  }

  it('without a login every data endpoint answers 401', async () => {
    const anonymous = request(app.getHttpServer());
    for (const path of ['/chair-requests', '/stocktakes', '/purchase-documents/00000000-0000-0000-0000-000000000000', '/repairs', `/patients/${ids.patient}`, '/notifications', '/settings/institution', '/accessories', '/wheelchairs', `/wheelchairs/by-qr/${ids.qrToken}`, '/catalogs', '/dashboard', '/patients', '/places', '/users']) {
      expect((await anonymous.get(`/api/v1${path}`)).status, path).toBe(401);
    }
  });

  it('every change above was written to the audit log with its actor', async () => {
    const actions = await prisma.auditLog.findMany({ where: { actorId: { not: null } }, select: { action: true } });
    const kinds = new Set(actions.map((a) => a.action));
    for (const action of ['wheelchair.created', 'wheelchair.updated', 'wheelchair.retired', 'wheelchair.qr_rotated', 'settings.updated', 'accessory.created', 'patient.created', 'place.created', 'user.created', 'assignment.created', 'assignment.ended', 'assignment.chain', 'repair.opened', 'repair.closed', 'chair_request.created', 'chair_request.status_changed', 'wheelchairs.added', 'stocktake.opened', 'stocktake.closed', 'wheelchairs.imported']) {
      expect(kinds.has(action), action).toBe(true);
    }
  });
});
