import { expect, test } from '@playwright/test';
import { ADMIN, loginViaApi, choose } from './fixtures.ts';

/**
 * Manual name labels (2026-12-06; two free lines since 2026-12-08): typed on the print screen, printed in
 * the same design – and never sent to the server. "ביטול" stays on "כרטיסי שם" with the choice kept.
 * Computer and phone.
 */
test('"כרטיס ידני": two free lines + department, printed with the chosen patient; "ביטול" keeps the choice; nothing leaves the browser', async ({
  page,
}) => {
  const sent: string[] = [];
  page.on('request', (r) => {
    const body = r.postData();
    if (body) sent.push(body);
  });
  await loginViaApi(page, ADMIN);
  await page.goto('/labels');
  await page.getByRole('button', { name: /^כרטיסי שם/ }).click();
  // Choose one patient first.
  const firstPatient = page.getByRole('list', { name: 'מטופלים' }).getByRole('checkbox').first();
  await firstPatient.check();

  // "ביטול" stays on this list, with the patient still chosen.
  await page.locator('[data-manual-start]').click();
  let dialog = page.getByRole('dialog', { name: 'כרטיס ידני' });
  await expect(dialog.getByRole('textbox')).toHaveCount(2);
  await expect(dialog.getByText('ציוד נלווה')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'ביטול' }).click();
  await expect(dialog).toBeHidden();
  await expect(firstPatient).toBeChecked();
  await expect(page.getByText('עדיין אין כרטיסים להדפסה')).toHaveCount(0);

  // Add a manual label: it is printed together with the chosen patient.
  await page.locator('[data-manual-start]').click();
  dialog = page.getByRole('dialog', { name: 'כרטיס ידני' });
  await dialog.getByRole('button', { name: 'הוספה להדפסה' }).click();
  await expect(dialog.getByText('יש להזין את השורה הראשונה')).toBeVisible();
  await dialog.getByRole('textbox', { name: 'שורה ראשונה', exact: true }).fill('ידנית ראשונה');
  await dialog.getByRole('textbox', { name: 'שורה שנייה', exact: true }).fill('ידנית שנייה');
  await choose(dialog, 'מחלקה', 'אודם', { exact: true });
  await dialog.getByRole('button', { name: 'הוספה להדפסה' }).click();
  await expect(dialog).toBeHidden();

  const manual = page.locator('[data-manual-labels]');
  await expect(manual).toContainText('ידנית ראשונה');
  await expect(page.getByText('2 כרטיסים · 1 עמוד')).toBeVisible();
  // The two lines take the places of the Hebrew and the English name.
  await expect(page.locator('svg text').filter({ hasText: 'ידנית ראשונה' }).first()).toBeVisible();
  await expect(page.locator('svg text').filter({ hasText: 'ידנית שנייה' }).first()).toBeVisible();
  await expect(page.locator('svg text').filter({ hasText: 'מחלקת אודם' }).first()).toBeVisible();

  await manual.getByRole('button', { name: 'הסרת הכרטיס הידני של ידנית ראשונה' }).click();
  await expect(page.getByText('1 כרטיס · 1 עמוד')).toBeVisible();

  expect(sent.some((b) => b.includes('ידנית ראשונה') || b.includes('ידנית שנייה'))).toBe(false);
});
