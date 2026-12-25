import { writeFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { ADMIN, BOARD, loginViaApi, phoneMenuButton } from './fixtures.ts';

/**
 * Phase 6c – accessibility. axe (WCAG 2.0 A + AA – the basis of the Israeli standard IS 5568) on
 * every screen, on a computer and on a phone, plus the main dialogs and menus. Any violation fails
 * the test with the rule, the element and the screen. `A11Y_REPORT=<file>` also writes them all.
 */

const TAGS = ['wcag2a', 'wcag2aa'];

interface Found {
  screen: string;
  rule: string;
  impact: string | null | undefined;
  help: string;
  targets: string[];
}

async function scan(page: Page, screen: string, found: Found[], include?: string) {
  await page.waitForLoadState('networkidle');
  let builder = new AxeBuilder({ page }).withTags(TAGS);
  if (include) builder = builder.include(include);
  const result = await builder.analyze();
  for (const v of result.violations) {
    found.push({ screen, rule: v.id, impact: v.impact, help: v.help, targets: v.nodes.slice(0, 5).map((n) => n.target.join(' ')) });
  }
}

async function ids(page: Page) {
  const login = await page.request.post('/api/v1/auth/login', {
    headers: { 'x-galgalook-client': 'web' },
    data: { fullName: ADMIN.fullName, password: ADMIN.password },
  });
  const headers = { 'x-galgalook-client': 'web', Authorization: `Bearer ${(await login.json()).accessToken}` };
  const chairs = await (await page.request.get('/api/v1/wheelchairs?status=assigned', { headers })).json();
  const patients = await (await page.request.get('/api/v1/patients', { headers })).json();
  const catalogs = await (await page.request.get('/api/v1/catalogs', { headers })).json();
  // A deactivated accessory, so "ציוד נלווה" is always checked with one (its row once failed the contrast rule).
  const accessories: Array<{ id: string; name: string; active: boolean }> = await (await page.request.get('/api/v1/accessories', { headers })).json();
  if (!accessories.some((a) => !a.active)) {
    const created: Array<{ id: string; name: string }> = await (
      await page.request.post('/api/v1/accessories', { headers, data: { name: `מושבת לבדיקת נגישות ${Date.now() % 100000}` } })
    ).json();
    // The other project may have created it at the same moment (409): then it already exists.
    const row = (Array.isArray(created) ? created : []).find((a) => a.name.startsWith('מושבת לבדיקת נגישות'));
    if (row) await page.request.patch(`/api/v1/accessories/${row.id}`, { headers, data: { active: false } });
  }
  return {
    chairId: chairs.items[0].id as string,
    patientId: patients[0].id as string,
    departmentId: catalogs.departments.find((d: { name: string }) => d.name === 'ספיר').id as string,
    storageId: catalogs.locations.find((l: { type: string }) => l.type === 'storage').id as string,
  };
}

function report(found: Found[], testInfo: TestInfo) {
  if (process.env.A11Y_REPORT) writeFileSync(`${process.env.A11Y_REPORT}-${testInfo.project.name}.json`, JSON.stringify(found, null, 2));
  expect(found.map((f) => `${f.screen}: ${f.rule} (${f.impact}) – ${f.help} → ${f.targets.join(' | ')}`)).toEqual([]);
}

test('no WCAG 2.0 AA violations on the screens before login', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'iphone', 'Chrome projects');
  const found: Found[] = [];
  for (const [screen, path] of [
    ['כניסה', '/login'],
    ['שכחתי סיסמה', '/forgot-password'],
    ['הצהרת נגישות', '/accessibility'],
  ] as const) {
    await page.goto(path);
    await page.locator('h1').first().waitFor();
    await scan(page, screen, found);
  }
  report(found, testInfo);
});

test('no WCAG 2.0 AA violations on any screen of the app (physio manager – sees every screen)', async ({ page, isMobile }, testInfo) => {
  test.skip(testInfo.project.name === 'iphone', 'Chrome projects');
  test.setTimeout(240_000);
  const { chairId, patientId, departmentId, storageId } = await ids(page);
  await loginViaApi(page, ADMIN);
  const found: Found[] = [];
  const screens: Array<[string, string]> = [
    ['מחלקות', '/locations'],
    ['דף מחלקה', `/locations/department/${departmentId}`],
    ['דף מחסן', `/locations/storage/${storageId}`],
    ['דף מטופל/ת', `/patients/${patientId}`],
    ['כיסאות גלגלים', '/wheelchairs'],
    ['דף כיסא', `/wheelchairs/${chairId}`],
    ['הוספת כיסא', '/wheelchairs/new'],
    ['עריכת כיסא', `/wheelchairs/${chairId}/edit`],
    ['הוספת כיסאות', '/wheelchairs/add'],
    ['הדפסה', '/labels'],
    ['ברקודים', `/labels?chairs=${chairId}`],
    ['כרטיסי שם', `/labels?patients=${patientId}`],
    ['בקשות לכיסאות', '/requests'],
    ['ציוד נלווה', '/admin/accessories'],
    ['תחזוקה', '/maintenance'],
    ['ספירת מלאי', '/stocktake'],
    ['החלפת סיסמה', '/change-password'],
  ];
  if (isMobile) screens.push(['סריקת ברקוד', '/scan']);
  else
    screens.push(
      ['לוח בקרה', '/dashboard'],
      ['דוחות', '/reports?kind=inventory&year=2026&period=year'],
      ['הגדרות מוסד', '/admin/institution'],
      ['ניהול משתמשים', '/admin/users'],
    );
  for (const [screen, path] of screens) {
    await page.goto(path);
    await page.locator('h1').first().waitFor();
    await scan(page, screen, found);
  }

  // Menus, the bell and a few dialogs.
  await page.goto('/locations');
  await page.locator('h1').first().waitFor();
  await page.getByRole('button', { name: /^התראות/ }).click();
  await scan(page, 'התראות', found);
  await page.keyboard.press('Escape');
  if (isMobile) {
    await phoneMenuButton(page).click();
    await scan(page, 'תפריט (טלפון)', found);
    await page.keyboard.press('Escape');
  }
  if (!isMobile) {
    // The top bar's user menu, open (2026-12-22: the account items and the accessibility statement on a computer).
    await page.getByRole('button', { name: /תפריט החשבון/ }).click();
    await scan(page, 'תפריט המשתמש (פס עליון)', found);
    await page.keyboard.press('Escape');
  }
  await page.goto(`/locations/department/${departmentId}`);
  // The place menu in the colored title (2026-12-22: editing a place moved here from "מחלקות").
  await page.locator('[data-place-menu]').getByRole('button').click();
  await scan(page, 'דף מחלקה – תפריט עריכה', found);
  await page.keyboard.press('Escape');
  await page.locator('[data-banner-action]').first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await scan(page, 'הוספת מטופל/ת (חלון)', found);
  await page.keyboard.press('Escape');
  await page.goto(`/patients/${patientId}`);
  await page.locator('h1').first().waitFor();
  if (!isMobile) {
    await page.goto('/admin/users');
    await page.getByRole('button', { name: 'הוספת משתמש' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await scan(page, 'הוספת משתמש (חלון)', found);
    await page.keyboard.press('Escape');
    await page.getByRole('tab', { name: 'יומן שינויים' }).click();
    await scan(page, 'יומן שינויים', found);
  }
  report(found, testInfo);
});

test('"הצהרת נגישות" is public, linked from the login screen and the menu; the coordinator comes from "הגדרות מוסד"', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the settings are one shared row – one project changes them');
  // Public: no login.
  await page.goto('/login');
  await page.getByRole('link', { name: 'הצהרת נגישות' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'הצהרת נגישות' })).toBeVisible();
  await expect(page.locator('[data-accessibility-statement]')).toContainText('תקן ישראלי 5568');

  await loginViaApi(page, ADMIN);
  await page.goto('/admin/institution');
  const card = page.locator('[data-accessibility-settings]');
  await card.getByLabel('שם רכז/ת הנגישות').fill('רכזת נגישות לבדיקה');
  await card.getByLabel('טלפון').fill('03-7654321');
  await card.getByLabel('דוא"ל').fill('nope');
  await page.getByRole('button', { name: 'שמירה' }).click();
  await expect(card.getByText('כתובת דוא"ל לא תקינה')).toBeVisible();
  await card.getByLabel('דוא"ל').fill('access@example.org');
  await page.getByRole('button', { name: 'שמירה' }).click();
  await expect(page.getByTestId('toasts')).toContainText('נשמר.');

  // On a computer: a small visible link at the bottom of the side bar (easy to find from every screen), and also in the
  // top bar's user menu (2026-12-22).
  await page.goto('/wheelchairs');
  const sideLink = page.getByRole('navigation', { name: 'ניווט ראשי' }).locator('xpath=ancestor::aside').getByRole('link', { name: 'הצהרת נגישות' });
  await expect(sideLink).toBeVisible();
  await page.getByRole('button', { name: /תפריט החשבון/ }).click();
  await expect(page.locator('header').getByRole('link', { name: 'הצהרת נגישות' })).toHaveAttribute('href', '/accessibility');
  await page.keyboard.press('Escape');
  await sideLink.click();
  const coordinator = page.locator('[data-coordinator]');
  await expect(coordinator).toContainText('רכזת נגישות לבדיקה');
  await expect(coordinator.getByRole('link', { name: '03-7654321' })).toHaveAttribute('href', 'tel:037654321');
  await expect(coordinator.getByRole('link', { name: 'access@example.org' })).toHaveAttribute('href', 'mailto:access@example.org');

  // Back to empty, for the other tests.
  await page.goto('/admin/institution');
  for (const label of ['שם רכז/ת הנגישות', 'טלפון', 'דוא"ל']) await card.getByLabel(label).fill('');
  await page.getByRole('button', { name: 'שמירה' }).click();
  await expect(page.getByTestId('toasts')).toContainText('נשמר.');
  await page.goto('/accessibility');
  await expect(page.locator('[data-no-coordinator]')).toBeVisible();
});

test('keyboard: the skip link comes first and moves to the content; Esc closes the bell and the focus goes back to it', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'iphone', 'Chrome projects');
  await loginViaApi(page, ADMIN);
  await page.goto('/wheelchairs');
  await page.locator('h1').first().waitFor();
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'דילוג לתוכן הראשי' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#main$/);
  expect(await page.evaluate(() => document.activeElement?.closest('main') !== null || document.activeElement?.id === 'main')).toBe(true);

  const bell = page.getByRole('button', { name: /^התראות/ });
  await bell.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('region', { name: 'התראות' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('region', { name: 'התראות' })).toBeHidden();
  await expect(bell).toBeFocused();
});

test('200% zoom (a computer window of 640 px – the same as 1280 px at 200%): nothing sticks out sideways on the main screens', async ({ page, isMobile }) => {
  test.skip(isMobile, 'a computer with the browser zoomed in');
  await page.setViewportSize({ width: 640, height: 500 });
  await loginViaApi(page, ADMIN);
  for (const path of ['/locations', '/wheelchairs', '/wheelchairs/add', '/labels', '/requests', '/maintenance', '/stocktake', '/accessibility']) {
    await page.goto(path);
    await page.locator('h1').first().waitFor();
    await page.waitForLoadState('networkidle');
    const out = await page.evaluate(() => {
      const width = document.documentElement.clientWidth;
      const scroller = (el: Element | null): boolean => {
        for (let e = el; e; e = e.parentElement) {
          const o = getComputedStyle(e).overflowX;
          if (o === 'auto' || o === 'scroll') return true;
        }
        return false;
      };
      return [...document.querySelectorAll('main *')]
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && (r.right > width + 1 || r.left < -1) && !el.closest('.sr-only') && !scroller(el.parentElement);
        })
        .slice(0, 3)
        .map((el) => `${el.tagName.toLowerCase()} "${(el.textContent ?? '').trim().slice(0, 30)}"`);
    });
    expect(out, path).toEqual([]);
  }
});

test('"one door" (2026-12-09): no WCAG 2.0 AA violations in the patient window, every step of the flow and "למי לשייך את [קוד]?"', async ({ page, isMobile }, testInfo) => {
  const { departmentId } = await ids(page);
  await loginViaApi(page, ADMIN);
  const found: Found[] = [];
  const cancel = async () => {
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  };

  // The department page: cards with the chair band and the main button (+ the free-chairs drawer on a computer).
  await page.goto(`/locations/department/${departmentId}`);
  await expect(page.locator('[data-patient-card]').first()).toBeVisible();
  if (!isMobile) await page.locator('[data-free-chairs-toggle]').click();
  await scan(page, 'דף מחלקה – כרטיסי מטופלים', found);

  // The patient window.
  await page.locator('[data-patient-open]').first().click();
  await expect(page.locator('[data-patient-window]')).toBeVisible();
  await scan(page, 'חלון המטופל/ת', found);
  await cancel();

  // A replacement: step 1 (the chairs), step 2 (the old chair + "מה יקרה:"). Nothing is saved.
  const withChair = page.locator('[data-patient-card]').filter({ has: page.locator('[data-chair-band="chair"][data-chair-state="ready"]') }).first();
  if (await withChair.count()) {
    await withChair.locator('[data-patient-open]').click();
    await page.locator('[data-chair-action="replace"]').click();
    const flow = page.getByRole('dialog');
    await expect(flow.locator('[data-flow-chair]').first()).toBeVisible();
    await scan(page, 'שיוך – בחירת כיסא', found);
    await flow.locator('[data-flow-chair]').first().click();
    await flow.locator('[data-flow-next]').click();
    await flow.locator('[data-flow-choice="storage"]').click();
    await scan(page, 'שיוך – מה עם הכיסא הקודם', found);
    // 2026-12-22: the storage rooms right under the choice, then "מה יקרה:" and "שמירה" (no review for one patient).
    await flow.locator('[data-storage-chips]').getByRole('radio').first().click();
    await expect(flow.locator('[data-flow-summary]')).toBeVisible();
    await scan(page, 'החלפה – מה יקרה', found);
    await cancel();
  }

  // A chair of another patient: "מה יהיה עם [שם]?".
  const assign = page.locator('[data-main-action="assign"]').first();
  if (await assign.count()) {
    await assign.click();
    const flow = page.getByRole('dialog');
    // 2026-12-22: "גם כיסאות אצל מטופלים" under the search adds them as the last group.
    await flow.locator('[data-flow-show-held]').click();
    await expect(flow.locator('[data-flow-show-held]')).toHaveAttribute('aria-pressed', 'true');
    const held = flow.locator('[data-flow-held] [data-flow-chair]').first();
    if (await held.count()) {
      await held.click();
      await flow.locator('[data-flow-next]').click();
      await expect(flow.locator('[data-flow-choice="wait"]')).toBeVisible();
      await scan(page, 'שיוך – כיסא של מטופל/ת אחר/ת', found);
    }
    await cancel();
  }

  // Chair first (the chair page of a free chair): "למי לשייך את [קוד]?".
  await page.goto('/wheelchairs?status=available');
  await page.locator('[data-chair-row]').filter({ has: page.getByText('זמין', { exact: true }) }).first().locator('a').click();
  await page.getByRole('button', { name: 'שיוך למטופל/ת' }).click();
  await expect(page.locator('[data-flow-chair-summary]')).toBeVisible();
  await expect(page.locator('[data-flow-patient]').first()).toBeVisible();
  await scan(page, 'למי לשייך את הכיסא', found);
  await cancel();
  report(found, testInfo);
});

test('review 2026-12-09: no WCAG 2.0 AA violations in selection mode, the print bar, the request dialog, a choice sheet and the main header buttons', async ({ page, isMobile }, testInfo) => {
  const { departmentId } = await ids(page);
  await loginViaApi(page, ADMIN);
  const found: Found[] = [];
  const closeAll = async () => {
    for (let i = 0; i < 3 && (await page.getByRole('dialog').count()) > 0; i += 1) await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  };

  // The department page in "מצב בחירה" with one patient chosen: the frame, the ✓ and the print bar.
  await page.goto(`/locations/department/${departmentId}`);
  await expect(page.locator('[data-patient-card]').first()).toBeVisible();
  await page.locator('[data-selection-mode]').click();
  await page.locator('[data-patient-open]').first().click();
  await expect(page.locator('[data-print-bar]')).toBeVisible();
  await scan(page, 'דף מחלקה – מצב בחירה', found);

  // The chair list in "מצב בחירה" with one chair chosen.
  await page.goto('/wheelchairs');
  await page.locator('[data-selection-mode]').click();
  await page.getByRole('button', { name: /^בחירת WC-/ }).first().click();
  await expect(page.locator('[data-print-bar]')).toBeVisible();
  await scan(page, 'כיסאות – מצב בחירה', found);

  // The request dialog: step 1 (the patient), step 2 (the chair) and, on a phone, the model sheet.
  await page.goto('/requests');
  await page.locator('[data-header-main]').getByRole('button', { name: 'בקשה חדשה' }).click();
  await expect(page.locator('[data-patient-choice]').first()).toBeVisible();
  await scan(page, 'בקשה לכיסא – שלב 1', found);
  await page.locator('[data-patient-choice]').first().click();
  await page.locator('[data-request-next]').click();
  await expect(page.locator('[data-request-patient]')).toBeVisible();
  await scan(page, 'בקשה לכיסא – שלב 2', found);
  const sheet = page.locator('[data-app-select="sheet"]').first();
  if (isMobile && (await sheet.count())) {
    await sheet.click();
    await expect(page.locator('[data-sheet-option]').first()).toBeVisible();
    await scan(page, 'רשימת בחירה (גיליון)', found);
  }
  await closeAll();

  // "ספירה חדשה" (the place choice).
  await page.goto('/stocktake');
  await page.locator('[data-header-main]').getByRole('button', { name: 'ספירה חדשה' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await scan(page, 'ספירה חדשה', found);
  await closeAll();
  report(found, testInfo);
});

test('review 2026-12-09: at phone width every dialog stays inside the screen (a sheet from the bottom)', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone width');
  const { departmentId } = await ids(page);
  await loginViaApi(page, ADMIN);
  const viewport = page.viewportSize()!;
  const inside = async (name: string) => {
    // The top-most dialog (a choice sheet may sit on top of a dialog).
    const dialog = page.getByRole('dialog').last();
    await expect(dialog, name).toBeVisible();
    await page.waitForTimeout(350); // the sheet's slide-in
    const box = (await dialog.boundingBox())!;
    expect(box.x, `${name}: left`).toBeGreaterThanOrEqual(-1);
    expect(box.y, `${name}: top`).toBeGreaterThanOrEqual(-1);
    expect(box.x + box.width, `${name}: right`).toBeLessThanOrEqual(viewport.width + 1);
    expect(box.y + box.height, `${name}: bottom`).toBeLessThanOrEqual(viewport.height + 1);
    // Its buttons are reachable: every button in the footer is inside the screen.
    const buttons = await dialog.locator('button:visible').evaluateAll((els) =>
      els.map((e) => {
        const r = e.getBoundingClientRect();
        return { left: r.left, right: r.right };
      }),
    );
    for (const b of buttons) {
      expect(b.left, `${name}: a button sticks out`).toBeGreaterThanOrEqual(-1);
      expect(b.right, `${name}: a button sticks out`).toBeLessThanOrEqual(viewport.width + 1);
    }
  };
  const closeAll = async () => {
    for (let i = 0; i < 3 && (await page.getByRole('dialog').count()) > 0; i += 1) await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  };

  await page.goto(`/locations/department/${departmentId}`);
  await expect(page.locator('[data-patient-card]').first()).toBeVisible();
  await page.locator('[data-patient-open]').first().click();
  await inside('חלון המטופל/ת');
  await closeAll();

  const main = page.locator('[data-main-action="assign"], [data-main-action="replace"]').first();
  await main.click();
  await inside('שיוך / החלפה');
  await closeAll();

  await page.locator('[data-banner-action]').click();
  await inside('הוספת מטופל/ת');
  const sheet = page.getByRole('dialog').locator('[data-app-select="sheet"]').first();
  if (await sheet.count()) {
    await sheet.click();
    await inside('רשימת בחירה מעל חלון');
  }
  await closeAll();

  await page.goto('/requests');
  await page.locator('[data-header-main]').getByRole('button', { name: 'בקשה חדשה' }).click();
  await inside('בקשה לכיסא – שלב 1');
  await page.locator('[data-patient-choice]').first().click();
  await page.locator('[data-request-next]').click();
  await inside('בקשה לכיסא – שלב 2');
  await closeAll();

  await page.goto('/stocktake');
  await page.locator('[data-header-main]').getByRole('button', { name: 'ספירה חדשה' }).click();
  await inside('ספירה חדשה');
  await closeAll();

  await page.goto('/labels');
  await page.getByRole('button', { name: /^כרטיסי שם/ }).click();
  await page.locator('[data-manual-start]').click();
  await inside('כרטיס ידני');
  await closeAll();
});

test('"פניות לפיזיותרפיה" (2026-12-14): no WCAG 2.0 AA violations in the screen, the sending window and the "טופל" window', async ({ page }, testInfo) => {
  await ids(page);
  const found: Found[] = [];
  await loginViaApi(page, BOARD);
  await page.goto('/physio-requests');
  await expect(page.getByRole('heading', { level: 1, name: 'פניות לפיזיותרפיה' })).toBeVisible();
  await page.locator('[data-physio-stats] summary').click();
  await scan(page, 'פניות לפיזיותרפיה', found);
  await page.locator('[data-header-main]').getByRole('button', { name: 'פנייה חדשה' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('[data-physio-patient-option]').first()).toBeVisible();
  await scan(page, 'פנייה – שלב 1 לפני הקלדה', found);
  await dialog.getByLabel('חיפוש לפי שם פרטי או שם משפחה').fill('הדגמה');
  await dialog.locator('[data-physio-patient-option]').first().click();
  await scan(page, 'פנייה – שלב 1 עם רשימה', found);
  await dialog.locator('[data-physio-next]').click();
  await dialog.locator('[data-physio-send]').click();
  await expect(dialog.getByText('יש לבחור מי פנה')).toBeVisible();
  await scan(page, 'פנייה – שלב 2 עם שגיאות', found);
  await page.keyboard.press('Escape');
  // As the physio manager: a row with the step buttons, and the "טופל" window.
  await loginViaApi(page, ADMIN);
  await page.goto('/physio-requests');
  const finish = page.locator('[data-physio-finish]').first();
  if (await finish.count()) {
    await scan(page, 'פניות לפיזיותרפיה – מנהל/ת', found);
    await finish.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await scan(page, 'טופל – חלון', found);
    await page.keyboard.press('Escape');
  }
  // "חלון הפנייה" with every step (2026-12-15).
  const open = page.locator('[data-physio-open]').first();
  if (await open.count()) {
    await open.click();
    await expect(page.locator('[data-physio-steps]')).toBeVisible();
    await scan(page, 'חלון הפנייה', found);
  }
  report(found, testInfo);
});
