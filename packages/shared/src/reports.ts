import { z } from 'zod';

/**
 * Reports (Phase 6a, user requirements of 2026-12-08). Computers only; all three roles
 * (`reports.view`). A report is a period of a calendar year (quarter / half / year), an
 * optional department, and tables built on the server – the screen, the Excel file and the
 * printed page all show the same tables. Never a patient name or other identifying detail.
 */

export const REPORT_KINDS = ['purchases', 'retired', 'inventory', 'private', 'requests', 'physio_requests'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

export const REPORT_LABELS: Record<ReportKind, string> = {
  purchases: 'רכישות',
  retired: 'כיסאות שהוצאו משימוש',
  inventory: 'כל כיסאות המוסד בסוף התקופה',
  private: 'כיסאות פרטיים',
  requests: 'בקשות לכיסאות',
  physio_requests: 'פניות לפיזיותרפיה',
};

/** One short sentence under the report choice (screens group 6, 2026-12-23). */
export const REPORT_DESCRIPTIONS: Record<ReportKind, string> = {
  purchases: 'כיסאות שנקנו בתקופה, לפי דגם ומידה.',
  retired: 'כיסאות שהוצאו משימוש בתקופה, עם הסיבה.',
  inventory: 'לפי מצב ומקום, בלי כיסאות פרטיים.',
  private: 'כיסאות פרטיים של מטופלים בסוף התקופה.',
  requests: 'בקשות שנפתחו, התקבלו ובוטלו, ומה עוד פתוח.',
  physio_requests: 'פניות שטופלו וזמן הטיפול, לפי מחלקה ומי פנה.',
};

export const REPORT_PERIODS = ['q1', 'q2', 'q3', 'q4', 'h1', 'h2', 'year'] as const;
export type ReportPeriod = (typeof REPORT_PERIODS)[number];

export const REPORT_PERIOD_LABELS: Record<ReportPeriod, string> = {
  q1: 'רבעון 1 (ינואר–מרץ)',
  q2: 'רבעון 2 (אפריל–יוני)',
  q3: 'רבעון 3 (יולי–ספטמבר)',
  q4: 'רבעון 4 (אוקטובר–דצמבר)',
  h1: 'חצי שנה ראשון (ינואר–יוני)',
  h2: 'חצי שנה שני (יולי–דצמבר)',
  year: 'שנה שלמה',
};

/** First month (1–12) and number of months of each period. */
const PERIOD_MONTHS: Record<ReportPeriod, [number, number]> = {
  q1: [1, 3],
  q2: [4, 3],
  q3: [7, 3],
  q4: [10, 3],
  h1: [1, 6],
  h2: [7, 6],
  year: [1, 12],
};

export const REPORT_MIN_YEAR = 2020;
export const REPORT_MAX_YEAR = 2100;

export const reportQuerySchema = z.object({
  kind: z.enum(REPORT_KINDS, { error: 'סוג דוח לא מוכר' }),
  year: z.coerce.number({ error: 'יש לבחור שנה' }).int().min(REPORT_MIN_YEAR, 'שנה לא תקינה').max(REPORT_MAX_YEAR, 'שנה לא תקינה'),
  period: z.enum(REPORT_PERIODS, { error: 'יש לבחור תקופה' }),
  departmentId: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : null)),
  /**
   * "כולל שמות מטופלים" (user, 2026-12-09): off by default. On → every chair list gets the column
   * "מטופל/ת" and the header says the report holds identifying details. From the address ("1" /
   * "true") or a JSON body (true).
   */
  includeNames: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => v === true || v === '1' || v === 'true'),
});
export type ReportQuery = z.output<typeof reportQuerySchema>;

const pad = (n: number) => String(n).padStart(2, '0');

/** The period as calendar dates: `start` (first day) and `end` (the day AFTER the last day). */
export function periodRange(year: number, period: ReportPeriod): { start: string; end: string; lastDay: string } {
  const [month, months] = PERIOD_MONTHS[period];
  const endMonth = month + months; // 13 → January of the next year
  const start = `${year}-${pad(month)}-01`;
  const end = endMonth > 12 ? `${year + 1}-01-01` : `${year}-${pad(endMonth)}-01`;
  const last = new Date(Date.UTC(year, endMonth - 1, 0)); // day 0 = the last day of the previous month
  const lastDay = `${last.getUTCFullYear()}-${pad(last.getUTCMonth() + 1)}-${pad(last.getUTCDate())}`;
  return { start, end, lastDay };
}

/** "רבעון 2 (אפריל–יוני) 2026". */
export function periodLabel(year: number, period: ReportPeriod): string {
  return `${REPORT_PERIOD_LABELS[period]} ${year}`;
}

/** The moment a calendar day starts in Israel (Asia/Jerusalem), as a Date. */
export function jerusalemDayStart(isoDate: string): Date {
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  const guess = Date.UTC(y, m - 1, d);
  const offsetAt = (instant: number) => {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Jerusalem',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      })
        .formatToParts(instant)
        .map((x) => [x.type, x.value]),
    );
    return Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!) - instant;
  };
  // Twice: the offset of the first guess may differ from the offset at the real moment (summer time).
  const first = guess - offsetAt(guess);
  return new Date(guess - offsetAt(first));
}

/** "2026-03-31" or a Date → "31/03/2026" (Israel time). */
export function formatReportDate(value: string | Date): string {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-');
    return `${d}/${m}/${y}`;
  }
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(typeof value === 'string' ? new Date(value) : value)
      .map((x) => [x.type, x.value]),
  );
  return `${p.day}/${p.month}/${p.year}`;
}

/** A column of a report table. `type` decides alignment, direction (codes, dates, numbers are LTR) and the Excel cell type. */
export interface ReportColumn {
  label: string;
  type: 'text' | 'number' | 'code' | 'date';
}

export type ReportCell = string | number;

export interface ReportTable {
  /** e.g. "לפי דגם ומידה". */
  title: string;
  columns: ReportColumn[];
  rows: ReportCell[][];
  /** The "סה״כ" row (same length as the columns), when the table has one. */
  totals?: ReportCell[] | null;
  /** Shown when there are no rows. */
  emptyText: string;
}

/**
 * A simple horizontal bar chart (2026-12-15): one bar per row, the length by `value`, `text` written next
 * to it. Drawn the same on the screen, in print and in the PDF; the numbers are also in the report's tables
 * (Excel) and in a table hidden for screen readers.
 */
export interface ReportChart {
  title: string;
  /** The column name of the value in the screen-reader table (e.g. "טופלו"). */
  valueLabel: string;
  rows: Array<{ label: string; value: number; text: string }>;
  emptyText: string;
}

export interface ReportView {
  kind: ReportKind;
  title: string;
  year: number;
  period: ReportPeriod;
  periodLabel: string;
  /** First and last day of the period (ISO dates). */
  startDate: string;
  lastDate: string;
  /** The moment "the end of the period" stands for: its end, or now while the period has not ended. */
  asOf: string;
  /** True while the period has not ended yet (the end-of-period numbers are "נכון לעכשיו"). */
  partial: boolean;
  department: { id: string; name: string } | null;
  /** Built with "כולל שמות מטופלים": the chair lists have a "מטופל/ת" column. */
  includesNames: boolean;
  producedAt: string;
  producedBy: string;
  tables: ReportTable[];
  /** Bar charts, drawn after the first table (the "פניות לפיזיותרפיה" report). */
  charts: ReportChart[];
  /** Short notes under the header (e.g. chairs without an acquisition date). */
  notes: string[];
}

/** The states of a chair at the end of a period (reports 3 and 4). */
export const REPORT_CHAIR_STATES = ['available', 'assigned', 'in_repair', 'unregistered'] as const;
export type ReportChairState = (typeof REPORT_CHAIR_STATES)[number];

export const REPORT_STATE_LABELS: Record<ReportChairState, string> = {
  available: 'זמין',
  assigned: 'משויך',
  in_repair: 'בתיקון',
  unregistered: 'לפני הרישום במערכת',
};

/** "רכישות – רבעון 2 (אפריל–יוני) 2026 – מחלקת ספיר" – the file name and the print title. */
export function reportFileTitle(view: Pick<ReportView, 'title' | 'periodLabel' | 'department'>): string {
  return [view.title, view.periodLabel, view.department ? `מחלקת ${view.department.name}` : null].filter(Boolean).join(' – ');
}

export const REPORT_MESSAGES = {
  departmentNotFound: 'המחלקה לא נמצאה.',
  pdfUnavailable: 'יצירת קובץ PDF אינה זמינה כרגע בשרת. אפשר להשתמש ב"הדפסה" ולבחור שם "שמירה כ-PDF".',
} as const;

/** The PDF file (6b, user 2026-12-09), sent like the Excel file. */
export interface ReportPdfFile {
  fileName: string;
  contentBase64: string;
}

/** "08/12/2026 17:12" (Israel time). */
export function formatReportDateTime(value: string | Date): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(typeof value === 'string' ? new Date(value) : value)
      .map((x) => [x.type, x.value]),
  );
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}

/** A file name without characters Windows refuses: "רכישות – רבעון 2 (אפריל–יוני) 2026.xlsx". */
export function reportFileName(view: Pick<ReportView, 'title' | 'periodLabel' | 'department'>, extension: string): string {
  return `${reportFileTitle(view).replace(/[\\/:*?"<>|]+/g, '-')}.${extension}`;
}

/** The header lines of a report – the same on the screen, in Excel and on paper. */
export function reportHeaderLines(view: ReportView, institutionName: string | null): { institution: string | null; period: string; department: string; produced: string } {
  return {
    institution: institutionName,
    period: `${view.periodLabel} (${formatReportDate(view.startDate)} – ${formatReportDate(view.lastDate)})`,
    department: view.department ? `מחלקת ${view.department.name}` : 'כל המחלקות',
    produced: `הופק ב-${formatReportDateTime(view.producedAt)}${view.producedBy ? ` על ידי ${view.producedBy}` : ''}`,
  };
}

export const PARTIAL_PERIOD_NOTE = (asOf: string) => `התקופה עוד לא הסתיימה – המצב "בסוף התקופה" הוא נכון ל-${formatReportDateTime(asOf)}.`;

/** Shown in the header of a report with patient names – on the screen, in Excel and on paper / PDF. */
export const REPORT_NAMES_WARNING = 'מכיל פרטים מזהים – לשימוש פנימי בלבד';
/** The "מטופל/ת" column: the patient the chair is assigned to at the end of the period, or this. */
export const REPORT_NOT_ASSIGNED = 'לא משויך';
export const REPORT_PATIENT_COLUMN = 'מטופל/ת';

/** The app's own name in the report header (left side, next to its logo). */
export const REPORT_APP_NAME = 'Wheelit';

export const REPORT_EXPORT_FORMATS = ['xlsx', 'pdf', 'print'] as const;
export type ReportExportFormat = (typeof REPORT_EXPORT_FORMATS)[number];

/** The Excel file, sent as JSON (the login and renewal of `authedRequest` stay the same). */
export interface ReportExcelFile {
  fileName: string;
  /** base64 of the .xlsx bytes. */
  contentBase64: string;
}

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
