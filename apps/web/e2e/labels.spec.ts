import { expect, test, type Page } from '@playwright/test';
import { BOARD, loginViaApi, PHYSIO, openChairMenu, choose } from './fixtures.ts';

// Computer-only screens (decided 2026-11-26): on a phone they are hidden – see phone-layout.spec.ts.
test.beforeEach(({ isMobile }) => {
  test.skip(isMobile, 'computer-only screen');
});

async function openChair(page: Page, code: string) {
  await page.goto(`/wheelchairs?q=${code}`);
  await page.getByRole('link', { name: new RegExp(code) }).filter({ visible: true }).first().click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(code);
}

/** Records window.print() instead of opening the real print window. */
async function stubPrint(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __printed: number };
    w.__printed = 0;
    window.print = () => {
      w.__printed += 1;
    };
  });
}

test('print one chair label: preview, "הדפסה" opens the print window with exactly the label pages', async ({ page }) => {
  await stubPrint(page);
  await loginViaApi(page, PHYSIO);
  await openChair(page, 'WC-8');
  await openChairMenu(page);
  await page.getByRole('button', { name: 'הדפסת ברקוד', exact: true }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'הדפסה' })).toBeVisible();
  await expect(page.getByText('1 מדבקה')).toBeVisible();
  await expect(page.getByRole('list', { name: 'הכיסאות שיודפסו' })).toContainText('WC-8');
  await expect(page.getByRole('heading', { name: 'תצוגה מקדימה' })).toBeVisible();
  await expect(page.getByTestId('label-page-preview')).toBeVisible();
  await expect(page.getByText('גודל אמיתי (100%)')).toBeVisible();
  await expect(page.getByText('חלק קבוע של שלדת הכיסא')).toBeVisible();
  // No file to download and no "start from label".
  await expect(page.getByRole('button', { name: /PDF/ })).toHaveCount(0);
  await expect(page.getByLabel('להתחיל ממדבקה מספר')).toHaveCount(0);

  await page.getByRole('button', { name: 'הדפסה', exact: true }).click();
  expect(await page.evaluate(() => (window as unknown as { __printed: number }).__printed)).toBe(1);

  // What the printer gets: only the A4 label page, at its real size.
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByTestId('print-page')).toHaveCount(1);
  await expect(page.getByTestId('print-page')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'הדפסה' })).toBeHidden();
  const size = await page.getByTestId('print-page').evaluate((el) => [getComputedStyle(el).width, getComputedStyle(el).height]);
  expect(size.map((v) => Math.round(parseFloat(v)))).toEqual([793, 1122]); // 210 × 297 mm at 96 px per inch, minus 1px (so a page never spills onto a second sheet)
  await page.emulateMedia({ media: 'screen' });

  // 12 per page.
  await choose(page, 'תבנית הדפסה', 'A4 – 12 מדבקות בעמוד (3 × 4)');
  await expect(page).toHaveURL(/template=a4-12/);
  await expect(page.getByText('1 עמוד')).toBeVisible();
});

test('several chairs from the list; X takes a chair out and the preview updates at once', async ({ page }) => {
  await loginViaApi(page, PHYSIO);
  await page.goto('/wheelchairs');
  // "מצב בחירה" (2026-12-09, no checkboxes); the print bar appears once one is chosen.
  await expect(page.locator('[data-print-bar]')).toHaveCount(0);
  await page.locator('[data-selection-mode]').click();
  // The selection stays while searching (newest first: older chairs are found by their code).
  for (const code of ['WC-1', 'WC-2', 'WC-4']) {
    await page.getByLabel('חיפוש', { exact: true }).fill(code);
    await page.getByRole('button', { name: `בחירת ${code}`, exact: true }).filter({ visible: true }).click();
  }
  await page.locator('[data-print-bar]').getByRole('button', { name: 'הדפסת ברקוד' }).click();
  const chips = page.getByRole('list', { name: 'הכיסאות שיודפסו' }).getByRole('listitem');
  await expect(chips).toHaveCount(3);
  await expect(page.getByText(/^3 מדבקות ·/)).toBeVisible();

  await page.getByRole('button', { name: 'הסרת WC-2 מההדפסה' }).click();
  await expect(chips).toHaveCount(2);
  await expect(page.getByText(/^2 מדבקות ·/)).toBeVisible();
  await expect(page.getByRole('list', { name: 'הכיסאות שיודפסו' })).not.toContainText('WC-2');
  await expect(page.getByTestId('label-page-preview')).toBeVisible();
  // Same after a refresh (the choice is in the address).
  await page.reload();
  await expect(chips).toHaveCount(2);
});

test('without a choice the print screen offers "כרטיסי שם" or "ברקודים לכיסאות" (4R-f)', async ({ page }, testInfo) => {
  await loginViaApi(page, PHYSIO);
  await page.goto('/labels');
  await page.getByRole('button', { name: /כרטיסי שם/ }).click();
  // Departments are buttons (no drop-down); the print bar appears once someone is chosen.
  await expect(page.locator('[data-print-bar]')).toHaveCount(0);
  await page.getByRole('group', { name: 'מחלקה' }).getByRole('button', { name: 'ספיר', exact: true }).click();
  await page.getByRole('checkbox', { name: 'בחירת כל המטופלים במחלקה' }).check();
  await page.locator('[data-print-bar]').getByRole('button', { name: 'הדפסת שם' }).click();
  await expect(page).toHaveURL(/\/labels\?patients=/);
  await expect(page.getByTestId('label-page-preview').getByText('מחלקת ספיר').first()).toBeVisible();
  // Computer (after the 4R review): the list opens under the two buttons on the same screen; the
  // chosen button is marked and the other one switches the list.
  if (!testInfo.project.name.includes('phone')) {
    await page.goto('/labels');
    const names = page.getByRole('button', { name: /כרטיסי שם/ });
    const chairs = page.getByRole('button', { name: /ברקודים לכיסאות/ });
    await names.click();
    await expect(names).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'חזרה', exact: true })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'בחירת מטופלים' })).toBeVisible();
    await chairs.click();
    await expect(chairs).toHaveAttribute('aria-pressed', 'true');
    await expect(names).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByRole('region', { name: 'בחירת כיסאות' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'בחירת מטופלים' })).toHaveCount(0);
  }
  // A single patient is chosen by clicking their row.
  await page.goto('/labels');
  await page.getByRole('button', { name: /כרטיסי שם/ }).click();
  await page.getByRole('list', { name: 'מטופלים' }).getByText('הדגמה מטופל/ת 02').first().click();
  await expect(page.locator('[data-print-bar]')).toContainText('נבחר/ה מטופל/ת אחד/ת');
});

test('management cannot print labels (no button, page refused)', async ({ page }) => {
  await loginViaApi(page, BOARD);
  await openChair(page, 'WC-8');
  await expect(page.getByRole('button', { name: /הדפסת מדבקה/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /הדפסת מדבקה/ })).toHaveCount(0);
  // No greyed-out buttons and no "no permission" hints anywhere (decided 2026-11-29).
  await expect(page.getByText(/הרשאת צפייה בלבד|מותרת רק ל|אין לך הרשאה לפעולה/)).toHaveCount(0);
  await page.goto('/labels?chairs=x');
  await expect(page.getByRole('heading', { level: 1, name: 'אין הרשאה' })).toBeVisible();
});
