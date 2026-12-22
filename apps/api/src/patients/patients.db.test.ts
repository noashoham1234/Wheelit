import type { NestExpressApplication } from '@nestjs/platform-express';
import type { DepartmentOverview, PatientListItem, StorageRoomOverview, WheelchairListItem } from '@galgalook/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, loginAs } from '../../test/app.ts';
import { clearTestDatabase, testDatabaseUrl } from '../../test/db.ts';
import { createPrismaClient } from '../prisma/create-client.ts';
import { seedCatalogs, seedDemoData } from '../seed/seed.ts';

const url = testDatabaseUrl();
const prisma = createPrismaClient(url);
let app: NestExpressApplication;
let physio: Awaited<ReturnType<typeof loginAs>>;
let board: Awaited<ReturnType<typeof loginAs>>;

beforeAll(async () => {
  app = await createTestApp();
});
beforeEach(async () => {
  await clearTestDatabase(prisma, url);
  await seedCatalogs(prisma);
  await seedDemoData(prisma);
  physio = await loginAs(app, prisma, 'physio', 'physiotherapist');
  board = await loginAs(app, prisma, 'board', 'management');
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

const departmentId = async (name: string) => (await prisma.department.findUniqueOrThrow({ where: { name } })).id;
/** Demo patients are "הדגמה" + "מטופל/ת NN". */
const demoPatient = (n: string) =>
  prisma.patient.findFirstOrThrow({
    where: { firstName: `מטופל/ת ${n}`, lastName: 'הדגמה' },
    include: { department: true, assignments: { where: { endedAt: null } } },
  });
const form = async (over: Record<string, unknown> = {}) => ({
  firstName: 'דנה',
  lastName: 'כהן',
  departmentId: await departmentId('ספיר'),
  active: true,
  ...over,
});

describe('patients list – "שם משפחה שם פרטי", no internal ID', () => {
  it('lists patients in the institution, sorted by last name, with the chair as model + size', async () => {
    const res = await board.get('/patients');
    expect(res.status).toBe(200);
    const items = res.body as PatientListItem[];
    expect(items).toHaveLength(29);
    expect(items[0]).toMatchObject({ firstName: 'מטופל/ת 01', lastName: 'הדגמה', displayName: 'הדגמה מטופל/ת 01' });
    expect(items[0]).not.toHaveProperty('internalId');
    const withChair = items.filter((p) => p.currentChair);
    expect(withChair).toHaveLength(20);
    expect(withChair[0]!.currentChair).toMatchObject({ modelName: expect.any(String), seatSizeLabel: expect.stringMatching(/^\d+X\d+$/) });
    expect((await board.get('/patients?status=all')).body).toHaveLength(30);
  });

  it('searches by any part of the name in any order; filters by department', async () => {
    for (const q of ['הדגמה 07', '07 הדגמה', 'מטופל/ת 07']) {
      const items = (await physio.get(`/patients?q=${encodeURIComponent(q)}`)).body as PatientListItem[];
      expect(items.map((p) => p.firstName)).toEqual(['מטופל/ת 07']);
    }
    const ward = (await physio.get(`/patients?department=${await departmentId('אודם')}`)).body as PatientListItem[];
    expect(ward.length).toBeGreaterThan(0);
    expect(ward.every((p) => p.departmentName === 'אודם')).toBe(true);
  });

  it('the chair list also finds chairs by the patient name', async () => {
    const items = (await physio.get(`/wheelchairs?q=${encodeURIComponent('מטופל/ת 01')}`)).body.items as WheelchairListItem[];
    expect(items).toHaveLength(1);
    expect(items[0]!.patient?.displayName).toBe('הדגמה מטופל/ת 01');
  });
});

describe('add / edit patients (physiotherapist and physio manager; management view-only)', () => {
  it('adds a patient; refuses management and invalid input (Hebrew)', async () => {
    const res = await physio.post('/patients', await form());
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ displayName: 'כהן דנה', departmentName: 'ספיר', currentChair: null, active: true });
    expect(await prisma.auditLog.count({ where: { action: 'patient.created' } })).toBe(1);
    expect((await board.post('/patients', await form({ firstName: 'אחר' }))).status).toBe(403);
    const bad = await physio.post('/patients', { ...(await form()), firstName: '', departmentId: '' });
    expect(bad.status).toBe(400);
    expect(bad.body.errors.map((e: { path: string }) => e.path).sort()).toEqual(['departmentId', 'firstName']);
  });

  it('same name as a patient in the institution: a warning naming the department; the user may continue', async () => {
    await physio.post('/patients', await form()).expect(201);
    const warned = await physio.post('/patients', await form({ departmentId: await departmentId('אודם') }));
    expect(warned.status).toBe(409);
    expect(warned.body).toMatchObject({ code: 'duplicate_patient_name', message: 'קיים/ת כבר מטופל/ת בשם הזה במחלקה ספיר.' });
    const forced = await physio.post('/patients', await form({ departmentId: await departmentId('אודם'), allowDuplicateName: true }));
    expect(forced.status).toBe(201);
    expect(await prisma.patient.count({ where: { firstName: 'דנה', lastName: 'כהן' } })).toBe(2);
  });

  it('no warning when the other patient with that name has left the institution', async () => {
    const first = (await physio.post('/patients', await form())).body;
    await physio.put(`/patients/${first.id}`, await form({ active: false })).expect(200);
    expect((await physio.post('/patients', await form())).status).toBe(201);
  });

  it('moving a patient to another department moves their chair, with a history and an audit entry', async () => {
    const patient = await demoPatient('01');
    const chairId = patient.assignments[0]!.wheelchairId;
    expect(patient.department.name).not.toBe('ספיר');

    const res = await physio.put(`/patients/${patient.id}`, {
      firstName: patient.firstName,
      lastName: patient.lastName,
      departmentId: await departmentId('ספיר'),
      active: true,
    });
    expect(res.status).toBe(200);
    expect(res.body.departmentName).toBe('ספיר');

    const chair = (await physio.get(`/wheelchairs/${chairId}`)).body;
    expect(chair.location.name).toBe('ספיר');
    expect(chair.locationHistory[0]).toMatchObject({
      reason: 'העברת מטופל/ת בין מחלקות',
      fromLocationName: patient.department.name,
      toLocationName: 'ספיר',
      actor: physio.user.fullName,
    });
    expect((await prisma.auditLog.findFirstOrThrow({ where: { action: 'patient.moved' } })).after).toMatchObject({ department: 'ספיר' });
  });

  it('a patient who leaves keeps the chair: it shows on the dashboard and in the "left" chair filter', async () => {
    const patient = await demoPatient('02');
    await physio.put(`/patients/${patient.id}`, {
      firstName: patient.firstName,
      lastName: patient.lastName,
      departmentId: patient.departmentId,
      active: false,
    }).expect(200);
    expect((await physio.get('/patients')).body).toHaveLength(28);
    expect((await board.get('/dashboard')).body.leftPatientChairs).toBe(1);
    const left = (await board.get('/wheelchairs?left=1')).body;
    expect(left.total).toBe(1);
    expect(left.items[0].id).toBe(patient.assignments[0]!.wheelchairId);
  });
});

describe('places ("מחלקות ומיקומים")', () => {
  it('overview: departments with patients, chairs and a per-model breakdown that adds up', async () => {
    const { body } = await board.get('/places');
    expect(body.departments).toHaveLength(10);
    expect(body.storageRooms.map((s: { name: string }) => s.name)).toEqual(['מחסן פיזיותרפיה', 'מחסן מבואה', 'מחסן קומת כניסה']);
    for (const place of [...body.departments, ...body.storageRooms]) {
      expect(place.floor).toBeNull();
      expect(place.byModel.reduce((s: number, m: { chairs: number }) => s + m.chairs, 0)).toBe(place.chairs);
      expect(place.byModel.every((m: { chairs: number }) => m.chairs > 0)).toBe(true);
    }
    const chairs = [...body.departments, ...body.storageRooms].reduce((s: number, p: { chairs: number }) => s + p.chairs, 0);
    expect(chairs).toBe(42 - (await prisma.wheelchair.count({ where: { lifecycle: 'retired' } })));
  });

  it('overview (2026-12-22): "בלי כיסא" per department and "פנויים" / "בתיקון" per storage room match the database', async () => {
    const { body } = await board.get('/places');
    for (const d of body.departments as DepartmentOverview[]) {
      const expected = await prisma.patient.count({ where: { departmentId: d.id, active: true, assignments: { none: { endedAt: null } } } });
      expect(d.withoutChair, d.name).toBe(expected);
      expect(d.withoutChair).toBeLessThanOrEqual(d.activePatients);
    }
    expect((body.departments as DepartmentOverview[]).some((d) => d.withoutChair > 0)).toBe(true);
    for (const s of body.storageRooms as StorageRoomOverview[]) {
      const stored = { lifecycle: 'active' as const, storageLocationId: s.id, assignments: { none: { endedAt: null } } };
      expect(s.available, s.name).toBe(await prisma.wheelchair.count({ where: { ...stored, condition: 'ready' } }));
      expect(s.inRepair, s.name).toBe(await prisma.wheelchair.count({ where: { ...stored, condition: 'in_repair' } }));
      expect(s.available + s.inRepair).toBe(s.chairs);
    }
    // A new patient (no chair yet) is counted at once.
    const ruby = await departmentId('אודם');
    const before = (body.departments as DepartmentOverview[]).find((d) => d.id === ruby)!.withoutChair;
    expect((await physio.post('/patients', await form({ firstName: 'חדש', lastName: 'בלי כיסא', departmentId: ruby }))).status).toBe(201);
    const after = (await board.get('/places')).body.departments.find((d: DepartmentOverview) => d.id === ruby).withoutChair;
    expect(after).toBe(before + 1);
  });

  it('dashboard: per-department counts per model match the chairs', async () => {
    const { body } = await board.get('/dashboard');
    expect(body.models.map((m: { name: string }) => m.name)).toEqual(['ריקליינר', 'כס״ג רגיל', 'TIS', 'כורסא גריאטרית מרופדת', 'כורסת דיאליזה', 'כיסא ממונע', 'כיסא קל משקל']);
    for (const d of body.byDepartment) {
      expect(Object.values(d.byModel as Record<string, number>).reduce((a, b) => a + b, 0)).toBe(d.chairs);
    }
  });

  it('adds a department with a floor; edits name and floor together (its location follows); names unique', async () => {
    const added = await physio.post('/places/departments', { name: 'פנינה', floor: '3' });
    expect(added.status).toBe(201);
    const pnina = (added.body.departments as DepartmentOverview[]).find((d) => d.name === 'פנינה')!;
    expect(pnina.floor).toBe('3');
    await physio.patch(`/places/departments/${pnina.id}`, { name: 'פנינה חדשה', floor: 'קרקע' }).expect(200);
    const location = await prisma.location.findUniqueOrThrow({ where: { id: pnina.locationId } });
    expect(location).toMatchObject({ name: 'פנינה חדשה', floor: 'קרקע' });
    await physio.patch(`/places/departments/${pnina.id}`, { floor: '' }).expect(200);
    expect((await prisma.location.findUniqueOrThrow({ where: { id: pnina.locationId } })).floor).toBeNull();
    expect((await physio.post('/places/departments', { name: 'מחסן מבואה' })).status).toBe(409);
    expect((await board.post('/places/storage', { name: 'מחסן חדש' })).status).toBe(403);
  });

  it('the chair page shows the department floor', async () => {
    const sapir = await departmentId('ספיר');
    await physio.patch(`/places/departments/${sapir}`, { floor: '2' }).expect(200);
    const ward = (await physio.get(`/wheelchairs?location=${(await prisma.location.findUniqueOrThrow({ where: { name: 'ספיר' } })).id}`)).body.items;
    const chair = (await physio.get(`/wheelchairs/${ward[0].id}`)).body;
    expect(chair.location).toMatchObject({ name: 'ספיר', floor: '2' });
  });

  it('a department or storage room in use cannot be deactivated; an empty one can (hidden from pickers, kept)', async () => {
    const sapir = await departmentId('ספיר');
    const inUse = await physio.patch(`/places/departments/${sapir}`, { active: false });
    expect(inUse.status).toBe(409);
    expect(inUse.body.message).toContain('מטופלים שנמצאים במוסד');
    const store = await prisma.location.findUniqueOrThrow({ where: { name: 'מחסן מבואה' } });
    expect((await physio.patch(`/places/storage/${store.id}`, { active: false })).status).toBe(409);
    const empty = (await physio.post('/places/storage', { name: 'מחסן זמני' })).body.storageRooms.find((s: { name: string }) => s.name === 'מחסן זמני');
    await physio.patch(`/places/storage/${empty.id}`, { active: false }).expect(200);
    expect((await physio.get('/catalogs')).body.locations.some((l: { name: string }) => l.name === 'מחסן זמני')).toBe(false);
    expect(await prisma.location.count({ where: { name: 'מחסן זמני' } })).toBe(1);
  });
});

describe('place colors (gemstones / neutral storage colors)', () => {
  it('real places start with their color; a new place gets the first free one; editing accepts only palette colors', async () => {
    const { body } = await board.get('/places');
    const color = (name: string) => [...body.departments, ...body.storageRooms].find((p: { name: string }) => p.name === name).color;
    expect(color('אודם')).toBe('#c62828');
    expect(color('ספיר')).toBe('#1a3d9e');
    expect(color('מחסן פיזיותרפיה')).toBe('#6d4c41');
    expect((await board.get('/dashboard')).body.byDepartment[0]).toMatchObject({ name: 'אודם', color: '#c62828' });
    expect((await board.get('/catalogs')).body.locations.every((l: { color: string }) => /^#[0-9a-f]{6}$/.test(l.color))).toBe(true);

    const added = await physio.post('/places/departments', { name: 'פנינה' });
    const pnina = added.body.departments.find((d: { name: string }) => d.name === 'פנינה');
    expect(pnina.color).toBe('#c2185b');
    const store = (await physio.post('/places/storage', { name: 'מחסן צבע', color: '#C2B8A3' })).body.storageRooms.find(
      (s: { name: string }) => s.name === 'מחסן צבע',
    );
    expect(store.color).toBe('#c2b8a3');

    const bad = await physio.patch(`/places/departments/${pnina.id}`, { color: '#123456' });
    expect(bad.status).toBe(400);
    expect(bad.body.errors).toContainEqual({ path: 'color', message: 'יש לבחור צבע מהרשימה' });
    await physio.patch(`/places/departments/${pnina.id}`, { color: '#7f8f2e' }).expect(200);
    expect((await prisma.location.findFirstOrThrow({ where: { departmentId: pnina.id } })).color).toBe('#7f8f2e');
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'place.updated', entityId: pnina.id } });
    expect(audit.after).toMatchObject({ color: '#7f8f2e' });
  });
});
