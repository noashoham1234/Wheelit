import { z } from 'zod';
import { fullNameSchema, USER_ROLES, type UserRole } from './auth.ts';

/**
 * What each role may do – the single source for the server (enforcement) and the
 * UI (hide / disable). Viewing screens is allowed to every logged-in user – except "הנהלה בכירה"
 * (`senior_management`), which the server lets through only endpoints marked @AllowSeniorManagement()
 * (the dashboard, reports, catalogs, its own account, the bell) – never patient data. Matches the matrix in the spec ("Users and permissions").
 */
export const PERMISSIONS = {
  /** Add / edit users, roles, reset passwords, deactivate, log users out everywhere. */
  'users.manage': ['physio_manager', 'management'],
  /** Phase 6d: who opened a patient's page ("מי צפה בדף" on the patient page). */
  'patients.views': ['physio_manager'],
  /** "פניות לפיזיותרפיה" (2026-12-14): management sends; physiotherapy moves the steps. Viewing needs only a login (a physiotherapist sees the starred departments). */
  'physioRequests.send': ['management'],
  'physioRequests.handle': ['physiotherapist', 'physio_manager'],
  /** The management dashboard (2026-12-17): counts only, no patient names. The other roles keep their own dashboard. */
  'dashboard.management': ['management', 'senior_management'],
  /** "דוחות" (Phase 6a, user decision 2026-12-08): every role; computers only (the menu item is desktopOnly). */
  'reports.view': ['physiotherapist', 'physio_manager', 'management', 'senior_management'],
  /** "כולל שמות מטופלים" in a report (2026-12-17): never for "הנהלה בכירה" – the server refuses it too. */
  'reports.names': ['physiotherapist', 'physio_manager', 'management'],
  /** Add / edit chairs, move to repair and back, move between storage rooms. */
  'chairs.edit': ['physiotherapist', 'physio_manager'],
  /** "הוספת כיסאות" (by hand, a scanned order document, a CSV file): management too (user, 2026-12-15). Editing a chair stays chairs.edit. */
  'chairs.add': ['physiotherapist', 'physio_manager', 'management'],
  'chairs.retire': ['physio_manager'],
  'assignments.manage': ['physiotherapist', 'physio_manager'],
  /** QR labels and patient name labels. */
  'labels.print': ['physiotherapist', 'physio_manager'],
  'qr.rotate': ['physio_manager'],
  /** Add / edit patients and move them between departments. */
  'patients.edit': ['physiotherapist', 'physio_manager'],
  /** Departments, storage rooms and other catalogs. */
  'catalogs.edit': ['physiotherapist', 'physio_manager'],
  'requests.create': ['physiotherapist', 'physio_manager'],
  /** "הגדרות מוסד": institution name, logo, name-label background and colors (see + edit; the screen is hidden from physiotherapists – 2026-12-02). */
  'settings.edit': ['physio_manager', 'management'],
  /** The accessories catalog ("ציוד נלווה"): add, rename, deactivate (2026-12-02: physiotherapists too). */
  'accessories.manage': ['physiotherapist', 'physio_manager'],
  /** The "ציוד נלווה" screen and its list (2026-12-17: not for "מנהל/ת מוסד"). */
  'accessories.view': ['physiotherapist', 'physio_manager'],
  /** "תחזוקה": the list of chairs in repair (2026-12-17: not for "מנהל/ת מוסד"). */
  'maintenance.view': ['physiotherapist', 'physio_manager'],
  /** The "בקשות לכיסאות" screen: see all chair requests, mark "התקבל" by hand, cancel (2026-12-17: the physio manager only – "מנהל/ת מוסד" sees the open requests on the dashboard). */
  'requests.manage': ['physio_manager'],
  /** Open and close a stocktake (Phase 5d, decision 4; management no longer – user, 2026-12-15). */
  'stocktake.manage': ['physio_manager'],
  /** Count in an open stocktake – scan on a phone or tick a list (physiotherapists too, decision 4). Management does not see "ספירת מלאי" at all (2026-12-15). */
  'stocktake.count': ['physiotherapist', 'physio_manager'],
} as const satisfies Record<string, readonly UserRole[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: UserRole | null | undefined, permission: Permission): boolean {
  return !!role && (PERMISSIONS[permission] as readonly UserRole[]).includes(role);
}

export const FORBIDDEN_MESSAGE = 'אין לך הרשאה לבצע את הפעולה הזו.';

// ---------- User management ----------

export const userRoleSchema = z.enum(USER_ROLES, { error: 'יש לבחור תפקיד' });

// ---------- Mobile phone (for sending a temporary password) ----------

/**
 * "טלפון נייד" of a user – optional, seen only in user management (physio
 * manager and management). Stored as +<country><number>; an Israeli number
 * may be typed as 050-1234567.
 */
export function normalizeMobilePhone(input: string): string | null {
  const raw = input.trim();
  if (!/^\+?[\d\s().-]+$/.test(raw)) return null;
  const digits = raw.replace(/\D/g, '');
  let international: string;
  if (raw.startsWith('+')) international = digits;
  else if (digits.startsWith('00')) international = digits.slice(2);
  else if (digits.startsWith('972')) international = digits;
  else if (digits.startsWith('0')) international = `972${digits.slice(1)}`;
  else return null;
  if (international.startsWith('9720')) international = `972${international.slice(4)}`;
  if (international.startsWith('972') && !/^9725\d{8}$/.test(international)) return null;
  return /^\d{9,15}$/.test(international) ? `+${international}` : null;
}

/** "+972501234567" → "050-123-4567" (other countries as stored). */
export function formatMobilePhone(phone: string): string {
  const m = /^\+972(5\d)(\d{3})(\d{4})$/.exec(phone);
  return m ? `0${m[1]}-${m[2]}-${m[3]}` : phone;
}

export const MOBILE_PHONE_ERROR = 'מספר טלפון נייד לא תקין. למשל 050-1234567';

/** Optional: empty → null. */
export const mobilePhoneSchema = z
  .string()
  .nullable()
  .transform((value, ctx) => {
    const text = (value ?? '').trim();
    if (!text) return null;
    const phone = normalizeMobilePhone(text);
    if (!phone) {
      ctx.addIssue({ code: 'custom', message: MOBILE_PHONE_ERROR });
      return z.NEVER;
    }
    return phone;
  });

export type TemporaryPasswordKind = 'created' | 'reset';
export type MessageChannel = 'whatsapp' | 'sms';

/**
 * The ready-made message with a temporary password (the manager sends it from
 * their own phone / WhatsApp). One detail per line; in WhatsApp the name and
 * the password are bold (*…*), in an SMS the same text without asterisks.
 */
export function temporaryPasswordMessage(
  fullName: string,
  temporaryPassword: string,
  kind: TemporaryPasswordKind,
  channel: MessageChannel,
): string {
  const bold = (text: string) => (channel === 'whatsapp' ? `*${text}*` : text);
  return [
    `שלום ${fullName},`,
    kind === 'created' ? 'נפתח לך משתמש במערכת Wheelit!' : 'הסיסמה שלך במערכת Wheelit אופסה.',
    `שם לכניסה: ${bold(fullName)}`,
    `סיסמה זמנית לכניסה: ${bold(temporaryPassword)}`,
    kind === 'created' ? 'בכניסה הראשונה תתבקש/י לבחור סיסמה חדשה.' : 'בכניסה הבאה תתבקש/י לבחור סיסמה חדשה.',
    'יום טוב 😊',
  ].join('\n');
}

/**
 * Opens WhatsApp with the message to this number: on a phone the app
 * (wa.me), on a computer WhatsApp Web directly (no in-between page).
 */
export function whatsAppLink(phone: string, text: string, device: 'phone' | 'computer' = 'phone'): string {
  const digits = phone.replace(/\D/g, '');
  return device === 'computer'
    ? `https://web.whatsapp.com/send?phone=${digits}&text=${encodeURIComponent(text)}`
    : `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

/** Opens the phone's SMS app with the message ("?&body=" works on iPhone and Android). Phones only. */
export function smsLink(phone: string, text: string): string {
  return `sms:${phone}?&body=${encodeURIComponent(text)}`;
}

/**
 * "המחלקות שלי" (physiotherapists, 2026-12-01): the departments their lists show by default.
 * A display preference only – never a permission.
 */
export const userDepartmentsSchema = z.array(z.string().min(1)).max(50).transform((ids) => [...new Set(ids)]);

/** PUT /auth/me/departments – a user stars their own departments (2026-12-02). */
export const myDepartmentsSchema = z.object({ departmentIds: userDepartmentsSchema });

export const createUserSchema = z.object({
  fullName: fullNameSchema,
  role: userRoleSchema,
  mobilePhone: mobilePhoneSchema.optional().transform((v) => v ?? null),
  departmentIds: userDepartmentsSchema.optional().transform((v) => v ?? []),
});
export type CreateUserInput = z.input<typeof createUserSchema>;

export const updateUserSchema = z
  .object({
    fullName: fullNameSchema.optional(),
    role: userRoleSchema.optional(),
    /** null or "" clears it. */
    mobilePhone: mobilePhoneSchema.optional(),
    /** Replaces the whole set. */
    departmentIds: userDepartmentsSchema.optional(),
  })
  .refine((v) => v.fullName !== undefined || v.role !== undefined || v.mobilePhone !== undefined || v.departmentIds !== undefined, {
    error: 'לא נשלח שינוי',
  });
export type UpdateUserInput = z.input<typeof updateUserSchema>;

/** One row in the user management list (never includes the password hash). */
export interface ManagedUser {
  id: string;
  /** Also the login name. */
  fullName: string;
  /** "+972501234567" or null. Only in user management. */
  mobilePhone: string | null;
  role: UserRole;
  /** "המחלקות שלי" (shown for physiotherapists). */
  departmentIds: string[];
  active: boolean;
  /** A temporary password was set and not yet replaced. */
  mustChangePassword: boolean;
  /** Temporarily locked after wrong passwords. */
  locked: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

/** Answer when a temporary password was created – shown once, never stored in clear. */
export interface TemporaryPasswordResponse {
  user: ManagedUser;
  temporaryPassword: string;
}

/** An entry of the user-changes log ("יומן שינויים"). */
export interface UserAuditEntry {
  id: string;
  at: string;
  action: string;
  actor: { id: string; fullName: string } | null;
  target: { id: string; fullName: string } | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

export interface UserAuditPage {
  items: UserAuditEntry[];
  /** Pass as ?before= to load older entries; null when there are no more. */
  nextCursor: string | null;
}
