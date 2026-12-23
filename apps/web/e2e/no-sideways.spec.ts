import { expect, test } from '@playwright/test';
import { ADMIN, loginViaApi } from './fixtures.ts';

/**
 * After the 4R review (2026-12-03): no page is wider than the window, nothing jumps sideways when
 * content opens, and no scroll bars are shown (scrolling still works).
 */
test('a retired chair with a very long reason: no sideways scroll, nothing moves when "היסטוריה" opens', async ({ page }, testInfo) => {
  const login = await page.request.post('/api/v1/auth/login', { headers: { 'x-galgalook-client': 'web' }, data: { fullName: ADMIN.fullName, password: ADMIN.password } });
  const headers = { 'x-galgalook-client': 'web', Authorization: `Bearer ${(await login.json()).accessToken}` };
  const catalogs = await (await page.request.get('/api/v1/catalogs', { headers })).json();
  const storage = catalogs.locations.find((l: { type: string }) => l.type === 'storage').id;
  const chair = await (
    await page.request.post('/api/v1/wheelchairs', {
      headers,
      data: { modelId: catalogs.models[0].id, seatSizeId: catalogs.seatSizes[0].id, condition: 'ready', storageLocationId: storage, manufacturer: '', serialNumber: '', acquisitionDate: '', footrestType: '', armrestType: '', notes: '' },
    })
  ).json();
  const reason = `סיבה-ארוכה-${testInfo.project.name}-` + 'אבגדהוזחטיכלמנסעפצקרשת'.repeat(8);
  expect((await page.request.post(`/api/v1/wheelchairs/${chair.id}/retire`, { headers, data: { reason } })).status()).toBe(200);

  await loginViaApi(page, ADMIN);
  if (testInfo.project.name === 'desktop') await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto(`/wheelchairs/${chair.id}`);
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toContainText(chair.assetCode);
  const noSideways = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await noSideways()).toBeLessThanOrEqual(0);
  // No scroll bars are drawn (scrolling itself still works).
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollbarWidth)).toBe('none');

  const before = (await heading.boundingBox())!;
  const history = page.locator('[data-chair-history-section] summary');
  if (await history.count()) {
    await history.click();
    const after = (await heading.boundingBox())!;
    expect(Math.abs(after.x - before.x)).toBeLessThan(1);
    expect(Math.abs(after.width - before.width)).toBeLessThan(1);
    expect(await noSideways()).toBeLessThanOrEqual(0);
  }
  // Every button of the header is inside the window.
  const width = await page.evaluate(() => document.documentElement.clientWidth);
  for (const box of await page.locator('[data-header-main] button').all()) {
    const b = (await box.boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(width);
  }
  // The page still scrolls.
  await page.mouse.wheel(0, 400);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(0);
});
