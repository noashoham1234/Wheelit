import { expect, test } from '@playwright/test';
import { ADMIN, homeHeading, loginViaApi, openChairMenu, choose } from './fixtures.ts';

// The app is closed without a login (Phase 2c).
test.beforeEach(async ({ page }) => {
  await loginViaApi(page);
});

test('app loads in Hebrew RTL and the main inventory flow works', async ({ page }, testInfo) => {
  await page.goto('/');

  // Hebrew + RTL document
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'he');
  await expect(page).toHaveTitle('Wheelit');

  // Dashboard with the visible demo-data badge
  await expect(homeHeading(page)).toBeVisible();
  // Demo badge (icon only on phones, with the explanation as a tooltip) + the full notice.
  await expect(page.getByTitle(/הנתונים במסך זה בדויים/).first()).toBeVisible();
  // Only the badge: the dashboard has no second notice any more (4R-f).

  // Inventory list
  await page.goto('/wheelchairs');
  await expect(page.getByRole('heading', { level: 1, name: 'כיסאות גלגלים' })).toBeVisible();
  await page.getByLabel('חיפוש', { exact: true }).fill('WC-5');
  // The exact code is first once the new results are in (the old page stays on screen while loading).
  const result = page.getByRole('link', { name: /^WC-5 – / }).filter({ visible: true }).first();
  await expect(result).toBeVisible();

  // Detail page
  await result.click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('WC-5');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('WC-5 – ');
  // Where the chair is: a heading on a phone, the first box on a computer (4R-f).
  if (testInfo.project.name === 'phone') await expect(page.getByRole('heading', { name: 'מיקום', exact: true })).toBeVisible();
  else await expect(page.locator('[data-chair-where]')).toBeVisible();
  await expect(page.getByText('מיקום מדווח אחרון')).toHaveCount(0);

  // The page body never scrolls sideways (works at phone width too)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test('web app manifest is Hebrew and RTL', async ({ request }) => {
  const response = await request.get('/manifest.webmanifest');
  expect(response.ok()).toBe(true);
  const manifest = await response.json();
  expect(manifest.name).toBe('Wheelit');
  expect(manifest.short_name).toBe('Wheelit');
  expect(manifest.lang).toBe('he');
  expect(manifest.dir).toBe('rtl');
  expect(manifest.display).toBe('standalone');
});

test('smart search, filter tags and multi-select for QR labels', async ({ page, isMobile }) => {
  await page.goto('/wheelchairs');
  await expect(page.getByRole('heading', { level: 1, name: 'כיסאות גלגלים' })).toBeVisible();

  // Only "זמין / משויך" and the sizes (2026-12-02): no sort, no "סינון מתקדם", no other statuses.
  for (const label of ['זמין', 'משויך']) await expect(page.getByRole('checkbox', { name: label, exact: true })).toBeVisible();
  for (const label of ['בתיקון', 'הוצא משימוש']) await expect(page.getByRole('checkbox', { name: label, exact: true })).toHaveCount(0);
  await expect(page.getByLabel('מיון')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /סינון מתקדם/ })).toHaveCount(0);
  // Sizes on computers only (after the 4R review).
  await expect(page.getByRole('checkbox', { name: '45X40', exact: true })).toHaveCount(isMobile ? 0 : 1);
  // Newest first: the first row has the highest number.
  const firstRows = page.getByRole('link', { name: /WC-\d+/ }).filter({ visible: true });
  await expect(firstRows.first()).toBeVisible();
  const numbers = (await firstRows.allTextContents()).map((t) => Number(/WC-(\d+)/.exec(t)![1]));
  expect(numbers).toEqual([...numbers].sort((a, b) => b - a));

  // Typing just "5" lists every chair whose number contains 5, with WC-5 first.
  // (Other tests add chairs in parallel, so there may be more than the 4 demo ones.)
  await page.getByLabel('חיפוש', { exact: true }).fill('5');
  await expect(page.getByText(/^\d+ כיסאות$/)).toBeVisible();
  const results = page.getByRole('link', { name: /WC-\d+/ }).filter({ visible: true });
  await expect(results.first()).toContainText('WC-5');
  // Wait until the list shows the new results (the old page stays on screen while loading).
  await expect(async () => {
    const texts = await results.allTextContents();
    expect(texts.length).toBeGreaterThanOrEqual(4);
    for (const text of texts) expect(/WC-(\d+)/.exec(text)![1]!).toContain('5');
  }).toPass();

  // Every active filter is shown as a removable tag.
  await page.getByRole('button', { name: 'הסרת סינון: חיפוש: 5' }).click();
  const available = page.getByRole('checkbox', { name: 'זמין', exact: true });
  await available.click();
  await expect(available).toBeChecked();
  const tag = page.getByRole('button', { name: 'הסרת סינון: סטטוס: זמין' });
  await expect(tag).toBeVisible();
  await page.getByRole('button', { name: 'ניקוי הכול' }).first().click();
  await expect(tag).toHaveCount(0);

  // "מצב בחירה" (2026-12-09, no checkboxes): the button (or a long press) starts it; a tap adds / removes.
  await expect(page.getByRole('checkbox', { name: /^בחירת WC-/ })).toHaveCount(0);
  await expect(page.locator('[data-print-bar]')).toHaveCount(0);
  const rows = page.getByRole('list', { name: 'רשימת כיסאות גלגלים' }).getByRole('listitem');
  let expected: number;
  let firstCode: string;
  if (isMobile) {
    // A long press on a row starts choosing with that chair (the phone way).
    const first = rows.first();
    firstCode = /WC-\d+/.exec((await first.textContent())!)![0];
    await first.scrollIntoViewIfNeeded();
    const box = (await first.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(700);
    await page.mouse.up();
    await expect(first).toHaveAttribute('data-selected', 'on');
    // Still on the list (the long press did not open the chair).
    await expect(page).toHaveURL(/\/wheelchairs$/);
    await rows.nth(1).getByRole('button').click();
    await rows.nth(2).getByRole('button').click();
    await expect(page.locator('[data-print-count]')).toHaveText('נבחרו 3 כיסאות');
    await first.getByRole('button').click();
    expected = 2;
  } else {
    await page.locator('[data-selection-mode]').click();
    await page.getByRole('button', { name: 'בחירת כל הכיסאות בעמוד' }).click();
    await expect(page.locator('[data-print-count]')).toHaveText('נבחרו 12 כיסאות');
    const firstBox = page.getByRole('button', { name: /^בחירת WC-/ }).first();
    firstCode = (await firstBox.getAttribute('aria-label'))!.replace('בחירת ', '');
    await firstBox.click();
    expected = 11;
  }
  await expect(page.locator('[data-print-count]')).toHaveText(`נבחרו ${expected} כיסאות`);
  await page.locator('[data-print-bar]').getByRole('button', { name: 'הדפסת ברקוד' }).click();
  await expect(page).toHaveURL(/\/labels\?chairs=/);
  await expect(page.getByRole('heading', { level: 1, name: 'הדפסה' })).toBeVisible();
  await expect(page.getByText(new RegExp(`^${expected} מדבקות`))).toBeVisible();
  await expect(page.getByRole('list', { name: 'הכיסאות שיודפסו' })).not.toContainText(new RegExp(`${firstCode}(?!\\d)`));

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test('chair titles and the size filter; a retired chair only by its code', async ({ page, isMobile }) => {
  await page.goto('/wheelchairs');
  const titles = page.getByRole('link', { name: /WC-\d+ – / }).filter({ visible: true });
  await expect(titles.first()).toBeVisible();

  // Optional details are not shown in the list.
  await expect(page.getByText('יצרן הדגמה')).toHaveCount(0);

  // Old filters are gone.
  await expect(page.getByLabel('קטגוריה')).toHaveCount(0);
  await expect(page.getByLabel('מיקום', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('דגם', { exact: true })).toHaveCount(0);

  // Size: toggle buttons + removable tag (computers only; phones have no size filter).
  const size = page.getByRole('checkbox', { name: '45X40', exact: true });
  if (isMobile) await expect(size).toHaveCount(0);
  else {
  await size.click();
  await expect(size).toBeChecked();
  await expect(page.getByRole('button', { name: 'הסרת סינון: מידה: 45X40' })).toBeVisible();
  const rows = page.locator('ul[aria-label="רשימת כיסאות גלגלים"] li');
  await expect(async () => {
    const texts = await rows.allInnerTexts();
    expect(texts.length).toBeGreaterThan(0);
    for (const text of texts) expect(text).toContain('45X40');
  }).toPass();
  await page.getByRole('button', { name: 'ניקוי הכול' }).first().click();
  }

  // No retired chairs in the list; a retired one is still found by its code (the demo retires WC-14, 28, 42).
  await expect(page.getByText('הוצא משימוש', { exact: true })).toHaveCount(0);
  await page.getByLabel('חיפוש', { exact: true }).fill('WC-14');
  await expect(titles.first()).toContainText('WC-14 – הוצא משימוש');
  await page.getByLabel('חיפוש', { exact: true }).fill('הדגמה מטופל/ת 07');
  await expect(async () => {
    const texts = await titles.allInnerTexts();
    expect(texts.length).toBeGreaterThan(0);
    // Patient names are shown "שם משפחה שם פרטי": "הדגמה מטופל/ת 07".
    for (const t of texts) expect(t).toMatch(/WC-\d+ – הדגמה מטופל\/ת 07 – /);
  }).toPass();

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test('adding a chair requires model, size and storage room', async ({ page, isMobile }) => {
  await page.goto('/wheelchairs/new');
  await page.getByRole('button', { name: 'שמירה' }).click();
  await expect(page.getByText('יש לבחור דגם')).toBeVisible();
  await expect(page.getByText('יש לבחור מידה')).toBeVisible();
  await expect(page.getByText('יש לבחור מחסן')).toBeVisible();

  await choose(page, 'דגם', 'TIS');
  await choose(page, 'מידה (רוחב X עומק)', '51X40');
  await choose(page, 'מחסן', 'מחסן מבואה');
  await page.getByRole('button', { name: 'שמירה' }).click();

  // Other tests add chairs in parallel, so the new chair's number is not fixed (43 or later).
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toContainText(/WC-(4[3-9]|[5-9]\d|\d{3,}) – פנוי – מחסן מבואה/);
  // "פרטים נוספים" and the history are on the computer chair page only.
  // Only entered details are shown, inside "פרטים נוספים" – a new chair has only its acquisition date (today by default, 2026-12-07).
  if (!isMobile) {
    await page.locator('[data-chair-details] summary').click();
    await expect(page.locator('[data-chair-details]')).toContainText('תאריך רכישה');
    await expect(page.locator('[data-chair-details]')).not.toContainText('יצרן');
  }
  await expect(page.getByTestId('toasts').getByText(/WC-\d+ נוסף\./)).toBeVisible();

  // Saved in the database: still there after a refresh.
  const title = await heading.textContent();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title!);
  if (!isMobile) {
    await page.locator('[data-chair-history-section] summary').click();
    await expect(page.getByText('קליטה למלאי')).toBeVisible();
  }
});

test('retire is for the physio manager only, and never for an assigned chair', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'phone', 'retiring is on the computer chair page only');
  // Default login (beforeEach) is the physio manager; WC-1 is assigned to a patient.
  await page.goto('/wheelchairs?q=WC-1');
  await page.getByRole('link', { name: /WC-1 – / }).filter({ visible: true }).first().click();
  await openChairMenu(page);
  const retire = page.getByRole('button', { name: /הוצאה משימוש/ });
  await expect(retire).toBeDisabled();
  // A reason that is not a permission (the chair is assigned) is still explained.
  await expect(page.getByText('אי אפשר להוציא משימוש כיסא שמשויך למטופל/ת. יש להחזיר אותו קודם למחסן.', { exact: true })).toBeVisible();
});

test('no screen scrolls sideways (larger text, phone and desktop)', async ({ page }) => {
  for (const path of ['/dashboard', '/wheelchairs', '/locations', '/admin/users']) {
    await page.goto(path);
    await page.locator('h1').first().waitFor();
    await page.waitForLoadState('networkidle');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, path).toBeLessThanOrEqual(1);
  }
});

test('retiring: the reason field says "בלי שמות מטופלים או פרטים מזהים" (it is printed in the reports – 2026-12-08)', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'the computer chair page');
  const login = await page.request.post('/api/v1/auth/login', {
    headers: { 'x-galgalook-client': 'web' },
    data: { fullName: ADMIN.fullName, password: ADMIN.password },
  });
  const headers = { 'x-galgalook-client': 'web', Authorization: `Bearer ${(await login.json()).accessToken}` };
  const catalogs = await (await page.request.get('/api/v1/catalogs', { headers })).json();
  const chair = await (
    await page.request.post('/api/v1/wheelchairs', {
      headers,
      data: {
        modelId: catalogs.models[0].id,
        seatSizeId: catalogs.seatSizes[0].id,
        condition: 'ready',
        storageLocationId: catalogs.locations.find((l: { type: string }) => l.type === 'storage').id,
        manufacturer: '',
        serialNumber: '',
        acquisitionDate: '',
        footrestType: '',
        armrestType: '',
        notes: '',
      },
    })
  ).json();
  await loginViaApi(page, ADMIN);
  await page.goto(`/wheelchairs/${chair.id}`);
  await openChairMenu(page);
  await page.getByRole('button', { name: /הוצאה משימוש/ }).click();
  const dialog = page.getByRole('alertdialog', { name: `הוצאה משימוש של ${chair.assetCode}` });
  await expect(dialog.locator('[data-retire-hint]')).toHaveText('בלי שמות מטופלים או פרטים מזהים.');
  await expect(dialog.getByRole('textbox', { name: /סיבה/ })).toHaveAccessibleDescription('בלי שמות מטופלים או פרטים מזהים.');
  await dialog.getByRole('button', { name: 'ביטול' }).click();
});
