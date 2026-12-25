import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { BOARD, loginViaApi, rgbOf } from './fixtures.ts';

/**
 * Group 8 of the screen simplification (2026-12-25): "פניות לפיזיותרפיה" – tabs with their number, a low "אין פניות פתוחות"
 * card, "סטטיסטיקה" as the app's Fold with the quarter in short; "פנייה חדשה" – step 1 (search without a title, the
 * departments as buttons, the list at once in compact rows, a window as tall as its content) and step 2 ("שינוי" a small
 * button, the app's choice style, the window as tall as its content); the footer = two equal halves – computer, Android,
 * iPhone.
 */

// The empty-list check answers the API itself (page.route); a service worker (WebKit) would fetch past it.
test.use({ serviceWorkers: 'block' });

async function axe(page: Page, where: string) {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(
    result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
    where,
  ).toEqual([]);
}

/** The dialog footer: two equal halves in one row, the cancel / back one on the right, the action on the left. */
async function halves(dialog: Locator, right: string, left: RegExp) {
  const buttons = dialog.locator('[data-modal-footer] > button');
  await expect(buttons).toHaveCount(2);
  const [r, l] = await Promise.all([buttons.nth(0).boundingBox(), buttons.nth(1).boundingBox()]);
  await expect(buttons.nth(0)).toHaveText(right);
  await expect(buttons.nth(1)).toHaveText(left);
  // Equal halves (the light button's 1px frame on each side – the same rule as group 3).
  expect(Math.abs(r!.width - l!.width)).toBeLessThanOrEqual(2);
  expect(Math.abs(r!.y - l!.y)).toBeLessThan(1);
  expect(l!.x).toBeLessThan(r!.x);
  for (const b of await buttons.all()) expect(await b.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
}

test('"פניות לפיזיותרפיה": tabs with their number, a low empty card, "סטטיסטיקה" folded with the quarter in short', async ({ page }) => {
  await loginViaApi(page, BOARD);
  await page.goto('/physio-requests');
  const open = page.getByRole('tab', { name: /^פתוחות \(\d+\)$/ });
  const done = page.getByRole('tab', { name: /^טופלו \(\d+\)$/ });
  await expect(open).toBeVisible();
  await expect(done).toBeVisible();
  const openCount = Number((await open.innerText()).match(/\d+/)![0]);
  await expect(page.locator('[data-physio-list="open"] [data-physio-request]')).toHaveCount(openCount);

  // "סטטיסטיקה": the app's Fold, closed; the closed line holds the quarter in short when there is data.
  const stats = page.locator('[data-physio-stats]');
  await expect(stats).not.toHaveAttribute('open', '');
  await expect(stats.locator('summary svg').last()).toBeVisible();
  const note = stats.locator('[data-fold-note]');
  if (await note.count()) await expect(note).toHaveText(/^· הרבעון: (פנייה אחת|\d+ פניות)(, זמן טיפול ממוצע .+)?$/);
  await stats.locator('summary').click();
  await expect(stats.locator('[data-physio-stats-summary]')).toBeVisible();
  await axe(page, 'פניות לפיזיותרפיה');

  // No open requests: a low card – the icon and the line in one row.
  await page.route(/\/api\/v1\/physio-requests\?.*tab=open/, (route) => route.fulfill({ json: [] }));
  await page.reload();
  await expect(page.getByRole('tab', { name: 'פתוחות (0)' })).toBeVisible();
  const empty = page.locator('[data-physio-empty]');
  await expect(empty).toHaveText('אין פניות פתוחות');
  const box = (await empty.boundingBox())!;
  expect(box.height).toBeLessThan(80);
  const [icon, text] = await Promise.all([empty.locator('svg').boundingBox(), empty.evaluate((el) => el.getBoundingClientRect().height)]);
  expect(icon!.height).toBeLessThan(text);
});

test('"פנייה חדשה": step 1 lists at once, the departments narrow it; step 2 the app\'s choice style; equal footer halves', async ({ page }, testInfo) => {
  const phone = testInfo.project.name !== 'desktop';
  await loginViaApi(page, BOARD);
  await page.goto('/physio-requests');
  await page.locator('[data-header-main]').getByRole('button', { name: 'פנייה חדשה' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('[data-physio-step="1"]')).toHaveText('לאיזה מטופל/ת?');

  // No visible title and no hint line: the text is inside the field, the label for screen readers.
  const search = dialog.getByRole('searchbox', { name: 'חיפוש לפי שם פרטי או שם משפחה' });
  await expect(search).toHaveAttribute('placeholder', 'חיפוש לפי שם פרטי או שם משפחה');
  await expect(dialog.getByText('שם המטופל/ת', { exact: true })).toHaveCount(0);
  await expect(dialog.getByText('הקלידו שם פרטי או שם משפחה')).toHaveCount(0);

  // The departments – "כל המחלקות" first and chosen (turquoise); a phone: one row that scrolls sideways.
  const chips = dialog.locator('[data-physio-departments] button');
  await expect(chips.first()).toHaveText('כל המחלקות');
  await expect(chips.first()).toHaveAttribute('aria-pressed', 'true');
  await expect(chips.first()).toHaveClass(/border-teal-600/);
  if (phone) {
    const ys = await Promise.all((await chips.all()).map((c) => c.evaluate((el) => (el as HTMLElement).offsetTop)));
    expect(new Set(ys).size).toBe(1);
  }

  // The list at once, compact rows: "[name] · [department]", the chair or "אין כיסא".
  const rows = dialog.locator('[data-physio-patient-option]');
  await expect(rows.first()).toBeVisible();
  await expect(rows.first().locator('[data-patient-line]')).toContainText(' · ');
  expect(await rows.first().locator('[data-patient-line] span').first().evaluate((el) => Number(getComputedStyle(el).fontWeight))).toBeGreaterThanOrEqual(600);
  await expect(rows.first().locator('[data-patient-facts]')).toHaveText(/^(WC-\d+ · .+ · \d+X\d+|אין כיסא)$/);
  // A demo patient's row (other specs add patients with very long test names, which may wrap on a phone).
  expect((await rows.filter({ hasText: 'הדגמה מטופל/ת 01' }).first().boundingBox())!.height).toBeLessThan(80);
  const all = await rows.count();
  // A department narrows the list.
  await chips.filter({ hasText: /^אודם$/ }).click();
  await expect(chips.filter({ hasText: /^אודם$/ })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => rows.count()).toBeLessThan(all);
  for (const line of await rows.locator('[data-patient-line]').allInnerTexts()) expect(line).toContain('· אודם');
  // A chosen row – light turquoise.
  await rows.first().click();
  await expect(rows.first()).toHaveAttribute('aria-checked', 'true');
  const [r = 0, g = 0, b = 0] = await rgbOf(rows.first(), 'background-color');
  expect(g).toBeGreaterThan(r + 10);
  expect(r + g + b).toBeGreaterThan(650);
  // The window is no taller than its content (no big empty space), inside the screen.
  const panel = (await dialog.boundingBox())!;
  const list = (await dialog.locator('[data-physio-patient-list]').boundingBox())!;
  const footer = (await dialog.locator('[data-modal-footer]').boundingBox())!;
  expect(footer.y - (list.y + list.height)).toBeLessThan(60);
  expect(panel.y + panel.height).toBeLessThanOrEqual(page.viewportSize()!.height + 1);
  await halves(dialog, 'ביטול', /^הבא$/);
  await axe(page, 'פנייה חדשה – שלב 1');

  // Step 2: "שינוי" a small button inside the summary line; the app's choice style; the window as tall as its content.
  await dialog.locator('[data-physio-next]').click();
  await expect(dialog.locator('[data-physio-step="2"]')).toHaveText('מי פנה ומה ביקשו?');
  const found = dialog.locator('[data-physio-patient-found]');
  const change = found.getByRole('button', { name: 'שינוי' });
  const [f, c] = await Promise.all([found.boundingBox(), change.boundingBox()]);
  expect(c!.y).toBeGreaterThanOrEqual(f!.y);
  expect(c!.y + c!.height).toBeLessThanOrEqual(f!.y + f!.height + 1);
  expect(c!.height).toBeLessThan(44);
  const family = dialog.getByRole('radio', { name: 'בן/בת משפחה' });
  await family.click();
  await expect(family).toHaveAttribute('aria-checked', 'true');
  await expect(family).toHaveClass(/border-teal-600/);
  await expect(family).toHaveClass(/bg-teal-50/);
  const content = (await dialog.getByLabel('תוכן הבקשה').boundingBox())!;
  const footer2 = (await dialog.locator('[data-modal-footer]').boundingBox())!;
  expect(footer2.y - (content.y + content.height)).toBeLessThan(60);
  await halves(dialog, 'חזרה', /שליחה$/);
  await axe(page, 'פנייה חדשה – שלב 2');
});
