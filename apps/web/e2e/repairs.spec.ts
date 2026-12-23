import { expect, test, type Page } from '@playwright/test';
import { ADMIN, BOARD, loginViaApi, PHYSIO, openChairMenu } from './fixtures.ts';

/** Maintenance (4R-d; one click + "ביטול" since 2026-12-06): "שליחה לתיקון" / "חזר מתיקון" and the maintenance form link. Each test makes its own chair. */

async function newChair(page: Page): Promise<{ id: string; assetCode: string }> {
  const login = await page.request.post('/api/v1/auth/login', {
    headers: { 'x-galgalook-client': 'web' },
    data: { fullName: PHYSIO.fullName, password: PHYSIO.password },
  });
  const headers = { 'x-galgalook-client': 'web', Authorization: `Bearer ${(await login.json()).accessToken}` };
  const catalogs = await (await page.request.get('/api/v1/catalogs', { headers })).json();
  const res = await page.request.post('/api/v1/wheelchairs', {
    headers,
    data: {
      modelId: catalogs.models[0].id,
      seatSizeId: catalogs.seatSizes[0].id,
      condition: 'ready',
      storageLocationId: catalogs.locations.find((l: { name: string }) => l.name === 'מחסן מבואה').id,
      manufacturer: '',
      serialNumber: '',
      acquisitionDate: '',
      footrestType: '',
      armrestType: '',
      accessoryIds: [],
      notes: '',
    },
  });
  expect(res.status()).toBe(201);
  return res.json();
}

test('"שליחה לתיקון" in one click with "ביטול"; then again, and "חזר מתיקון" from the "תחזוקה" list', async ({ page }) => {
  const chair = await newChair(page);
  await loginViaApi(page, PHYSIO);
  await page.goto(`/wheelchairs/${chair.id}`);
  // One click: no dialog, no note.
  await page.locator('[data-chair-where] [data-chair-action="repair"]').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const toasts = page.getByTestId('toasts');
  await expect(toasts).toContainText(`${chair.assetCode} נשלח לתיקון.`);
  await expect(page.locator('[data-chair-where] [data-chair-action="back-from-repair"]')).toBeVisible();
  // "ביטול" in the message: light with a border and an undo arrow – never the printer (review 2026-12-09).
  const undo = toasts.getByRole('button', { name: 'ביטול' });
  await expect(undo).toHaveAttribute('data-toast-action', 'secondary');
  await expect(undo.locator('[data-toast-icon="undo"]')).toHaveCount(1);
  await expect(undo.locator('[data-toast-icon="print"]')).toHaveCount(0);
  await undo.click();
  await expect(toasts).toContainText('השליחה לתיקון בוטלה.');
  await expect(page.locator('[data-chair-where] [data-chair-action="repair"]')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(chair.assetCode);
  await expect(page.locator('[data-chair-where]')).toContainText(`מחסן מבואה`);
  await expect(page.locator('[data-chair-holder]')).toHaveCount(0);

  await page.locator('[data-chair-where] [data-chair-action="repair"]').click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(chair.assetCode);
  await expect(page.locator('[data-chair-where]')).toContainText(`מחסן מבואה`);
  await page.goto('/maintenance');
  const row = page.locator(`[data-repair-row="${chair.assetCode}"]`);
  await expect(row).toContainText('בתיקון מהיום');
  await row.getByRole('button', { name: 'חזר מתיקון' }).click();
  await expect(row).toHaveCount(0);

  await page.goto(`/wheelchairs/${chair.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(chair.assetCode);
  await expect(page.locator('[data-chair-where]')).toContainText(`מחסן מבואה`);
  await expect(page.locator('[data-chair-holder]')).toHaveCount(0);
  await expect(page.locator('[data-chair-where] [data-chair-action="repair"]')).toBeVisible();
});

test('the maintenance form: without a link only the mark; with a link it opens at once and the chair code is copied', async ({ page, context }, testInfo) => {
  // One shared settings row: on the computer only.
  test.skip(testInfo.project.name !== 'desktop', 'the institution settings are one shared row');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const chair = await newChair(page);
  await loginViaApi(page, ADMIN);
  // Every window.open is recorded instead of opening a tab.
  await page.addInitScript(() => {
    const w = window as unknown as { __opened: string[] };
    w.__opened = [];
    window.open = ((url: string) => {
      w.__opened.push(String(url));
      return null;
    }) as typeof window.open;
  });
  const toasts = page.getByTestId('toasts');
  await page.goto(`/wheelchairs/${chair.id}`);
  await page.locator('[data-chair-where] [data-chair-action="repair"]').click();
  await expect(toasts).toContainText(`${chair.assetCode} נשלח לתיקון.`);
  await expect(toasts).toContainText('אין קישור לטופס התחזוקה');
  await expect(page.locator('[data-chair-where] [data-chair-action="back-from-repair"]')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened)).toEqual([]);
  await page.locator('[data-chair-where] [data-chair-action="back-from-repair"]').click();

  // The link in "הגדרות מוסד".
  await page.goto('/admin/institution');
  const field = page.getByLabel('קישור לטופס התחזוקה');
  await field.fill('http://not-secure.example');
  await page.getByRole('button', { name: 'שמירה' }).click();
  await expect(page.getByText('יש להזין קישור מלא שמתחיל ב-https://')).toBeVisible();
  await field.fill('https://forms.example/maintenance');
  await page.getByRole('button', { name: 'שמירה' }).click();
  await expect(page.getByTestId('toasts').getByText('נשמר.')).toBeVisible();
  try {
    await page.goto(`/wheelchairs/${chair.id}`);
    await page.locator('[data-chair-where] [data-chair-action="repair"]').click();
    await expect(toasts).toContainText(`${chair.assetCode} נשלח לתיקון. הקוד הועתק.`);
    await expect(page.locator('[data-chair-where] [data-chair-action="back-from-repair"]')).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened)).toEqual(['https://forms.example/maintenance']);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(chair.assetCode);
  } finally {
    // Back to no link (other tests expect the default).
    await page.goto('/admin/institution');
    await page.getByLabel('קישור לטופס התחזוקה').fill('');
    await page.getByRole('button', { name: 'שמירה' }).click();
    await expect(page.getByTestId('toasts').getByText('נשמר.')).toBeVisible();
  }
});

test('the chair page: the chair\'s buttons share one height; "הוצאה משימוש" is in ⋮, greyed out with its reason on the screen', async ({ page, isMobile }) => {
  test.skip(isMobile, 'one device is enough');
  await loginViaApi(page, ADMIN);
  await page.goto('/wheelchairs?status=assigned');
  // An institution chair (a private one has only the repair button).
  await page.locator('[data-chair-row]').filter({ hasNot: page.locator('[data-private]') }).first().locator('a').click();
  // Wait for the chair page (its ⋮) before measuring.
  await expect(page.getByRole('button', { name: /^פעולות נוספות עבור WC-/ })).toBeVisible();
  // 2026-12-22: the header holds only ⋮; the buttons are under "איפה הכיסא".
  const buttons = page.locator('[data-chair-where] [data-chair-action]').filter({ visible: true });
  const heights = await buttons.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
  expect(heights.length).toBeGreaterThanOrEqual(3);
  expect(new Set(heights).size).toBe(1);
  await openChairMenu(page);
  await expect(page.getByRole('button', { name: /הוצאה משימוש/ })).toBeDisabled();
  const hint = page.getByText('אי אפשר להוציא משימוש', { exact: false }).filter({ visible: true }).first();
  const box = (await hint.boundingBox())!;
  const width = page.viewportSize()!.width;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
});

test('the edit form has no condition (2026-12-08) and saving never changes it', async ({ page, isMobile }) => {
  test.skip(isMobile, 'editing is on the computer chair page');
  const chair = await newChair(page);
  await loginViaApi(page, PHYSIO);
  // Send it to repair, then edit and save: it stays "בתיקון".
  await page.goto(`/wheelchairs/${chair.id}`);
  await page.locator('[data-chair-where] [data-chair-action="repair"]').click();
  await expect(page.locator('[data-chair-where] [data-chair-action="back-from-repair"]')).toBeVisible();
  await page.goto(`/wheelchairs/${chair.id}/edit`);
  await expect(page.getByText('מצב תקינות')).toHaveCount(0);
  await page.getByRole('textbox', { name: 'יצרן (רשות)', exact: true }).fill('יצרן עריכה');
  await page.getByRole('button', { name: 'שמירה' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(chair.assetCode);
  await expect(page.locator('[data-chair-where] [data-chair-action="back-from-repair"]')).toBeVisible();
});

test('"מנהל/ת מוסד" has no "תחזוקה" (2026-12-17) and no repair buttons on a chair', async ({ page }) => {
  const chair = await newChair(page);
  await loginViaApi(page, BOARD);
  await page.goto('/maintenance');
  await expect(page.getByRole('heading', { level: 1, name: 'אין הרשאה' })).toBeVisible();
  await page.goto(`/wheelchairs/${chair.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(chair.assetCode);
  await expect(page.getByRole('button', { name: /שליחה לתיקון|חזר מתיקון/ })).toHaveCount(0);
});
