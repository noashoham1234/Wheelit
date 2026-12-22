import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAuthStateForTests } from '../auth/session.ts';
import { ToastProvider } from '../components/ToastProvider.tsx';
import { AppShell } from './AppShell.tsx';

function renderShell(path = '/') {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: <AppShell />,
        children: [
          { index: true, element: <h1>דף הבית</h1> },
          { path: 'wheelchairs', element: <h1>כיסאות</h1> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

const manager = { id: 'u1', fullName: 'דנה הדגמה', role: 'physio_manager', mustChangePassword: false, departmentIds: [] } as const;

// The server settings (GET /auth/settings): demo mode on.
beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ sessionHours: 12, rememberMeDays: 14, demoMode: true }), { status: 200 })),
  );
});

describe('AppShell', () => {
  afterEach(() => setAuthStateForTests({ status: 'loading' }));

  it('shows the logged-in user with role, and account actions (in the phone menu)', async () => {
    const user = userEvent.setup();
    setAuthStateForTests({ status: 'authenticated', user: manager });
    renderShell();
    expect(screen.getAllByText('דנה הדגמה').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/מנהל\/ת פיזיותרפיה/).length).toBeGreaterThan(0);
    await user.click(within(screen.getByRole('navigation', { name: 'ניווט מהיר' })).getByRole('button', { name: 'תפריט' }));
    const account = within(screen.getByRole('dialog', { name: 'תפריט' })).getByRole('region', { name: 'החשבון שלי' });
    expect(within(account).getByRole('link', { name: 'החלפת סיסמה' })).toHaveAttribute('href', '/change-password');
    expect(within(account).getByRole('button', { name: 'יציאה' })).toBeInTheDocument();
  });

  it('shows the Wheelit logo and, in demo mode, the demo-data badge', async () => {
    renderShell();
    expect(screen.getAllByAltText('Wheelit').length).toBeGreaterThan(0);
    expect(await screen.findByText('נתוני הדגמה')).toBeInTheDocument();
  });

  it('top-bar user menu: opens with change password and logout, closes with Escape', async () => {
    const user = userEvent.setup();
    setAuthStateForTests({ status: 'authenticated', user: manager });
    renderShell();
    const button = screen.getByRole('button', { name: /דנה הדגמה.*תפריט החשבון/ });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    const menu = document.getElementById(button.getAttribute('aria-controls')!)!;
    expect(within(menu).getByRole('link', { name: 'החלפת סיסמה' })).toHaveFocus();
    expect(within(menu).getByRole('button', { name: 'יציאה' })).toBeInTheDocument();
    // 2026-12-22: the only place for the account items on a computer, with the accessibility statement last.
    expect(within(menu).getAllByRole('link').concat(within(menu).getAllByRole('button')).map((e) => e.textContent)).toEqual([
      'החלפת סיסמה',
      'הצהרת נגישות',
      'יציאה מכל המכשירים',
      'יציאה',
    ]);
    expect(within(menu).getByRole('link', { name: 'הצהרת נגישות' })).toHaveAttribute('href', '/accessibility');
    await user.keyboard('{Escape}');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveFocus();
  });

  it('menu groups (computer, 2026-12-02): ראשי / כלים / ניהול; items by role; empty groups and future phases not shown; ספירת מלאי for everyone who counts (2026-12-07)', () => {
    const names = (nav: HTMLElement) => within(nav).getAllByRole('link').map((a) => a.textContent);
    const groups = (nav: HTMLElement) => within(nav).getAllByRole('list').map((l) => l.getAttribute('aria-label'));
    setAuthStateForTests({ status: 'authenticated', user: { ...manager, role: 'physiotherapist' } });
    const { unmount } = renderShell();
    let nav = screen.getByRole('navigation', { name: 'ניווט ראשי' });
    // A physiotherapist: no requests screen, no settings, no user management. No "סריקת ברקוד" on a computer.
    expect(names(nav)).toEqual(['מחלקות', 'כיסאות גלגלים', 'לוח בקרה', 'הדפסת מדבקות', 'פניות לפיזיותרפיה', 'ציוד נלווה', 'תחזוקה', 'ספירת מלאי', 'דוחות']);
    expect(groups(nav)).toEqual(['ראשי', 'כלים', 'ניהול']);
    unmount();

    setAuthStateForTests({ status: 'authenticated', user: { ...manager, role: 'physio_manager' } });
    let view = renderShell();
    nav = screen.getByRole('navigation', { name: 'ניווט ראשי' });
    expect(names(nav)).toEqual([
      'מחלקות',
      'כיסאות גלגלים',
      'לוח בקרה',
      'הדפסת מדבקות',
      'בקשות לכיסאות',
      'פניות לפיזיותרפיה',
      'ציוד נלווה',
      'תחזוקה',
      'ספירת מלאי',
      'דוחות',
      'הגדרות מוסד',
      'ניהול משתמשים',
    ]);
    view.unmount();

    // "מנהל/ת מוסד" (2026-12-17, the approved mockup): no "בקשות לכיסאות", "ציוד נלווה", "תחזוקה", "ספירת מלאי".
    setAuthStateForTests({ status: 'authenticated', user: { ...manager, role: 'management' } });
    view = renderShell();
    nav = screen.getByRole('navigation', { name: 'ניווט ראשי' });
    expect(names(nav)).toEqual(['לוח בקרה', 'פניות לפיזיותרפיה', 'הוספת כיסאות', 'כיסאות גלגלים', 'מחלקות', 'דוחות', 'ניהול משתמשים', 'הגדרות מוסד']);
    expect(groups(nav)).toEqual(['ראשי', 'כלים', 'ניהול']);
    // The phone bottom bar (2026-12-15): three of them after "תפריט"; "מחלקות" is in the menu.
    const bar = screen.getByRole('navigation', { name: 'ניווט מהיר' });
    expect(within(bar).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['תפריט', 'לוח בקרה', 'פניות לפיזיותרפיה', 'כיסאות גלגלים']);
    view.unmount();

    // "הנהלה בכירה" (2026-12-17): לוח בקרה · דוחות only.
    setAuthStateForTests({ status: 'authenticated', user: { ...manager, role: 'senior_management' } });
    view = renderShell();
    nav = screen.getByRole('navigation', { name: 'ניווט ראשי' });
    expect(names(nav)).toEqual(['לוח בקרה', 'דוחות']);
    expect(groups(nav)).toEqual(['ראשי']);
    view.unmount();
  });

  it('the computer side bar (2026-12-22): no tagline under the logo, no account area; the accessibility statement stays a visible link at its end', () => {
    setAuthStateForTests({ status: 'authenticated', user: manager });
    renderShell();
    expect(screen.queryByText('ניהול כיסאות גלגלים')).toBeNull();
    expect(screen.queryByRole('region', { name: 'החשבון שלי' })).toBeNull();
    const aside = screen.getByRole('navigation', { name: 'ניווט ראשי' }).closest('aside')!;
    const links = within(aside).getAllByRole('link');
    expect(links.at(-1)).toHaveTextContent('הצהרת נגישות');
    expect(links.at(-1)).toHaveAttribute('href', '/accessibility');
  });

  it('the end of the phone menu: name, role, החלפת סיסמה, יציאה מכל המכשירים, יציאה, then הצהרת נגישות', async () => {
    const user = userEvent.setup();
    setAuthStateForTests({ status: 'authenticated', user: manager });
    renderShell();
    await user.click(within(screen.getByRole('navigation', { name: 'ניווט מהיר' })).getByRole('button', { name: 'תפריט' }));
    const menu = screen.getByRole('dialog', { name: 'תפריט' });
    expect(within(menu).queryByText('ניהול כיסאות גלגלים')).toBeNull();
    expect(within(menu).getByRole('link', { name: 'הצהרת נגישות' })).toBeInTheDocument();
    const account = within(menu).getByRole('region', { name: 'החשבון שלי' });
    expect(within(account).getAllByRole('link').concat(within(account).getAllByRole('button')).map((e) => e.textContent)).toEqual([
      'החלפת סיסמה',
      'יציאה מכל המכשירים',
      'יציאה',
    ]);
  });

  it('renders the main navigation with Hebrew labels and marks the current page', () => {
    renderShell('/wheelchairs');
    const nav = screen.getByRole('navigation', { name: 'ניווט ראשי' });
    const link = within(nav).getByRole('link', { name: /כיסאות גלגלים/ });
    expect(link).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: /לוח בקרה/ })).not.toHaveAttribute('aria-current');
  });

  it('phone bottom bar: תפריט · מחלקות · סריקת ברקוד · כיסאות גלגלים; the menu opens and closes with the keyboard', async () => {
    const user = userEvent.setup();
    renderShell();
    const bar = screen.getByRole('navigation', { name: 'ניווט מהיר' });
    expect(within(bar).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['תפריט', 'מחלקות', 'סריקת ברקוד', 'כיסאות גלגלים']);
    await user.click(within(bar).getByRole('button', { name: 'תפריט' }));
    expect(screen.getByRole('dialog', { name: 'תפריט' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'תפריט' })).not.toBeInTheDocument();
  });

  it('on phones, the logo and app name in the top bar open the full menu', async () => {
    const user = userEvent.setup();
    renderShell();
    await user.click(screen.getByRole('button', { name: /Wheelit – פתיחת התפריט/ }));
    const dialog = screen.getByRole('dialog', { name: 'תפריט' });
    expect(within(dialog).getByRole('navigation', { name: 'ניווט ראשי' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'תפריט' })).not.toBeInTheDocument();
  });

  it('provides a skip link to the main content', () => {
    renderShell();
    expect(screen.getByRole('link', { name: 'דילוג לתוכן הראשי' })).toHaveAttribute('href', '#main');
  });
});
