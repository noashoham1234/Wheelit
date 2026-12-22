import { expect, test, type Locator, type Page } from '@playwright/test';
import { loginViaApi, PHYSIO } from './fixtures.ts';

/**
 * The chair band (after the "one door" review, 2026-12-09): with the LONGEST model name and a chair in
 * repair, on a phone and on a computer, no text is cut and no text sits on other text – on the
 * department card, in the patient window and on the patient page.
 */

const LONGEST_MODEL = 'כורסא גריאטרית מרופדת';

async function setUp(page: Page, project: string) {
  const login = await page.request.post('/api/v1/auth/login', {
    headers: { 'x-galgalook-client': 'web' },
    data: { fullName: PHYSIO.fullName, password: PHYSIO.password },
  });
  const headers = { 'x-galgalook-client': 'web', Authorization: `Bearer ${(await login.json()).accessToken}` };
  const call = async <T,>(path: string, data?: object): Promise<T> => {
    const res = data ? await page.request.post(`/api/v1${path}`, { headers, data }) : await page.request.get(`/api/v1${path}`, { headers });
    expect(res.status(), await res.text()).toBeLessThan(400);
    return (await res.json()) as T;
  };
  const catalogs = await call<{
    models: Array<{ id: string; name: string }>;
    seatSizes: Array<{ id: string }>;
    departments: Array<{ id: string; name: string }>;
    locations: Array<{ id: string; name: string }>;
  }>('/catalogs');
  const chair = await call<{ id: string; assetCode: string }>('/wheelchairs', {
    modelId: catalogs.models.find((m) => m.name === LONGEST_MODEL)!.id,
    seatSizeId: catalogs.seatSizes[0]!.id,
    condition: 'ready',
    storageLocationId: catalogs.locations.find((l) => l.name === 'מחסן פיזיותרפיה')!.id,
    manufacturer: '',
    serialNumber: '',
    acquisitionDate: '',
    footrestType: '',
    armrestType: '',
    accessoryIds: [],
    notes: '',
  });
  const department = catalogs.departments.find((d) => d.name === 'שוהם')!;
  const patient = await call<{ id: string; displayName: string }>('/patients', {
    firstName: `פס ${project} ${Date.now() % 100000}`,
    lastName: 'ארוכשם',
    departmentId: department.id,
    active: true,
    allowDuplicateName: true,
  });
  await call('/assignments', { wheelchairId: chair.id, patientId: patient.id });
  await call(`/wheelchairs/${chair.id}/repairs`, { note: null });
  return { chair, patient, department };
}

/**
 * The band is ONE compact line (2026-12-22): "WC-5 · <model> · <size>" (wraps between words when needed), then
 * "בתיקון" – a plain word, once. Nothing is cut, nothing sticks out, and the word never sits on the text.
 */
async function expectBandReadable(band: Locator, code: string, compact = true) {
  await expect(band).toBeVisible();
  await expect(band).toHaveAttribute('data-chair-state', 'repair');
  await expect(band.locator('[data-band-code]')).toHaveText(code);
  await expect(band.locator('[data-band-model]')).toContainText(LONGEST_MODEL);
  await expect(band.locator('[data-band-tags]')).toHaveText('בתיקון');
  expect((await band.innerText()).split('בתיקון').length - 1).toBe(1);
  const r = await band.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const text = (el.querySelector('[data-band-code]') as HTMLElement).parentElement!.getBoundingClientRect();
    const tags = (el.querySelector('[data-band-tags]') as HTMLElement).getBoundingClientRect();
    const inside = (x: DOMRect) => x.left >= box.left - 1 && x.right <= box.right + 1 && x.top >= box.top - 1 && x.bottom <= box.bottom + 1;
    return {
      inside: inside(text) && inside(tags),
      // RTL: the word "בתיקון" is at the end (left), never over the text.
      apart: tags.right <= text.left + 1 || tags.top >= text.bottom - 1,
      height: box.height,
    };
  });
  expect(r.inside, 'a part sticks out of the band').toBe(true);
  expect(r.apart, '"בתיקון" sits on the text').toBe(true);
  // Compact on the card and in the window: at most two lines of text (the patient page column is narrower).
  if (compact) expect(r.height).toBeLessThan(80);
}

test('the chair band: the longest model and "בתיקון" are never cut or on top of each other (card, window, patient page)', async ({ page }, testInfo) => {
  const { chair, patient, department } = await setUp(page, testInfo.project.name === 'phone' ? 'טלפון' : 'מחשב');
  await loginViaApi(page, PHYSIO);
  await page.goto(`/locations/department/${department.id}`);
  await page.getByLabel('חיפוש מטופל/ת').fill('ארוכשם');
  const card = page.locator(`[data-patient-card="${patient.displayName}"]`);
  await expectBandReadable(card.locator('[data-chair-band]'), chair.assetCode);
  // The patient's name is a plain title (no link look); a card with a chair has no button (2026-12-22).
  await expect(card.locator('[data-patient-open]')).toHaveCSS('text-decoration-line', 'none');
  await expect(card.locator('[data-main-action]')).toHaveCount(0);
  await expect(card.getByRole('button', { name: /החלפת כיסא/ })).toHaveCount(0);
  // No drag handle while "כיסאות פנויים" is closed.
  await expect(card.locator('[aria-roledescription="כיסא לגרירה"]')).toHaveCount(0);

  await card.locator('[data-patient-open]').click();
  const windowBand = page.locator('[data-patient-window] [data-chair-band]');
  await expectBandReadable(windowBand, chair.assetCode);
  // The window: under the chair "החלפה · למחסן · חזר מתיקון".
  await expect(page.locator('[data-patient-window] [data-chair-action]')).toHaveText(['החלפה', 'למחסן', 'חזר מתיקון']);
  await page.locator('[data-patient-window]').getByRole('link', { name: 'היסטוריה ופרטים מלאים' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(patient.displayName);
  await expectBandReadable(page.locator('main [data-chair-band]').first(), chair.assetCode, false);
});

test('the board: a card shows only the dark "שיוך כיסא" / "שיוך כיסא זמני"; drag handles only with "כיסאות פנויים" open', async ({ page, isMobile }) => {
  await loginViaApi(page, PHYSIO);
  await page.goto('/locations');
  await page.getByRole('link', { name: 'אודם', exact: true }).click();
  await expect(page.locator('[data-patient-card]').first()).toBeVisible();
  for (const b of await page.locator('[data-patient-card] [data-main-action]').all()) {
    expect(['assign', 'temporary']).toContain(await b.getAttribute('data-main-action'));
    await expect(b).toHaveClass(/bg-navy-900/);
  }
  // A card with a chair: no button at all; a card without one: no "אין כיסא" line.
  for (const card of await page.locator('[data-patient-card]').all()) {
    if (await card.locator('[data-chair-band="chair"]').count()) await expect(card.locator('[data-main-action="assign"]')).toHaveCount(0);
    await expect(card.locator('[data-chair-band="none"]')).toHaveCount(0);
  }
  const grips = page.locator('[data-patient-card] [aria-roledescription="כיסא לגרירה"]');
  await expect(grips).toHaveCount(0);
  if (isMobile) return;
  await page.locator('[data-free-chairs-toggle]').click();
  await expect(grips.first()).toBeVisible();
});
