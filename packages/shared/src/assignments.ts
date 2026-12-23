import { z } from 'zod';
import type { Condition, LifecycleState } from './domain.ts';

/**
 * Assignments (Phase 4): assign a chair to a patient, return it to storage,
 * replace a patient's chair. A patient has at most ONE chair at a time (a new
 * chair = a replacement); a chair has at most one patient. Repair never ends
 * an assignment. The server checks every rule inside one transaction.
 */

/** Optional free-text note kept in the chair's and the patient's history. "" → null. */
export const noteField = z
  .string()
  .trim()
  .max(500, { error: 'ההערה יכולה להכיל עד 500 תווים' })
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .optional()
  .transform((v) => v ?? null);

/** The answer when a chair comes back: fine → available; needs repair → in repair (in that storage room). */
export const RETURN_CONDITIONS = ['ready', 'in_repair'] as const satisfies readonly Condition[];

const storageField = z.string({ error: 'יש לבחור מחסן' }).min(1, { error: 'יש לבחור מחסן' });
const conditionField = z.enum(RETURN_CONDITIONS, { error: 'יש לבחור אם הכיסא תקין או צריך תיקון' });

/** POST /assignments */
export const assignChairSchema = z.object({
  wheelchairId: z.string().min(1, { error: 'יש לבחור כיסא' }),
  patientId: z.string().min(1, { error: 'יש לבחור מטופל/ת' }),
  note: noteField,
  // No "receiveRequestId" since 2026-12-08: assigning never marks a request "התקבל" (only a NEW chair
  // added for an ordered request, or the physio manager / management by hand).
});
export type AssignChairInput = z.input<typeof assignChairSchema>;

/** POST /wheelchairs/:id/return */
export const returnChairSchema = z.object({
  storageLocationId: storageField,
  condition: conditionField,
  note: noteField,
});
export type ReturnChairInput = z.input<typeof returnChairSchema>;

/**
 * POST /assignments/chain – the transfer chain (2026-12-02). links[0]: the patient the
 * user works for (P0) gets a chair; when that chair belonged to someone, that person is
 * the next link's patient, and so on. The chain ends with an available chair (or P0's
 * old chair), or stops: the last chair's holder is left without a chair ("ממתין/ה
 * לכיסא"). P0's old chair, when nobody in the chain takes it, goes to storage
 * (`oldChair`: storage room + fine / needs repair). Everything is saved together.
 */
export const chainLinkSchema = z.object({
  patientId: z.string().min(1, { error: 'יש לבחור מטופל/ת' }),
  wheelchairId: z.string().min(1, { error: 'יש לבחור כיסא' }),
});
export const chainChairSchema = z.object({
  links: z.array(chainLinkSchema).min(1, { error: 'יש לבחור כיסא' }).max(20, { error: 'השרשרת ארוכה מדי.' }),
  oldChair: z
    .object({ storageLocationId: storageField, condition: conditionField })
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  /**
   * "One door" (2026-12-09): P0's old chair goes to this patient (who has no chair) instead of
   * back to storage – saved in the same transaction. Not together with `oldChair`.
   */
  oldChairTo: z
    .string()
    .trim()
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
  note: noteField,
});
export type ChainChairInput = z.input<typeof chainChairSchema>;

/** One step of a saved chain. */
export interface ChainStepResult {
  patientId: string;
  patientDisplayName: string;
  departmentName: string;
  wheelchairId: string;
  assetCode: string;
  modelName: string;
  seatSizeLabel: string;
  /** Whose chair it was (null: it came from storage). */
  fromPatient: { id: string; displayName: string } | null;
  /** The patient's chair before this step (P0's old chair, or for later links the chair they just gave away). */
  previousAssetCode: string | null;
  /** The patient never had a chair before: no name label yet. */
  firstChair: boolean;
}

/** "WC-3 – ריקליינר 45X40" (2026-12-07: how a chair is named wherever a move is shown). */
export function chairWithModel(chair: { assetCode: string; modelName: string | null; seatSizeLabel: string | null }): string {
  const spec = [chair.modelName, chair.seatSizeLabel].filter(Boolean).join(' ');
  return spec ? `${chair.assetCode} – ${spec}` : chair.assetCode;
}

/**
 * A move, read from right to left (2026-12-07): "WC-3 – ריקליינר 45X40 ← דנה כהן", and when the chair
 * was someone else's: "רון לוי ← WC-3 – ריקליינר 45X40 ← דנה כהן".
 */
export function transferText(chair: { assetCode: string; modelName: string | null; seatSizeLabel: string | null }, from: string | null, to: string): string {
  return `${from ? `${from} ← ` : ''}${chairWithModel(chair)} ← ${to}`;
}

export interface ChainResult {
  steps: ChainStepResult[];
  /** Left without a chair at the end of the chain ("ממתין/ה לכיסא"). */
  waiting: { id: string; displayName: string; assetCode: string } | null;
  /** P0's old chair, back in storage. */
  returned: { wheelchairId: string; assetCode: string; storageName: string; condition: Condition; patientDisplayName: string } | null;
}

/**
 * What to do with the name labels after a chain (labels belong to the patient): per chair,
 * the previous holder's label comes off and the new holder's goes on. One line each.
 */
export function chainLabelLines(result: ChainResult): string[] {
  const lines: string[] = [];
  for (const step of result.steps) {
    if (step.fromPatient) lines.push(removeNameLabelReminder(step.fromPatient.displayName, step.assetCode));
    if (step.previousAssetCode) lines.push(moveNameLabelReminder(step.patientDisplayName, step.previousAssetCode, step.assetCode));
    else if (step.firstChair) lines.push(`ל${step.patientDisplayName} עדיין אין כרטיס שם.`);
    else lines.push(attachNameLabelReminder(step.patientDisplayName, step.assetCode));
  }
  if (result.returned && !result.steps.some((s) => s.previousAssetCode === result.returned!.assetCode)) {
    lines.push(removeNameLabelReminder(result.returned.patientDisplayName, result.returned.assetCode));
  }
  return [...new Set(lines)];
}

export const ASSIGNMENT_MESSAGES = {
  chairRetired: 'הכיסא הוצא משימוש ואי אפשר לשייך אותו.',
  chairInRepair: 'הכיסא בתיקון ואי אפשר לשייך אותו עד שיחזור לתקין.',
  chairTaken: 'הכיסא כבר משויך למטופל/ת אחר/ת. רעננו את המסך ובחרו כיסא אחר.',
  chairNotAssigned: 'הכיסא אינו משויך כרגע למטופל/ת.',
  sameChair: 'זה הכיסא שכבר משויך למטופל/ת. בחרו כיסא אחר.',
  samePatient: 'הכיסא כבר משויך למטופל/ת הזה/ו.',
  oldChairFieldsMissing: 'למטופל/ת כבר יש כיסא: יש לבחור לאיזה מחסן הוא חוזר ואם הוא תקין.',
  patientLeft: 'המטופל/ת עזב/ה את המוסד, ולכן אי אפשר לשייך לו/ה כיסא חדש. אפשר רק להחזיר את הכיסא שלו/ה.',
  patientHasChair: 'למטופל/ת כבר יש כיסא. כדי לתת כיסא אחר, משתמשים ב"החלפת כיסא".',
  patientNoChair: 'למטופל/ת אין כרגע כיסא.',
  storageMissing: 'יש לבחור אחד מהמחסנים',
  privateChair: 'כיסא פרטי נשאר תמיד אצל הבעלים: אי אפשר לשייך, להעביר או להחזיר אותו למחסן.',
  temporaryOnlyInRepair: 'כיסא זמני ניתן רק כשהכיסא הפרטי של המטופל/ת בתיקון, ורק כיסא אחד.',
  temporaryInChain: 'כיסא זמני (כשהכיסא הפרטי בתיקון) לא עובר בשרשרת. מחזירים אותו למחסן כשהכיסא הפרטי חוזר.',
  ownerHasPrivate: 'למטופל/ת יש כיסא פרטי. כדי לתת לו/ה כיסא של המוסד, קודם מסמנים את הכיסא הפרטי "של המוסד" ומחזירים אותו.',
  chainChanged: 'אחד הכיסאות בשרשרת עבר בינתיים למטופל/ת אחר/ת. יש לפתוח את השיוך מחדש.',
  chainRepeat: 'אותו כיסא או אותו/ה מטופל/ת מופיעים פעמיים בשרשרת.',
  oldChairToHasChair: 'למטופל/ת שנבחר/ה כבר יש כיסא. יש לבחור מטופל/ת בלי כיסא.',
  waitingNotNeeded: 'המטופל/ת לא ממתין/ה לכיסא.',
} as const;

/** Movement history reasons (the demo data uses the same words). */
export const ASSIGNMENT_MOVE_REASONS = {
  assigned: 'שיוך למטופל/ת',
  returned: 'החזרה למחסן',
  replacedIn: 'החלפת כיסא – שיוך למטופל/ת',
  replacedOut: 'החלפת כיסא – החזרה למחסן',
  transferred: 'העברת כיסא בין מטופלים',
  temporary: 'כיסא זמני – הכיסא הפרטי בתיקון',
} as const;

/** The tag next to a temporary chair (patient page, department page). */
export const TEMPORARY_CHAIR_TAG = 'זמני – הכיסא הפרטי בתיקון';

/** Why a chair cannot be given to a patient now (null = it can). Same rule as `isAssignable`. */
export function chairAssignProblem(chair: { lifecycle: LifecycleState; condition: Condition; hasActiveAssignment: boolean }): string | null {
  if (chair.lifecycle === 'retired') return ASSIGNMENT_MESSAGES.chairRetired;
  if (chair.hasActiveAssignment) return ASSIGNMENT_MESSAGES.chairTaken;
  if (chair.condition === 'in_repair') return ASSIGNMENT_MESSAGES.chairInRepair;
  return null;
}

/**
 * The name label belongs to the PATIENT (user decision 2026-11-29): it moves with
 * them from chair to chair. A new label is printed only for a patient's first
 * chair, after a department move (the department is printed on it), or when it
 * was lost ("הכרטיס אבד?").
 */
/** After a return to storage: the label must come off the chair. */
export function removeNameLabelReminder(patientDisplayName: string, assetCode: string): string {
  return `יש להוריד את כרטיס השם של ${patientDisplayName} מהכיסא ${assetCode}.`;
}

/** After a replacement: the label moves from the old chair to the new one. */
export function moveNameLabelReminder(patientDisplayName: string, fromAssetCode: string, toAssetCode: string): string {
  return `להעביר את כרטיס השם של ${patientDisplayName} מהכיסא ${fromAssetCode} לכיסא ${toAssetCode}.`;
}

/** After assigning a chair to a patient who had a chair before: their existing label goes on it. */
export function attachNameLabelReminder(patientDisplayName: string, assetCode: string): string {
  return `לתלות את כרטיס השם של ${patientDisplayName} על הכיסא ${assetCode}.`;
}

/** What the API answers after assign / return / replace (the web shows the next step). */
export interface AssignmentResult {
  patientId: string;
  /** "שם משפחה שם פרטי" */
  patientDisplayName: string;
  departmentName: string;
  /** The chair the patient has now (null after a return). */
  wheelchairId: string | null;
  assetCode: string | null;
  /** Assign only: the patient never had a chair before, so there is no name label yet. */
  firstChair: boolean;
  /** Assign only: a temporary chair while the patient's private chair is in repair. */
  temporary?: boolean;
  /** The chair that went back to storage (return / replacement). */
  returned: { wheelchairId: string; assetCode: string; storageName: string; condition: Condition } | null;
}

/**
 * The message after saving a chain (user, 2026-12-10): at most two short lines – what happened, then
 * what to do with the name label. Nothing the user already sees on the screen is repeated.
 *   "WC-31 שויך לכהן רחל." / "להעביר את כרטיס השם."
 */
export function chainToastText(result: ChainResult): { message: string; details: string } {
  const first = result.steps[0]!;
  let message: string;
  if (result.steps.length > 1) message = `בוצעו ${result.steps.length} העברות.`;
  else if (first.fromPatient) message = `${first.assetCode} עבר מ${first.fromPatient.displayName} ל${first.patientDisplayName}.`;
  else if (first.previousAssetCode) message = `${first.assetCode} שויך ל${first.patientDisplayName} במקום ${first.previousAssetCode}.`;
  else message = `${first.assetCode} שויך ל${first.patientDisplayName}.`;
  if (result.waiting) message += ` ${result.waiting.displayName} מחכה לכיסא.`;
  const details =
    result.steps.length > 1 || first.fromPatient
      ? 'להחליף את כרטיסי השם.'
      : first.firstChair
        ? 'אין עדיין כרטיס שם.'
        : 'להעביר את כרטיס השם.';
  return { message, details };
}

/** After a return (user, 2026-12-10): "WC-6 הוחזר למחסן מבואה." / "להוריד את כרטיס השם." */
export function returnToastText(returned: { assetCode: string; storageName: string }): { message: string; details: string } {
  return { message: `${returned.assetCode} הוחזר ל${returned.storageName}.`, details: 'להוריד את כרטיס השם.' };
}
