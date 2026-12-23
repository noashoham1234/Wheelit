import { expect, test, type Page } from '@playwright/test';
import { ADMIN, loginViaApi, phoneMenuButton } from './fixtures.ts';

/**
 * User, 2026-12-10: (1) the start screen is "מחלקות" on computers and phones; (2) "חזרה" at the top of
 * every page except "מחלקות" – back to the page that was really open before, or (opened straight from
 * a link / a scan) to the page's logical parent; the same place on every page; (3) the menu order.
 */

const back = (page: Page) => page.locator('[data-back-button]');
const h1 = (page: Page) => page.getByRole('heading', { level: 1 });

async function data(page: Page) {
  const login = await page.request.post('/api/v1/auth/login', {
    headers: { 'x-galgalook-client': 'web' },
    data: { fullName: ADMIN.fullName, password: ADMIN.password },
  });
  const headers = { 'x-galgalook-client': 'web', Authorization: `Bearer ${(await login.json()).accessToken}` };
  const patients: Array<{ id: string; displayName: string; departmentId: string; departmentName: string }> = await (
    await page.request.get('/api/v1/patients', { headers })
  ).json();
  const chairs = await (await page.request.get('/api/v1/wheelchairs?status=available', { headers })).json();
  return { patient: patients[0]!, chair: chairs.items[0] as { id: string; assetCode: string } };
}

test('the start screen is "מחלקות", with no "חזרה"; every other page has it in the same place', async ({ page }) => {
  await loginViaApi(page, ADMIN);
  await page.goto('/');
  await expect(page).toHaveURL(/\/locations$/);
  await expect(h1(page)).toHaveText('מחלקות');
  await expect(back(page)).toHaveCount(0);

  for (const path of ['/wheelchairs', '/requests', '/stocktake', '/maintenance', '/admin/accessories']) {
    await page.goto(path);
    await expect(h1(page)).toBeVisible();
    await expect(back(page), path).toHaveText('חזרה');
    // Above the title, on its right (RTL start).
    const b = (await back(page).boundingBox())!;
    const t = (await h1(page).boundingBox())!;
    expect(b.y + b.height, path).toBeLessThanOrEqual(t.y + 1);
    expect(Math.abs(b.x + b.width - (t.x + t.width)), path).toBeLessThan(16);
  }
});

test('"חזרה" goes back to the page that was open before (filters of one page are skipped)', async ({ page }) => {
  const { patient } = await data(page);
  await loginViaApi(page, ADMIN);
  // מחלקות → a department → back.
  await page.goto('/locations');
  await page.getByRole('region', { name: 'מחלקות' }).getByRole('link', { name: patient.departmentName, exact: true }).click();
  await expect(h1(page)).toContainText(patient.departmentName);
  await back(page).click();
  await expect(page).toHaveURL(/\/locations$/);

  // The chair list with a search (the address changes), then a chair, then back: the list as it was.
  await page.goto('/wheelchairs');
  await page.getByLabel('חיפוש', { exact: true }).fill('WC-5');
  await expect(page).toHaveURL(/q=WC-5/);
  const result = page.locator('[data-chair-row="WC-5"] a');
  await result.click();
  await expect(h1(page)).toContainText('WC-5');
  await back(page).click();
  await expect(page).toHaveURL(/\/wheelchairs\?.*q=WC-5/);
  await expect(h1(page)).toHaveText('כיסאות גלגלים');
});

test('opened straight from a link: "חזרה" goes to the logical parent', async ({ page }) => {
  const { patient, chair } = await data(page);
  await loginViaApi(page, ADMIN);
  // A chair page → the chair list.
  await page.goto(`/wheelchairs/${chair.id}`);
  await expect(h1(page)).toContainText(chair.assetCode);
  await back(page).click();
  await expect(page).toHaveURL(/\/wheelchairs$/);
  // A patient page → their department.
  await page.goto(`/patients/${patient.id}`);
  await expect(h1(page)).toContainText(patient.displayName);
  await back(page).click();
  await expect(page).toHaveURL(new RegExp(`/locations/department/${patient.departmentId}$`));
  // A department page → מחלקות.
  await page.goto(`/locations/department/${patient.departmentId}`);
  await back(page).click();
  await expect(page).toHaveURL(/\/locations$/);
});

test('the menu: computer מחלקות · כיסאות גלגלים · לוח בקרה; phone מחלקות · כיסאות גלגלים · סריקת ברקוד', async ({ page, isMobile }) => {
  await loginViaApi(page, ADMIN);
  await page.goto('/locations');
  if (isMobile) await phoneMenuButton(page).click();
  const main = page.getByRole('list', { name: 'ראשי' }).filter({ visible: true }).first();
  await expect(main.getByRole('link')).toHaveText(isMobile ? ['מחלקות', 'כיסאות גלגלים', 'סריקת ברקוד'] : ['מחלקות', 'כיסאות גלגלים', 'לוח בקרה']);
  if (!isMobile) {
    await main.getByRole('link', { name: 'לוח בקרה' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(h1(page)).toHaveText('לוח בקרה');
  }
});
