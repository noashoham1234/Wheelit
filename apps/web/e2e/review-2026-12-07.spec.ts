import { expect, test, type Page } from '@playwright/test';
import { ADMIN, loginViaApi, openChairMenu } from './fixtures.ts';

async function openChair(page: Page, code: string) {
  await page.goto(`/wheelchairs?q=${code}`);
  await page.getByRole('link', { name: new RegExp(`${code}(?!\\d)`) }).filter({ visible: true }).first().click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(code);
}

/** Changes after the physiotherapists' review (2026-12-07), part 2. */

test('the chair page has "הדפסת ברקוד" in ⋮ (computer and phone, 2026-12-22); the print screen starts with that chair', async ({ page }) => {
  await loginViaApi(page, ADMIN);
  await openChair(page, 'WC-7');
  await openChairMenu(page);
  await page.getByRole('button', { name: 'הדפסת ברקוד', exact: true }).click();
  await expect(page).toHaveURL(/\/labels\?chairs=/);
  await expect(page.getByRole('list', { name: 'הכיסאות שיודפסו' })).toContainText('WC-7');
});

test('"ברקודים לכיסאות": each row shows the code, the patient (when assigned), model and size', async ({ page }) => {
  await loginViaApi(page, ADMIN);
  await page.goto('/labels');
  await page.getByRole('button', { name: /ברקודים לכיסאות/ }).click();
  // The chair search also finds chairs by their patient's name (demo patients are "הדגמה …").
  await page.getByLabel('חיפוש כיסא').fill('הדגמה');
  const rows = page.locator('[data-label-chair]');
  await expect(rows.first()).toBeVisible();
  // Some demo chair is assigned: line 1 "WC-n · model · size", line 2 "patient · department" (group 6, 2026-12-23).
  await expect(rows.first().locator('[data-chair-line]')).toHaveText(/^WC-\d+ · /);
  await expect(rows.locator('[data-chair-place]').filter({ hasText: /^הדגמה/ }).first()).toBeVisible();
});

test('size 60X45 exists, and "שולחנית" replaced "מגש"', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the size buttons of the chair list are on computers');
  await loginViaApi(page, ADMIN);
  await page.goto('/wheelchairs');
  await expect(page.getByRole('checkbox', { name: '60X45' })).toBeVisible();
  await page.goto('/admin/accessories');
  await expect(page.getByText('מגש', { exact: true })).toHaveCount(0);
});
