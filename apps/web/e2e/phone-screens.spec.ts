import { expect, test, type Page } from '@playwright/test';
import { ADMIN, loginViaApi, phoneMenuButton, openDepartment, openPatient } from './fixtures.ts';

/**
 * A screenshot tour of every screen in phone view (pages, dialogs, menus), for
 * a visual check: nothing cut, unreadable or overlapping. Runs only with
 * SCREENSHOTS_DIR set, e.g.
 *   $env:SCREENSHOTS_DIR = "C:\temp\shots"; npx playwright test -c apps/web/playwright.config.ts phone-screens --project=phone
 */
const dir = process.env.SCREENSHOTS_DIR;
test.skip(!dir, 'only for the screenshot tour (SCREENSHOTS_DIR)');
test.setTimeout(240_000);

let n = 0;
async function shot(page: Page, name: string, fullPage = true) {
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${dir}/${String(++n).padStart(2, '0')}-${name}.png`, fullPage });
}

test('phone screens', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone view only');

  await page.goto('/login');
  await expect(page.getByRole('heading', { level: 1, name: 'כניסה למערכת' })).toBeVisible();
  await shot(page, 'login');
  await page.goto('/forgot-password');
  await shot(page, 'forgot-password');

  // Something in the bell (a request by a test user that no other test resets here).
  await page.getByLabel('שם מלא').fill('שכחה טלפון');
  await page.getByRole('button', { name: 'שליחת בקשה' }).click();
  await shot(page, 'forgot-password-sent');

  await loginViaApi(page, ADMIN);
  await page.goto('/wheelchairs');
  await expect(page.getByRole('heading', { level: 1, name: 'כיסאות גלגלים' })).toBeVisible();
  await shot(page, 'chairs');


  // Menus.
  await phoneMenuButton(page).click();
  await shot(page, 'side-menu', false);
  const menu = page.getByRole('dialog', { name: 'תפריט' });
  await menu.locator('[dir="ltr"]').first().evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await shot(page, 'side-menu-bottom', false);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^התראות/ }).click();
  await shot(page, 'bell', false);
  await page.getByRole('region', { name: 'התראות' }).getByRole('button', { name: 'איפוס סיסמה' }).first().click();
  await shot(page, 'bell-reset-confirm', false);
  await page.getByRole('button', { name: 'איפוס הסיסמה' }).click();
  await expect(page.getByRole('alertdialog', { name: 'הסיסמה אופסה' })).toBeVisible();
  await shot(page, 'temporary-password', false);
  await page.getByRole('link', { name: 'שליחה בוואטסאפ' }).evaluate((a) => {
    a.removeAttribute('target');
    a.setAttribute('href', '#');
  });
  await page.getByRole('link', { name: 'שליחה בוואטסאפ' }).click();
  await shot(page, 'temporary-password-after-send', false);
  await page.getByRole('button', { name: 'סיימתי' }).click();

  // A chair.
  await page.goto('/wheelchairs?q=WC-1');
  await page.getByRole('link', { name: /WC-1/ }).first().click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('WC-1');
  // On a phone the chair page has no edit / QR / history (computer only); the edit address still works.
  await shot(page, 'chair-page');
  await page.goto(`${page.url()}/edit`);
  await shot(page, 'chair-edit');
  await page.goto('/wheelchairs/new');
  await shot(page, 'chair-new');

  // Scanning without a camera permission (the explanation and the code search).
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError'));
  });
  await page.goto('/scan');
  await expect(page.getByText(/לא ניתנה הרשאה/)).toBeVisible();
  await shot(page, 'scan-no-camera');
  await page.goto('/c/AAAAAAAAAAAAAAAAAAAAAA');
  await shot(page, 'qr-link-unknown');

  // Patients (on the department page since 2026-12-02).
  await openDepartment(page, 'ספיר');
  await shot(page, 'department');
  await page.getByRole('button', { name: 'הוספת מטופל/ת' }).click();
  const add = page.getByRole('dialog', { name: 'הוספת מטופל/ת' });
  await add.getByLabel('שם משפחה באנגלית').fill('Levi');
  await add.getByRole('textbox', { name: 'שם פרטי', exact: true }).fill('דנה');
  await add.getByRole('textbox', { name: 'שם פרטי', exact: true }).blur();
  await shot(page, 'patient-add-suggestions', false);
  await add.getByRole('button', { name: 'ביטול' }).click();
  // "One door": the card opens the patient window with the action list.
  await page.locator('[data-patient-open]').first().click();
  await shot(page, 'patient-window', false);
  await page.locator('[data-patient-window]').getByRole('button', { name: 'עריכת פרטים' }).click();
  await shot(page, 'patient-edit', false);
  await page.keyboard.press('Escape');

  // Places, accessories.
  await page.goto('/locations');
  await shot(page, 'locations');
  await page.locator('[data-place-row]').first().getByRole('link').click();
  await page.locator('[data-place-menu]').getByRole('button').click();
  await shot(page, 'location-actions', false);
  await page.getByRole('button', { name: 'עריכת שם, קומה וצבע' }).click();
  await shot(page, 'location-edit', false);
  await page.keyboard.press('Escape');
  await page.goto('/admin/accessories');
  await shot(page, 'accessories');
  await page.getByRole('button', { name: 'הוספת ציוד' }).click();
  await shot(page, 'accessory-add', false);
  await page.keyboard.press('Escape');

  // A computer-only screen opened on the phone.
  await page.goto('/admin/users');
  await expect(page).toHaveURL(/\/locations$/);
  await shot(page, 'desktop-only-redirect', false);

  await page.goto('/change-password');
  await shot(page, 'change-password');
  await page.goto('/wheelchairs?q=אין-כזה-כיסא');
  await shot(page, 'chairs-empty');
});

test('phone screens – Phase 4', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone view only');
  let k = 0;
  const shot4 = async (name: string, fullPage = true) => {
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${dir}/p4-${String(++k).padStart(2, '0')}-${name}.png`, fullPage });
  };
  await loginViaApi(page, ADMIN);
  for (const [name, path] of [
    ['maintenance', '/maintenance'],
    ['requests', '/requests'],
    ['locations', '/locations'],
  ] as const) {
    await page.goto(path);
    await page.locator('h1').first().waitFor();
    await shot4(name);
  }
  // The department page with its assignment board (2026-12-01).
  await page.goto('/locations');
  await page.getByRole('link', { name: 'אודם', exact: true }).click();
  await page.locator('[data-patient-card]').first().waitFor();
  await shot4('department-board');
  await openPatient(page, 'הדגמה מטופל/ת 03');
  await shot4('patient-page');
  await page.getByRole('button', { name: 'החזרת הכיסא למחסן' }).first().click();
  await shot4('return-dialog', false);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'בקשה לכיסא' }).click();
  await shot4('request-dialog', false);
  await page.keyboard.press('Escape');
  await phoneMenuButton(page).click();
  await shot4('side-menu', false);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^התראות/ }).click();
  await shot4('bell', false);
});
