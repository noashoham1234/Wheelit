import { z } from 'zod';
import { noteField } from './assignments.ts';

/**
 * Chair requests – the waiting list (Phase 4d, decided 2026-11-25):
 * a physiotherapist asks for a chair of a model + seat size for a patient,
 * with an urgency (stored 1–10; since 2026-12-23 chosen as רגיל / דחוף / דחוף מאוד – see
 * URGENCY_LEVELS). States: "פתוחה" → "התקבל" (when a chair is added and the
 * request is chosen for it, or by hand), or "בוטלה". "הוזמן" was removed on 2026-12-17: old
 * requests in that state stay as they are and are treated like open ones, but nothing moves into it.
 * A physiotherapist sees only their own requests; the physio manager sees all (most urgent first,
 * then the oldest) and changes the status. A patient has at most one active request.
 */

export const URGENCY_MIN = 1;
export const URGENCY_MAX = 10;

/**
 * Three levels (user, 2026-12-23): the form offers רגיל / דחוף / דחוף מאוד and stores 3 / 6 / 9 in the
 * existing number column (sorting by the number is unchanged). Older requests (1–10) are shown by
 * range: 1–4 רגיל, 5–7 דחוף, 8–10 דחוף מאוד.
 */
export const URGENCY_LEVELS = ['normal', 'urgent', 'very_urgent'] as const;
export type UrgencyLevel = (typeof URGENCY_LEVELS)[number];
export const URGENCY_LEVEL_LABELS: Record<UrgencyLevel, string> = { normal: 'רגיל', urgent: 'דחוף', very_urgent: 'דחוף מאוד' };
/** The number stored for each level. */
export const URGENCY_LEVEL_VALUES: Record<UrgencyLevel, number> = { normal: 3, urgent: 6, very_urgent: 9 };
export const URGENCY_DEFAULT = URGENCY_LEVEL_VALUES.normal;
export const urgencyLevel = (urgency: number): UrgencyLevel => (urgency >= 8 ? 'very_urgent' : urgency >= 5 ? 'urgent' : 'normal');
/** A request is counted as "דחופה" (dashboards, group counts) from this number up = דחוף and דחוף מאוד. */
export const URGENT_FROM = 5;
export const isUrgent = (urgency: number): boolean => urgency >= URGENT_FROM;

/** "רגיל" / "דחוף" / "דחוף מאוד" */
export const urgencyLabel = (urgency: number): string => URGENCY_LEVEL_LABELS[urgencyLevel(urgency)];

export const urgencyField = z
  .number({ error: 'יש לבחור דחיפות' })
  .int({ error: 'יש לבחור דחיפות' })
  .min(URGENCY_MIN, { error: 'יש לבחור דחיפות' })
  .max(URGENCY_MAX, { error: 'יש לבחור דחיפות' })
  .default(URGENCY_DEFAULT);

export const CHAIR_REQUEST_STATUSES = ['open', 'ordered', 'received', 'cancelled'] as const;
export type ChairRequestStatus = (typeof CHAIR_REQUEST_STATUSES)[number];
/** "Active" = still waiting for a chair. */
export const ACTIVE_REQUEST_STATUSES = ['open', 'ordered'] as const satisfies readonly ChairRequestStatus[];

export const REQUEST_STATUS_LABELS: Record<ChairRequestStatus, string> = {
  open: 'פתוחה',
  ordered: 'הוזמן',
  received: 'התקבל',
  cancelled: 'בוטלה',
};

/** Which status may follow which ("הוזמן" can no longer be chosen). */
export const REQUEST_TRANSITIONS: Record<ChairRequestStatus, readonly ChairRequestStatus[]> = {
  open: ['received', 'cancelled'],
  ordered: ['received', 'cancelled'],
  received: [],
  cancelled: [],
};

export function canChangeRequestStatus(from: ChairRequestStatus, to: ChairRequestStatus): boolean {
  return REQUEST_TRANSITIONS[from].includes(to);
}

export const REQUEST_MESSAGES = {
  notFound: 'הבקשה לא נמצאה.',
  patientLeft: 'אי אפשר לבקש כיסא למטופל/ת שעזב/ה את המוסד.',
  alreadyActive: 'למטופל/ת כבר יש בקשה פתוחה לכיסא. אפשר לבטל אותה וליצור חדשה.',
  badTransition: 'אי אפשר לשנות כך את מצב הבקשה (בקשה שהתקבלה או בוטלה נשארת כך).',
  modelMissing: 'יש לבחור דגם מהרשימה.',
  sizeMissing: 'יש לבחור מידה מהרשימה.',
  notWaiting: 'אחת הבקשות שנבחרו כבר לא מחכה לכיסא. יש לבדוק שוב את הבחירה.',
  noChairForRequest: 'נבחרה בקשה שאין לה כיסא מתאים (דגם ומידה) ברשימה.',
} as const;

/** POST /chair-requests – "בקשה לכיסא". */
export const createChairRequestSchema = z.object({
  patientId: z.string().min(1, { error: 'יש לבחור מטופל/ת' }),
  modelId: z.string({ error: REQUEST_MESSAGES.modelMissing }).min(1, { error: REQUEST_MESSAGES.modelMissing }),
  seatSizeId: z.string({ error: REQUEST_MESSAGES.sizeMissing }).min(1, { error: REQUEST_MESSAGES.sizeMissing }),
  urgency: urgencyField,
  note: noteField,
});
export type CreateChairRequestInput = z.input<typeof createChairRequestSchema>;

/** POST /chair-requests/:id/status – "התקבל" (physio manager) or "בוטלה" (requester or manager). */
export const changeRequestStatusSchema = z.object({
  status: z.enum(['received', 'cancelled'], { error: 'מצב לא מוכר' }),
});
export type ChangeRequestStatusInput = z.input<typeof changeRequestStatusSchema>;

/**
 * GET /chair-requests/waiting – the requests still waiting for a chair, for whoever adds chairs
 * (chairs.add): the person chooses which request each new chair answers. Most urgent first, then
 * the oldest.
 */
export interface WaitingChairRequest {
  id: string;
  modelId: string;
  seatSizeId: string;
  patientName: string;
  departmentName: string;
  urgency: number;
  note: string | null;
  createdAt: string;
}

export interface ChairRequestView {
  id: string;
  patient: { id: string; displayName: string; departmentName: string; active: boolean };
  modelId: string;
  modelName: string;
  seatSizeId: string;
  /** "45X40" */
  seatSizeLabel: string;
  urgency: number;
  note: string | null;
  status: ChairRequestStatus;
  /**
   * Someone answered it: its status changed ("התקבל" / "בוטלה"), or a
   * "כיסא מתאים התפנה" notification was sent for it. Until then the patient shows the
   * "נשלחה בקשה לכיסא" tag instead of "שיוך כיסא".
   */
  answered: boolean;
  requestedBy: { id: string; fullName: string };
  createdAt: string;
  statusChangedAt: string | null;
  statusChangedBy: string | null;
  /** Available chairs of exactly this model and size right now (for active requests; 0 otherwise). */
  matchingAvailable: number;
}

export interface ChairRequestQuery {
  /** Default 'active' (open + ordered). */
  status?: 'active' | 'all';
  patientId?: string;
  /** "המחלקות שלי": only requests for patients of these departments. */
  departmentIds?: string[];
}

/**
 * The active request of a patient: for the chair picker (GET /patients/:id/active-request)
 * and in the patients list / patient page ("נשלחה בקשה לכיסא" tag, `PatientListItem.activeRequest`).
 */
export interface PatientActiveRequest {
  id: string;
  modelId: string;
  modelName: string;
  seatSizeId: string;
  seatSizeLabel: string;
  urgency: number;
  status: 'open' | 'ordered';
  /** See `ChairRequestView.answered`. */
  answered: boolean;
  note: string | null;
  requestedBy: { id: string; fullName: string };
  createdAt: string;
}

/**
 * Groups requests by model + size, in the order of their first request – the
 * list comes from the server most urgent first, then the oldest.
 */
export function groupRequestsByModelAndSize<T extends { modelId: string; seatSizeId: string }>(items: T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = `${item.modelId}|${item.seatSizeId}`;
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return [...groups.values()];
}

/** One row of the "היסטוריה" summary, per model + size. */
export interface RequestHistorySummaryRow {
  modelId: string;
  modelName: string;
  seatSizeId: string;
  seatSizeLabel: string;
  received: number;
  cancelled: number;
}

/**
 * "בקשות לכיסאות" → "היסטוריה": the requests that were handled ("התקבל", "בוטלה"), newest change
 * first, and a summary per model + size. An old "הוזמן" request is still waiting, so it is in the open
 * list, not here (2026-12-17).
 */
export function requestHistory<
  T extends Pick<ChairRequestView, 'modelId' | 'modelName' | 'seatSizeId' | 'seatSizeLabel' | 'status' | 'statusChangedAt' | 'createdAt'>,
>(
  items: T[],
): { rows: T[]; summary: RequestHistorySummaryRow[] } {
  const rows = items
    .filter((r) => r.status === 'received' || r.status === 'cancelled')
    .sort((a, b) => (b.statusChangedAt ?? b.createdAt).localeCompare(a.statusChangedAt ?? a.createdAt));
  const summary = groupRequestsByModelAndSize(rows).map((group) => {
    const first = group[0]!;
    return {
      modelId: first.modelId,
      modelName: first.modelName,
      seatSizeId: first.seatSizeId,
      seatSizeLabel: first.seatSizeLabel,
      received: group.filter((r) => r.status === 'received').length,
      cancelled: group.filter((r) => r.status === 'cancelled').length,
    };
  });
  summary.sort((a, b) => a.modelName.localeCompare(b.modelName, 'he') || a.seatSizeLabel.localeCompare(b.seatSizeLabel));
  return { rows, summary };
}
