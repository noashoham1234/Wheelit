import type { WheelchairListItem } from '@galgalook/shared';

/** Where the chair is: the storage room, or "[patient] · [department]" (2026-12-22; chair list and "ברקודים לכיסאות"). */
export function chairWhereText(item: Pick<WheelchairListItem, 'patient' | 'location'>): string {
  if (item.patient) return `${item.patient.displayName} · ${item.patient.departmentName}`;
  if (item.location) return item.location.name;
  return 'אין מיקום';
}
