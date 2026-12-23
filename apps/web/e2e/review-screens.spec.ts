import { expect, test, type Page } from '@playwright/test';
import { ADMIN, BOARD, loginViaApi, PHYSIO, openPatient, choose } from './fixtures.ts';

/**
 * A screenshot tour of the Phase 4 screens and dialogs, on the computer AND the
 * phone, for a visual check (no text out of its box, no hidden buttons, one
 * scroll bar). Runs only with SCREENSHOTS_DIR set, e.g.
 *   $env:SCREENSHOTS_DIR = "C:\temp\shots"; npx playwright test -c apps/web/playwright.config.ts review-screens
 */
const dir = process.env.SCREENSHOTS_DIR;
test.skip(!dir, 'only for the screenshot tour (SCREENSHOTS_DIR)');
test.setTimeout(240_000);

test('assignment screens and dialogs', async ({ page }, testInfo) => {
  const project = testInfo.project.name;
  let n = 0;
  const shot = async (name: string, fullPage = false) => {
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${dir}/${project}-${String(++n).padStart(2, '0')}-${name}.png`, fullPage });
  };
  const api = async <T>(method: 'get' | 'post', path: string, data?: object): Promise<T> => {
    const login = await page.request.post('/api/v1/auth/login', {
      headers: { 'x-galgalook-client': 'web' },
      data: { fullName: ADMIN.fullName, password: ADMIN.password },
    });
    const headers = { 'x-galgalook-client': 'web', Authorization: `Bearer ${(await login.json()).accessToken}` };
    const res = await page.request[method](`/api/v1${path}`, { headers, data });
    expect(res.status(), await res.text()).toBeLessThan(400);
    return (await res.json()) as T;
  };
  if (project === 'desktop') await page.setViewportSize({ width: 1280, height: 760 });

  const catalogs = await api<{ departments: Array<{ id: string; name: string }> }>('get', '/catalogs');
  const patient = await api<{ id: string }>('post', '/patients', {
    firstName: `צילום ${project}`,
    lastName: 'סקירה',
    departmentId: catalogs.departments.find((d) => d.name === 'ספיר')!.id,
    active: true,
    allowDuplicateName: true,
  });
  await loginViaApi(page, ADMIN);
  const open = (p: Page) => p.getByRole('dialog');
  // The two projects run at the same time: each takes other chairs.
  const pick = project === 'phone' ? 4 : 0;

  // Patient page + assign dialog (pick, confirm, done).
  await page.goto(`/patients/${patient.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('סקירה');
  await shot('patient-page', true);
  await page.locator('[data-main-action="assign"]').click();
  // Nothing known about the patient yet: every free chair in one list.
  await expect(open(page).locator('[data-flow-chair]').first()).toBeVisible();
  await shot('assign-pick');
  await open(page).locator('[data-flow-chair]').nth(pick).click();
  await open(page).locator('[data-flow-next]').click();
  await shot('assign-review');
  await open(page).getByRole('button', { name: 'שמירה', exact: true }).click();
  await expect(page.getByTestId('toasts').locator('[data-toast]')).toHaveCount(1);
  await shot('assign-done-first-chair-toast');
  await shot('patient-page-with-chair', true);

  // Replace (pick, old chair, done) and return (fields, error, done).
  await page.locator('[data-chair-action="replace"]').click();
  await expect(open(page).locator('[data-flow-chair], [data-flow-folded]').first()).toBeVisible();
  await shot('replace-pick');
  // Few exact matches: the rest of the free chairs are folded.
  const rest = open(page).locator('[data-flow-folded="rest"] button');
  if (await rest.count()) await rest.first().click();
  await open(page).locator('[data-flow-chair]').nth(pick).click();
  await open(page).locator('[data-flow-next]').click();
  await open(page).locator('[data-flow-choice="storage"]').click();
  await open(page).getByRole('radio', { name: 'מחסן קומת כניסה' }).check();
  await shot('replace-old-chair');
  await open(page).locator('[data-flow-next]').click();
  await shot('replace-review');
  await open(page).getByRole('button', { name: 'שמירה', exact: true }).click();
  await expect(page.getByTestId('toasts')).toContainText('להעביר את כרטיס השם.');
  await shot('replace-done-toast');
  await page.locator('[data-chair-action="return"]').first().click();
  await open(page).getByRole('button', { name: 'החזרה', exact: true }).click();
  await shot('return-missing-fields');
  await open(page).getByRole('radio', { name: 'מחסן מבואה' }).check();
  await open(page).getByRole('radio', { name: 'צריך תיקון' }).check();
  await shot('return-filled');
  await open(page).getByRole('button', { name: 'החזרה', exact: true }).click();
  await expect(page.getByTestId('toasts')).toContainText('להוריד את כרטיס השם.');
  await shot('return-done-toast');
  await shot('patient-page-history', true);

  // Chair page (assigned + free), places.
  await page.goto('/wheelchairs?q=WC-1');
  await page.getByRole('link', { name: /WC-1/ }).first().click();
  await shot('chair-page-assigned', true);
  // Any free chair (the other project may have just taken WC-3).
  await page.goto('/wheelchairs?status=available');
  await page.locator('main a[href^="/wheelchairs/"]', { hasText: /WC-\d+ – פנוי/ }).first().click();
  await page.getByRole('button', { name: 'שיוך למטופל/ת' }).click();
  await expect(open(page).locator('[data-flow-patient]').first()).toBeVisible();
  await shot('assign-from-chair-pick-patient');
  await page.keyboard.press('Escape');
  await page.goto('/locations');
  await shot('locations', true);
  await page.getByRole('link', { name: 'ספיר', exact: true }).click();
  await expect(page.locator('[data-patient-card]').first()).toBeVisible();
  await shot('department-page', true);
  await page.goto('/locations');
  await page.getByRole('link', { name: 'מחסן פיזיותרפיה', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'הכיסאות במחסן' })).toBeVisible();
  await shot('storage-page', true);
});

/**
 * Every role on the main screens: forbidden actions are simply not shown – no
 * greyed-out permission buttons and no "no permission" hints (decided 2026-11-29).
 * Screenshots per role, and an automatic check of the hint texts on every screen.
 */
for (const [role, user] of [
  ['physio', PHYSIO],
  ['manager', ADMIN],
  ['board', BOARD],
] as const) {
  test(`no permission hints – ${role}`, async ({ page }, testInfo) => {
    const project = testInfo.project.name;
    if (project === 'desktop') await page.setViewportSize({ width: 1280, height: 900 });
    await loginViaApi(page, user);
    const screens: Array<[string, string]> = [
      ['chairs', '/wheelchairs'],
      ['locations', '/locations'],
      ['accessories', '/admin/accessories'],
      ['dashboard', '/dashboard'],
    ];
    let n = 0;
    const check = async (name: string) => {
      await page.waitForTimeout(400);
      await expect(page.getByText(/הרשאת צפייה בלבד|מותרת רק ל|אין לך הרשאה לפעולה/), `${role} ${name}`).toHaveCount(0);
      await page.screenshot({ path: `${dir}/roles-${project}-${role}-${String(++n).padStart(2, '0')}-${name}.png`, fullPage: true });
    };
    for (const [name, path] of screens) {
      await page.goto(path);
      await page.locator('h1').first().waitFor();
      await check(name);
    }
    // A chair page (assigned and free) and a patient page.
    await page.goto('/wheelchairs?q=WC-1');
    await page.getByRole('link', { name: /WC-1/ }).first().click();
    await check('chair-assigned');
    await page.goto('/wheelchairs?q=WC-3');
    await page.getByRole('link', { name: /WC-3/ }).first().click();
    await check('chair-free');
    await openPatient(page, 'הדגמה מטופל/ת 02');
    await check('patient');
    await page.goto('/locations');
    await page.getByRole('link', { name: 'אודם', exact: true }).click();
    await check('department');
  });
}

test('assignment board', async ({ page }, testInfo) => {
  const project = testInfo.project.name;
  if (project === 'desktop') await page.setViewportSize({ width: 1280, height: 800 });
  const shot = (name: string, fullPage = false) => page.screenshot({ path: `${dir}/board-${project}-${name}.png`, fullPage });
  await loginViaApi(page, ADMIN);
  // The board is inside each department page (2026-12-01).
  await page.goto('/locations');
  await page.getByRole('link', { name: 'אודם', exact: true }).click();
  await expect(page.locator('[data-patient-card]').first()).toBeVisible();
  await page.waitForTimeout(400);
  await shot('page');
  await shot('page-full', true);
  if (project === 'desktop') {
    // In the middle of a drag: the targets light up.
    const source = page.locator('[data-chair-chip]').first();
    const s = (await source.boundingBox())!;
    await page.mouse.move(s.x + s.width / 2, s.y + s.height / 2);
    await page.mouse.down();
    await page.mouse.move(s.x + 40, s.y + 40, { steps: 5 });
    const target = page.locator('[data-patient-card]').nth(2);
    const t = (await target.boundingBox())!;
    await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2, { steps: 10 });
    await shot('dragging');
    await page.keyboard.press('Escape');
    await page.mouse.up();
  } else {
    await page.locator('[data-patient-open]').first().click();
    await shot('patient-window');
  }
  await loginViaApi(page, BOARD);
  // The board is inside each department page (2026-12-01).
  await page.goto('/locations');
  await page.getByRole('link', { name: 'אודם', exact: true }).click();
  await expect(page.locator('[data-patient-card]').first()).toBeVisible();
  await page.waitForTimeout(400);
  await shot('management');
});

test('repairs', async ({ page }, testInfo) => {
  const project = testInfo.project.name;
  if (project === 'desktop') await page.setViewportSize({ width: 1280, height: 800 });
  const shot = (name: string, fullPage = false) => page.screenshot({ path: `${dir}/repairs-${project}-${name}.png`, fullPage });
  await loginViaApi(page, ADMIN);
  // A free chair of this project (desktop WC-3 area, phone further down the list).
  await page.goto('/wheelchairs?status=available');
  await page.getByRole('link', { name: /WC-\d+ – פנוי/ }).filter({ visible: true }).nth(project === 'phone' ? 3 : 1).click();
  // One click (2026-12-06): the message with "ביטול".
  await page.getByRole('button', { name: 'שליחה לתיקון' }).click();
  await page.getByTestId('toasts').getByRole('button', { name: 'ביטול' }).waitFor();
  await shot('send-to-repair-message');
  await page.goto('/maintenance');
  await shot('maintenance', true);
  await page.locator('[data-repair-row]').first().getByRole('button', { name: 'חזר מתיקון' }).click();
});

test('chair requests, the bell and the dashboard card', async ({ page }, testInfo) => {
  const project = testInfo.project.name;
  if (project === 'desktop') await page.setViewportSize({ width: 1280, height: 800 });
  const shot = (name: string, fullPage = false) => page.screenshot({ path: `${dir}/requests-${project}-${name}.png`, fullPage });
  const login = await page.request.post('/api/v1/auth/login', {
    headers: { 'x-galgalook-client': 'web' },
    data: { fullName: PHYSIO.fullName, password: PHYSIO.password },
  });
  const headers = { 'x-galgalook-client': 'web', Authorization: `Bearer ${(await login.json()).accessToken}` };
  const catalogs = await (await page.request.get('/api/v1/catalogs', { headers })).json();
  const model = catalogs.models.find((m: { name: string }) => m.name === 'כיסא ממונע');
  const size = catalogs.seatSizes.find((s: { widthCm: number; depthCm: number }) => (project === 'phone' ? s.widthCm === 51 : s.widthCm === 45 && s.depthCm === 45));
  const patient = await (
    await page.request.post('/api/v1/patients', {
      headers,
      data: { firstName: `צילום ${project}`, lastName: 'בקשות', departmentId: catalogs.departments[3].id, active: true, allowDuplicateName: true },
    })
  ).json();

  await loginViaApi(page, PHYSIO);
  await page.goto(`/patients/${patient.id}`);
  await page.getByRole('button', { name: 'בקשה לכיסא' }).click();
  const dialog = page.getByRole('dialog');
  await choose(dialog, 'דגם', model.name);
  await choose(dialog, 'מידה', `${size.widthCm}X${size.depthCm}`);
  await dialog.getByRole('radio', { name: '9', exact: true }).check({ force: true });
  await dialog.getByLabel(/הערה/).fill('משענת ראש');
  await shot('new-request');
  await dialog.getByRole('button', { name: 'שליחה', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await shot('patient-page', true);

  // A matching chair arrives → the bell.
  await page.request.post('/api/v1/wheelchairs', {
    headers,
    data: {
      modelId: model.id, seatSizeId: size.id, condition: 'ready',
      storageLocationId: catalogs.locations.find((l: { type: string }) => l.type === 'storage').id,
      manufacturer: '', serialNumber: '', acquisitionDate: '', footrestType: '', armrestType: '', accessoryIds: [], notes: '',
    },
  });
  // A physiotherapist has no requests screen (4R-a); the bell has the notice.
  await page.goto(`/patients/${patient.id}`);
  await page.getByRole('button', { name: /^התראות/ }).click();
  await expect(page.getByRole('region', { name: 'התראות' }).getByRole('listitem').first()).toBeVisible();
  await shot('bell');
  await page.keyboard.press('Escape');

  // The chair picker with the matching chairs first.
  await page.goto(`/patients/${patient.id}`);
  await page.locator('[data-main-action="assign"]').click();
  await expect(page.getByRole('dialog').locator('[data-flow-target]')).toBeVisible();
  await shot('picker-matching');
  await page.keyboard.press('Escape');

  // The manager: all requests grouped, the actions, the dashboard card.
  await loginViaApi(page, ADMIN);
  await page.goto('/requests');
  await expect(page.locator('[data-request-row]').first()).toBeVisible();
  await shot('requests-manager', true);
  await page.getByRole('button', { name: /^פעולות לבקשה של/ }).first().click();
  await shot('request-actions');
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'היסטוריה' }).click();
  await page.waitForLoadState('networkidle');
  await shot('requests-history', true);
  if (project === 'desktop') {
    await page.goto('/dashboard');
    await expect(page.getByRole('link', { name: /בקשות פתוחות/ }).first()).toBeVisible();
    await shot('dashboard', true);
  }
});

test('Phase 5 screens: adding chairs and the stocktake (computer), the stocktake (phone)', async ({ page }, testInfo) => {
  const project = testInfo.project.name;
  const shot = async (name: string, fullPage = false) => {
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${dir}/phase5-${project}-${name}.png`, fullPage });
  };
  await loginViaApi(page, ADMIN);
  await page.goto('/stocktake');
  await shot('stocktake-list', true);
  await page.goto('/wheelchairs/add');
  await shot('add-chairs', true);
  if (project === 'phone') return;
  await page.getByRole('button', { name: /^ייבוא מקובץ אקסל/ }).click();
  await shot('chair-import-dialog');
});
