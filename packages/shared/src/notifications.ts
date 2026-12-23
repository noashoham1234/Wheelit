import { z } from 'zod';
import { isUrgent, REQUEST_STATUS_LABELS, urgencyLabel, type ChairRequestStatus } from './chair-requests.ts';
import { PHYSIO_REQUEST_SOURCE_LABELS, PHYSIO_REQUEST_STATUS_LABELS, type PhysioRequestSource, type PhysioRequestStatus } from './physio-requests.ts';

/**
 * In-app notifications (the bell in the top bar, for every user since Phase 4d):
 * - "password_reset_request": "שכחתי סיסמה", to every user who manages users;
 * - "chair_request_status": a chair request changed status, to its requester
 *   (not when they changed it themselves); `subject` = who changed it;
 * - "matching_chair": a chair of exactly the requested model + size became
 *   available (returned fine, repair finished, new chair), to the requester and
 *   every physio manager. Never assigned automatically.
 * The bell lists only what still matters (after the 4R review, 2026-12-03): a handled or no
 * longer relevant notice disappears (status notice once read; matching chair no longer available
 * or its request closed). Nothing is deleted; requests are recorded in "בקשות לכיסאות" → "היסטוריה".
 * (Before: read notifications stayed for NOTIFICATION_KEEP_DAYS, then they were
 * no longer shown (never deleted).
 */
/**
 * - "temporary_chair_return" (after the 4R review): a private chair came back from repair while
 *   its owner still has a temporary institution chair – to every physio manager, until that
 *   chair is returned to storage (then it disappears from every bell).
 */
/**
 * 2026-12-08 (the full request flow):
 * - "new_chair_request": a physiotherapist sent a request – to everyone who handles requests (physio
 *   manager, management) except the requester; shown while the request is still "פתוחה".
 * - "requested_chair_arrived": a NEW chair ("הוספת כיסאות") was matched to an ordered request, which
 *   became "התקבל" – to the requester, with "שיוך ל…"; shown while the chair is still available.
 */
export type NotificationKind =
  | 'password_reset_request'
  | 'chair_request_status'
  | 'matching_chair'
  | 'temporary_chair_return'
  | 'new_chair_request'
  | 'requested_chair_arrived'
  /** "פניות לפיזיותרפיה": a new request – to the physio manager + the physiotherapists who starred the department. */
  | 'physio_request_new'
  /** "פניות לפיזיותרפיה": the request moved a step – to the management user who sent it. */
  | 'physio_request_status';

/** Kinds about a chair offered to a request ("שיוך ל…" in the bell). */
export const CHAIR_OFFER_KINDS: readonly NotificationKind[] = ['matching_chair', 'requested_chair_arrived'];

export const NOTIFICATION_KEEP_DAYS = 30;

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  createdAt: string;
  readAt: string | null;
  /** The user the notification is about (who asked for a new password / who changed a request). */
  subject: { id: string; fullName: string } | null;
  /** The chair request (request kinds), with its patient (for "שיוך ל…" straight from the bell). */
  request: {
    id: string;
    patientId: string;
    patientDisplayName: string;
    patientDepartmentName: string;
    /** The patient is still in the institution. */
    patientActive: boolean;
    /** The chair the patient has now, if any (assigning then means replacing it). */
    patientChair: { id: string; assetCode: string } | null;
    modelName: string;
    seatSizeLabel: string;
    urgency: number;
    /** The request is still waiting (open / ordered). */
    active: boolean;
    status: ChairRequestStatus;
  } | null;
  /** "פניות לפיזיותרפיה": the request (and, for a status notice, the step it moved to + the note). */
  physioRequest: {
    id: string;
    number: number;
    patientId: string;
    patientDisplayName: string;
    departmentName: string;
    source: PhysioRequestSource;
    status: PhysioRequestStatus;
    doneNote: string | null;
  } | null;
  physioRequestStatus: PhysioRequestStatus | null;
  /** The status the request moved to ("chair_request_status"). */
  requestStatus: ChairRequestStatus | null;
  /** The chair that became available ("matching_chair"), with whether it is STILL available now. */
  chair: {
    id: string;
    assetCode: string;
    modelName: string;
    seatSizeLabel: string;
    locationName: string | null;
    stillAvailable: boolean;
    /** Who has the chair now ("temporary_chair_return": the owner of the private chair). */
    holder?: { id: string; displayName: string } | null;
  } | null;
}

export interface NotificationsResponse {
  /** Newest first (at most 30). */
  items: AppNotification[];
  unread: number;
}

const requestWords = (r: NonNullable<AppNotification['request']>) =>
  `${r.modelName} · ${r.seatSizeLabel} עבור ${r.patientDisplayName}${isUrgent(r.urgency) ? ` (${urgencyLabel(r.urgency)})` : ''}`;

export function notificationText(n: AppNotification): string {
  switch (n.kind) {
    case 'password_reset_request':
      return `${n.subject?.fullName ?? 'עובד/ת'} ביקש/ה איפוס סיסמה`;
    case 'chair_request_status':
      return n.request && n.requestStatus
        ? `הבקשה לכיסא ${requestWords(n.request)} סומנה "${REQUEST_STATUS_LABELS[n.requestStatus]}"${n.subject ? ` על ידי ${n.subject.fullName}` : ''}`
        : 'עדכון בבקשה לכיסא';
    case 'matching_chair':
      return n.request && n.chair
        ? `כיסא מתאים התפנה: ${n.chair.assetCode}${n.chair.locationName ? ` ב${n.chair.locationName}` : ''} – לבקשה ${requestWords(n.request)}${n.chair.stillAvailable ? '' : '. הכיסא כבר לא זמין.'}`
        : 'כיסא מתאים התפנה';
    case 'new_chair_request':
      return n.request
        ? `בקשה חדשה לכיסא: ${n.request.modelName} · ${n.request.seatSizeLabel} עבור ${n.request.patientDisplayName} · דחיפות: ${urgencyLabel(n.request.urgency)}${n.subject ? ` (${n.subject.fullName})` : ''}`
        : 'בקשה חדשה לכיסא';
    case 'requested_chair_arrived':
      return n.request && n.chair
        ? `הכיסא שביקשת הגיע: ${n.chair.assetCode} – ${n.chair.modelName} · ${n.chair.seatSizeLabel} עבור ${n.request.patientDisplayName}${n.chair.locationName ? ` (ב${n.chair.locationName})` : ''}`
        : 'הכיסא שביקשת הגיע';
    case 'physio_request_new':
      return n.physioRequest
        ? `פנייה חדשה לפיזיותרפיה: ${n.physioRequest.patientDisplayName} · מחלקת ${n.physioRequest.departmentName} (${PHYSIO_REQUEST_SOURCE_LABELS[n.physioRequest.source]})`
        : 'פנייה חדשה לפיזיותרפיה';
    case 'physio_request_status':
      return n.physioRequest && n.physioRequestStatus
        ? `הפנייה לגבי ${n.physioRequest.patientDisplayName}: ${PHYSIO_REQUEST_STATUS_LABELS[n.physioRequestStatus]}${n.subject ? ` (${n.subject.fullName})` : ''}${n.physioRequestStatus === 'done' && n.physioRequest.doneNote ? ` – ${n.physioRequest.doneNote}` : ''}`
        : 'עדכון בפנייה לפיזיותרפיה';
    case 'temporary_chair_return':
      return n.chair
        ? `הכיסא הפרטי של ${n.chair.holder?.displayName ?? 'המטופל/ת'} חזר מתיקון – יש להחזיר למחסן את הכיסא הזמני ${n.chair.assetCode}`
        : 'יש להחזיר כיסא זמני למחסן';
  }
}

// ---------- "שכחתי סיסמה" ----------

export const forgotPasswordSchema = z.object({
  fullName: z.string({ error: 'יש להזין שם מלא' }).trim().min(1, { error: 'יש להזין שם מלא' }).max(100, { error: 'השם ארוך מדי' }),
});

/** Always the same answer – also for a name that does not exist (nothing can be guessed). */
export const FORGOT_PASSWORD_DONE = 'הבקשה נשלחה למנהל/ת. תקבל/י סיסמה זמנית בהודעה.';

/** Error code (409) when a request was already handled by another manager. */
export const REQUEST_ALREADY_HANDLED = 'request_already_handled';

/** "הסיסמה כבר אופסה על ידי מוריה שהם ב-13:42" (time in Israel). */
export function alreadyResetMessage(byFullName: string, at: Date): string {
  const time = new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hour12: false }).format(at);
  return `הסיסמה כבר אופסה על ידי ${byFullName} ב-${time}`;
}

/** Body of POST /users/:id/reset-password when it comes from a bell request. */
export const resetPasswordRequestSchema = z
  .object({ requestId: z.string().optional() })
  .optional()
  .transform((v) => v ?? {});

/** At most one request per name in this many minutes (more are silently ignored). */
export const PASSWORD_REQUEST_COOLDOWN_MINUTES = 10;
