import { expect, test, type Locator, type Page } from '@playwright/test';
import { ADMIN, loginViaApi, openPatient } from './fixtures.ts';

/** Phone view only (the "phone" browser project). */
test.beforeEach(({ isMobile }) => {
  test.skip(!isMobile, 'phone layout');
});

const box = async (l: Locator) => (await l.boundingBox())!;
const overlap = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

async function viewportWidth(page: Page) {
  return page.evaluate(() => window.innerWidth);
}

test('top bar: only the logo, icons that do not overlap, nothing cut', async ({ page }) => {
  await loginViaApi(page, ADMIN);
  await page.goto('/wheelchairs');
  const header = page.locator('header').first();
  const logo = header.getByRole('button', { name: /פתיחת התפריט/ });
  const badge = header.getByTitle(/הנתונים במסך זה בדויים/);
  const bell = header.getByRole('button', { name: /^התראות/ });
  // No user button on a phone (2026-12-02): the account items are at the end of the menu.
  await expect(header.getByRole('button', { name: /תפריט החשבון/ })).toHaveCount(0);
  for (const l of [logo, badge, bell]) await expect(l).toBeVisible();
  // The Wheelit logo (2026-12-15): the brand file, about 28–32px high, whole (not cut).
  const brand = logo.locator('img[data-app-logo]');
  await expect(brand).toHaveAttribute('alt', 'Wheelit');
  const brandBox = (await brand.boundingBox())!;
  expect(brandBox.height).toBeGreaterThanOrEqual(28);
  expect(brandBox.height).toBeLessThanOrEqual(33);
  // Its own proportions (the file's viewBox is 4877 × 1050) – not squeezed.
  expect(Math.abs(brandBox.width / brandBox.height - 4877 / 1050)).toBeLessThan(0.1);
  if (process.env.SCREENSHOTS_DIR) await header.screenshot({ path: `${process.env.SCREENSHOTS_DIR}/top-bar-phone.png` });
  const boxes = await Promise.all([logo, badge, bell].map(box));
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) expect(overlap(boxes[i]!, boxes[j]!), `${i} overlaps ${j}`).toBe(false);
  }
  const width = await viewportWidth(page);
  for (const b of boxes) expect(b.x >= 0 && b.x + b.width <= width).toBe(true);
});

test('bottom bar right to left: תפריט · מחלקות · סריקת ברקוד · כיסאות גלגלים; the menu opens from the right, navy to the bottom, readable, scrolls inside', async ({ page }) => {
  await loginViaApi(page, ADMIN);
  await page.goto('/wheelchairs');
  const bar = page.getByRole('navigation', { name: 'ניווט מהיר' });
  await expect(bar.getByRole('listitem')).toHaveText(['תפריט', 'מחלקות', 'סריקת ברקוד', 'כיסאות גלגלים']);
  const width = await viewportWidth(page);
  const first = await box(bar.getByRole('listitem').first());
  expect(first.x + first.width).toBeGreaterThan(width - 10);
  const more = await box(bar.getByRole('button', { name: 'תפריט' }));
  expect(more.x + more.width).toBeGreaterThan(width - 10);

  await bar.getByRole('button', { name: 'תפריט' }).click();
  const menu = page.getByRole('dialog', { name: 'תפריט' });
  const panel = await box(menu);
  expect(panel.x + panel.width).toBeGreaterThan(width - 2); // attached to the right edge
  expect(await menu.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(27, 51, 84)');
  // The account part at the bottom: readable (white text on navy), reachable by scrolling inside.
  const account = menu.getByRole('region', { name: 'החשבון שלי' });
  await expect(account.getByRole('button', { name: 'יציאה מכל המכשירים' })).toBeAttached();
  await account.getByRole('button', { name: 'יציאה', exact: true }).scrollIntoViewIfNeeded();
  await expect(account.getByRole('button', { name: 'יציאה', exact: true })).toBeInViewport();
  expect(await account.getByText(ADMIN.fullName).evaluate((el) => getComputedStyle(el).color)).toBe('rgb(255, 255, 255)');
  // Computer-only screens are not in the phone menu.
  for (const name of ['לוח בקרה', 'הגדרות מוסד', 'ניהול משתמשים', 'דוחות']) {
    await expect(menu.getByRole('link', { name, exact: true })).toHaveCount(0);
  }
  // The stocktake works on phones (5d, user request 2026-12-03).
  await expect(menu.getByRole('link', { name: 'ספירת מלאי', exact: true })).toHaveCount(1);
});

test('computer-only screens opened on a phone go to "מחלקות" with a short note', async ({ page }) => {
  await loginViaApi(page, ADMIN);
  for (const path of ['/admin/users', '/admin/institution']) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/locations$/);
    await expect(page.getByText('המסך הזה זמין רק במחשב')).toBeVisible();
  }
});

test('phone: "הדפסת ברקודים" for choosing (no checkboxes), no size filter; printing a barcode from the chair page\'s ⋮', async ({ page }) => {
  await loginViaApi(page, ADMIN);
  await page.goto('/wheelchairs?q=WC-1');
  await expect(page.getByRole('link', { name: /WC-1/ }).first()).toBeVisible();
  // 2026-12-09: no checkboxes – a long press or the short "בחירה" button (screen readers); only "זמין / משויך" (no sizes).
  await expect(page.getByRole('checkbox', { name: 'בחירת WC-1', exact: true })).toHaveCount(0);
  await expect(page.locator('[data-selection-mode]')).toHaveText('הדפסת ברקודים');
  await expect(page.getByRole('group', { name: 'מידה' })).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'סטטוס' })).toBeVisible();
  await page.getByRole('link', { name: /WC-1/ }).first().click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('WC-1');
  await page.getByRole('button', { name: /^פעולות נוספות עבור WC-/ }).click();
  await expect(page.locator('[data-action-menu]').getByRole('button', { name: 'הדפסת ברקוד' })).toBeVisible();
  await page.keyboard.press('Escape');
  await openPatient(page, 'הדגמה מטופל/ת 01');
  // "One door": the actions are a list on the patient page (no ⋮).
  await expect(page.locator('[data-patient-actions]').getByRole('button', { name: 'עריכת פרטים' })).toBeVisible();
});

test('bell on a phone: full width, the request readable, a big "איפוס סיסמה" that resets right there', async ({ page }) => {
  // A request to show (by a test user that no other test resets).
  await page.goto('/forgot-password');
  await page.getByLabel('שם מלא').fill('יציאה כללית טלפון');
  await page.getByRole('button', { name: 'שליחת בקשה' }).click();
  await expect(page.getByText('הבקשה נשלחה למנהל/ת')).toBeVisible();

  await loginViaApi(page, ADMIN);
  await page.goto('/wheelchairs');
  await page.getByRole('button', { name: /^התראות/ }).click();
  const bell = page.getByRole('region', { name: 'התראות' });
  const width = await viewportWidth(page);
  const b = await box(bell);
  expect(b.x).toBeGreaterThanOrEqual(0);
  expect(b.x + b.width).toBeLessThanOrEqual(width);
  expect(b.width).toBeGreaterThan(width - 40);
  const item = bell.getByRole('listitem').filter({ hasText: 'יציאה כללית טלפון ביקש/ה איפוס סיסמה' }).first();
  await expect(item).toBeInViewport();
  await expect(item).toContainText(/\d{2}\/\d{2}\/\d{4}/);
  const button = item.getByRole('button', { name: 'איפוס סיסמה' });
  expect((await box(button)).height).toBeGreaterThanOrEqual(44);
  await button.click();
  // The confirmation opens here (user management is not on the phone); cancelled to keep the test user.
  const confirm = page.getByRole('alertdialog', { name: 'איפוס הסיסמה של יציאה כללית טלפון' });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'ביטול' }).click();
  await expect(page).toHaveURL(/\/wheelchairs$/);
});

test('printing labels on a phone: the print screen starts with "כרטיסי שם" / "ברקודים לכיסאות" (4R-f)', async ({ page }) => {
  await loginViaApi(page, ADMIN);
  await page.goto('/labels');
  await expect(page.getByRole('heading', { level: 1, name: 'הדפסה' })).toBeVisible();
  await page.getByRole('button', { name: /ברקודים לכיסאות/ }).click();
  await page.getByLabel('חיפוש כיסא').fill('WC-3');
  await page.getByRole('checkbox', { name: 'בחירת WC-3', exact: true }).check();
  await page.locator('[data-print-bar]').getByRole('button', { name: 'הדפסת ברקוד' }).click();
  await expect(page).toHaveURL(/\/labels\?chairs=/);
  await expect(page.getByRole('list', { name: 'הכיסאות שיודפסו' })).toContainText('WC-3');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
