/** "4 כיסאות פנויים" / "כיסא פנוי אחד" / "אין כיסאות פנויים" – a storage room's free chairs ("מחלקות" and its page). */
export const freeChairsText = (n: number): string => (n === 0 ? 'אין כיסאות פנויים' : n === 1 ? 'כיסא פנוי אחד' : `${n} כיסאות פנויים`);

/** A storage room's facts: the free chairs, and "N בתיקון" when any (2026-12-22 / 2026-12-23). */
export const storageFacts = (available: number, inRepair: number): string[] => [freeChairsText(available), ...(inRepair > 0 ? [`${inRepair} בתיקון`] : [])];
