import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { defaultPlaceColor, type ModelCount, type PlacesOverview } from '@galgalook/shared';
import { writeAudit } from '../audit/write-audit.ts';
import type { Prisma } from '../generated/prisma/client.ts';
import { PrismaService } from '../prisma/prisma.service.ts';

type Tx = Prisma.TransactionClient;

export const PLACE_MESSAGES = {
  notFound: 'המקום לא נמצא.',
  nameTaken: 'כבר קיים מקום בשם הזה (מחלקה או מחסן).',
  departmentInUse: 'אי אפשר להשבית מחלקה שיש בה מטופלים שנמצאים במוסד. יש להעביר אותם קודם למחלקה אחרת.',
  storageInUse: 'אי אפשר להשבית מחסן שיש בו כיסאות. יש להעביר אותם קודם למחסן אחר.',
} as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const nameConflict = () =>
  new ConflictException({ statusCode: 409, message: PLACE_MESSAGES.nameTaken, errors: [{ path: 'name', message: PLACE_MESSAGES.nameTaken }] });

export interface PlaceChanges {
  name?: string;
  /** null clears the floor. */
  floor?: string | null;
  /** A palette color (validated by the schema). */
  color?: string;
  active?: boolean;
}

type ModelRef = { id: string; name: string; sortOrder: number };

/** Counts per model (catalog order), only models with at least one chair. */
function countByModel(models: ModelRef[]): ModelCount[] {
  const counts = new Map<string, { model: ModelRef; chairs: number }>();
  for (const m of models) counts.set(m.id, { model: m, chairs: (counts.get(m.id)?.chairs ?? 0) + 1 });
  return [...counts.values()]
    .sort((a, b) => a.model.sortOrder - b.model.sortOrder)
    .map(({ model, chairs }) => ({ modelId: model.id, modelName: model.name, chairs }));
}

/** Departments (each also a location, same name and floor) and storage rooms. Never deleted. */
@Injectable()
export class PlacesService {
  constructor(private readonly prisma: PrismaService) {}

  /** Names are unique across departments and storage rooms (all are locations). */
  private async assertNameFree(tx: Tx, name: string, except?: { departmentId?: string; locationId?: string }) {
    const location = await tx.location.findUnique({ where: { name } });
    const department = await tx.department.findUnique({ where: { name } });
    if (location && location.id !== except?.locationId) throw nameConflict();
    if (department && department.id !== except?.departmentId) throw nameConflict();
  }

  /** Every change of places runs one at a time (unique names, usage checks). */
  private serialized<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('galgalook:places'))`;
      return work(tx);
    });
  }

  async overview(): Promise<PlacesOverview> {
    const modelSelect = { model: { select: { id: true, name: true, sortOrder: true } } } as const;
    const [departments, storageRooms, assignedChairs, storedChairs, withoutChair] = await Promise.all([
      this.prisma.department.findMany({
        include: { location: true, _count: { select: { patients: { where: { active: true } } } } },
        orderBy: [{ active: 'desc' }, { sortOrder: 'asc' }],
      }),
      this.prisma.location.findMany({ where: { type: 'storage' }, orderBy: [{ active: 'desc' }, { sortOrder: 'asc' }] }),
      this.prisma.assignment.findMany({
        where: { endedAt: null, wheelchair: { lifecycle: 'active' } },
        select: { patient: { select: { departmentId: true } }, wheelchair: { select: modelSelect } },
      }),
      this.prisma.wheelchair.findMany({
        where: { lifecycle: 'active', storageLocationId: { not: null }, assignments: { none: { endedAt: null } } },
        select: { storageLocationId: true, condition: true, ...modelSelect },
      }),
      // Patients in the institution with no active assignment (own or temporary chair).
      this.prisma.patient.groupBy({ by: ['departmentId'], where: { active: true, assignments: { none: { endedAt: null } } }, _count: { _all: true } }),
    ]);
    const modelsIn = (pairs: Array<[string, ModelRef]>, key: string) => pairs.filter(([k]) => k === key).map(([, m]) => m);
    const assigned = assignedChairs.map((a) => [a.patient.departmentId, a.wheelchair.model] as [string, ModelRef]);
    const stored = storedChairs.map((c) => [c.storageLocationId!, c.model] as [string, ModelRef]);
    return {
      departments: departments.map((d) => {
        const models = modelsIn(assigned, d.id);
        return {
          id: d.id,
          name: d.name,
          floor: d.location?.floor ?? null,
          color: d.location!.color,
          active: d.active,
          locationId: d.location!.id,
          activePatients: d._count.patients,
          chairs: models.length,
          withoutChair: withoutChair.find((w) => w.departmentId === d.id)?._count._all ?? 0,
          byModel: countByModel(models),
        };
      }),
      storageRooms: storageRooms.map((l) => {
        const models = modelsIn(stored, l.id);
        const here = storedChairs.filter((c) => c.storageLocationId === l.id);
        const inRepair = here.filter((c) => c.condition === 'in_repair').length;
        return { id: l.id, name: l.name, floor: l.floor, color: l.color, active: l.active, chairs: models.length, available: models.length - inRepair, inRepair, byModel: countByModel(models) };
      }),
    };
  }

  /** Without a chosen color: the first palette color of that kind no place uses yet. */
  private async colorFor(tx: Tx, kind: 'department' | 'storage', chosen?: string) {
    if (chosen) return chosen;
    const used = await tx.location.findMany({ where: { type: kind }, select: { color: true } });
    return defaultPlaceColor(kind, used.map((l) => l.color));
  }

  async createDepartment(actorId: string, name: string, floor: string | null = null, chosenColor?: string) {
    await this.serialized(async (tx) => {
      await this.assertNameFree(tx, name);
      const color = await this.colorFor(tx, 'department', chosenColor);
      const last = await tx.department.aggregate({ _max: { sortOrder: true } });
      const sortOrder = (last._max.sortOrder ?? 0) + 1;
      const department = await tx.department.create({ data: { name, sortOrder } });
      await tx.location.create({ data: { name, floor, color, type: 'department', departmentId: department.id, sortOrder } });
      await writeAudit(tx, { actorId, action: 'place.created', entityType: 'department', entityId: department.id, after: { name, floor, color } });
    });
    return this.overview();
  }

  async createStorage(actorId: string, name: string, floor: string | null = null, chosenColor?: string) {
    await this.serialized(async (tx) => {
      await this.assertNameFree(tx, name);
      const color = await this.colorFor(tx, 'storage', chosenColor);
      const last = await tx.location.aggregate({ where: { type: 'storage' }, _max: { sortOrder: true } });
      const location = await tx.location.create({ data: { name, floor, color, type: 'storage', sortOrder: (last._max.sortOrder ?? 100) + 1 } });
      await writeAudit(tx, { actorId, action: 'place.created', entityType: 'storage', entityId: location.id, after: { name, floor, color } });
    });
    return this.overview();
  }

  /** Name, floor and active state go to both the department and its location. Deactivation only when not in use. */
  async updateDepartment(actorId: string, id: string, input: PlaceChanges) {
    await this.serialized(async (tx) => {
      const department = UUID.test(id) ? await tx.department.findUnique({ where: { id }, include: { location: true } }) : null;
      if (!department || !department.location) throw new NotFoundException(PLACE_MESSAGES.notFound);
      if (input.name !== undefined && input.name !== department.name) {
        await this.assertNameFree(tx, input.name, { departmentId: id, locationId: department.location.id });
      }
      if (input.active === false && department.active) {
        const patients = await tx.patient.count({ where: { departmentId: id, active: true } });
        if (patients > 0) throw new ConflictException(PLACE_MESSAGES.departmentInUse);
      }
      const shared = { ...(input.name !== undefined ? { name: input.name } : {}), ...(input.active !== undefined ? { active: input.active } : {}) };
      await tx.department.update({ where: { id }, data: shared });
      await tx.location.update({
        where: { id: department.location.id },
        data: {
          ...shared,
          ...(input.floor !== undefined ? { floor: input.floor } : {}),
          ...(input.color !== undefined ? { color: input.color } : {}),
        },
      });
      await writeAudit(tx, {
        actorId,
        action: 'place.updated',
        entityType: 'department',
        entityId: id,
        before: { name: department.name, floor: department.location.floor, color: department.location.color, active: department.active },
        after: {
          name: input.name ?? department.name,
          floor: input.floor !== undefined ? input.floor : department.location.floor,
          color: input.color ?? department.location.color,
          active: input.active ?? department.active,
        },
      });
    });
    return this.overview();
  }

  async updateStorage(actorId: string, id: string, input: PlaceChanges) {
    await this.serialized(async (tx) => {
      const location = UUID.test(id) ? await tx.location.findUnique({ where: { id } }) : null;
      if (!location || location.type !== 'storage') throw new NotFoundException(PLACE_MESSAGES.notFound);
      if (input.name !== undefined && input.name !== location.name) await this.assertNameFree(tx, input.name, { locationId: id });
      if (input.active === false && location.active) {
        const chairs = await tx.wheelchair.count({
          where: { storageLocationId: id, lifecycle: 'active', assignments: { none: { endedAt: null } } },
        });
        if (chairs > 0) throw new ConflictException(PLACE_MESSAGES.storageInUse);
      }
      await tx.location.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.floor !== undefined ? { floor: input.floor } : {}),
          ...(input.color !== undefined ? { color: input.color } : {}),
          ...(input.active !== undefined ? { active: input.active } : {}),
        },
      });
      await writeAudit(tx, {
        actorId,
        action: 'place.updated',
        entityType: 'storage',
        entityId: id,
        before: { name: location.name, floor: location.floor, color: location.color, active: location.active },
        after: {
          name: input.name ?? location.name,
          floor: input.floor !== undefined ? input.floor : location.floor,
          color: input.color ?? location.color,
          active: input.active ?? location.active,
        },
      });
    });
    return this.overview();
  }
}
