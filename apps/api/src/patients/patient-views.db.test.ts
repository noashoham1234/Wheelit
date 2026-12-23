import type { NestExpressApplication } from '@nestjs/platform-express';
import type { PatientViews } from '@galgalook/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, loginAs } from '../../test/app.ts';
import { clearTestDatabase, testDatabaseUrl } from '../../test/db.ts';
import { createPrismaClient } from '../prisma/create-client.ts';
import { seedCatalogs, seedDemoData } from '../seed/seed.ts';

const url = testDatabaseUrl();
const prisma = createPrismaClient(url);
let app: NestExpressApplication;
let patientId: string;

beforeAll(async () => {
  app = await createTestApp();
});
beforeEach(async () => {
  await clearTestDatabase(prisma, url);
  await seedCatalogs(prisma);
  await seedDemoData(prisma);
  patientId = (await prisma.patient.findFirstOrThrow({ where: { active: true } })).id;
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe('6d – "מי צפה בדף" (who opened a patient page)', () => {
  it('only opening the page itself is recorded; again within a few minutes is the same opening', async () => {
    const physio = await loginAs(app, prisma, 'פיזיו צופה', 'physiotherapist');
    // The assignment flow reads the same patient in the background: not an opening of the page.
    expect((await physio.get(`/patients/${patientId}`)).status).toBe(200);
    expect(await prisma.patientView.count()).toBe(0);
    expect((await physio.get(`/patients/${patientId}?view=1`)).status).toBe(200);
    expect((await physio.get(`/patients/${patientId}?view=1`)).status).toBe(200);
    expect(await prisma.patientView.count()).toBe(1);
    // Older than the merge window → a new opening.
    await prisma.patientView.updateMany({ data: { viewedAt: new Date(Date.now() - 6 * 60_000) } });
    await physio.get(`/patients/${patientId}?view=1`);
    expect(await prisma.patientView.count()).toBe(2);
  });

  it('only the physio manager sees the list (newest first, name + role + time; 2026-12-23); a physiotherapist and management do not', async () => {
    const physio = await loginAs(app, prisma, 'פיזיו צופה', 'physiotherapist');
    const manager = await loginAs(app, prisma, 'מנהלת צופה', 'physio_manager');
    const board = await loginAs(app, prisma, 'הנהלה צופה', 'management');
    await physio.get(`/patients/${patientId}?view=1`);
    await prisma.patientView.updateMany({ data: { viewedAt: new Date(Date.now() - 60_000) } });
    await manager.get(`/patients/${patientId}?view=1`);

    const res = await manager.get(`/patients/${patientId}/views`);
    expect(res.status).toBe(200);
    const views = res.body as PatientViews;
    expect(views.total).toBe(2);
    expect(views.items.map((v) => [v.userName, v.role])).toEqual([
      ['מנהלת צופה', 'physio_manager'],
      ['פיזיו צופה', 'physiotherapist'],
    ]);
    expect(Date.parse(views.items[0]!.viewedAt)).toBeGreaterThan(Date.parse(views.items[1]!.viewedAt));
    expect((await physio.get(`/patients/${patientId}/views`)).status).toBe(403);
    expect((await board.get(`/patients/${patientId}/views`)).status).toBe(403);
    expect((await manager.get('/patients/00000000-0000-7000-8000-000000000000/views')).status).toBe(404);
  });

  it('views are never deleted (the link to the patient and the user is RESTRICT)', async () => {
    const manager = await loginAs(app, prisma, 'מנהלת צופה', 'physio_manager');
    await manager.get(`/patients/${patientId}?view=1`);
    await expect(prisma.$executeRawUnsafe(`DELETE FROM patients WHERE id = '${patientId}'`)).rejects.toThrow();
    expect(await prisma.patientView.count()).toBe(1);
  });
});
