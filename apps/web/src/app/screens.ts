import {
  Accessibility,
  ClipboardCheck,
  ClipboardPlus,
  FileChartColumn,
  LayoutDashboard,
  MapPin,
  MessageSquareText,
  Package,
  PackagePlus,
  Printer,
  ScanLine,
  Settings,
  UserCog,
  Wrench,
  type LucideIcon,
} from 'lucide-react';

export interface Screen {
  path: string;
  /** The ONE name of the screen: menu (every role), phone bottom bar and the page title. */
  label: string;
  icon: LucideIcon;
}

/**
 * Every screen that has a menu item – its name and icon live HERE only (user, 2026-12-19: the same screen
 * has the same name and icon for every role). The menu, the phone bottom bar and the page titles read it.
 */
export const SCREENS = {
  locations: { path: '/locations', label: 'מחלקות', icon: MapPin },
  wheelchairs: { path: '/wheelchairs', label: 'כיסאות גלגלים', icon: Accessibility },
  addChairs: { path: '/wheelchairs/add', label: 'הוספת כיסאות', icon: PackagePlus },
  dashboard: { path: '/dashboard', label: 'לוח בקרה', icon: LayoutDashboard },
  scan: { path: '/scan', label: 'סריקת ברקוד', icon: ScanLine },
  labels: { path: '/labels', label: 'הדפסת מדבקות', icon: Printer },
  requests: { path: '/requests', label: 'בקשות לכיסאות', icon: ClipboardPlus },
  physioRequests: { path: '/physio-requests', label: 'פניות לפיזיותרפיה', icon: MessageSquareText },
  accessories: { path: '/admin/accessories', label: 'ציוד נלווה', icon: Package },
  maintenance: { path: '/maintenance', label: 'תחזוקה', icon: Wrench },
  stocktake: { path: '/stocktake', label: 'ספירת מלאי', icon: ClipboardCheck },
  reports: { path: '/reports', label: 'דוחות', icon: FileChartColumn },
  institution: { path: '/admin/institution', label: 'הגדרות מוסד', icon: Settings },
  users: { path: '/admin/users', label: 'ניהול משתמשים', icon: UserCog },
} as const satisfies Record<string, Screen>;

export type ScreenKey = keyof typeof SCREENS;
