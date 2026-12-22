import { z } from 'zod';
import { placeColorSchema } from './place-colors.ts';

/**
 * Departments and storage rooms ("מחלקות ומיקומים"). Every department is also a
 * location (same name and floor, kept in sync). Places are never deleted, only
 * deactivated; a deactivated place is hidden from pickers but stays in the history.
 */

/** Chairs of one model in a place (only models with at least one chair are listed). */
export interface ModelCount {
  modelId: string;
  modelName: string;
  chairs: number;
}

export interface DepartmentOverview {
  id: string;
  name: string;
  /** Optional, e.g. "2", "קרקע". */
  floor: string | null;
  color: string;
  active: boolean;
  /** The department's location (used by the chair-list location filter). */
  locationId: string;
  /** Patients in the institution. */
  activePatients: number;
  /** Chairs assigned to the department's patients (also in repair). */
  chairs: number;
  /** Patients in the institution with no chair at all ("X בלי כיסא" on "מחלקות", 2026-12-22). */
  withoutChair: number;
  byModel: ModelCount[];
}

export interface StorageRoomOverview {
  /** Location id. */
  id: string;
  name: string;
  floor: string | null;
  color: string;
  active: boolean;
  /** Unassigned, non-retired chairs kept there. */
  chairs: number;
  /** Of those: ready to be given ("N כיסאות פנויים", 2026-12-22) and in repair. */
  available: number;
  inRepair: number;
  byModel: ModelCount[];
}

export interface PlacesOverview {
  departments: DepartmentOverview[];
  storageRooms: StorageRoomOverview[];
}

/** "ספיר · קומה 2" (just the name when no floor was entered). */
export function formatPlaceWithFloor(place: { name: string; floor: string | null }): string {
  return place.floor ? `${place.name} · קומה ${place.floor}` : place.name;
}

export const placeNameSchema = z
  .string({ error: 'יש להזין שם' })
  .trim()
  .min(2, { error: 'יש להזין שם (לפחות 2 תווים)' })
  .max(40, { error: 'השם יכול להכיל עד 40 תווים' });

/** Optional; '' means "no floor". */
export const placeFloorSchema = z
  .string()
  .trim()
  .max(20, { error: 'הקומה יכולה להכיל עד 20 תווים' })
  .transform((v) => (v === '' ? null : v))
  .nullable();

/** Without a color the place gets the first free palette color of its kind. */
export const createPlaceSchema = z.object({ name: placeNameSchema, floor: placeFloorSchema.optional(), color: placeColorSchema.optional() });
export type CreatePlaceInput = z.input<typeof createPlaceSchema>;

export const updatePlaceSchema = z
  .object({
    name: placeNameSchema.optional(),
    floor: placeFloorSchema.optional(),
    color: placeColorSchema.optional(),
    active: z.boolean().optional(),
  })
  .refine((v) => v.name !== undefined || v.floor !== undefined || v.color !== undefined || v.active !== undefined, {
    error: 'לא נשלח שינוי',
  });
export type UpdatePlaceInput = z.input<typeof updatePlaceSchema>;
