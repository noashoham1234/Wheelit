import { expect, test } from '@playwright/test';
import { ADMIN, BOARD, homeHeading, loginViaApi, openDepartment, openPatient, phoneMenuButton, PHYSIO, starUser, patientMenu, flowDialog, choose } from './fixtures.ts';

test('a patient is added on the department page (department fixed, may be expected); same name warns but may continue', async ({ page }, testInfo) => {
  const firstName = `דנה ${testInfo.project.name}`;
  await loginViaApi(page, PHYSIO);
  // No separate patients screen any more.
  await page.goto('/patients');
  await expect(page).toHaveURL(/\/locations$/);

  const add = async (department: string, expected = false) => {
    await openDepartment(page, department);
    await page.getByRole('button', { name: 'הוספת מטופל/ת' }).click();
    const dialog = page.getByRole('dialog', { name: 'הוספת מטופל/ת' });
    await expect(dialog.getByLabel('מזהה פנימי')).toHaveCount(0);
    // The department is the page's: no department field.
    await expect(dialog.getByLabel('מחלקה')).toHaveCount(0);
    await expect(dialog.getByLabel('נמצא/ת במוסד')).toBeChecked();
    if (expected) await dialog.getByLabel('נמצא/ת במוסד').uncheck();
    await dialog.getByRole('textbox', { name: 'שם משפחה', exact: true }).fill('כהן');
    await dialog.getByRole('textbox', { name: 'שם פרטי', exact: true }).fill(firstName);
    await dialog.getByRole('button', { name: 'שמירה' }).click();
    return dialog;
  };

  await add('ספיר');
  await expect(page.getByText(`כהן ${firstName} נוסף/ה.`)).toBeVisible();
  const card = page.locator(`[data-patient-card="כהן ${firstName}"]`);
  // No chair (2026-12-22): no chair line on the card.
  await expect(card.locator('[data-chair-band="chair"]')).toHaveCount(0);
  // "פעיל/ה" is never shown; a patient in the institution has no state tag.
  await expect(card).not.toContainText('פעיל');
  await expect(card.locator('[data-presence]')).toHaveCount(0);

  // Same name in another department → warning naming the department, then "להמשיך בכל זאת".
  // This one has not arrived yet: "עתיד/ה להיכנס".
  const dialog = await add('אודם', true);
  await expect(dialog.getByRole('alert')).toContainText('קיים/ת כבר מטופל/ת בשם הזה במחלקה ספיר.');
  await dialog.getByRole('button', { name: 'להמשיך בכל זאת' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(`[data-patient-card="כהן ${firstName}"]`).locator('[data-presence="expected"]')).toHaveText('עתיד/ה להיכנס');

  // The search on "מחלקות" finds both, in all departments.
  await page.goto('/locations');
  await page.getByLabel('חיפוש מטופל/ת').fill(`כהן ${firstName}`);
  const results = page.locator(`[data-patient-result="כהן ${firstName}"]`);
  await expect(results).toHaveCount(2);
  await expect(results.filter({ hasText: 'מחלקת ספיר' })).toHaveCount(1);
  await expect(results.filter({ hasText: 'עתיד/ה להיכנס' })).toContainText('מחלקת אודם');
});

test('moving a patient to another department moves their chair', async ({ page, isMobile }, testInfo) => {
  // One demo patient per browser project (tests run in parallel); both have a chair.
  const name = testInfo.project.name === 'desktop' ? 'הדגמה מטופל/ת 19' : 'הדגמה מטופל/ת 20';
  await loginViaApi(page, PHYSIO);
  await openPatient(page, name);
  const chairLink = page.getByRole('link', { name: /^כיסא / });
  await expect(chairLink).toContainText(/\d+X\d+/);
  const chairCode = /\((WC-\d+)\)/.exec((await chairLink.getAttribute('aria-label'))!)![1]!;

  await patientMenu(page, 'עריכה');
  const dialog = page.getByRole('dialog', { name: /עריכת/ });
  // Editing shows the three states.
  await expect(dialog.getByRole('radio', { name: 'במוסד' })).toBeChecked();
  await expect(dialog.getByRole('radio', { name: 'עתיד/ה להיכנס' })).toBeVisible();
  await choose(dialog, 'מחלקה', 'ענבר');
  await expect(dialog.getByText(`הכיסא ${chairCode} יעבור יחד איתו/ה`)).toBeVisible();
  await dialog.getByRole('button', { name: 'שמירה' }).click();
  await expect(page.getByText(new RegExp(`הועבר/ה למחלקת ענבר עם ${chairCode}`))).toBeVisible();

  // The name label on the chair is now out of date: on a computer the app offers a new one.
  const offer = page.getByRole('dialog', { name: 'להדפיס כרטיס שם חדש?' });
  if (isMobile) {
    await expect(offer).toHaveCount(0);
  } else {
    await expect(offer).toContainText('עבר/ה למחלקת ענבר');
    await offer.getByRole('link', { name: 'הדפסת כרטיס שם חדש' }).click();
    await expect(page).toHaveURL(/\/labels\?patients=/);
    await expect(page.getByTestId('label-page-preview').getByText('מחלקת ענבר')).toBeVisible();
    await page.goBack();
  }
  // The shared "חזרה" button is at the top (2026-12-10).
  await expect(page.locator('[data-back-button]')).toBeVisible();

  await chairLink.click();
  // The chair page (2026-12-22): where the chair is, in the card "איפה הכיסא".
  await expect(page.locator('[data-chair-where]')).toContainText('ענבר');
  await expect(page.getByText('מחלקת ענבר', { exact: true }).first()).toBeVisible();
  // The movement history is on the computer chair page only.
  if (!isMobile) {
    // The history opens on click (4R-f).
    await page.locator('[data-chair-history-section] summary').click();
    await expect(page.getByText('העברת מטופל/ת בין מחלקות').first()).toBeVisible();
  }
});

test('the chair list finds a chair by the patient name', async ({ page }) => {
  await loginViaApi(page, PHYSIO);
  await page.goto('/wheelchairs');
  await page.getByLabel('חיפוש', { exact: true }).fill('מטופל/ת 01');
  await expect(page.locator('[data-chair-row]').filter({ hasText: 'הדגמה מטופל/ת 01' })).toHaveCount(1);
});

test('"מחלקות" (2026-12-22): compact rows – color stripe, counts, "X בלי כיסא"; no ⋮; editing and deactivating on the place page; adding a storage room', async ({ page }, testInfo) => {
  const name = `מחסן בדיקה ${testInfo.project.name}`;
  await loginViaApi(page, PHYSIO);
  await page.goto('/locations');
  const departments = page.getByRole('region', { name: 'מחלקות' });
  const rows = departments.locator('[data-place-row]');
  await expect(rows).toHaveCount(10);
  // The search: no title above it – the words are in the field (placeholder) and for screen readers (its label).
  const search = page.getByRole('searchbox', { name: 'חיפוש מטופל/ת לפי שם' });
  await expect(search).toHaveAttribute('placeholder', 'חיפוש מטופל/ת לפי שם');
  await expect(page.locator('label[for="patient-search"]')).toHaveClass(/sr-only/);
  // "מחלקות" is said once (the page title); the section title is for screen readers. "מחסנים" is shown.
  await expect(departments.getByRole('heading', { name: 'מחלקות' })).toHaveClass(/sr-only/);
  await expect(page.getByRole('region', { name: 'מחסנים' }).getByRole('heading', { name: 'מחסנים' })).not.toHaveClass(/sr-only/);
  // No ⋮ on the rows.
  await expect(page.getByRole('button', { name: /^פעולות עבור/ })).toHaveCount(0);
  // One toolbar (2026-12-22): the search and "הוספת מחלקה" (small, dark, at the end); computer – one row, centered on
  // the search; phone – the search on its own line, the button under it ("+ מחלקה"). The departments start right below.
  const tools = await page.locator('[data-locations-tools]').evaluate((el) => {
    const r = (q: string) => el.querySelector(q)!.getBoundingClientRect();
    const search = el.querySelector('input[type="search"]')!.getBoundingClientRect();
    const add = r('[data-add-place="departments"]');
    const storageAdd = document.querySelector('[data-add-place="storage"]')!.getBoundingClientRect();
    const firstRow = document.querySelector('[data-place-row]')!.getBoundingClientRect();
    return {
      sameHeight: Math.abs(add.height - storageAdd.height) <= 1,
      centered: Math.abs(add.top + add.height / 2 - (search.top + search.height / 2)) <= 2,
      below: add.top >= search.bottom - 1,
      gap: firstRow.top - el.getBoundingClientRect().bottom,
      visibleText: ((b: Element) => { const w = document.createTreeWalker(b, NodeFilter.SHOW_TEXT); let t = ""; while (w.nextNode()) if (w.currentNode.parentElement!.getBoundingClientRect().width > 1) t += w.currentNode.textContent; return t.trim(); })(el.querySelector('[data-add-place="departments"]')!),
    };
  });
  expect(tools.sameHeight).toBe(true);
  if (testInfo.project.name === 'phone') {
    expect(tools.below).toBe(true);
    expect(tools.visibleText).toBe('מחלקה');
  } else {
    expect(tools.centered).toBe(true);
    expect(tools.visibleText).toBe('הוספת מחלקה');
  }
  expect(tools.gap).toBeLessThanOrEqual(16);

  const odem = page.locator('[data-place-row="אודם"]');
  // A thin stripe in the gemstone color on the right (RTL start); no floor entered → nothing about the floor.
  await expect(odem.locator('[data-place-color]')).toHaveAttribute('data-place-color', '#c62828');
  const stripe = (await odem.locator('[data-place-color]').boundingBox())!;
  const row = (await odem.getByRole('link').boundingBox())!;
  expect(stripe.width).toBeLessThanOrEqual(10);
  expect(Math.abs(stripe.x + stripe.width - (row.x + row.width))).toBeLessThanOrEqual(2);
  // Compact: one short row.
  expect(row.height).toBeLessThan(100);
  await expect(odem).not.toContainText('קומה');
  await expect(odem.locator('[data-place-facts]')).toContainText(/\d+ מטופלים · (\d+ כיסאות|כיסא אחד)/);
  // The link is named by the department; the counts are its description.
  await expect(odem.getByRole('link', { name: 'אודם', exact: true })).toHaveAccessibleDescription(/מטופלים/);

  // "X בלי כיסא" exactly where the server counts patients in the institution without a chair
  // (again after a fresh reload if another test changed a department in between).
  const login = await page.request.post('/api/v1/auth/login', { headers: { 'x-galgalook-client': 'web' }, data: PHYSIO });
  const headers = { 'x-galgalook-client': 'web', Authorization: `Bearer ${(await login.json()).accessToken}` };
  await expect(async () => {
    const places = (await (await page.request.get('/api/v1/places', { headers })).json()) as { departments: Array<{ name: string; withoutChair: number }> };
    await page.reload();
    await expect(rows).toHaveCount(10, { timeout: 5000 });
    expect(places.departments.some((d) => d.withoutChair > 0)).toBe(true);
    for (const d of places.departments) {
      const mark = page.locator(`[data-place-row="${d.name}"] [data-without-chair]`);
      if (d.withoutChair > 0) await expect(mark).toHaveText(`${d.withoutChair} בלי כיסא`, { timeout: 1000 });
      else await expect(mark).toHaveCount(0, { timeout: 1000 });
    }
  }).toPass({ timeout: 30_000 });
  // Storage rooms: the free chairs (+ in repair, when any).
  await expect(page.locator('[data-place-row="מחסן פיזיותרפיה"] [data-place-facts]')).toContainText(/\d+ כיסאות פנויים|כיסא פנוי אחד|אין כיסאות פנויים/);

  // Columns by width: one on a phone, 2 on a 1280 px computer, 3 on a wide screen.
  const columns = () => rows.evaluateAll((els) => new Set(els.map((el) => Math.round(el.getBoundingClientRect().left))).size);
  if (testInfo.project.name === 'phone') expect(await columns()).toBe(1);
  else {
    expect(await columns()).toBe(2);
    await page.setViewportSize({ width: 1600, height: 900 });
    await expect.poll(columns).toBe(3);
    await page.setViewportSize({ width: 1280, height: 720 });
  }

  // The whole row opens the department page; editing is there (⋮ in the colored title).
  await odem.getByRole('link').click({ position: { x: 30, y: 20 } });
  await expect(page.getByRole('heading', { level: 1, name: 'אודם' })).toBeVisible();
  await page.locator('[data-place-menu]').getByRole('button', { name: 'פעולות עבור אודם' }).click();
  const edit = page.getByRole('button', { name: 'עריכת שם, קומה וצבע' });
  await expect(edit).toBeVisible();
  const box = (await edit.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  await edit.click();
  await expect(page.getByRole('dialog', { name: 'עריכת אודם' }).getByLabel('שם המחלקה')).toHaveValue('אודם');
  await page.keyboard.press('Escape');

  // Adding a storage room: the small dark button next to "מחסנים".
  await page.goto('/locations');
  const addStorage = page.getByRole('button', { name: 'הוספת מחסן', exact: true });
  await expect(page.getByRole('button', { name: 'הוספת מחלקה', exact: true })).toBeVisible();
  expect(await addStorage.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(27, 51, 84)');
  await addStorage.click();
  const dialog = page.getByRole('dialog', { name: 'הוספת מחסן' });
  await dialog.getByLabel('שם המחסן').fill(name);
  await dialog.getByLabel('קומה').fill('מינוס 1');
  // A new storage room gets the first free neutral color; another one can be chosen.
  await expect(dialog.getByRole('radio', { name: 'טאופ' })).toBeChecked();
  await dialog.getByText('חאקי בהיר').click();
  await dialog.getByRole('button', { name: 'שמירה' }).click();
  const added = page.locator(`[data-place-row="${name}"]`);
  await expect(added).toContainText('קומה מינוס 1');
  await expect(added).toContainText('אין כיסאות פנויים');
  await expect(added.locator('[data-place-color]')).toHaveAttribute('data-place-color', '#c2b8a3');
  // Its page: change the floor, then deactivate it (an empty storage room may be).
  await added.getByRole('link').click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await page.getByRole('button', { name: `פעולות עבור ${name}` }).click();
  await page.getByRole('button', { name: 'עריכת שם, קומה וצבע' }).click();
  const editDialog = page.getByRole('dialog', { name: `עריכת ${name}` });
  await editDialog.getByLabel('קומה').fill('2');
  await editDialog.getByRole('button', { name: 'שמירה' }).click();
  await expect(page.locator('[data-place-facts]')).toContainText('קומה 2');
  await page.getByRole('button', { name: `פעולות עבור ${name}` }).click();
  await page.locator('[data-action-menu]').getByRole('button', { name: 'השבתה' }).click();
  await expect(page.locator('[data-place-facts]')).toContainText('מושבת/ת');
  await page.goto('/locations');
  await expect(page.locator(`[data-place-row="${name}"]`)).toContainText('מושבת/ת');
});

test('management: departments and patients are view-only (actions not shown at all)', async ({ page }) => {
  await loginViaApi(page, BOARD);
  await page.goto('/locations');
  await expect(page.getByRole('heading', { level: 1, name: 'מחלקות' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'הוספת מחלקה' })).toHaveCount(0);
  // No stars for management (they see everything).
  await expect(page.locator('[data-star]')).toHaveCount(0);
  await openDepartment(page, 'ספיר');
  await expect(page.getByRole('button', { name: /הוספת מטופל\/ת/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^פעולות עבור/ })).toHaveCount(0);
  await expect(page.locator('[data-swipe-row]')).toHaveCount(0);
  // No greyed-out buttons and no "no permission" hints anywhere (decided 2026-11-29).
  await expect(page.getByText(/הרשאת צפייה בלבד|מותרת רק ל|אין לך הרשאה לפעולה/)).toHaveCount(0);
});

// Management has the dashboard on a phone too (2026-12-15, e2e/management.spec.ts); everyone else does not.
test('phone: no dashboard for a physiotherapist – the first screen is "מחלקות"', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone layout');
  await loginViaApi(page, PHYSIO);
  await page.goto('/');
  await expect(page).toHaveURL(/\/locations$/);
  await expect(homeHeading(page)).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'ניווט מהיר' }).getByRole('link', { name: 'לוח בקרה' })).toHaveCount(0);
  await phoneMenuButton(page).click();
  await expect(page.getByRole('link', { name: 'לוח בקרה' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/locations$/);
});

test('dashboard (computer): per-model chart with legend and table view; 7 cards and the storage rooms', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'the dashboard is for computers');
  // The physio manager's dashboard (the management roles get their own since 2026-12-17).
  await loginViaApi(page, ADMIN);
  await page.goto('/dashboard');
  const chart = page.getByRole('region', { name: 'כיסאות לפי מחלקה' });
  await expect(chart.getByRole('list', { name: 'מקרא דגמים' }).getByRole('listitem').first()).toBeVisible();
  // Department names on the axis: bold and larger; straight when every column has room
  // for its name (a wide screen), tilted otherwise.
  const tick = chart.locator('svg text').filter({ hasText: /^אודם$/ }).first();
  await expect(tick).toHaveAttribute('font-weight', '700');
  // 1280 px: the chart has two thirds of the width – not enough, tilted.
  await expect(tick).toHaveAttribute('transform', /rotate\(-35/);
  await page.setViewportSize({ width: 1800, height: 1000 });
  await expect(tick).not.toHaveAttribute('transform', /rotate/);
  await page.setViewportSize({ width: 1280, height: 720 });
  // The table replaces the chart (and back); the choice is remembered.
  await chart.getByRole('button', { name: 'הצגה כטבלה' }).click();
  await expect(chart.getByRole('table')).toBeVisible();
  await expect(chart.getByRole('list', { name: 'מקרא דגמים' })).toHaveCount(0);
  await expect(chart.getByRole('rowheader', { name: 'אודם' }).locator('[data-color="#c62828"]')).toBeVisible();
  await expect(chart.getByRole('columnheader').locator('[data-model-color]').first()).toBeVisible();
  await page.reload();
  await expect(chart.getByRole('table')).toBeVisible();
  await chart.getByRole('button', { name: 'הצגה כגרף' }).click();
  await expect(chart.getByRole('list', { name: 'מקרא דגמים' })).toBeVisible();
  // The table stays only for screen readers in chart view.
  await expect(chart.locator('table').locator('..')).toHaveClass(/sr-only/);

  // 7 cards (2026-12-07: + "כיסאות פרטיים"); "כיסאות של מטופלים שעזבו" is a row of "מה דורש טיפול היום", not a card; no "הוספת כיסא".
  const region = page.getByRole('region', { name: 'סיכום מצב המלאי' });
  const cards = region.getByRole('link');
  await expect(cards).toHaveCount(7);
  await expect(region.getByRole('link', { name: /כיסאות של מטופלים שעזבו/ })).toHaveCount(0);
  // The dashboard itself has no add button (management adds chairs from the menu / the chair list since 2026-12-15).
  await expect(page.getByRole('main').getByRole('link', { name: 'הוספת כיסא' })).toHaveCount(0);
  // The 3 storage rooms (tests may add more).
  expect(await page.locator('[data-storage-counts]').getByRole('link').count()).toBeGreaterThanOrEqual(3);
  await page.getByRole('link', { name: /^הוצאו משימוש/ }).click();
  await expect(page.getByRole('button', { name: 'הסרת סינון: סטטוס: הוצא משימוש' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'רשימת כיסאות גלגלים' }).getByText('הוצא משימוש').first()).toBeVisible();
  await page.goBack();

  // Nothing scrolls sideways with the larger text.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test('stars (2026-12-22): marked on the department page; "מחלקות" shows a small star by the name and ONE "המחלקות שלי" button', async ({ page, browser }, testInfo) => {
  // Its own physiotherapist per project (stars are per user; projects run in parallel). Start from no stars.
  const user = starUser(testInfo);
  const login = await page.request.post('/api/v1/auth/login', { headers: { 'x-galgalook-client': 'web' }, data: user });
  const headers = { 'x-galgalook-client': 'web', Authorization: `Bearer ${(await login.json()).accessToken}` };
  expect((await page.request.put('/api/v1/auth/me/departments', { headers, data: { departmentIds: [] } })).status()).toBeLessThan(400);
  await loginViaApi(page, user);
  await page.goto('/locations');
  const rows = page.getByRole('region', { name: 'מחלקות' }).locator('[data-place-row]');
  await expect(rows).toHaveCount(10);
  // Nothing starred: no "המחלקות שלי" button, no star on the rows, and never a star button on a row.
  await expect(page.locator('[data-my-departments]')).toHaveCount(0);
  await expect(page.locator('[data-mine-star]')).toHaveCount(0);
  await expect(page.locator('[data-place-row] [data-star]')).toHaveCount(0);

  // Marking happens on the department page, in the colored title.
  await openDepartment(page, 'שוהם');
  const star = page.locator('[data-star]');
  await expect(star).toHaveText('סימון כמחלקה שלי');
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  await star.click();
  await expect(page.getByText('שוהם נוספה למחלקות שלך.')).toBeVisible();
  await expect(star).toHaveText('המחלקה שלי');
  await expect(star).toHaveAttribute('aria-pressed', 'true');

  // "המחלקות שלי" is on by default: only the starred department (with its small star), and the storage rooms.
  await page.goto('/locations');
  const mine = page.getByRole('button', { name: 'המחלקות שלי', exact: true });
  await expect(mine).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'כל המחלקות' })).toHaveCount(0);
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toHaveAttribute('data-place-row', 'שוהם');
  await expect(rows.first().locator('[data-mine-star]')).toBeVisible();
  await expect(rows.first().getByRole('link', { name: 'שוהם', exact: true })).toHaveAccessibleDescription(/^המחלקה שלי\./);
  // Storage rooms always (other tests may add more than the 3 real ones).
  await expect(page.getByRole('region', { name: 'מחסנים' }).locator('[data-place-row="מחסן מבואה"]')).toBeVisible();
  // The same button again = every department, the starred first; remembered after a reload.
  await mine.click();
  await expect(mine).toHaveAttribute('aria-pressed', 'false');
  await expect(rows).toHaveCount(10);
  await expect(rows.first()).toHaveAttribute('data-place-row', 'שוהם');
  await page.reload();
  await expect(page.getByRole('button', { name: 'המחלקות שלי', exact: true })).toHaveAttribute('aria-pressed', 'false');
  // Kept on the server: another device sees the star.
  const other = await browser.newContext(testInfo.project.use);
  const otherPage = await other.newPage();
  await loginViaApi(otherPage, user);
  await otherPage.goto('/locations');
  // A fresh device loads the whole app first (slow on a busy test machine).
  await expect(otherPage.locator('[data-mine-star]')).toHaveCount(1, { timeout: 20_000 });
  await other.close();
  // Unmark on the department page: back to all departments, no button.
  await openDepartment(page, 'שוהם');
  await page.locator('[data-star]').click();
  await expect(page.locator('[data-star]')).toHaveAttribute('aria-pressed', 'false');
  await page.goto('/locations');
  await expect(rows).toHaveCount(10);
  await expect(page.locator('[data-my-departments]')).toHaveCount(0);
});

test('department page: swipe left = the name label, no swipe right (2026-12-22); the card button = assign; a chair = the chair page', async ({ page }) => {
  await loginViaApi(page, PHYSIO);
  await openDepartment(page, 'לשם');
  const row = page.locator('[data-swipe-row]').filter({ has: page.locator('[data-main-action="assign"]') }).first();
  await expect(row.locator('[data-chair-band]')).toHaveCount(0);
  const name = (await row.getAttribute('data-swipe-row'))!;
  // The middle of the screen: never under the phone's bottom bar.
  await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await expect(row).toBeInViewport();
  // The card's main button opens the assign flow for that patient.
  await page.locator(`[data-patient-card="${name}"] [data-main-action="assign"]`).click();
  const dialog = flowDialog(page);
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  // A short move (in the top padding of the row – not the name link, not "ללא כיסא") does nothing.
  await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const box1 = (await row.boundingBox())!;
  await page.mouse.move(box1.x + box1.width * 0.4, box1.y + 5);
  await page.mouse.down();
  await page.mouse.move(box1.x + box1.width * 0.4 + 30, box1.y + 5);
  await page.mouse.up();
  await expect(page).not.toHaveURL(/\/labels/);

  await expect(dialog).toHaveCount(0);

  // Drag slowly, like a finger (measured again: closing a dialog may have scrolled the page).
  const swipe = async (direction: 1 | -1) => {
    await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const b = (await row.boundingBox())!;
    const y = b.y + 5;
    const x = b.x + b.width * (direction === 1 ? 0.3 : 0.7);
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) {
      await page.mouse.move(x + direction * i * 15, y);
      // Pulling left shows the violet printer (a real finger on the name / the band: e2e/swipe.spec.ts).
      if (i === 8 && direction === -1) await expect(row.locator('..').locator('[data-swipe-hint="left"]')).not.toHaveCSS('opacity', '0');
    }
    await page.mouse.up();
  };
  // Right does nothing any more (2026-12-22: assigning is a tap on the patient / the main button).
  await swipe(1);
  await expect(dialog).toHaveCount(0);
  await expect(page).not.toHaveURL(/\/labels/);
  await expect(page.locator('[data-swipe-hint="right"]')).toHaveCount(0);
  // Left: the print screen with the patient chosen.
  await swipe(-1);
  await expect(page).toHaveURL(/\/labels\?patients=/);
  await expect(page.getByRole('button', { name: `הסרת ${name} מההדפסה` })).toBeVisible();
  // A new page starts at the top.
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  // A patient's chair opens the chair page.
  await page.goBack();
  const chip = page.locator('[data-patient-card] a[data-chair-chip]').first();
  if (await chip.count()) {
    const code = (await chip.getAttribute('data-chair-chip'))!;
    await chip.click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(code);
  }
});
