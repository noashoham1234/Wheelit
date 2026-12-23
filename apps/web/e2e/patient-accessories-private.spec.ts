import { expect, test, type Page } from '@playwright/test';
import { loginViaApi, openDepartment, PHYSIO, choose } from './fixtures.ts';

/** 4R-e: accessories belong to the patient; a chair may be private (only with its owner). */

const unique = (base: string, project: string) => `${base} ${project === 'phone' ? 'טלפון' : 'מחשב'} ${Date.now() % 100000}`;

async function apiPatient(page: Page, firstName: string): Promise<{ id: string; displayName: string }> {
  const login = await page.request.post('/api/v1/auth/login', { headers: { 'x-galgalook-client': 'web' }, data: { fullName: PHYSIO.fullName, password: PHYSIO.password } });
  const headers = { 'x-galgalook-client': 'web', Authorization: `Bearer ${(await login.json()).accessToken}` };
  const catalogs = await (await page.request.get('/api/v1/catalogs', { headers })).json();
  const res = await page.request.post('/api/v1/patients', {
    headers,
    data: { firstName, lastName: 'פרטי', departmentId: catalogs.departments.find((d: { name: string }) => d.name === 'שוהם').id },
  });
  expect(res.status()).toBe(201);
  return res.json();
}

test('the patient dialog chooses the patient\'s accessories; the patient page shows them; the chair form has none', async ({ page }, testInfo) => {
  const firstName = unique('ציוד', testInfo.project.name);
  await loginViaApi(page, PHYSIO);
  await openDepartment(page, 'שוהם');
  await page.getByRole('button', { name: 'הוספת מטופל/ת' }).click();
  const dialog = page.getByRole('dialog', { name: 'הוספת מטופל/ת' });
  await dialog.getByRole('textbox', { name: 'שם משפחה', exact: true }).fill('ציודי');
  await dialog.getByRole('textbox', { name: 'שם פרטי', exact: true }).fill(firstName);
  await dialog.locator('[data-accessories]').getByLabel('כרית ויסקואלסטית').check();
  await dialog.getByRole('button', { name: 'שמירה' }).click();
  await expect(dialog).toHaveCount(0);
  // The card opens the patient window (accessories shown there too), which links to the patient page.
  await page.locator(`[data-patient-card="ציודי ${firstName}"] [data-patient-open]`).click();
  await expect(page.locator('[data-patient-window]')).toContainText('כרית ויסקואלסטית');
  await page.locator('[data-patient-window]').getByRole('link', { name: 'היסטוריה ופרטים מלאים' }).click();
  await expect(page.locator('[data-patient-accessories]')).toContainText('כרית ויסקואלסטית');

  await page.goto('/wheelchairs/new');
  await expect(page.locator('main legend', { hasText: 'ציוד נלווה' })).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('checkbox', { name: 'כרית ויסקואלסטית' })).toHaveCount(0);
});

test('a private chair is added with its owner, shows "פרטי", and has no return or replacement', async ({ page }, testInfo) => {
  const owner = await apiPatient(page, unique('בעלים', testInfo.project.name));
  await loginViaApi(page, PHYSIO);
  await page.goto('/wheelchairs/new');
  await choose(page, 'דגם', 'ריקליינר');
  await choose(page, 'מידה (רוחב X עומק)', '40X40');
  await page.getByRole('radio', { name: 'פרטי' }).check();
  // An owner instead of a storage room.
  await expect(page.getByLabel('מחסן')).toHaveCount(0);
  await page.getByRole('button', { name: 'שמירה' }).click();
  await expect(page.getByText('יש לבחור את המטופל/ת שהכיסא שלו/ה')).toBeVisible();
  await page.getByLabel('חיפוש מטופל/ת').fill(owner.displayName);
  await page.getByRole('radio', { name: new RegExp(owner.displayName) }).click();
  await page.getByRole('button', { name: 'שמירה' }).click();
  const heading = page.getByRole('heading', { level: 1 });
  await expect(page.locator('[data-chair-where]')).toContainText(owner.displayName);
  await expect(heading.locator('[data-private]')).toHaveText('פרטי');
  // A private chair: only the repair button (no "החלפה", no "למחסן").
  await expect(page.locator('[data-chair-where] [data-chair-action]')).toHaveText(['לתיקון']);
});

test('a private chair in repair: a temporary chair with its tag; "חזר מתיקון" offers to return it', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'one flow is enough; the patient page is the same on phones');
  const owner = await apiPatient(page, unique('זמני', testInfo.project.name));
  const login = await page.request.post('/api/v1/auth/login', { headers: { 'x-galgalook-client': 'web' }, data: { fullName: PHYSIO.fullName, password: PHYSIO.password } });
  const headers = { 'x-galgalook-client': 'web', Authorization: `Bearer ${(await login.json()).accessToken}` };
  const catalogs = await (await page.request.get('/api/v1/catalogs', { headers })).json();
  const storage = catalogs.locations.find((l: { type: string }) => l.type === 'storage').id;
  const base = { modelId: catalogs.models[0].id, seatSizeId: catalogs.seatSizes[0].id, condition: 'ready', manufacturer: '', serialNumber: '', acquisitionDate: '', footrestType: '', armrestType: '', notes: '' };
  const priv = await (await page.request.post('/api/v1/wheelchairs', { headers, data: { ...base, storageLocationId: '', ownership: 'private', ownerPatientId: owner.id } })).json();
  const spare = await (await page.request.post('/api/v1/wheelchairs', { headers, data: { ...base, storageLocationId: storage } })).json();
  expect((await page.request.post(`/api/v1/wheelchairs/${priv.id}/repairs`, { headers, data: { note: '' } })).status()).toBe(200);

  await loginViaApi(page, PHYSIO);
  await page.goto(`/patients/${owner.id}`);
  await page.getByRole('button', { name: 'שיוך כיסא זמני' }).click();
  const dialog = page.getByRole('dialog', { name: /כיסא זמני ל/ });
  await dialog.getByLabel('חיפוש כיסא').fill(spare.assetCode);
  await dialog.getByRole('radio', { name: new RegExp(`${spare.assetCode}(?![0-9])`) }).click();
  await dialog.getByRole('button', { name: 'המשך' }).click();
  await dialog.getByRole('button', { name: 'שיוך כיסא זמני' }).click();
  await expect(dialog).toHaveCount(0);
  const temp = page.locator('[data-temporary-chair]');
  await expect(temp.locator('[data-temporary]')).toHaveText('זמני');
  await expect(temp).toContainText(spare.assetCode);
  // Returning the temporary chair is next to its line (2026-12-22: no longer a main button).
  await expect(temp.getByRole('button', { name: 'החזרה למחסן' })).toBeVisible();
  await expect(page.locator('[data-chair-area]').getByRole('button', { name: 'שיוך כיסא זמני' })).toHaveCount(0);
  // The department card: the private chair's line ("פרטי" + "בתיקון") and the temporary chair's line – no button.
  await openDepartment(page, 'שוהם');
  const card = page.locator(`[data-patient-card="${owner.displayName}"]`);
  await expect(card.locator('[data-chair-band="chair"]')).toHaveAttribute('data-chair-state', 'repair');
  await expect(card.locator('[data-band-tags]')).toContainText('פרטי');
  await expect(card.locator('[data-band-tags]')).toContainText('בתיקון');
  await expect(card.locator('[data-temporary-chair] [data-temporary]')).toHaveText('זמני');
  await expect(card.locator('[data-temporary-chair]')).toContainText(spare.assetCode);
  await expect(card.locator('[data-main-action]')).toHaveCount(0);
  await expect(card.getByRole('button', { name: /החזר/ })).toHaveCount(0);
  // The window: the private chair has only the repair button (no "החלפה", no "למחסן").
  await card.locator('[data-patient-open]').click();
  const win = page.locator('[data-patient-window]');
  await expect(win.locator('[data-chair-action]')).toHaveCount(2);
  await expect(win.locator('[data-chair-action="back-from-repair"]')).toBeVisible();
  await expect(win.locator('[data-chair-action="return-temporary"]')).toBeVisible();
  await page.keyboard.press('Escape');

  // The private chair is back: a dialog offers to return the temporary one.
  await page.goto(`/wheelchairs/${priv.id}`);
  await page.getByRole('button', { name: 'חזר מתיקון' }).click();
  const back = page.getByRole('dialog', { name: `החזרת ${spare.assetCode} למחסן` });
  await expect(back.locator('[data-return-intro]')).toContainText('חזר אליו/ה');
  // Check and confirm (a click right after the dialog opened was once lost on a busy test machine).
  const backStorage = back.getByRole('radio', { name: 'מחסן פיזיותרפיה' });
  await expect(async () => {
    await backStorage.check();
    await expect(backStorage).toBeChecked({ timeout: 1000 });
  }).toPass();
  await back.getByText('הכיסא תקין').click();
  await back.getByRole('button', { name: 'החזרה' }).click();
  await expect(back).toHaveCount(0);
  await page.goto(`/patients/${owner.id}`);
  await expect(page.locator('[data-temporary-chair]')).toHaveCount(0);
});
