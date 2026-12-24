/**
 * Under "זכור אותי במכשיר הזה" (group 7, 2026-12-23): one short line – how long it stays logged in (the server setting
 * REMEMBER_ME_DAYS) and not on a shared computer.
 */
export function rememberMeHint(days: number | undefined): string {
  const length = days === undefined ? '' : days === 1 ? 'מחובר/ת יום אחד. ' : `מחובר/ת ${days} יום. `;
  return `${length}לא לסמן במחשב משותף.`;
}
