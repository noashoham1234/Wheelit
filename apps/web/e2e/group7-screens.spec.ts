import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { ADMIN, loginViaApi, SENIOR } from './fixtures.ts';

/**
 * Group 7 of the screen simplification (2026-12-23): the login hint in one line, the empty notifications box (smaller,
 * a grey bell, "אין התראות חדשות") and the number on the bell, "הגדרות מוסד" (cards side by side, the name-card settings
 * next to the preview, the two colors in one row, short hints, a save bar fixed at the bottom) and "ניהול משתמשים" (one
 * toolbar with a dark "הוספת משתמש", compact rows, only "סיסמה זמנית" / "לא פעיל/ה" tags) – computer, Android, iPhone.
 * ("הגדרות מוסד" and "ניהול משתמשים" are computer-only screens.)
 */

async function axe(page: Page, where: string) {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(
    result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
    where,
  ).toEqual([]);
}

async function oneLine(el: Locator) {
  const line = Number.parseFloat(await el.evaluate((e) => getComputedStyle(e).lineHeight)) || 24;
  expect((await el.boundingBox())!.height, await el.innerText()).toBeLessThan(Math.max(50, line * 1.6) + 1);
  expect(await el.evaluate((e) => e.scrollWidth <= e.clientWidth + 1), await el.innerText()).toBe(true);
}

const sameRow = (a: { y: number; height: number }, b: { y: number; height: number }) => Math.abs(a.y + a.height / 2 - (b.y + b.height / 2)) < 4;

test('login: the hint under "זכור אותי במכשיר הזה" is one short line', async ({ page }) => {
  await page.goto('/login');
  const hint = page.locator('#remember-hint');
  await expect(hint).toHaveText('מחובר/ת 14 יום. לא לסמן במחשב משותף.');
  const line = Number.parseFloat(await hint.evaluate((el) => getComputedStyle(el).lineHeight));
  expect((await hint.boundingBox())!.height).toBeLessThan(line * 1.5);
  await expect(page.getByRole('checkbox', { name: 'זכור אותי במכשיר הזה' })).toHaveAttribute('aria-describedby', 'remember-hint');
});

test('the bell: nothing new = a small box with a grey bell; the number on the bell has a name', async ({ page }, testInfo) => {
  // "הנהלה בכירה" gets no notices.
  await loginViaApi(page, SENIOR);
  await page.goto('/dashboard');
  const bell = page.getByRole('button', { name: /^התראות/ });
  await expect(bell).toHaveAccessibleName('התראות');
  await bell.click();
  const panel = page.getByRole('region', { name: 'התראות' });
  await expect(panel).toHaveAttribute('data-bell-panel', 'empty');
  await expect(panel.locator('[data-bell-empty]')).toHaveText('אין התראות חדשות');
  await expect(panel.locator('[data-bell-empty] svg')).toHaveCount(1);
  const box = (await panel.boundingBox())!;
  const width = await page.evaluate(() => window.innerWidth);
  // Smaller than the list box (24rem) and, on a phone, not the full width.
  expect(box.width).toBeLessThan(16 * 18 + 1);
  expect(box.width).toBeLessThan(width - 40);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  expect(box.height).toBeLessThan(160);
  await axe(page, `התראות ריקות (${testInfo.project.name})`);

  // Someone with unread notices: the number is on the bell and in its name.
  await page.keyboard.press('Escape');
  await loginViaApi(page, ADMIN);
  await page.goto('/locations');
  const adminBell = page.getByRole('button', { name: /^התראות/ });
  const name = await adminBell.getAttribute('aria-label');
  if (name !== 'התראות') expect(name).toMatch(/^התראות, \d+ חדשות$/);
});

test('"הגדרות מוסד": cards side by side, the name card next to its preview, the colors in one row, a fixed save bar', async ({ page, isMobile }) => {
  test.skip(isMobile, 'a computer-only screen');
  await loginViaApi(page, ADMIN);
  await page.goto('/admin/institution');
  await expect(page.getByRole('heading', { level: 1, name: 'הגדרות מוסד' })).toBeVisible();

  // "המוסד" and "הצהרת נגישות" side by side, starting at the same height.
  const inst = (await page.getByRole('region', { name: 'המוסד' }).boundingBox())!;
  const access = (await page.locator('[data-accessibility-settings]').boundingBox())!;
  expect(Math.abs(inst.y - access.y)).toBeLessThan(2);
  expect(access.x + access.width).toBeLessThanOrEqual(inst.x + 1);

  // "כרטיס שם": the settings on the right, the preview on the left, at the same height.
  const fields = (await page.locator('[data-name-card-fields]').boundingBox())!;
  const preview = (await page.locator('[data-name-card-preview]').boundingBox())!;
  expect(Math.abs(fields.y - preview.y)).toBeLessThan(2);
  expect(preview.x + preview.width).toBeLessThanOrEqual(fields.x + 1);
  const [strip, dept] = await Promise.all([page.getByLabel('צבע הפס העליון').boundingBox(), page.getByLabel('צבע שם המחלקה').boundingBox()]);
  expect(sameRow(strip!, dept!)).toBe(true);

  // Short hints: the logo in one line; "(רשות)" by the maintenance link's title, no line under it.
  const logoHint = page.getByText('PNG או JPG, עד 1MB, עדיף רקע שקוף.', { exact: true });
  await expect(logoHint).toBeVisible();
  await oneLine(logoHint);
  await expect(page.locator('label').filter({ hasText: 'קישור לטופס התחזוקה' })).toHaveText('קישור לטופס התחזוקה (רשות)');
  await expect(page.getByText('כתובת מלאה שמתחילה ב-https://')).toHaveCount(0);

  // The save bar stays at the bottom of the window; "שמירה" on the left; the message only after a change.
  await page.evaluate(() => window.scrollTo(0, 0));
  const bar = page.locator('[data-save-bar]');
  const viewport = page.viewportSize()!;
  const b = (await bar.boundingBox())!;
  expect(Math.abs(b.y + b.height - viewport.height)).toBeLessThan(2);
  const save = bar.getByRole('button', { name: 'שמירה' });
  const s = (await save.boundingBox())!;
  expect(s.x).toBeLessThan(b.x + b.width / 3);
  await expect(bar.locator('[data-unsaved]')).toHaveText('');
  const name = page.getByLabel('שם המוסד');
  const before = await name.inputValue();
  await name.fill(`${before} שינוי`);
  await expect(bar.locator('[data-unsaved]')).toHaveText('יש שינויים שלא נשמרו');
  await axe(page, 'הגדרות מוסד');
  await name.fill(before);
  await expect(bar.locator('[data-unsaved]')).toHaveText('');
});

test('"ניהול משתמשים": one toolbar with the dark "הוספת משתמש", compact rows, only the two tags', async ({ page, isMobile }) => {
  test.skip(isMobile, 'a computer-only screen');
  // A user locked after 5 wrong passwords (2026-12-24: "נעול/ה זמנית" is shown again).
  const headers = { 'x-galgalook-client': 'web' };
  const login = await page.request.post('/api/v1/auth/login', { headers, data: { fullName: ADMIN.fullName, password: ADMIN.password } });
  const auth = { ...headers, Authorization: `Bearer ${(await login.json()).accessToken}` };
  const lockedName = `נעולה ${Date.now() % 100000}`;
  const created = await page.request.post('/api/v1/users', { headers: auth, data: { fullName: lockedName, role: 'physiotherapist' } });
  expect(created.status(), await created.text()).toBeLessThan(400);
  for (let i = 0; i < 5; i++) {
    await page.request.post('/api/v1/auth/login', { headers, data: { fullName: lockedName, password: 'wrong-password-1' } });
  }
  await loginViaApi(page, ADMIN);
  await page.goto('/admin/users');
  await expect(page.locator('[data-header-main]')).toHaveCount(0);
  const lockedTags = page.locator(`[data-user-row="${lockedName}"] [data-user-tags]`);
  await expect(lockedTags).toContainText('נעול/ה זמנית');
  await expect(lockedTags).toContainText('סיסמה זמנית');
  const tools = page.locator('[data-users-tools]');
  const search = tools.getByRole('searchbox', { name: 'חיפוש לפי שם' });
  const role = tools.getByRole('combobox', { name: 'תפקיד' });
  const status = tools.getByRole('combobox', { name: 'סטטוס' });
  const add = tools.getByRole('button', { name: 'הוספת משתמש' });
  await expect(tools.locator('label.sr-only')).toHaveCount(3);
  const boxes = await Promise.all([search, role, status, add].map((l) => l.boundingBox()));
  for (const box of boxes) expect(sameRow(box!, boxes[0]!)).toBe(true);
  // The button at the end of the row (left), dark, with its icon, on one line.
  expect(boxes[3]!.x).toBeLessThan(boxes[2]!.x);
  await expect(add.locator('svg')).toHaveCount(1);
  expect(await add.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe('rgb(255, 255, 255)');
  await oneLine(add);

  // Compact rows: "[name] (את/ה) · [role]" and, small and grey, the last login.
  const me = page.locator(`[data-user-row="${ADMIN.fullName}"]`);
  await expect(me.locator('[data-user-line]')).toHaveText(`${ADMIN.fullName} (את/ה) · מנהל/ת פיזיותרפיה`);
  await expect(me.locator('[data-user-facts]')).toHaveText(/^כניסה אחרונה: /);
  expect((await me.boundingBox())!.height).toBeLessThan(80);
  // "פעיל/ה" never; "לא פעיל/ה" for a deactivated user.
  await expect(page.locator('[data-user-tags]').filter({ hasText: /^פעיל\/ה$/ })).toHaveCount(0);
  await status.selectOption('all');
  const tags = await page.locator('[data-user-tags]').allInnerTexts();
  for (const t of tags) expect(t.replace(/סיסמה זמנית|נעול\/ה זמנית|לא פעיל\/ה|\s/g, '')).toBe('');
  await axe(page, 'ניהול משתמשים');
  await add.click();
  await expect(page.getByRole('dialog', { name: 'הוספת משתמש' })).toBeVisible();
});
