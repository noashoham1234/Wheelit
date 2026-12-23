import type { WheelchairDetail } from '@galgalook/shared';

/** How many entries the history lists (the "(N)" after "היסטוריה"). */
export function chairHistoryCount(detail: WheelchairDetail): number {
  return detail.locationHistory.length + detail.assignmentHistory.length + detail.repairs.reduce((n, r) => n + (r.closedAt ? 2 : 1), 0);
}
