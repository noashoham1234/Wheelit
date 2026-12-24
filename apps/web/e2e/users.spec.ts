import { expect, test, type Page } from '@playwright/test';
import { ADMIN, BOARD, forgetfulUser, homeHeading, loginViaApi, logoutAllUser, phoneMenuButton, PHYSIO, choose } from './fixtures.ts';

/** Logs in through the login form in a fresh page. */
async function loginWithForm(page: Page, fullName: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('שם מלא').fill(fullName);
  await page.getByLabel('סיסמה', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'כניסה' }).click();
}

test('manager: add a user (temporary password shown once), then deactivate; both appear in the log', async ({ page, browser, isMobile }, testInfo) => {
  test.skip(isMobile, 'user management is a computer-only screen');
  const fullName = `עובד חדש ${testInfo.project.name}`;
  await loginViaApi(page, ADMIN);
  await page.goto('/admin/users');
  await expect(page.getByRole('heading', { level: 1, name: 'ניהול משתמשים' })).toBeVisible();

  // Add.
  await page.getByRole('button', { name: 'הוספת משתמש' }).click();
  const add = page.getByRole('dialog', { name: 'הוספת משתמש' });
  await add.getByRole('button', { name: 'הוספה' }).click();
  await expect(add.getByText('יש להזין שם מלא')).toBeVisible();
  // The full name is the login name: an existing name is refused with a clear message.
  await add.getByLabel('שם מלא').fill(`  ${ADMIN.fullName} `);
  await add.getByRole('button', { name: 'הוספה' }).click();
  await expect(add.getByText('כבר קיים/ת עובד/ת בשם הזה')).toBeVisible();
  await add.getByLabel('שם מלא').fill(fullName);
  await add.getByLabel('טלפון נייד').fill('03-1234567');
  await add.getByRole('button', { name: 'הוספה' }).click();
  await expect(add.getByText('מספר טלפון נייד לא תקין')).toBeVisible();
  await add.getByLabel('טלפון נייד').fill('050-123-4567');
  await choose(add, 'תפקיד', 'פיזיותרפיסט/ית');
  await add.getByRole('button', { name: 'הוספה' }).click();

  const shown = page.getByRole('alertdialog', { name: 'המשתמש נוסף' });
  const temporaryPassword = (await shown.getByTestId('temporary-password').textContent())!.trim();
  expect(temporaryPassword).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
  // The name appears once.
  await expect(shown).toContainText(`הסיסמה הזמנית של ${fullName}`);
  await expect(shown).not.toContainText('השם לכניסה');
  // Ready-made message to the user's phone (the manager presses "send" in their own app):
  // one detail per line, bold (*…*) only in WhatsApp.
  const lines = (bold: (t: string) => string) =>
    [`שלום ${fullName},`, 'נפתח לך משתמש במערכת Wheelit!', `שם לכניסה: ${bold(fullName)}`, `סיסמה זמנית לכניסה: ${bold(temporaryPassword)}`, 'בכניסה הראשונה תתבקש/י לבחור סיסמה חדשה.', 'יום טוב 😊'].join('\n');
  const whatsapp = encodeURIComponent(lines((t) => `*${t}*`));
  const sms = encodeURIComponent(lines((t) => t));
  const waLink = shown.getByRole('link', { name: 'שליחה בוואטסאפ' });
  if (testInfo.project.name === 'phone') {
    // Phone: the WhatsApp app, and SMS.
    await expect(waLink).toHaveAttribute('href', `https://wa.me/972501234567?text=${whatsapp}`);
    await expect(shown.getByRole('link', { name: 'שליחה ב-SMS' })).toHaveAttribute('href', `sms:+972501234567?&body=${sms}`);
  } else {
    // Computer: WhatsApp Web directly; no SMS button (a computer has no SMS app).
    await expect(waLink).toHaveAttribute('href', `https://web.whatsapp.com/send?phone=972501234567&text=${whatsapp}`);
    await expect(shown.getByRole('link', { name: 'שליחה ב-SMS' })).toHaveCount(0);
  }
  // Clicking does not send anything: a clear note says so.
  await waLink.evaluate((a) => a.removeAttribute('target'));
  await waLink.evaluate((a) => a.setAttribute('href', '#'));
  await waLink.click();
  await expect(shown.getByText("לחצו 'שלח' בוואטסאפ כדי לשלוח.")).toBeVisible();
  // Computer: a "העתקה" button; the short note under it.
  await expect(shown.getByRole('button', { name: 'העתקה' })).toBeVisible();
  await expect(shown.getByText('הסיסמה מוצגת פעם אחת בלבד.')).toBeVisible();
  await shown.getByRole('button', { name: 'סיימתי' }).click();

  const row = page.getByRole('listitem').filter({ hasText: fullName });
  await expect(row).toContainText('סיסמה זמנית');
  await expect(row).toContainText('עדיין לא נכנס/ה');
  await expect(row).toContainText('050-123-4567');

  // The new user logs in with the temporary password → must choose a new one.
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await loginWithForm(otherPage, fullName, temporaryPassword);
  await expect(otherPage.getByRole('heading', { level: 1, name: 'בחירת סיסמה חדשה' })).toBeVisible();

  // Deactivate (with confirmation) → the other browser is logged out and cannot log in.
  await row.getByRole('button', { name: `פעולות עבור ${fullName}` }).click();
  await page.locator('[data-action-menu]').getByRole('button', { name: 'השבתה' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'השבתה' }).click();
  await expect(page.getByText(`${fullName} הושבת/ה.`)).toBeVisible();
  await choose(page, 'סטטוס', 'לא פעילים');
  await expect(page.getByRole('listitem').filter({ hasText: fullName })).toContainText('לא פעיל/ה');

  await loginWithForm(otherPage, fullName, temporaryPassword);
  await expect(otherPage.getByRole('alert')).toContainText('המשתמש הושבת');
  await other.close();

  // The log.
  await page.getByRole('tab', { name: 'יומן שינויים' }).click();
  const log = page.getByRole('region', { name: 'יומן שינויים' });
  await expect(log).toContainText(`${ADMIN.fullName} הוסיף/ה את ${fullName}`);
  await expect(log).toContainText(`${ADMIN.fullName} השבית/ה את ${fullName}`);

  // A deactivated user can be deleted (after the 4R review): gone from the list, the log keeps the name.
  await page.getByRole('tab', { name: 'משתמשים' }).click();
  await choose(page, 'סטטוס', 'לא פעילים');
  await page.getByRole('listitem').filter({ hasText: fullName }).getByRole('button', { name: `פעולות עבור ${fullName}` }).click();
  await page.locator('[data-action-menu]').getByRole('button', { name: 'מחיקה' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'מחיקה' }).click();
  await expect(page.getByText(`${fullName} נמחק/ה.`)).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: fullName })).toHaveCount(0);
  await page.getByRole('tab', { name: 'יומן שינויים' }).click();
  await expect(log).toContainText(`${ADMIN.fullName} מחק/ה את ${fullName}`);
});

test('manager cannot deactivate or change the role of themselves (shown with the reason)', async ({ page, isMobile }) => {
  test.skip(isMobile, 'user management is a computer-only screen');
  await loginViaApi(page, ADMIN);
  await page.goto('/admin/users');
  const me = page.getByRole('listitem').filter({ hasText: '(את/ה)' });
  await me.getByRole('button', { name: /פעולות עבור/ }).click();
  // The menu opens above everything (a portal), not inside the row.
  const menu = page.locator('[data-action-menu]');
  await expect(menu.getByRole('button', { name: /השבתה/ })).toBeDisabled();
  await expect(menu.getByText('אי אפשר להשבית את עצמך')).toBeVisible();
  await expect(menu.getByRole('button', { name: 'מחיקה' })).toHaveCount(0);
  await menu.getByRole('button', { name: 'עריכת פרטים ותפקיד' }).click();
  const edit = page.getByRole('dialog', { name: /עריכת/ });
  await expect(edit.getByLabel('תפקיד')).toBeDisabled();
  await expect(edit.getByText('אי אפשר לשנות את התפקיד של עצמך.')).toBeVisible();
});

test('physiotherapist: no user management, no requests screen, no institution settings (menu hidden, page refused)', async ({ page, isMobile }) => {
  test.skip(isMobile, 'computer-only screens (hidden on phones anyway)');
  await loginViaApi(page, PHYSIO);
  await page.goto('/');
  await expect(homeHeading(page)).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'ניווט ראשי' }).filter({ visible: true });
  await expect(nav.getByRole('link', { name: /כיסאות גלגלים/ })).toBeVisible();
  for (const name of [/ניהול משתמשים/, /בקשות לכיסאות/, /הגדרות מוסד/]) await expect(nav.getByRole('link', { name })).toHaveCount(0);
  for (const path of ['/requests', '/admin/institution']) {
    await page.goto(path);
    await expect(page.getByText('אין לך הרשאה לצפות בעמוד הזה.'), path).toBeVisible();
  }

  await page.goto('/admin/users');
  await expect(page.getByText('אין לך הרשאה לצפות בעמוד הזה.')).toBeVisible();
});

test('management: view-only on chairs (actions not shown), may manage users', async ({ page, isMobile }) => {
  test.skip(isMobile, 'user management is a computer-only screen');
  await loginViaApi(page, BOARD);
  await page.goto('/wheelchairs');
  await expect(page.getByRole('heading', { level: 1, name: 'כיסאות גלגלים' })).toBeVisible();
  // Management may ADD chairs (2026-12-15): the list's "הוספת כיסאות" + the menu item; no other chair action.
  await expect(page.getByRole('button', { name: /הוספת כיסא/ })).toHaveCount(0);
  await expect(page.locator('[data-header-main]').getByRole('link', { name: 'הוספת כיסאות' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'ניווט ראשי' }).getByRole('link', { name: 'הוספת כיסאות' })).toBeVisible();
  // No selection for QR labels either (management cannot print).
  await expect(page.locator('[data-selection-mode]')).toHaveCount(0);
  // No greyed-out buttons and no "no permission" hints anywhere (decided 2026-11-29).
  await expect(page.getByText(/הרשאת צפייה בלבד|מותרת רק ל|אין לך הרשאה לפעולה/)).toHaveCount(0);
  await page.goto('/wheelchairs/new');
  await expect(page.getByText('אין לך הרשאה לצפות בעמוד הזה.')).toBeVisible();
  await page.goto('/admin/users');
  await expect(page.getByRole('heading', { level: 1, name: 'ניהול משתמשים' })).toBeVisible();
});

test('"יציאה מכל המכשירים" from the top-bar menu ends the other devices too', async ({ page, browser }, testInfo) => {
  const user = logoutAllUser(testInfo);
  const otherContext = await browser.newContext();
  const other = await otherContext.newPage();
  await loginViaApi(other, user);
  await other.goto('/');
  await expect(homeHeading(other)).toBeVisible();

  await loginViaApi(page, user);
  await page.goto('/');
  await expect(homeHeading(page)).toBeVisible();
  // Computers: the top-bar user menu; phones: the end of the menu (2026-12-02).
  const top = page.getByRole('button', { name: /תפריט החשבון/ });
  if (await top.isVisible()) await top.click();
  else await phoneMenuButton(page).click();
  await page.getByRole('button', { name: 'יציאה מכל המכשירים' }).filter({ visible: true }).first().click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'יציאה מכל המכשירים' }).click();
  await expect(page.getByText('יצאת מכל המכשירים.')).toBeVisible();

  // The other device is logged out at its next request.
  await other.reload();
  await expect(other.getByRole('heading', { level: 1, name: 'כניסה למערכת' })).toBeVisible();
  await otherContext.close();
});

test('"שכחתי סיסמה": the same answer for any name; the manager gets a bell notification that opens the reset', async ({ page, browser }, testInfo) => {
  const user = forgetfulUser(testInfo);
  await page.goto('/login');
  await page.getByRole('link', { name: 'שכחתי סיסמה' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'שכחתי סיסמה' })).toBeVisible();
  await page.getByLabel('שם מלא').fill(`  ${user.fullName} `);
  await page.getByRole('button', { name: 'שליחת בקשה' }).click();
  await expect(page.getByText('הבקשה נשלחה למנהל/ת. תקבל/י סיסמה זמנית בהודעה.')).toBeVisible();
  // An unknown name gets exactly the same answer.
  await page.goto('/forgot-password');
  await page.getByLabel('שם מלא').fill('אין עובד בשם הזה');
  await page.getByRole('button', { name: 'שליחת בקשה' }).click();
  await expect(page.getByText('הבקשה נשלחה למנהל/ת. תקבל/י סיסמה זמנית בהודעה.')).toBeVisible();

  const managerContext = await browser.newContext();
  const manager = await managerContext.newPage();
  await loginViaApi(manager, ADMIN);
  await manager.goto('/wheelchairs');
  await manager.getByRole('button', { name: /^התראות, \d+ חדשות$/ }).click();
  const bell = manager.getByRole('region', { name: 'התראות' });
  const item = bell.getByRole('listitem').filter({ hasText: `${user.fullName} ביקש/ה איפוס סיסמה` });
  await item.getByRole('button', { name: 'איפוס סיסמה' }).click();
  // The reset happens right from the bell (also on a phone, where user management is not shown).
  const confirm = manager.getByRole('alertdialog', { name: `איפוס הסיסמה של ${user.fullName}` });
  await confirm.getByRole('button', { name: 'איפוס הסיסמה' }).click();
  const shown = manager.getByRole('alertdialog', { name: 'הסיסמה אופסה' });
  await expect(shown).toContainText(`הסיסמה הזמנית של ${user.fullName}`);
  // The reset message wording.
  await expect(shown.getByRole('link', { name: 'שליחה בוואטסאפ' })).toHaveAttribute('href', new RegExp(encodeURIComponent('הסיסמה שלך במערכת Wheelit אופסה.')));
  if (testInfo.project.name === 'phone') {
    // Phone: tap the password to copy it (no "העתקה" button), "הסיסמה הועתקה" for a moment.
    await managerContext.grantPermissions(['clipboard-read', 'clipboard-write']);
    await expect(shown.getByRole('button', { name: 'העתקה' })).toHaveCount(0);
    await expect(shown.getByText('לחיצה להעתקה')).toBeVisible();
    await shown.getByRole('button', { name: /^העתקת הסיסמה / }).click();
    await expect(manager.getByText('הסיסמה הועתקה.')).toBeVisible();
    // The password on one line; the two "שליחה" buttons side by side.
    const password = (await shown.getByTestId('temporary-password').boundingBox())!;
    expect(password.height).toBeLessThan(40);
    const wa = (await shown.getByRole('link', { name: 'שליחה בוואטסאפ' }).boundingBox())!;
    const sms = (await shown.getByRole('link', { name: 'שליחה ב-SMS' }).boundingBox())!;
    expect(Math.abs(wa.y - sms.y)).toBeLessThan(2);
    await expect(shown.getByRole('link', { name: 'שליחה בוואטסאפ' })).toHaveText('שליחה');
  }
  await shown.getByRole('button', { name: 'סיימתי' }).click();
  // Handled: no unread request left in the bell.
  await expect(manager.getByRole('button', { name: 'התראות' })).toBeVisible();
  await managerContext.close();
});
