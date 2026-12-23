import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, contrast, loginViaApi, PHYSIO, rgbOf } from './fixtures.ts';

/**
 * Group 5 of the screen simplification (2026-12-23): the patient page (one "פרטים" card, the chair, the actions, closed
 * histories with their number), the chair page in two columns on a computer, the storage page (compact rows in "פנויים" /
 * "בתיקון") and the request's urgency in three levels – on a computer, an Android phone and an iPhone (WebKit).
 */

async function server(page: Page) {
  const login = await page.request.post('/api/v1/auth/login', { headers: { 'x-galgalook-client': 'web' }, data: PHYSIO });
  const headers = { 'x-galgalook-client': 'web', Authorization: `Bearer ${(await login.json()).accessToken}` };
  const call = async <T,>(path: string, data?: object): Promise<T> => {
    const res = data ? await page.request.post(`/api/v1${path}`, { headers, data }) : await page.request.get(`/api/v1${path}`, { headers });
    expect(res.status(), await res.text()).toBeLessThan(400);
    return (await res.json()) as T;
  };
  const catalogs = await call<{
    models: Array<{ id: string }>;
    seatSizes: Array<{ id: string }>;
    departments: Array<{ id: string; name: string }>;
    locations: Array<{ id: string; type: string; name: string }>;
  }>('/catalogs');
  const department = catalogs.departments.find((d) => d.name === 'טופז')!;
  // The last storage room: other specs mostly use the first two.
  const storage = catalogs.locations.filter((l) => l.type === 'storage').at(-1)!;
  return {
    storage,
    chair: () =>
      call<{ id: string; assetCode: string }>('/wheelchairs', {
        modelId: catalogs.models[0]!.id,
        seatSizeId: catalogs.seatSizes[0]!.id,
        condition: 'ready',
        manufacturer: '',
        serialNumber: '',
        acquisitionDate: '',
        footrestType: '',
        armrestType: '',
        notes: '',
        storageLocationId: storage.id,
      }),
    patient: (name: string) =>
      call<{ id: string; displayName: string }>('/patients', { firstName: name, lastName: 'קבוצה', departmentId: department.id, active: true, allowDuplicateName: true }),
    assign: (wheelchairId: string, patientId: string) => call('/assignments', { wheelchairId, patientId }),
    repair: (wheelchairId: string) => call(`/wheelchairs/${wheelchairId}/repairs`, { note: null }),
  };
}

/** Buttons and labels inside these boxes stay on one line and inside their box. */
async function expectOneLine(page: Page, scope: string) {
  const bad = await page.evaluate((selector) => {
    const out: string[] = [];
    for (const root of document.querySelectorAll(selector)) {
      for (const el of root.querySelectorAll<HTMLElement>('button, a, label')) {
        const r = el.getBoundingClientRect();
        if (!r.width) continue;
        const line = parseFloat(getComputedStyle(el).lineHeight) || 24;
        const parts = [...el.querySelectorAll('*')].map((c) => c.getBoundingClientRect()).filter((c) => c.width > 1 && c.height > 1);
        const inside = parts.every((c) => c.left >= r.left - 1 && c.right <= r.right + 1);
        if (!inside || r.height >= line * 2 + 16) out.push(`${(el.innerText || el.getAttribute('aria-label') || '').trim()} (${Math.round(r.width)}×${Math.round(r.height)})`);
      }
    }
    return out;
  }, scope);
  expect(bad, `buttons that wrap or stick out in ${scope}`).toEqual([]);
}

const axe = async (page: Page, include: string) =>
  (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).include(include).analyze()).violations.map((v) => `${v.id}: ${v.help}`);

/** The chosen urgency button: its own hue (teal / orange / red) and white text with contrast ≥ 4.5:1. */
async function expectChosenColor(option: import('@playwright/test').Locator, hue: 'teal' | 'orange' | 'red') {
  const [r, g, b] = await rgbOf(option);
  if (hue === 'teal') expect(g! > r! && b! > r!).toBe(true);
  if (hue === 'orange') expect(r! > g! && g! > b!).toBe(true);
  if (hue === 'red') expect(r! > 150 && g! < 60 && b! < 60).toBe(true);
  expect(contrast([r!, g!, b!], await rgbOf(option, 'color'))).toBeGreaterThanOrEqual(4.5);
}

const box = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!;
const word = (name: string) => ({ desktop: 'מחשב', phone: 'טלפון', iphone: 'אייפון' })[name] ?? name;

test('the patient page: one "פרטים" card, the chair, the actions; closed histories with their number', async ({ page }, testInfo) => {
  const computer = testInfo.project.name === 'desktop';
  const api = await server(page);
  const p = await api.patient(`דף${word(testInfo.project.name)}${Date.now() % 100000}`);
  const chair = await api.chair();
  await api.assign(chair.id, p.id);

  await loginViaApi(page, PHYSIO);
  await page.goto(`/patients/${p.id}`);
  const details = page.locator('[data-patient-details]');
  await expect(details).toBeVisible();
  await expect(details.getByRole('heading')).toHaveText('פרטים');
  await expect(details).toContainText('ציוד נלווה');
  await expect(details).toContainText('מתאים ל…');
  // No separate cards for them any more.
  await expect(page.getByRole('heading', { name: 'ציוד נלווה' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'מתאים ל…' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'הכיסא', exact: true })).toBeVisible();
  await expect(page.locator('[data-chair-area]')).toContainText(chair.assetCode);
  await expect(page.locator('[data-patient-actions]')).toBeVisible();

  // The histories: closed, with their number.
  const chairs = page.locator('[data-chair-history-fold]');
  await expect(chairs).not.toHaveAttribute('open', '');
  await expect(chairs.locator('summary')).toContainText('היסטוריית כיסאות');
  await expect(chairs.locator('[data-fold-count]')).toHaveText('(1)');
  await expect(page.locator('[data-physio-history] [data-fold-count]')).toHaveText('(אין)');
  await expect(page.locator('[data-patient-views]')).toHaveCount(0);
  await chairs.locator('summary').click();
  await expect(chairs).toHaveAttribute('open', '');
  await expect(chairs.getByRole('link', { name: new RegExp(chair.assetCode) })).toBeVisible();

  // A computer: the histories on the left of the details; a phone: under the actions.
  const facts = await box(page, '[data-patient-details]');
  const folds = await box(page, '[data-patient-folds]');
  const actions = await box(page, '[data-patient-actions]');
  if (computer) {
    expect(folds.x + folds.width).toBeLessThanOrEqual(facts.x + 2);
    expect(Math.abs(folds.y - facts.y)).toBeLessThan(4);
  } else {
    expect(folds.y).toBeGreaterThanOrEqual(actions.y + actions.height);
  }
  await expectOneLine(page, '[data-chair-area]');
  await expectOneLine(page, '[data-patient-folds] summary');
  expect(await axe(page, 'main')).toEqual([]);

  // "מי צפה בדף": only the physio manager (2026-12-23) – closed, under the other histories.
  await loginViaApi(page, ADMIN);
  await page.goto(`/patients/${p.id}`);
  const views = page.locator('[data-patient-views]');
  await expect(views).toBeVisible();
  await expect(views).not.toHaveAttribute('open', '');
  await views.locator('summary').click();
  await expect(views.locator('[data-patient-view]').first()).toBeVisible();
  expect(await axe(page, 'main')).toEqual([]);
});

test('the chair page: two columns on a computer ("איפה הכיסא" right, the folds left), one column on a phone', async ({ page }, testInfo) => {
  const computer = testInfo.project.name === 'desktop';
  const api = await server(page);
  const p = await api.patient(`כיסא${word(testInfo.project.name)}${Date.now() % 100000}`);
  const chair = await api.chair();
  await api.assign(chair.id, p.id);

  await loginViaApi(page, PHYSIO);
  await page.goto(`/wheelchairs/${chair.id}`);
  await expect(page.locator('[data-chair-where]')).toBeVisible();
  const history = page.locator('[data-chair-history-section]');
  // Added + assigned: at least two entries.
  await expect(history.locator('[data-fold-count]')).toHaveText(/^\(\d+\)$/);
  const where = await box(page, '[data-chair-where]');
  const folds = await box(page, '[data-chair-folds]');
  const header = await box(page, '[data-page-header]');
  expect(header.y + header.height).toBeLessThanOrEqual(Math.min(where.y, folds.y) + 1);
  if (computer) {
    expect(folds.x + folds.width).toBeLessThanOrEqual(where.x + 2);
    expect(Math.abs(folds.y - where.y)).toBeLessThan(4);
  } else {
    expect(folds.y).toBeGreaterThanOrEqual(where.y + where.height);
  }
  await expectOneLine(page, '[data-chair-where]');
  expect(await axe(page, 'main')).toEqual([]);
});

test('the storage page: compact rows in "פנויים (N)" / "בתיקון (N)", the facts in the banner', async ({ page }, testInfo) => {
  const api = await server(page);
  const free = await api.chair();
  const broken = await api.chair();
  await api.repair(broken.id);

  await loginViaApi(page, PHYSIO);
  await page.goto(`/locations/storage/${api.storage.id}`);
  await expect(page.getByRole('heading', { level: 1, name: api.storage.name })).toBeVisible();
  await expect(page.locator('[data-place-facts]')).toHaveText(/^(\d+ כיסאות פנויים|כיסא פנוי אחד) · \d+ בתיקון$/);
  await expect(page.getByRole('heading', { name: 'הכיסאות במחסן' })).toHaveCount(0);
  const freeGroup = page.locator('[data-storage-group="available"]');
  const repairGroup = page.locator('[data-storage-group="in_repair"]');
  await expect(freeGroup.getByRole('heading')).toHaveText(/^פנויים \(\d+\)$/);
  await expect(repairGroup.getByRole('heading')).toHaveText(/^בתיקון \(\d+\)$/);
  // "WC-3 · model · size" – no place line, no "פנוי".
  const freeRow = freeGroup.locator(`[data-storage-chair="${free.assetCode}"]`);
  await expect(freeRow.locator('[data-chair-line]')).toHaveText(new RegExp(`^${free.assetCode} · .+ · \\d+X\\d+$`));
  await expect(freeRow).not.toContainText(api.storage.name);
  await expect(freeRow).not.toContainText('פנוי');
  const repairRow = repairGroup.locator(`[data-storage-chair="${broken.assetCode}"]`);
  await expect(repairRow).toContainText('בתיקון');
  // Each row is one line (the code, model and size do not wrap on a phone).
  const row = await freeRow.boundingBox();
  expect(row!.height).toBeLessThan(64);
  // The banner's ⋮ stays (editing the place) for those who may edit.
  await expect(page.locator('[data-place-menu]')).toBeVisible();
  await repairRow.click();
  await expect(page).toHaveURL(new RegExp(`/wheelchairs/${broken.id}$`));
  await page.goBack();
  expect(await axe(page, 'main')).toEqual([]);
  testInfo.annotations.push({ type: 'device', description: testInfo.project.name });
});

test('"בקשה לכיסא": urgency as three equal buttons in one row, the chosen one in its color; "סיבה (רשות)"', async ({ page }, testInfo) => {
  const api = await server(page);
  const p = await api.patient(`בקשה${word(testInfo.project.name)}${Date.now() % 100000}`);
  await loginViaApi(page, PHYSIO);
  await page.goto(`/patients/${p.id}`);
  await page.locator('[data-patient-actions]').getByRole('button', { name: 'בקשה לכיסא' }).click();
  const dialog = page.getByRole('dialog', { name: 'איזה כיסא צריך?' });
  const levels = dialog.locator('[data-urgency-option]');
  await expect(levels).toHaveText(['רגיל', 'דחוף', 'דחוף מאוד']);
  await expect(dialog.getByRole('radio', { name: 'רגיל', exact: true })).toBeChecked();
  await expectChosenColor(dialog.locator('[data-urgency-option="normal"]'), 'teal');
  const boxes = await levels.evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => ({ top: Math.round(r.top), width: Math.round(r.width) })));
  expect(new Set(boxes.map((b) => b.top)).size).toBe(1);
  await expectOneLine(page, '[data-urgency-picker]');
  await dialog.getByRole('radio', { name: 'דחוף מאוד', exact: true }).check({ force: true });
  await expectChosenColor(dialog.locator('[data-urgency-option="very_urgent"]'), 'red');
  expect(await rgbOf(dialog.locator('[data-urgency-option="normal"]'))).toEqual([255, 255, 255]);
  await dialog.getByRole('radio', { name: 'דחוף', exact: true }).check({ force: true });
  await expectChosenColor(dialog.locator('[data-urgency-option="urgent"]'), 'orange');
  await expect(dialog.getByLabel(/^סיבה/)).toBeVisible();
  await expect(dialog.getByText('הסיבה מוצגת גם להנהלה – בלי שמות ובלי מידע רפואי.')).toBeVisible();
  expect(await axe(page, '[role="dialog"]')).toEqual([]);
});
