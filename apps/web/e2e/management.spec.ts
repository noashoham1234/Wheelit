import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { BOARD, choose, loginViaApi, phoneMenuButton, PHYSIO, SENIOR } from './fixtures.ts';

/**
 * Management (user, 2026-12-15): the first screen is the dashboard (computer and phone); "ראשי" = לוח
 * בקרה · פניות לפיזיותרפיה · כיסאות גלגלים · מחלקות (also the phone bottom bar); "ספירת מלאי" is not
 * there at all – not in the menu, and a direct address shows "אין הרשאה" (the server refuses too).
 */

test('management: the dashboard first, its own menu order, no "ספירת מלאי"', async ({ page, isMobile }) => {
  await loginViaApi(page, BOARD);
  await page.goto('/');
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('לוח בקרה');
  // The dashboard of "מנהל/ת מוסד" (2026-12-17): five numbers that add up, the two request cards, two charts.
  const number = async (label: string) => Number(await page.locator(`[data-number-card="${label}"] [data-number]`).textContent());
  await expect(page.locator('[data-management-dashboard]')).toBeVisible();
  // No "תמונת מצב · נכון ל…" line – the dashboard is always up to date (user, 2026-12-19).
  await expect(page.locator('[data-page-header]')).not.toContainText('תמונת מצב');
  await expect(page.locator('[data-view-only]')).toHaveCount(0);
  expect((await number('בשימוש')) + (await number('פנויים')) + (await number('בתיקון'))).toBe(await number('כיסאות במוסד'));
  expect(await number('כיסאות פרטיים')).toBeLessThanOrEqual(await number('כיסאות במוסד'));
  for (const title of ['פניות לפיזיותרפיה · הרבעון', /^בקשות לכיסאות חדשים/, 'כיסאות לפי מחלקה', /^נקנו מול הוצאו משימוש · \d{4}$/]) {
    await expect(page.getByRole('heading', { level: 2, name: title })).toBeVisible();
  }
  await expect(page.getByRole('link', { name: 'לכל הפניות' })).toHaveAttribute('href', '/physio-requests');
  await expect(page.locator('[data-panel="requests"]').getByRole('link', { name: 'הוספת כיסאות' })).toHaveAttribute('href', '/wheelchairs/add');
  // Never a patient: the demo patients are all called "הדגמה".
  await expect(page.locator('main')).not.toContainText('הדגמה מטופל');
  await page.locator('[data-panel="physio"]').getByRole('button', { name: 'פנייה חדשה' }).click();
  await expect(page.getByRole('dialog', { name: 'לאיזה מטופל/ת?' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // The first screen has no "חזרה".
  await expect(page.locator('[data-back-button]')).toHaveCount(0);
  // Nothing sticks out sideways on the phone; no WCAG 2.0 AA violation (the dashboard opens on a phone now).
  await page.waitForLoadState('networkidle');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  if (process.env.SCREENSHOTS_DIR) await page.screenshot({ path: `${process.env.SCREENSHOTS_DIR}/management-dashboard-${isMobile ? 'phone' : 'computer'}.png`, fullPage: true });

  if (isMobile) {
    const bar = page.getByRole('navigation', { name: 'ניווט מהיר' });
    // Three buttons after "תפריט" (2026-12-15); "מחלקות" and the rest are in the menu.
    await expect(bar.getByRole('listitem')).toHaveText(['תפריט', 'לוח בקרה', 'פניות לפיזיותרפיה', 'כיסאות גלגלים']);
    // The bar fits: every button inside the window.
    const width = page.viewportSize()!.width;
    for (const box of await bar.getByRole('listitem').evaluateAll((items) => items.map((i) => i.getBoundingClientRect().toJSON() as DOMRect))) {
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(width + 1);
    }
    await phoneMenuButton(page).click();
  }
  const nav = page.getByRole('navigation', { name: 'ניווט ראשי' });
  const main = nav.getByRole('list', { name: 'ראשי' }).getByRole('link');
  // The approved mockup (2026-12-17): ראשי = לוח בקרה · פניות; כלים = הוספת כיסאות · כיסאות גלגלים · מחלקות; ניהול = דוחות · משתמשים · הגדרות מוסד.
  await expect(main).toHaveText(['לוח בקרה', 'פניות לפיזיותרפיה']);
  await expect(nav.getByRole('list', { name: 'כלים' }).getByRole('link')).toHaveText(['הוספת כיסאות', 'כיסאות גלגלים', 'מחלקות']);
  for (const gone of ['בקשות לכיסאות', 'ציוד נלווה', 'תחזוקה']) await expect(nav.getByRole('link', { name: gone })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'ספירת מלאי' })).toHaveCount(0);
  await expect(nav.getByRole('list', { name: 'כלים' }).getByRole('link').first()).toHaveText('הוספת כיסאות');
  if (isMobile) await page.keyboard.press('Escape');

  await page.goto('/stocktake');
  await expect(page.getByText('אין הרשאה')).toBeVisible();
});

test('the physio manager: still "מחלקות" first and "ספירת מלאי" in the menu', async ({ page, isMobile }) => {
  await loginViaApi(page);
  await page.goto('/');
  await expect(page).toHaveURL(/\/locations$/);
  if (isMobile) await phoneMenuButton(page).click();
  await expect(page.getByRole('navigation', { name: 'ניווט ראשי' }).getByRole('link', { name: 'ספירת מלאי' })).toBeVisible();
});

test('management adds chairs (2026-12-15): from the menu, institution chairs by hand – no private chair, no printing, no stocktake', async ({ page, isMobile }) => {
  await loginViaApi(page, BOARD);
  await page.goto('/dashboard');
  if (isMobile) await phoneMenuButton(page).click();
  const menu = isMobile ? page.getByRole('dialog', { name: 'תפריט' }) : page.getByRole('navigation', { name: 'ניווט ראשי' });
  await menu.getByRole('link', { name: 'הוספת כיסאות' }).click();
  await expect(page.getByRole('heading', { name: 'הוספת כיסאות', level: 1 })).toBeVisible();
  // Institution chairs only: no "של מי הכיסא", no single-chair form link.
  await expect(page.locator('[data-addition-ownership]')).toHaveCount(0);
  await expect(page.getByRole('link', { name: /הוספת כיסא בודד/ })).toHaveCount(0);
  const line = page.locator('[data-addition-line="0"]');
  await choose(line, 'דגם', 'כיסא ממונע', { exact: true });
  await choose(line, 'מידה', '51X40', { exact: true });
  await page.getByRole('radio', { name: 'מחסן קומת כניסה' }).check();
  await page.getByRole('button', { name: 'הוספת כיסא אחד' }).click();
  await expect(page.getByRole('heading', { name: 'נוסף כיסא אחד', level: 1 }).or(page.getByRole('heading', { name: /^נוספ/, level: 1 }))).toBeVisible();
  await expect(page.locator('[data-addition-codes]')).toContainText('WC-');
  // Printing is not theirs: no button.
  await expect(page.getByRole('button', { name: 'הדפסת ברקודים' })).toHaveCount(0);
  // "פניות לפיזיותרפיה": no "רק שלי" for management.
  await page.goto('/physio-requests');
  await expect(page.getByRole('heading', { level: 1, name: 'פניות לפיזיותרפיה' })).toBeVisible();
  await expect(page.locator('[data-physio-mine]')).toHaveCount(0);
});

test('"הנהלה בכירה" (2026-12-17): the dashboard first, only לוח בקרה · דוחות, no patient data anywhere – also in the server', async ({ page, isMobile }) => {
  await loginViaApi(page, SENIOR);
  await page.goto('/');
  await expect(page).toHaveURL(/\/dashboard$/);
  // Only the five numbers and the two charts, view only.
  await expect(page.locator('[data-view-only]')).toHaveText('תצוגה בלבד · ללא פרטי מטופלים');
  await expect(page.locator('[data-number-card]')).toHaveCount(5);
  await expect(page.locator('[data-panel]')).toHaveCount(2);
  await expect(page.locator('main').getByRole('button')).toHaveCount(0);
  await expect(page.locator('main').getByRole('link')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  if (process.env.SCREENSHOTS_DIR) await page.screenshot({ path: `${process.env.SCREENSHOTS_DIR}/senior-dashboard-${isMobile ? 'phone' : 'computer'}.png`, fullPage: true });
  if (isMobile) await phoneMenuButton(page).click();
  const menu = isMobile ? page.getByRole('dialog', { name: 'תפריט' }) : page.getByRole('navigation', { name: 'ניווט ראשי' });
  // "דוחות" is a computer screen (every role) – on a phone only the dashboard.
  await expect(menu.getByRole('list', { name: 'ראשי' }).getByRole('link')).toHaveText(isMobile ? ['לוח בקרה'] : ['לוח בקרה', 'דוחות']);
  if (isMobile) await page.keyboard.press('Escape');
  // Every other screen: "אין הרשאה".
  for (const path of ['/locations', '/wheelchairs', '/physio-requests', '/admin/users']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: 'אין הרשאה' }), path).toBeVisible();
    await expect(page.getByRole('link', { name: 'חזרה ללוח הבקרה' })).toBeVisible();
  }
  // The server refuses the data itself (not only the screens).
  const login = await page.request.post('/api/v1/auth/login', { headers: { 'x-galgalook-client': 'web' }, data: { fullName: SENIOR.fullName, password: SENIOR.password } });
  const headers = { 'x-galgalook-client': 'web', Authorization: `Bearer ${(await login.json()).accessToken}` };
  for (const api of ['/api/v1/patients', '/api/v1/wheelchairs', '/api/v1/places', '/api/v1/physio-requests', '/api/v1/chair-requests']) {
    expect((await page.request.get(api, { headers })).status(), api).toBe(403);
  }
  expect((await page.request.get('/api/v1/reports?kind=inventory&year=2026&period=q1&includeNames=1', { headers })).status()).toBe(403);
  // Reports without "כולל שמות מטופלים" (a computer screen).
  if (!isMobile) {
    await page.goto('/reports');
    await expect(page.locator('main [data-report-table]').first()).toBeVisible();
    await expect(page.locator('[data-report-names]')).toHaveCount(0);
    // Even a hand-written address does not bring the names in.
    await page.goto('/reports?kind=inventory&names=1');
    await expect(page.locator('main [data-report-table]').first()).toBeVisible();
    await expect(page.locator('[data-report-names-warning]')).toHaveCount(0);
  }
});

test('the chairs to order on the dashboard of "מנהל/ת מוסד" (2026-12-17): model, size, department, reason, days – never the patient', async ({ page, isMobile }) => {
  const login = await page.request.post('/api/v1/auth/login', { headers: { 'x-galgalook-client': 'web' }, data: { fullName: PHYSIO.fullName, password: PHYSIO.password } });
  const headers = { 'x-galgalook-client': 'web', Authorization: `Bearer ${(await login.json()).accessToken}` };
  const catalogs = await (await page.request.get('/api/v1/catalogs', { headers })).json();
  const post = async (path: string, data: object) => {
    const res = await page.request.post(`/api/v1${path}`, { headers, data });
    expect(res.status(), await res.text()).toBeLessThan(400);
    return res.json();
  };
  const unique = `${isMobile ? 'טלפון' : 'מחשב'} ${Date.now() % 100000}`;
  const patient = await post('/patients', {
    firstName: `סודי ${unique}`,
    lastName: 'ללוח',
    departmentId: catalogs.departments.find((d: { name: string }) => d.name === 'טופז').id,
    active: true,
    allowDuplicateName: true,
  });
  const request = await post('/chair-requests', {
    patientId: patient.id,
    modelId: catalogs.models.find((m: { name: string }) => m.name === 'כורסא גריאטרית מרופדת').id,
    seatSizeId: catalogs.seatSizes.find((s: { widthCm: number }) => s.widthCm === 60).id,
    note: `כיסא קיים הוצא משימוש ${unique}`,
  });

  await loginViaApi(page, BOARD);
  await page.goto('/dashboard');
  const panel = page.locator('[data-panel="requests"]');
  await expect(panel).toBeVisible();
  // The longest waiting first: a new one may be behind "הצגת כל הבקשות".
  const more = panel.getByRole('button', { name: /^הצגת כל הבקשות/ });
  if (await more.count()) await more.click();
  const row = panel.locator('[data-chair-request]').filter({ hasText: unique });
  await expect(row).toContainText('כורסא גריאטרית מרופדת · 60X45');
  await expect(row).toContainText('טופז');
  await expect(row).toContainText('פחות מיום');
  await expect(page.locator('main')).not.toContainText(`סודי ${unique}`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  if (process.env.SCREENSHOTS_DIR) await page.screenshot({ path: `${process.env.SCREENSHOTS_DIR}/management-requests-${isMobile ? 'phone' : 'computer'}.png`, fullPage: true });

  // Leave nothing waiting for the other tests.
  await post(`/chair-requests/${request.id}/status`, { status: 'cancelled' });
});
