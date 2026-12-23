import { expect, test, type Page } from '@playwright/test';
import { ADMIN, loginViaApi, PHYSIO, openChairMenu } from './fixtures.ts';
import { E2E_QR_CHAIR, E2E_QR_TOKEN } from './env.ts';

const chairHeading = (page: Page) => page.getByRole('heading', { level: 1 });

async function openChair(page: Page, code: string) {
  await page.goto(`/wheelchairs?q=${code}`);
  await page.getByRole('link', { name: new RegExp(code) }).filter({ visible: true }).first().click();
  await expect(chairHeading(page)).toContainText(code);
}

test('a label link asks for a login first, then opens the chair page (nothing shown before)', async ({ page }) => {
  await page.goto(`/c/${E2E_QR_TOKEN}`);
  await expect(page).toHaveURL(/\/login\?next=%2Fc%2F/);
  await expect(page.getByText(E2E_QR_CHAIR)).toHaveCount(0);

  await page.getByLabel('שם מלא').fill(PHYSIO.fullName);
  await page.getByLabel('סיסמה', { exact: true }).fill(PHYSIO.password);
  await page.getByRole('button', { name: 'כניסה' }).click();
  await expect(chairHeading(page)).toContainText(E2E_QR_CHAIR);
  await expect(page).toHaveURL(/\/wheelchairs\/[0-9a-f-]{36}$/);
});

test('an unknown label shows a clear message', async ({ page, isMobile }) => {
  await loginViaApi(page, PHYSIO);
  await page.goto('/c/AAAAAAAAAAAAAAAAAAAAAA');
  await expect(page.getByText('המדבקה לא מזוהה', { exact: true })).toBeVisible();
  // Scanning again is for phones only.
  await expect(page.getByRole('link', { name: 'סריקה חוזרת' })).toHaveCount(isMobile ? 1 : 0);
});

test('scanning a label with the camera opens the chair page (phone)', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'camera scanning is for phones');
  await loginViaApi(page, PHYSIO);
  await page.goto('/scan');
  // The fake camera shows the label of WC-3.
  await expect(chairHeading(page)).toContainText(E2E_QR_CHAIR, { timeout: 20_000 });
});

test('computer: no "סריקת ברקוד" anywhere; its address goes to the chair list, whose search finds a code', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop layout');
  await loginViaApi(page, PHYSIO);
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'סריקת ברקוד' })).toHaveCount(0);
  await page.goto('/scan');
  await expect(page).toHaveURL(/\/wheelchairs$/);
  await expect(page.locator('video')).toHaveCount(0);
  await page.getByLabel('חיפוש', { exact: true }).fill('WC-7');
  await expect(page.locator('[data-chair-row="WC-7"]')).toBeVisible();
});

test('phone: without camera permission a Hebrew explanation, and the chair code can be typed', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'camera scanning is for phones');
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError'));
  });
  await loginViaApi(page, PHYSIO);
  await page.goto('/scan');
  await expect(page.getByText('לא ניתנה הרשאה להשתמש במצלמה', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'ניסיון חוזר' })).toBeVisible();

  await page.getByLabel('קוד כיסא').fill('5');
  await page.getByRole('button', { name: 'חיפוש הכיסא' }).click();
  await expect(page).toHaveURL(/\/wheelchairs\?q=5$/);
  await expect(page.getByRole('link', { name: /WC-5/ }).filter({ visible: true }).first()).toBeVisible();
});

test('the chair page shows its QR code; a physiotherapist cannot replace it', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'phone', 'the QR section is on the computer chair page only');
  await loginViaApi(page, PHYSIO);
  await openChair(page, 'WC-10');
  // The barcode is in ⋮ → "ברקוד הכיסא" (4R-f); no "הוצאה משימוש" for a physiotherapist.
  await openChairMenu(page);
  await expect(page.getByRole('button', { name: /הוצאה משימוש/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'ברקוד הכיסא', exact: true }).click();
  const qr = page.getByRole('img', { name: 'ברקוד של הכיסא WC-10' });
  await expect(qr).toHaveAttribute('data-qr-value', /^http:\/\/localhost:\d+\/c\/[A-Za-z0-9_-]{22}$/);
  // Only the physio manager may replace it: the button is not shown at all.
  await expect(page.getByRole('button', { name: /החלפת ברקוד/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /הוצאה משימוש/ })).toHaveCount(0);
  // No greyed-out buttons and no "no permission" hints anywhere (decided 2026-11-29).
  await expect(page.getByText(/הרשאת צפייה בלבד|מותרת רק ל|אין לך הרשאה לפעולה/)).toHaveCount(0);
});

test('the physio manager replaces a QR code; the old label stops working', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'phone', 'the QR section is on the computer chair page only');
  const code = 'WC-11';
  await loginViaApi(page, ADMIN);
  await openChair(page, code);
  await openChairMenu(page);
  // The physio manager's item says what it is for (2026-12-22).
  await page.locator('[data-action-menu]').getByRole('button', { name: 'החלפת ברקוד', exact: true }).click();
  const qr = page.getByRole('img', { name: `ברקוד של הכיסא ${code}` });
  const oldLink = await qr.getAttribute('data-qr-value');
  expect(oldLink).toBeTruthy();

  await page.getByRole('button', { name: 'החלפת ברקוד' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'החלפת הקוד' }).click();
  await expect(page.getByText('להדפיס מדבקה חדשה', { exact: false })).toBeVisible();
  await expect(qr).not.toHaveAttribute('data-qr-value', oldLink!);
  const newLink = await qr.getAttribute('data-qr-value');

  await page.goto(new URL(oldLink!).pathname);
  await expect(page.getByText('המדבקה לא מזוהה', { exact: true })).toBeVisible();
  await page.goto(new URL(newLink!).pathname);
  await expect(chairHeading(page)).toContainText(code);
});
