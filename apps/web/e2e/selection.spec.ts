import { expect, test, type Page } from '@playwright/test';
import { ADMIN, loginViaApi } from './fixtures.ts';

/**
 * Choosing for printing (after the "one door" review, 2026-12-09): no checkboxes. Phones – a long
 * press on a card starts "מצב בחירה"; computers (and screen readers) – the button next to the sort.
 * Then a tap adds / removes. The bar: the count on line 1, "ביטול הבחירה" + "הדפסת שם" on line 2.
 */

async function longPress(page: Page, selector: string) {
  const el = page.locator(selector).first();
  await el.scrollIntoViewIfNeeded();
  const box = (await el.boundingBox())!;
  // In the card's top padding (not on the name button or the chair band).
  await page.mouse.move(box.x + box.width / 2, box.y + 6);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
}

test('department page: choose patients for name labels without checkboxes; the print bar', async ({ page, isMobile }) => {
  await loginViaApi(page, ADMIN);
  await page.goto('/locations');
  await page.getByRole('link', { name: 'אודם', exact: true }).click();
  const cards = page.locator('[data-patient-card]');
  await expect(cards.first()).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /להדפסת כרטיס שם/ })).toHaveCount(0);
  const mode = page.locator('[data-selection-mode]');
  await expect(mode).toHaveText(isMobile ? 'הדפסה' : 'בחירה להדפסת כרטיסים');

  if (isMobile) {
    await longPress(page, '[data-patient-card]');
    // The long press chose the card and did not open the patient window.
    await expect(cards.first()).toHaveAttribute('data-selected', 'on');
    await expect(page.locator('[data-patient-window]')).toHaveCount(0);
  } else {
    await mode.click();
    await expect(mode).toHaveAttribute('aria-pressed', 'true');
    await cards.first().locator('[data-patient-open]').click();
    await expect(cards.first()).toHaveAttribute('data-selected', 'on');
  }
  // In "מצב בחירה": no main buttons, a tap on another card adds it, the name button says it is chosen.
  await expect(page.locator('[data-main-action]')).toHaveCount(0);
  await cards.nth(1).locator('[data-patient-open]').click();
  await expect(cards.nth(1).locator('[data-patient-open]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-patient-window]')).toHaveCount(0);

  const bar = page.locator('[data-print-bar]');
  await expect(bar.locator('[data-print-count]')).toHaveText('נבחרו 2 מטופלים');
  // A plain white bar (no blur); the count above the two buttons, which are the same height.
  await expect(bar).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(bar).toHaveCSS('backdrop-filter', 'none');
  const clear = bar.getByRole('button', { name: 'ביטול הבחירה' });
  const print = bar.getByRole('button', { name: 'הדפסת שם' });
  const [countBox, clearBox, printBox] = [await bar.locator('[data-print-count]').boundingBox(), await clear.boundingBox(), await print.boundingBox()];
  expect(clearBox!.y).toBeGreaterThanOrEqual(countBox!.y + countBox!.height - 1);
  expect(Math.abs(clearBox!.height - printBox!.height)).toBeLessThanOrEqual(1);
  // RTL: "ביטול הבחירה" on the right, the print button on the left.
  expect(clearBox!.x).toBeGreaterThan(printBox!.x);

  // The last card can be scrolled above the bar.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const last = await cards.last().boundingBox();
  const barBox = await bar.boundingBox();
  expect(last!.y + last!.height).toBeLessThanOrEqual(barBox!.y + 1);

  // A tap removes; "ביטול הבחירה" leaves "מצב בחירה".
  await cards.nth(1).locator('[data-patient-open]').click();
  await expect(bar.locator('[data-print-count]')).toHaveText('נבחר/ה מטופל/ת אחד/ת');
  await clear.click();
  await expect(bar).toHaveCount(0);
  await expect(page.locator('[data-selected]')).toHaveCount(0);
  // Back to normal: the dark buttons of patients without a chair come back (if the department has any).
  await expect(page.locator('[data-selection-mode="off"]').first()).toBeVisible();

  // Choose again and print.
  await mode.click();
  await cards.first().locator('[data-patient-open]').click();
  await page.locator('[data-print-bar]').getByRole('button', { name: 'הדפסת שם' }).click();
  await expect(page).toHaveURL(/\/labels\?patients=/);
});
