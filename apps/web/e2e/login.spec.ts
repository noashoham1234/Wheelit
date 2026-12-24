import { expect, test } from '@playwright/test';
import { ADMIN, homeHeading, openAccountMenu, tempUser } from './fixtures.ts';

test('login: redirect, wrong password, success, reload, logout', async ({ page }) => {
  // Not logged in → the login page, and back to the requested page afterwards.
  await page.goto('/wheelchairs');
  await expect(page).toHaveURL(/\/login\?next=%2Fwheelchairs/);
  await expect(page.getByRole('heading', { level: 1, name: 'כניסה למערכת' })).toBeVisible();

  // Empty form → Hebrew field messages.
  await page.getByRole('button', { name: 'כניסה' }).click();
  await expect(page.getByText('יש להזין שם מלא')).toBeVisible();

  // Wrong password → one clear message.
  await page.getByLabel('שם מלא').fill(ADMIN.fullName);
  await page.getByLabel('סיסמה', { exact: true }).fill('wrong-password-1');
  await page.getByRole('button', { name: 'כניסה' }).click();
  await expect(page.getByRole('alert')).toHaveText('השם המלא או הסיסמה שגויים');

  // Show-password button.
  await page.getByRole('button', { name: 'הצגת הסיסמה' }).click();
  await expect(page.getByLabel('סיסמה', { exact: true })).toHaveAttribute('type', 'text');

  // Correct password (full name typed with extra spaces) → the requested page.
  await page.getByLabel('שם מלא').fill(`  ${ADMIN.fullName.replace(' ', '   ')} `);
  await page.getByLabel('סיסמה', { exact: true }).fill(ADMIN.password);
  await page.getByRole('button', { name: 'כניסה' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'כיסאות גלגלים' })).toBeVisible();

  // A reload keeps the user logged in (refresh cookie).
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'כיסאות גלגלים' })).toBeVisible();

  // Name and role in the account panel, then log out.
  // Phone: at the end of the menu; computer (2026-12-22): only in the top bar's user menu.
  await openAccountMenu(page);
  const headerButton = page.getByRole('button', { name: /תפריט החשבון/ });
  let account = page.getByRole('region', { name: 'החשבון שלי' }).filter({ visible: true });
  if (await headerButton.isVisible()) {
    await expect(page.getByRole('region', { name: 'החשבון שלי' })).toHaveCount(0);
    await headerButton.click();
    account = page.locator(`[id="${await headerButton.getAttribute('aria-controls')}"]`);
  }
  await expect(account).toContainText(ADMIN.fullName);
  await expect(account).toContainText('מנהל/ת פיזיותרפיה');
  await account.getByRole('button', { name: 'יציאה', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'כניסה למערכת' })).toBeVisible();
  await expect(page.getByText('יצאת מהמערכת.')).toBeVisible();

  // After logout, the app is closed again – also after a reload.
  await page.goto('/');
  await expect(page).toHaveURL(/\/login/);
});

test('a temporary password must be changed before using the app', async ({ page }, testInfo) => {
  const user = tempUser(testInfo);
  await page.goto('/login');
  await page.getByLabel('שם מלא').fill(user.fullName);
  await page.getByLabel('סיסמה', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'כניסה' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'בחירת סיסמה חדשה' })).toBeVisible();
  // The rest of the app stays closed until the password is changed.
  await page.goto('/wheelchairs');
  await expect(page.getByRole('heading', { level: 1, name: 'בחירת סיסמה חדשה' })).toBeVisible();

  await page.getByLabel('הסיסמה הזמנית').fill(user.password);
  await page.getByLabel('סיסמה חדשה', { exact: true }).fill('short');
  await page.getByLabel('הקלדה חוזרת של הסיסמה החדשה').fill('short');
  await page.getByRole('button', { name: 'שמירת הסיסמה' }).click();
  await expect(page.getByText('הסיסמה צריכה להכיל לפחות 10 תווים')).toBeVisible();

  await page.getByLabel('סיסמה חדשה', { exact: true }).fill('my-new-password-1');
  await page.getByLabel('הקלדה חוזרת של הסיסמה החדשה').fill('my-new-password-1');
  await page.getByRole('button', { name: 'שמירת הסיסמה' }).click();
  await expect(homeHeading(page)).toBeVisible();
  await expect(page.getByText('הסיסמה הוחלפה.')).toBeVisible();
});

test('login fields: right-aligned text, eye on the left inside the password field', async ({ page }) => {
  await page.goto('/login');
  const username = page.getByLabel('שם מלא');
  const password = page.getByLabel('סיסמה', { exact: true });
  await password.fill('Secret-123');
  for (const field of [username, password]) {
    expect(await field.evaluate((el) => getComputedStyle(el).direction)).toBe('rtl');
    expect(await field.evaluate((el) => getComputedStyle(el).textAlign)).toBe('right');
  }
  const userBox = (await username.boundingBox())!;
  const passBox = (await password.boundingBox())!;
  expect(Math.abs(userBox.width - passBox.width)).toBeLessThan(1);
  const eye = (await page.getByRole('button', { name: 'הצגת הסיסמה' }).boundingBox())!;
  expect(eye.x).toBeGreaterThanOrEqual(passBox.x);
  expect(eye.x + eye.width).toBeLessThan(passBox.x + passBox.width / 2);
  // Text keeps clear of the eye: the left padding is at least the button width.
  const paddingLeft = await password.evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft));
  expect(paddingLeft).toBeGreaterThanOrEqual(eye.width);
});

test('logout from the top-bar user menu (computers; a phone has it at the end of the menu)', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the top-bar user button is on computers only (2026-12-02)');
  await page.goto('/login');
  await page.getByLabel('שם מלא').fill(ADMIN.fullName);
  await page.getByLabel('סיסמה', { exact: true }).fill(ADMIN.password);
  await page.getByRole('button', { name: 'כניסה' }).click();
  await expect(homeHeading(page)).toBeVisible();

  const menuButton = page.getByRole('button', { name: /תפריט החשבון/ });
  await expect(menuButton).toBeVisible();
  await menuButton.click();
  const menu = page.locator(`[id="${await menuButton.getAttribute('aria-controls')}"]`);
  await expect(menu.getByRole('link', { name: 'החלפת סיסמה' })).toBeVisible();
  await menu.getByRole('button', { name: 'יציאה', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'כניסה למערכת' })).toBeVisible();
});

test('"זכור אותי במכשיר הזה" keeps the login for 14 days', async ({ page, context }) => {
  await page.goto('/login');
  // Group 7 (2026-12-23): one short line – the server's REMEMBER_ME_DAYS (14) and the shared-computer warning.
  const hint = page.locator('#remember-hint');
  await expect(hint).toHaveText('מחובר/ת 14 יום. לא לסמן במחשב משותף.');
  const lineHeight = Number.parseFloat(await hint.evaluate((el) => getComputedStyle(el).lineHeight));
  expect((await hint.boundingBox())!.height).toBeLessThan(lineHeight * 1.5);
  await page.getByLabel('שם מלא').fill(ADMIN.fullName);
  await page.getByLabel('סיסמה', { exact: true }).fill(ADMIN.password);
  await page.getByRole('checkbox', { name: 'זכור אותי במכשיר הזה' }).check();
  await page.getByRole('button', { name: 'כניסה' }).click();
  await expect(homeHeading(page)).toBeVisible();

  const cookie = (await context.cookies()).find((c) => c.name === 'galgalook_rt')!;
  const daysLeft = (cookie.expires * 1000 - Date.now()) / 86_400_000;
  expect(daysLeft).toBeGreaterThan(13.9);
  expect(cookie.httpOnly).toBe(true);
});

test('phone: the logo in the top bar opens the full menu; the bottom bar stays', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone layout only');
  await page.goto('/login');
  await page.getByLabel('שם מלא').fill(ADMIN.fullName);
  await page.getByLabel('סיסמה', { exact: true }).fill(ADMIN.password);
  await page.getByRole('button', { name: 'כניסה' }).click();
  await expect(homeHeading(page)).toBeVisible();

  await expect(page.getByRole('navigation', { name: 'ניווט מהיר' })).toBeVisible();
  await page.getByRole('button', { name: /פתיחת התפריט/ }).click();
  const menu = page.getByRole('dialog', { name: 'תפריט' });
  await expect(menu.getByRole('link', { name: /כיסאות גלגלים/ })).toBeVisible();
  await expect(menu.getByRole('region', { name: 'החשבון שלי' })).toBeVisible();
  await menu.getByRole('link', { name: /כיסאות גלגלים/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'כיסאות גלגלים' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'ניווט מהיר' })).toBeVisible();
});
