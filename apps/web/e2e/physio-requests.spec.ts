import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { ADMIN, BOARD, loginViaApi, phoneMenuButton } from './fixtures.ts';

/**
 * "פניות לפיזיותרפיה" (2026-12-14): management sends (the patient is found while typing), the physio
 * manager gets it in the bell, moves it "בקשה" → "בטיפול" → "טופל" (+ a note), and the sender is told
 * of each step. Computer and phone; each project uses its own patient names.
 */
const word = (testInfo: TestInfo) => (testInfo.project.name === 'phone' ? 'טלפון' : 'מחשב');

async function newPatient(page: Page, firstName: string, lastName: string) {
  const login = await page.request.post('/api/v1/auth/login', {
    headers: { 'x-galgalook-client': 'web' },
    data: { fullName: ADMIN.fullName, password: ADMIN.password },
  });
  const headers = { 'x-galgalook-client': 'web', Authorization: `Bearer ${(await login.json()).accessToken}` };
  const catalogs = await (await page.request.get('/api/v1/catalogs', { headers })).json();
  const res = await page.request.post('/api/v1/patients', {
    headers,
    data: { firstName, lastName, departmentId: catalogs.departments.find((d: { name: string }) => d.name === 'יהלום').id, active: true, allowDuplicateName: true },
  });
  expect(res.status(), await res.text()).toBeLessThan(400);
  return (await res.json()) as { id: string; displayName: string };
}

async function openMenuItem(page: Page, isMobile: boolean, name: string) {
  if (!isMobile) return page.getByRole('navigation', { name: 'ניווט ראשי' }).getByRole('link', { name }).click();
  // Inside the opened menu (management also has the item in the bottom bar, behind the menu – 2026-12-15).
  await phoneMenuButton(page).click();
  await page.getByRole('dialog', { name: 'תפריט' }).getByRole('link', { name }).click();
}

/** "פנייה חדשה" → step 1 (type, pick) → "הבא" → step 2 (who asked, the text) → "שליחה". */
async function sendRequest(page: Page, typed: string, source: 'בן/בת משפחה' | 'מטפל/ת פרטי/ת', content: string, option?: number) {
  await page.locator('[data-header-main]').getByRole('button', { name: 'פנייה חדשה' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('[data-physio-step="1"]')).toHaveText('לאיזה מטופל/ת?');
  await dialog.getByLabel('חיפוש לפי שם פרטי או שם משפחה').fill(typed);
  if (option !== undefined) await dialog.locator('[data-physio-patient-option]').nth(option).click();
  await dialog.locator('[data-physio-next]').click();
  await expect(dialog.locator('[data-physio-step="2"]')).toHaveText('מי פנה ומה ביקשו?');
  await dialog.getByRole('radio', { name: source }).click();
  await dialog.getByLabel('תוכן הבקשה').fill(content);
  await dialog.locator('[data-physio-send]').click();
  await expect(page.getByTestId('toasts')).toContainText('הפנייה נשלחה.');
}

async function openBell(page: Page) {
  for (const x of await page.getByTestId('toasts').getByRole('button', { name: 'סגירת הודעה' }).all()) await x.click().catch(() => undefined);
  await page.getByRole('button', { name: /^התראות/ }).click();
  return page.getByRole('region', { name: 'התראות' });
}

test('management sends → the physio manager: bell, "קיבלתי – בטיפול", "טופל" + note → the sender is told', async ({ page, isMobile }, testInfo) => {
  const last = `פניות${word(testInfo)}${Date.now() % 100000}`;
  const patient = await newPatient(page, 'אורית', last);

  // Management: the menu item, "פנייה חדשה"; the patient is found while typing.
  await loginViaApi(page, BOARD);
  await page.goto('/locations');
  await openMenuItem(page, isMobile, 'פניות לפיזיותרפיה');
  await expect(page.getByRole('heading', { level: 1, name: 'פניות לפיזיותרפיה' })).toBeVisible();
  await page.locator('[data-header-main]').getByRole('button', { name: 'פנייה חדשה' }).click();
  const dialog = page.getByRole('dialog');
  // Step 1: "שלב 1 מתוך 2", the list at once (group 8, 2026-12-25), "הבא" only after a patient is chosen.
  await expect(dialog.locator('[data-physio-step="1"]')).toHaveText('לאיזה מטופל/ת?');
  await expect(dialog.locator('[data-flow-progress]')).toContainText('שלב 1 מתוך 2');
  await expect(dialog.locator('[data-physio-patient-option]').first()).toBeVisible();
  await expect(dialog.locator('[data-physio-next]')).toBeDisabled();
  // A full name with one match: marked by itself.
  await dialog.getByLabel('חיפוש לפי שם פרטי או שם משפחה').fill(`${last} אורית`);
  await expect(dialog.locator(`[data-physio-patient-option="${patient.displayName}"]`)).toHaveAttribute('aria-checked', 'true');
  await expect(dialog.locator(`[data-physio-patient-option="${patient.displayName}"]`)).toContainText(' · יהלום');
  await dialog.locator('[data-physio-next]').click();
  // Step 2: "פנייה עבור", "שינוי" back to step 1, then the missing parts are named.
  await expect(dialog.locator('[data-physio-step="2"]')).toHaveText('מי פנה ומה ביקשו?');
  await expect(dialog.locator('[data-flow-progress]')).toContainText('שלב 2 מתוך 2');
  await expect(dialog.locator('[data-physio-patient-found]')).toContainText(`פנייה עבור: ${patient.displayName} · יהלום`);
  await dialog.locator('[data-physio-change-patient]').click();
  await expect(dialog.locator('[data-physio-step="1"]')).toBeVisible();
  await dialog.locator('[data-physio-next]').click();
  await dialog.locator('[data-physio-send]').click();
  await expect(dialog.getByText('יש לבחור מי פנה')).toBeVisible();
  await expect(dialog.getByText('יש לכתוב את תוכן הבקשה')).toBeVisible();
  await dialog.getByRole('radio', { name: 'בן/בת משפחה' }).click();
  await dialog.getByLabel('תוכן הבקשה').fill('הבת מבקשת לבדוק את גובה משענות הרגליים');
  await dialog.locator('[data-physio-send]').click();
  await expect(page.getByTestId('toasts')).toContainText('הפנייה נשלחה.');
  const row = page.locator('[data-physio-request]').filter({ hasText: patient.displayName });
  await expect(row.locator('[data-physio-status="requested"]')).toHaveText('בקשה');
  await expect(row.locator('[data-physio-sent-by]')).toContainText(`נשלח על ידי ${BOARD.fullName}`);
  await expect(row.locator('[data-waiting-time]')).toContainText('מחכה');
  // Management cannot move the steps.
  await expect(row.locator('[data-physio-take]')).toHaveCount(0);

  // The physio manager: the bell → "לפנייה" → the request window (2026-12-15), the row marked behind it.
  await loginViaApi(page, ADMIN);
  await page.goto('/locations');
  const bell = await openBell(page);
  const notice = bell.getByRole('listitem').filter({ hasText: `פנייה חדשה לפיזיותרפיה: ${patient.displayName}` });
  await notice.getByRole('button', { name: 'לפנייה' }).click();
  await expect(page).toHaveURL(/\/physio-requests\?request=/);
  const requestWindow = page.getByRole('dialog', { name: new RegExp(`^פנייה \\d+ – ${patient.displayName}$`) });
  await expect(requestWindow.locator('[data-physio-step="requested"]')).toHaveAttribute('data-reached', 'yes');
  await expect(requestWindow.locator('[data-physio-step="requested"]')).toContainText('נשלחה');
  await expect(requestWindow.locator('[data-physio-step="in_progress"]')).toHaveAttribute('data-reached', 'no');
  await expect(page.locator('[data-physio-request][data-highlight]')).toContainText(patient.displayName);
  await requestWindow.locator('[data-physio-take]').click();
  await expect(page.getByTestId('toasts')).toContainText('סומן "בטיפול".');
  await expect(requestWindow.locator('[data-physio-step="in_progress"]')).toHaveAttribute('data-reached', 'yes');
  await expect(requestWindow.locator('[data-physio-status="in_progress"]').first()).toHaveText('בטיפול');
  await requestWindow.locator('[data-physio-finish]').click();
  const done = page.getByRole('dialog', { name: `טופל – ${patient.displayName}` });
  await done.getByLabel('מה נעשה? (רשות)').fill('הוגבהו המשענות');
  await done.locator('[data-physio-done-save]').click();
  await expect(page.getByTestId('toasts')).toContainText('סומן "טופל".');
  // Every step with its date in the window.
  await expect(requestWindow.locator('[data-physio-step="done"]')).toHaveAttribute('data-reached', 'yes');
  await expect(requestWindow.locator('[data-physio-step="done"]')).toContainText('הוגבהו המשענות');
  await expect(requestWindow.locator('[data-physio-step]').filter({ hasText: /\d{2}\/\d{2}\/\d{4}/ })).toHaveCount(3);
  await requestWindow.getByRole('button', { name: 'סגירה' }).click();
  await expect(requestWindow).toHaveCount(0);
  await expect(page).not.toHaveURL(/request=/);
  // Handled: it moved to "טופלו", with the note.
  await expect(page.locator('[data-physio-list="open"] [data-physio-request]').filter({ hasText: patient.displayName })).toHaveCount(0);
  await page.getByRole('tab', { name: 'טופלו' }).click();
  const handled = page.locator('[data-physio-list="done"] [data-physio-request]').filter({ hasText: patient.displayName });
  await expect(handled.locator('[data-physio-done]')).toContainText('הוגבהו המשענות');

  // The sender: ONE notice for the request (2026-12-15) – the last step as a tag, with the note; it opens the window.
  await loginViaApi(page, BOARD);
  await page.goto('/locations');
  const boardBell = await openBell(page);
  const notices = boardBell.getByRole('listitem').filter({ hasText: `הפנייה לגבי ${patient.displayName}` });
  await expect(notices).toHaveCount(1);
  await expect(notices.locator('[data-physio-status="done"]')).toHaveText('טופל');
  await expect(notices).toContainText('הוגבהו המשענות');
  await notices.getByRole('button', { name: 'לפנייה' }).click();
  const senderWindow = page.getByRole('dialog', { name: new RegExp(`^פנייה \\d+ – ${patient.displayName}$`) });
  await expect(senderWindow.locator('[data-physio-step][data-reached="yes"]')).toHaveCount(3);
  // A sender (management) cannot move the steps.
  await expect(senderWindow.locator('[data-physio-take], [data-physio-finish]')).toHaveCount(0);
  await senderWindow.getByRole('button', { name: 'סגירה' }).click();
  await page.goto('/physio-requests');
  await page.getByRole('tab', { name: 'טופלו' }).click();
  // No "רק שלי" for management (2026-12-15) – the handled request is in "טופלו".
  await expect(page.locator('[data-physio-mine]')).toHaveCount(0);
  await expect(page.locator('[data-physio-request]').filter({ hasText: patient.displayName })).toHaveCount(1);
});

test('two patients with the same name: the sender chooses; nobody found: a clear note', async ({ page }, testInfo) => {
  const last = `תאומים${word(testInfo)}${Date.now() % 100000}`;
  await newPatient(page, 'נועה', last);
  const second = await newPatient(page, 'נועה', last);
  await loginViaApi(page, BOARD);
  await page.goto('/physio-requests');
  await page.locator('[data-header-main]').getByRole('button', { name: 'פנייה חדשה' }).click();
  const dialog = page.getByRole('dialog');
  const field = dialog.getByLabel('חיפוש לפי שם פרטי או שם משפחה');
  // Nothing in the window moves while the results change (user, 2026-12-14; again 2026-12-25): the window's height is set when
  // it opens (the full list) – the field, the list box and the buttons keep their place and size, letter by letter, and when a
  // department is chosen.
  await expect(dialog.locator('[data-physio-patient-option]').first()).toBeVisible();
  await page.waitForTimeout(300);
  const boxes = async () => ({
    field: await field.boundingBox(),
    list: await dialog.locator('[data-physio-patient-list]').boundingBox(),
    next: await dialog.locator('[data-physio-next]').boundingBox(),
  });
  const before = await boxes();
  for (const typed of ['ה', 'הד', 'הדגמה', 'שםשלאקיים לגמרי', `${last} נ`]) {
    await field.fill(typed);
    await page.waitForTimeout(400);
    expect(await boxes(), typed).toEqual(before);
  }
  await field.fill('');
  await dialog.locator('[data-physio-departments] button').filter({ hasText: /^אודם$/ }).click();
  await page.waitForTimeout(400);
  expect(await boxes(), 'אודם').toEqual(before);
  await dialog.locator('[data-physio-departments] button').first().click();
  await field.fill('שםשלאקיים לגמרי');
  await expect(dialog.locator('[data-physio-patient-none]')).toHaveText('לא נמצא/ה מטופל/ת בשם הזה');
  // Two with the same name: none is chosen by itself; a tap chooses.
  await field.fill(`${last} נועה`);
  await expect(dialog.locator('[data-physio-patient-option]')).toHaveCount(2);
  await expect(dialog.locator('[data-physio-patient-option][aria-checked="true"]')).toHaveCount(0);
  await expect(dialog.locator('[data-physio-next]')).toBeDisabled();
  await dialog.locator('[data-physio-patient-option]').nth(1).click();
  await expect(dialog.locator('[data-physio-patient-option]').nth(1)).toHaveAttribute('aria-checked', 'true');
  expect(await boxes()).toEqual(before);
  await dialog.locator('[data-physio-next]').click();
  await dialog.getByRole('radio', { name: 'מטפל/ת פרטי/ת' }).click();
  await dialog.getByLabel('תוכן הבקשה').fill('המטפלת שואלת על תרגילים בחדר');
  await dialog.locator('[data-physio-send]').click();
  await expect(page.getByTestId('toasts')).toContainText('הפנייה נשלחה.');
  await expect(page.locator('[data-physio-request]').filter({ hasText: second.displayName }).first()).toContainText('מטפל/ת פרטי/ת');
});

test('at the patient: "פנייה פתוחה" until handled, and "היסטוריית פניות"; statistics; the report', async ({ page, isMobile }, testInfo) => {
  const last = `היסטוריה${word(testInfo)}${Date.now() % 100000}`;
  const patient = await newPatient(page, 'דליה', last);
  await loginViaApi(page, BOARD);
  await page.goto('/physio-requests');
  await sendRequest(page, `${last} דליה`, 'בן/בת משפחה', 'הבן מבקש לבדוק את הכרית');

  // The patient page: the tag and the history.
  await loginViaApi(page, ADMIN);
  await page.goto(`/patients/${patient.id}`);
  await expect(page.locator('[data-physio-open-tag]')).toContainText('פנייה פתוחה · בקשה');
  // A closed card with the number (2026-12-23).
  const history = page.locator('[data-physio-history]');
  await expect(history.locator('[data-fold-count]')).toHaveText('(1)');
  await history.locator('summary').click();
  await expect(history.locator('[data-physio-request]')).toHaveCount(1);
  await history.locator('[data-physio-finish]').click();
  await page.getByRole('dialog', { name: `טופל – ${patient.displayName}` }).locator('[data-physio-done-save]').click();
  await expect(page.getByTestId('toasts')).toContainText('סומן "טופל".');
  await expect(page.locator('[data-physio-open-tag]')).toHaveCount(0);
  await expect(history.locator('[data-physio-status="done"]')).toHaveText('טופל');

  // Statistics on the screen (this quarter has at least this one).
  await page.goto('/physio-requests');
  await page.locator('[data-physio-stats] summary').click();
  await expect(page.locator('[data-stat="handled"]')).not.toHaveText('0');
  // Simple charts (2026-12-15): by department, by who asked, the average time – each with a hidden table.
  const charts = page.locator('[data-physio-charts] [data-bar-chart]');
  await expect(charts).toHaveCount(3);
  await expect(page.locator('[data-bar-chart="לפי מי פנה"] [data-bar-row="בן/בת משפחה"]')).toContainText('%');
  await expect(page.locator('[data-bar-chart="טופלו לפי מחלקה"] table')).toHaveClass(/sr-only/);
  // The number stands out, its words are small.
  const [number, words] = await page.locator('[data-physio-stats-summary] > div').first().evaluate((box) => [
    parseFloat(getComputedStyle(box.querySelector('dd')!).fontSize),
    parseFloat(getComputedStyle(box.querySelector('dt')!).fontSize),
  ]);
  expect(number).toBeGreaterThan(words * 2);
  // Nothing sticks out sideways (phones too).
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

  // The report in "דוחות" (computers): the same charts in the preview and in print; the list without names
  // unless "כולל שמות מטופלים".
  if (!isMobile) {
    await page.goto('/reports?kind=physio_requests&period=year');
    await expect(page.locator('main [data-report-table="לפי מי פנה"]')).toContainText('בן/בת משפחה');
    await expect(page.locator('main [data-report-charts] [data-bar-chart]')).toHaveCount(3);
    await expect(page.locator('.print-root [data-report-charts] [data-bar-chart]')).toHaveCount(3);
    const list = page.locator('main [data-report-table="הפניות שטופלו בתקופה"]');
    await expect(list).not.toContainText(patient.displayName);
    await page.locator('[data-report-names]').click();
    await expect(list).toContainText(patient.displayName);
  }
});
