import { Menu } from 'lucide-react';
import { useCallback, useLayoutEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigation } from 'react-router';
import { DemoBadge } from '../components/DemoBadge.tsx';
import { Modal } from '../components/Modal.tsx';
import { OfflineBanner } from '../components/OfflineBanner.tsx';
import { BrandLogo } from '../components/BrandLogo.tsx';
import { can } from '@galgalook/shared';
import { SeniorManagementGate } from '../auth/permissions.tsx';
import { useAuth } from '../auth/useAuth.ts';
import { useIsPhone } from '../lib/device.ts';
import { BackButton, BackProvider } from './BackButton.tsx';
import { NotificationBell } from './NotificationBell.tsx';
import { allNavItems, mobilePrimaryPathsFor, navGroupsFor, type NavItem } from './navigation.ts';
import { HeaderUserMenu, UserPanel } from './UserPanel.tsx';

function SideNavLink({ item, onNavigate }: { item: NavItem; onNavigate?: () => void }) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      end={item.to === '/'}
      onClick={onNavigate}
      className={({ isActive }) =>
        `flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-base transition-colors ${
          isActive ? 'bg-teal-700 font-semibold text-white' : 'text-navy-100 hover:bg-white/10 hover:text-white'
        }`
      }
    >
      <Icon aria-hidden="true" className="size-5 shrink-0" />
      <span>{item.label}</span>
    </NavLink>
  );
}

/** Menu groups without the items this user may not open (e.g. reports for physiotherapists). */
function useVisibleNavGroups() {
  const auth = useAuth();
  const role = auth.status === 'authenticated' ? auth.user.role : null;
  const phone = useIsPhone();
  const fits = (item: NavItem) => (phone ? !item.desktopOnly : !item.phoneOnly);
  return navGroupsFor(role)
    .map((group) => ({ ...group, items: group.items.filter((item) => fits(item) && (!item.permission || can(role, item.permission))) }))
    .filter((group) => group.items.length > 0);
}

/**
 * The side menu. The account items (name, role, החלפת סיסמה, יציאה…) are at its end only in the phone menu
 * (`account`); a computer has them in the top bar's user menu (2026-12-22). "הצהרת נגישות" is a small visible link at
 * the end on every device (the standard: easy to find from every screen) – on a computer also in the user menu.
 */
function SideNavContent({ onNavigate, account = false }: { onNavigate?: () => void; account?: boolean }) {
  const groups = useVisibleNavGroups();
  return (
    <>
      {/* The navy strip: the logo made for it, without the dark square (user, 2026-12-15). */}
      <div className="px-4 py-5">
        {/* 1.5rem = 27px (user, 2026-12-15: about 26–28px). */}
        {/* No tagline under the logo (2026-12-22) – it stays on the login screen only. */}
        <BrandLogo variant="bar" className="h-6" />
      </div>
      <nav aria-label="ניווט ראשי" className="flex-1 px-3 pb-6">
        {/* Small group titles; a group with nothing to show is left out (useVisibleNavGroups). */}
        {groups.map((group, index) => (
          <div key={group.label} className={index > 0 ? 'mt-5' : ''}>
            <p aria-hidden="true" className="mb-1.5 px-3 text-xs font-semibold tracking-wide text-navy-300">
              {group.label}
            </p>
            <ul aria-label={group.label} className="space-y-1">
              {group.items.map((item) => (
                <li key={item.to}>
                  <SideNavLink item={item} onNavigate={onNavigate} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      {account ? <UserPanel onNavigate={onNavigate} /> : null}
      {/* 6c: the accessibility statement, from every screen. */}
      <p className="px-6 pb-5">
        <Link to="/accessibility" onClick={onNavigate} className="text-sm text-navy-100 underline underline-offset-2 hover:text-white">
          הצהרת נגישות
        </Link>
      </p>
    </>
  );
}

function BottomNav({ onOpenMenu }: { onOpenMenu: () => void }) {
  const auth = useAuth();
  const role = auth.status === 'authenticated' ? auth.user.role : null;
  const groups = navGroupsFor(role);
  const items = mobilePrimaryPathsFor(role).map((p) => groups.flatMap((g) => g.items).find((i) => i.to === p) ?? allNavItems.find((i) => i.to === p)!);
  return (
    <nav
      aria-label="ניווט מהיר"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-navy-100 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      {/* Right to left (2026-12-02): תפריט · מחלקות · סריקת ברקוד · כיסאות גלגלים. */}
      <ul className="grid grid-cols-4">
        <li>
          <button
            type="button"
            onClick={onOpenMenu}
            aria-haspopup="dialog"
            className="flex min-h-16 w-full flex-col items-center justify-center gap-1 px-1 text-xs text-navy-600"
          >
            <Menu aria-hidden="true" className="size-6" />
            <span>תפריט</span>
          </button>
        </li>
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <li key={item.to}>
              <NavLink
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `flex min-h-16 flex-col items-center justify-center gap-1 px-1 text-xs ${
                    isActive ? 'font-semibold text-teal-700' : 'text-navy-600'
                  }`
                }
              >
                <Icon aria-hidden="true" className="size-6" />
                <span className="text-center leading-tight">{item.label}</span>
              </NavLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function AppShell() {
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const location = useLocation();
  // Every move to another page starts at its top (2026-12-07). Filters that change only the query string keep the place.
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);
  const navigation = useNavigation();
  const phone = useIsPhone();

  return (
    <div className="min-h-dvh lg:flex">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:start-2 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:shadow"
      >
        דילוג לתוכן הראשי
      </a>

      {/* Desktop sidebar (on the right in RTL) */}
      <aside className="hidden w-72 shrink-0 flex-col bg-navy-900 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:overflow-y-auto">
        <SideNavContent />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <OfflineBanner />
        {navigation.state === 'loading' ? (
          <div role="progressbar" aria-label="טוען עמוד" className="fixed inset-x-0 top-0 z-50 h-1 animate-pulse bg-teal-500" />
        ) : null}
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-navy-100 bg-white px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] lg:px-8">
          {/* Phones/tablets: the logo + name opens the full side menu (same as "תפריט"). */}
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-haspopup="dialog"
            className="-ms-2 flex min-h-11 items-center gap-2 rounded-lg px-2 hover:bg-navy-50 lg:hidden"
          >
            {/* The white top bar: the logo on a light background (2026-12-15); its alt "Wheelit" names the button. */}
            <BrandLogo className="h-7" />
            <span className="sr-only"> – פתיחת התפריט</span>
          </button>
          <div className="ms-auto flex min-w-0 items-center gap-1 sm:gap-3">
            <DemoBadge />
            <NotificationBell />
            {/* Computers only (2026-12-02): on a phone the account items are at the end of the menu. */}
            {phone ? null : <HeaderUserMenu />}
          </div>
        </header>

        <main id="main" tabIndex={-1} className="min-w-0 flex-1 px-4 py-6 pb-[calc(10rem+env(safe-area-inset-bottom))] outline-none sm:px-6 lg:px-8 lg:pb-10">
          {/* key resets scroll-sensitive state between pages */}
          <BackProvider>
            <div key={location.pathname} className="mx-auto w-full max-w-7xl">
              {/* "חזרה" above every page's title, the same place everywhere (2026-12-10). */}
              <BackButton />
              <SeniorManagementGate>
                <Outlet />
              </SeniorManagementGate>
            </div>
          </BackProvider>
        </main>
      </div>

      <BottomNav onOpenMenu={() => setMenuOpen(true)} />

      <Modal open={menuOpen} onClose={closeMenu} title="תפריט" placement="side">
        <div className="flex min-h-full flex-col bg-navy-900">
          <SideNavContent onNavigate={closeMenu} account />
          <div className="px-3 pb-6">
            <button
              type="button"
              onClick={closeMenu}
              className="min-h-11 w-full rounded-lg border border-white/20 text-white hover:bg-white/10"
            >
              סגירת התפריט
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
