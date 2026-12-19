import type { LucideIcon } from 'lucide-react';
import type { Permission, UserRole } from '@galgalook/shared';
import { SCREENS, type ScreenKey } from './screens.ts';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Shown only to users with this permission (server enforces it too). */
  permission?: Permission;
  /** Only on computers (dashboard, printing, settings, user management); a phone opening it is sent to "מחלקות". */
  desktopOnly?: boolean;
  /** Only on phones ("סריקת ברקוד" – not on a computer at all, 2026-12-02). */
  phoneOnly?: boolean;
}

/** A menu item of a screen: its name and icon always come from `SCREENS` (one place). */
const screen = (key: ScreenKey, extra: Omit<NavItem, 'to' | 'label' | 'icon'> = {}): NavItem => ({
  to: SCREENS[key].path,
  label: SCREENS[key].label,
  icon: SCREENS[key].icon,
  ...extra,
});

export interface NavGroup {
  /** A small title above the group ("ראשי" / "כלים" / "ניהול"). */
  label: string;
  items: NavItem[];
}

/**
 * The menu (user decision 2026-12-02, after the 4R-c review), with small group titles:
 * "ראשי" (computer: מחלקות, כיסאות גלגלים, לוח בקרה; phone: מחלקות, כיסאות גלגלים, סריקת
 * ברקוד – 2026-12-10), "כלים", "ניהול". Items the user may not open, or that are not for this device,
 * are not shown; an empty group is not shown at all. Screens of later phases appear only
 * when built. The account items (name, role, החלפת
 * סיסמה, יציאה) follow at the end of the menu (UserPanel).
 */
export const navGroups: NavGroup[] = [
  {
    label: 'ראשי',
    items: [
      // User, 2026-12-10 – computer: מחלקות · כיסאות גלגלים · לוח בקרה; phone: מחלקות · כיסאות גלגלים · סריקת ברקוד.
      screen('locations'),
      screen('wheelchairs'),
      screen('dashboard', { desktopOnly: true }),
      screen('scan', { phoneOnly: true }),
    ],
  },
  {
    label: 'כלים',
    items: [
      screen('labels', { permission: 'labels.print' }),
      screen('requests', { permission: 'requests.manage' }),
      // 2026-12-14: all three roles, computer and phone.
      screen('physioRequests'),
      screen('accessories', { permission: 'accessories.view' }),
    ],
  },
  {
    label: 'ניהול',
    items: [
      screen('maintenance', { permission: 'maintenance.view' }),
      // Phones and computers; physiotherapists count, the physio manager and management open / close.
      screen('stocktake', { permission: 'stocktake.count' }),
      // Phase 6a: all three roles, computers only; in "ניהול" after "ספירת מלאי" (user, 2026-12-09).
      screen('reports', { permission: 'reports.view', desktopOnly: true }),
      screen('institution', { permission: 'settings.edit', desktopOnly: true }),
      screen('users', { permission: 'users.manage', desktopOnly: true }),
    ],
  },
];

export const allNavItems: NavItem[] = navGroups.flatMap((g) => g.items);

/** An item of `navGroups` for another role; only where / who may change – never the name or the icon. */
const item = (to: string, changes: Omit<Partial<NavItem>, 'to' | 'label' | 'icon'> = {}): NavItem => ({ ...allNavItems.find((i) => i.to === to)!, ...changes });

/**
 * "מנהל/ת מוסד" (`management`, user 2026-12-17 – the approved mockup): ראשי = לוח בקרה · פניות לפיזיותרפיה;
 * כלים = הוספת כיסאות · כיסאות גלגלים · מחלקות; ניהול = דוחות · ניהול משתמשים · הגדרות מוסד.
 * "הנהלה בכירה" (`senior_management`): לוח בקרה · דוחות only. Everyone else: `navGroups`.
 */
export function navGroupsFor(role: UserRole | null): NavGroup[] {
  if (role === 'management') {
    return [
      { label: 'ראשי', items: [item('/dashboard', { desktopOnly: false }), item('/physio-requests')] },
      {
        label: 'כלים',
        items: [screen('addChairs', { permission: 'chairs.add' }), item('/wheelchairs'), item('/locations')],
      },
      { label: 'ניהול', items: [item('/reports'), item('/admin/users'), item('/admin/institution')] },
    ];
  }
  if (role === 'senior_management') return [{ label: 'ראשי', items: [item('/dashboard', { desktopOnly: false }), item('/reports')] }];
  return navGroups;
}

/** The phone bottom bar after "תפריט" (which is the first, right-most button – 2026-12-02). */
export const mobilePrimaryPaths = ['/locations', '/scan', '/wheelchairs'];

/**
 * The bottom bar of this role: "מנהל/ת מוסד" – לוח בקרה · פניות לפיזיותרפיה · כיסאות גלגלים (2026-12-15);
 * "הנהלה בכירה" works on a computer – on a phone only the dashboard (2026-12-17).
 */
export function mobilePrimaryPathsFor(role: UserRole | null): string[] {
  if (role === 'management') return ['/dashboard', '/physio-requests', '/wheelchairs'];
  if (role === 'senior_management') return ['/dashboard'];
  return mobilePrimaryPaths;
}

/** The first screen: both management roles – the dashboard (every device); everyone else – "מחלקות". */
export function homePathFor(role: UserRole | null): string {
  return role === 'management' || role === 'senior_management' ? '/dashboard' : PHONE_HOME;
}

/** The first screen (computers and phones since 2026-12-10), and where a phone goes from a computer-only screen. */
export const PHONE_HOME = '/locations';
