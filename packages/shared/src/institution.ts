import { z } from 'zod';

/**
 * "הגדרות מוסד" (Phase 3c): the institution's name, logo, an optional
 * background image and the two colors of the patient name label. Entered by
 * the physio manager in the app – nothing institution-specific is in code.
 */

/** Defaults from the institution's sample label: a grey-green strip, a dark-red department name. */
export const INSTITUTION_DEFAULTS = {
  stripColor: '#a9b7a0',
  departmentColor: '#8b1a1a',
  /** First suggestion when "צבע רקע" is chosen: a soft cream. */
  backgroundColor: '#f6f1e3',
} as const;

/**
 * "אפור בהיר" (mode none, was "ללא רקע (אפור בהיר)" until 2026-12-24) prints a very light grey, not white (after the 4R review, 2026-12-02); it is the default.
 */
export const PLAIN_LABEL_BACKGROUND = '#f7f7f7';

/**
 * The name label's background (2026-12-01): "אפור בהיר" (mode none; light grey since 2026-12-02), "צבע רקע" (fills the label
 * under the strip) or "תמונת רקע" (the uploaded picture, semi-transparent).
 */
export const LABEL_BACKGROUND_MODES = ['none', 'color', 'image'] as const;
export type LabelBackgroundMode = (typeof LABEL_BACKGROUND_MODES)[number];
export const LABEL_BACKGROUND_LABELS: Record<LabelBackgroundMode, string> = {
  none: 'אפור בהיר',
  color: 'צבע רקע',
  image: 'תמונת רקע',
};

export const IMAGE_LIMITS = {
  /** Bytes of the image itself (before base64). */
  logo: 1_000_000,
  background: 3_000_000,
} as const;

export const IMAGE_MIME_TYPES = ['image/png', 'image/jpeg'] as const;
export type ImageMimeType = (typeof IMAGE_MIME_TYPES)[number];

export interface InstitutionSettings {
  /** null until the physio manager enters it. */
  name: string | null;
  /** "data:image/png;base64,…" or null. */
  logo: string | null;
  /** The uploaded picture (kept even while another background is chosen). */
  background: string | null;
  backgroundMode: LabelBackgroundMode;
  /** "#rrggbb" for "צבע רקע" (null until one is chosen). */
  backgroundColor: string | null;
  stripColor: string;
  departmentColor: string;
  /** The maintenance team's form (4R-d); null = not set yet ("שליחה לתיקון" then only marks the chair). */
  maintenanceFormUrl: string | null;
  /** "רכז/ת נגישות" (6c) – shown on the public "הצהרת נגישות" page. */
  accessibilityCoordinator: AccessibilityCoordinator;
  updatedAt: string | null;
}

export interface AccessibilityCoordinator {
  name: string | null;
  phone: string | null;
  email: string | null;
}

const DATA_URL = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/]+={0,2})$/;

/** Size in bytes of a base64 data URL's content. */
export function dataUrlBytes(dataUrl: string): number {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  return Math.floor((base64.length * 3) / 4) - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0);
}

export function parseImageDataUrl(dataUrl: string): { mime: ImageMimeType; base64: string } | null {
  const m = DATA_URL.exec(dataUrl);
  return m ? { mime: m[1] as ImageMimeType, base64: m[2]! } : null;
}

const megabytes = (bytes: number) => `${bytes / 1_000_000} MB`;

/** An uploaded image: PNG or JPG as a data URL. null = remove; missing = unchanged. */
const imageSchema = (maxBytes: number) =>
  z
    .string()
    .refine((v) => parseImageDataUrl(v) !== null, { error: 'יש לבחור תמונה מסוג PNG או JPG' })
    .refine((v) => dataUrlBytes(v) <= maxBytes, { error: `התמונה גדולה מדי (עד ${megabytes(maxBytes)})` })
    .nullable()
    .optional();

export const hexColorSchema = z
  .string({ error: 'יש לבחור צבע' })
  .regex(/^#[0-9a-fA-F]{6}$/, { error: 'יש לבחור צבע' })
  .transform((v) => v.toLowerCase());

export const MAINTENANCE_FORM_URL_ERROR = 'יש להזין קישור מלא שמתחיל ב-https://';

/** The maintenance form link: a full https address, or empty (→ null). */
export const maintenanceFormUrlSchema = z
  .string()
  .trim()
  .max(1000, { error: 'הקישור ארוך מדי' })
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .refine((v) => v === null || /^https:\/\/[^\s]+$/i.test(v), { error: MAINTENANCE_FORM_URL_ERROR });

const optionalText = (max: number, error: string) =>
  z
    .string()
    .trim()
    .max(max, { error })
    .transform((v) => (v === '' ? null : v))
    .nullable();

/** "רכז/ת נגישות": every part optional ("" → null). */
export const accessibilityCoordinatorSchema = z.object({
  name: optionalText(80, 'השם יכול להכיל עד 80 תווים'),
  phone: optionalText(30, 'מספר הטלפון ארוך מדי').refine((v) => v === null || /^[+\d][\d\s()-]{4,29}$/.test(v), {
    error: 'מספר טלפון לא תקין. למשל 03-1234567',
  }),
  email: optionalText(120, 'כתובת הדוא"ל ארוכה מדי').refine((v) => v === null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), {
    error: 'כתובת דוא"ל לא תקינה',
  }),
});

export const updateInstitutionSchema = z.object({
  name: z
    .string()
    .trim()
    .max(80, { error: 'שם המוסד יכול להכיל עד 80 תווים' })
    .transform((v) => (v === '' ? null : v))
    .nullable(),
  logo: imageSchema(IMAGE_LIMITS.logo),
  background: imageSchema(IMAGE_LIMITS.background),
  stripColor: hexColorSchema,
  departmentColor: hexColorSchema,
  backgroundMode: z.enum(LABEL_BACKGROUND_MODES, { error: 'יש לבחור רקע' }).optional(),
  backgroundColor: hexColorSchema.nullable().optional(),
  /** "קישור לטופס התחזוקה": https only; "" = none; missing = unchanged. */
  maintenanceFormUrl: maintenanceFormUrlSchema.optional(),
  /** "רכז/ת נגישות" (6c); missing = unchanged. */
  accessibilityCoordinator: accessibilityCoordinatorSchema.optional(),
});
export type UpdateInstitutionInput = z.input<typeof updateInstitutionSchema>;

// ---------- Accessories catalog ("ציוד נלווה") ----------

/** The real starting catalog (the user adds the rest in the app). */
export const INITIAL_ACCESSORIES = ['כרית ויסקואלסטית'] as const;

export const accessoryNameSchema = z
  .string({ error: 'יש להזין שם' })
  .trim()
  .min(2, { error: 'יש להזין שם (לפחות 2 תווים)' })
  .max(60, { error: 'השם יכול להכיל עד 60 תווים' });

export const createAccessorySchema = z.object({ name: accessoryNameSchema });
export const updateAccessorySchema = z
  .object({ name: accessoryNameSchema.optional(), active: z.boolean().optional() })
  .refine((v) => v.name !== undefined || v.active !== undefined, { error: 'לא נשלח שינוי' });
export type UpdateAccessoryInput = z.input<typeof updateAccessorySchema>;

/** One accessory in the management screen. */
export interface AccessoryRow {
  id: string;
  name: string;
  active: boolean;
  /** Patients in the institution (or expected) who have it (4R-e: accessories belong to the patient). */
  patients: number;
}

export const ACCESSORY_NAME_TAKEN = 'כבר קיים ציוד נלווה בשם הזה.';

// ---------- Patient name labels ----------

/** What one name label shows (no medical data, no ID). */
export interface NameLabelPatient {
  id: string;
  /** The name parts as stored (a missing one is completed on the print screen as a suggestion). */
  firstName: string | null;
  lastName: string | null;
  firstNameEn: string | null;
  lastNameEn: string | null;
  /** "שם משפחה שם פרטי" */
  displayName: string;
  departmentName: string;
  /** "LASTNAME FIRSTNAME" in capitals; null when no English name was entered. */
  englishName: string | null;
  /** English parts suggested automatically and not checked: listed for checking before printing. */
  firstNameEnAuto: boolean;
  lastNameEnAuto: boolean;
  /** Accessories of the chair assigned to the patient now ("ציוד נלווה"). */
  accessories: string[];
}

export const nameLabelsRequestSchema = z.object({
  ids: z
    .array(z.string(), { error: 'יש לבחור מטופלים להדפסה' })
    .min(1, 'יש לבחור מטופלים להדפסה')
    .max(500, 'אפשר להדפיס עד 500 כרטיסים בפעם אחת'),
});

// ---------- "הצהרת נגישות" (6c) ----------

/** The date of the app's last accessibility review (6c) – printed in the statement. */
export const ACCESSIBILITY_REVIEW_DATE = '2026-12-09';

/** The public statement page's data (no login): the institution's name and its coordinator only. */
export interface AccessibilityStatementInfo {
  institutionName: string | null;
  coordinator: AccessibilityCoordinator;
  reviewedOn: string;
}
