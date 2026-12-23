import type {
  ArmrestType,
  Condition,
  FootrestType,
  LocationType,
  UserRole,
  WheelchairSortField,
  WheelchairStatus,
} from '@galgalook/shared';

/** Hebrew labels for domain values. Keep all enum labels here. */

export const statusLabels: Record<WheelchairStatus, string> = {
  available: 'זמין',
  assigned: 'משויך',
  in_repair: 'בתיקון',
  retired: 'הוצא משימוש',
};

export const conditionLabels: Record<Condition, string> = {
  ready: 'תקין',
  in_repair: 'בתיקון',
};

export const locationTypeLabels: Record<LocationType, string> = {
  department: 'מחלקה',
  storage: 'מחסן',
};

export const footrestLabels: Record<FootrestType, string> = {
  swing_away: 'מתקפלת לצד',
  elevating: 'מתרוממת',
  fixed: 'קבועה',
  none: 'ללא',
};

export const armrestLabels: Record<ArmrestType, string> = {
  fixed: 'קבועה',
  removable: 'נשלפת',
  flip_up: 'מתרוממת לאחור',
  height_adjustable: 'מתכווננת בגובה',
};

/**
 * Sort choices shown to users, phrased per field instead of "ascending/descending".
 * The order here is the order in the sort dropdown.
 */
export const sortOptions: ReadonlyArray<{ field: WheelchairSortField; dir: 'asc' | 'desc'; label: string }> = [
  { field: 'assetCode', dir: 'asc', label: 'קוד כיסא: מהראשון לאחרון' },
  { field: 'assetCode', dir: 'desc', label: 'קוד כיסא: מהאחרון לראשון' },
  { field: 'seatSize', dir: 'asc', label: 'מידה: מהקטנה לגדולה' },
  { field: 'seatSize', dir: 'desc', label: 'מידה: מהגדולה לקטנה' },
];

/** Words used in chair titles ("WC-5 – פנוי – מחסן פיזיותרפיה"). */
export const chairTitleWords = {
  free: 'פנוי',
  inRepair: 'בתיקון',
  retired: 'הוצא משימוש',
  unknownStorage: 'מחסן לא ידוע',
} as const;

export const common = {
  demoData: 'נתוני הדגמה',
  demoDataExplanation: 'כל הנתונים במסך זה בדויים ונועדו להדגמה בלבד. שינויים נשמרים רק בדפדפן ונמחקים ברענון.',
  /** Demo data in the real database (development): changes are kept. */
  demoDataSavedExplanation: 'כל הנתונים במסך זה בדויים ונועדו לבדיקה בלבד. שינויים נשמרים במסד הנתונים.',
  loading: 'טוען…',
  retry: 'נסו שוב',
  errorTitle: 'משהו השתבש',
  errorBody: 'לא הצלחנו לטעון את הנתונים. בדקו את החיבור ונסו שוב.',
  notEntered: 'לא הוזן',
  cm: 'ס"מ',
  years: (n: number) => (n === 1 ? 'שנה' : n === 0 ? 'פחות משנה' : `${n} שנים`),
  offline: 'אין חיבור לאינטרנט. הנתונים אינם מתעדכנים, ולא ניתן לשמור שינויים עד שהחיבור יחזור.',
} as const;

export const roleLabels: Record<UserRole, string> = {
  physiotherapist: 'פיזיותרפיסט/ית',
  physio_manager: 'מנהל/ת פיזיותרפיה',
  management: 'מנהל/ת מוסד',
  senior_management: 'הנהלה בכירה',
};

/** What each role means, shown when choosing a role. */
export const roleDescriptions: Record<UserRole, string> = {
  physiotherapist: 'עבודה שוטפת: כיסאות, שיוכים, מטופלים והדפסה, פניות לפיזיותרפיה ודוחות. בלי ניהול משתמשים.',
  physio_manager: 'הכול, כולל הוצאת כיסא משימוש, בקשות לכיסאות, דוחות וניהול משתמשים.',
  management: 'פניות לפיזיותרפיה, הוספת כיסאות, דוחות, משתמשים והגדרות מוסד. רואה את הבקשות לכיסאות חדשים.',
  senior_management: 'צפייה בלבד: לוח בקרה ודוחות, בלי פרטי מטופלים ובלי פעולות.',
};
