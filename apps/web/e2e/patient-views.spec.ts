import { expect, test } from '@playwright/test';
import { ADMIN, BOARD, loginViaApi, PHYSIO } from './fixtures.ts';

/**
 * Phase 6d (user decision 2026-12-13): "מי צפה בדף" in the patient page – who opened it and when,
 * only for the physio manager (2026-12-23); a physiotherapist and management do not see the section at all.
 */
async function aPatientId(page: import('@playwright/test').Page): Promise<string> {
  const login = await page.request.post('/api/v1/auth/login', {
    headers: { 'x-galgalook-client': 'web' },
    data: { fullName: ADMIN.fullName, password: ADMIN.password },
  });
  const headers = { 'x-galgalook-client': 'web', Authorization: `Bearer ${(await login.json()).accessToken}` };
  const patients: Array<{ id: string }> = await (await page.request.get('/api/v1/patients', { headers })).json();
  return patients[5]!.id;
}

test('a physiotherapist opens the page; only the physio manager sees it in "מי צפה בדף"', async ({ page }) => {
  const id = await aPatientId(page);

  await loginViaApi(page, PHYSIO);
  await page.goto(`/patients/${id}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('[data-patient-views]')).toHaveCount(0);

  await loginViaApi(page, BOARD);
  await page.goto(`/patients/${id}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('[data-patient-views]')).toHaveCount(0);

  for (const user of [ADMIN]) {
    await loginViaApi(page, user);
    await page.goto(`/patients/${id}`);
    const section = page.locator('[data-patient-views]');
    await expect(section).toBeVisible();
    // Closed until clicked.
    await expect(section.locator('[data-patient-view]')).toHaveCount(0);
    await section.getByText('מי צפה בדף').click();
    await expect(section.locator('[data-patient-view]').filter({ hasText: PHYSIO.fullName }).first()).toContainText('פיזיותרפיסט');
    await expect(section.locator('[data-patient-view]').filter({ hasText: user.fullName }).first()).toBeVisible();
  }
});
