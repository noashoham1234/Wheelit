import { expect, test } from '@playwright/test';
import { ADMIN, loginViaApi, openDepartment, patientMenu, PHYSIO, flowDialog, choose, chosen } from './fixtures.ts';

/** "One door" for chair assignment (2026-12-09). */

test('A: "מתאים ל…" is set when adding a patient, shown on the patient page, and can be cleared', async ({ page }, testInfo) => {
  // A random number too: two runs started in the same millisecond once got the same name (the same-name
  // warning then kept "שמירה" disabled – 2026-12-22).
  const name = `התאמה ${testInfo.project.name === 'phone' ? 'טלפון' : 'מחשב'} ${Date.now() % 100000} ${Math.floor(Math.random() * 1e6)}`;
  await loginViaApi(page, PHYSIO);
  await openDepartment(page, 'טופז');
  await page.locator('[data-banner-action]').first().click();
  const dialog = page.getByRole('dialog', { name: 'הוספת מטופל/ת' });
  await dialog.getByLabel('שם משפחה', { exact: true }).fill('בדיקה');
  await dialog.getByLabel('שם פרטי', { exact: true }).fill(name);
  const fit = dialog.locator('[data-patient-fit]');
  await choose(fit, 'דגם', 'ריקליינר');
  await choose(fit, 'מידה', '45X40');
  await dialog.getByRole('button', { name: 'שמירה' }).click();
  await expect(dialog).toBeHidden();

  // The card opens the patient window ("מתאים ל…" there too), which links to the patient page.
  await page.locator('[data-patient-open]', { hasText: `בדיקה ${name}` }).click();
  await expect(page.locator('[data-window-fit]')).toContainText('ריקליינר 45X40');
  await page.locator('[data-patient-window]').getByRole('link', { name: 'היסטוריה ופרטים מלאים' }).click();
  await expect(page.locator('[data-patient-fit-line]')).toHaveText('ריקליינר 45X40');

  await patientMenu(page, 'עריכה');
  const edit = page.getByRole('dialog');
  await expect(chosen(edit.locator('[data-patient-fit]'), 'דגם')).toHaveText('ריקליינר');
  await choose(edit.locator('[data-patient-fit]'), 'דגם', 'לא נקבע');
  await edit.getByRole('button', { name: 'שמירה' }).click();
  await expect(edit).toBeHidden();
  await expect(page.locator('[data-patient-fit-line]')).toHaveText('45X40');
});

/** API helpers for B: chairs (TIS, the first size) and patients in אחלמה. */
async function server(page: import('@playwright/test').Page) {
  const login = await page.request.post('/api/v1/auth/login', {
    headers: { 'x-galgalook-client': 'web' },
    data: { fullName: PHYSIO.fullName, password: PHYSIO.password },
  });
  const headers = { 'x-galgalook-client': 'web', Authorization: `Bearer ${(await login.json()).accessToken}` };
  const call = async <T>(path: string, data: object): Promise<T> => {
    const res = await page.request.post(`/api/v1${path}`, { headers, data });
    expect(res.status(), await res.text()).toBeLessThan(400);
    return (await res.json()) as T;
  };
  const catalogs = await (await page.request.get('/api/v1/catalogs', { headers })).json();
  const model = catalogs.models.find((m: { name: string }) => m.name === 'TIS');
  const size = catalogs.seatSizes[0];
  return {
    chair: () =>
      call<{ id: string; assetCode: string }>('/wheelchairs', {
        modelId: model.id,
        seatSizeId: size.id,
        condition: 'ready',
        storageLocationId: catalogs.locations.find((l: { name: string }) => l.name === 'מחסן פיזיותרפיה').id,
        manufacturer: '',
        serialNumber: '',
        acquisitionDate: '',
        footrestType: '',
        armrestType: '',
        notes: '',
      }),
    patient: (firstName: string, extra: object = {}) =>
      call<{ id: string; displayName: string }>('/patients', {
        firstName,
        lastName: 'דלת',
        departmentId: catalogs.departments.find((d: { name: string }) => d.name === 'אחלמה').id,
        active: true,
        allowDuplicateName: true,
        ...extra,
      }),
    fitOfChair: { fitModelId: model.id, fitSeatSizeId: size.id },
    assign: (wheelchairId: string, patientId: string) => call('/assignments', { wheelchairId, patientId }),
  };
}

const word = (testInfo: import('@playwright/test').TestInfo, w: string) => `${w}${testInfo.project.name === 'phone' ? 'ט' : 'מ'}${Date.now() % 100000}`;
const shot = async (page: import('@playwright/test').Page, testInfo: import('@playwright/test').TestInfo, name: string) => {
  if (process.env.SCREENSHOTS_DIR) await page.screenshot({ path: `${process.env.SCREENSHOTS_DIR}/flow-${testInfo.project.name}-${name}.png` });
};

test('B: a replacement – the best match first, the old chair to a patient who has none, one check, one save', async ({ page }, testInfo) => {
  const api = await server(page);
  const [old, fresh] = [await api.chair(), await api.chair()];
  const p0 = await api.patient(word(testInfo, 'מחליף'));
  await api.assign(old.id, p0.id);
  // X fits the old chair ("מתאים ל…" = its model + size) and has no chair.
  const x = await api.patient(word(testInfo, 'מקבל'), api.fitOfChair);
  await loginViaApi(page, PHYSIO);
  await page.goto(`/patients/${p0.id}`);
  await page.locator('[data-chair-area]').getByRole('button', { name: 'החלפה', exact: true }).click();
  const flow = flowDialog(page);
  await expect(flow.locator('[data-flow-progress]')).toContainText('שלב 1 מתוך 2');
  // P0's "מתאים ל…" came from the old chair: a TIS of that size is the best match.
  await expect(flow.locator('[data-flow-target]')).toContainText('מתאים ל: TIS');
  await expect(flow.locator('[data-flow-chair]').first().locator('[data-flow-badge="best"]')).toBeVisible();
  await shot(page, testInfo, '1-pick');
  await flow.getByLabel('חיפוש כיסא').fill(fresh.assetCode);
  await flow.locator(`[data-flow-chair="${fresh.assetCode}"]`).click();
  await flow.locator('[data-flow-next]').click();

  await expect(flow.locator('[data-flow-question]')).toHaveText(`מה לעשות עם ${old.assetCode}?`);
  await flow.locator('[data-flow-choice="patient"]').click();
  await flow.locator('[data-flow-receivers]').getByLabel('חיפוש מטופל/ת').fill(x.displayName);
  await flow.locator(`[data-flow-receiver="${x.displayName}"]`).click();
  await shot(page, testInfo, '2-old');
  await flow.locator('[data-flow-next]').click();

  await expect(flow.locator('[data-flow-progress]')).toHaveCount(0);
  await expect(flow.locator(`[data-flow-review-row="${p0.displayName}"] [data-flow-before]`)).toContainText(old.assetCode);
  await expect(flow.locator(`[data-flow-review-row="${p0.displayName}"] [data-flow-after]`)).toContainText(fresh.assetCode);
  await expect(flow.locator(`[data-flow-review-row="${x.displayName}"] [data-flow-after]`)).toContainText(old.assetCode);
  await expect(flow.locator('[data-flow-labels]')).toContainText(`ולתלות במקומה את המדבקה של ${x.displayName}`);
  await shot(page, testInfo, '3-review');
  await flow.getByRole('button', { name: 'שמירה', exact: true }).click();
  await expect(page.getByTestId('toasts')).toContainText('בוצעו 2 העברות.', { timeout: 20_000 });
  await page.goto(`/patients/${x.id}`);
  await expect(page.getByRole('link', { name: new RegExp(`\\(${old.assetCode}\\)`) })).toBeVisible();
});

test("B: someone else's chair → \"החלפה ביניהם\" in one choice", async ({ page }, testInfo) => {
  const api = await server(page);
  const [mine, theirs] = [await api.chair(), await api.chair()];
  const p0 = await api.patient(word(testInfo, 'אני'));
  const h = await api.patient(word(testInfo, 'הוא'));
  await api.assign(mine.id, p0.id);
  await api.assign(theirs.id, h.id);
  await loginViaApi(page, PHYSIO);
  await page.goto(`/patients/${p0.id}`);
  await page.locator('[data-chair-area]').getByRole('button', { name: 'החלפה', exact: true }).click();
  const flow = flowDialog(page);
  await flow.getByLabel('חיפוש כיסא').fill(theirs.assetCode);
  await flow.locator(`[data-flow-chair="${theirs.assetCode}"]`).click();
  await flow.locator('[data-flow-next]').click();
  await expect(flow.locator('[data-flow-question]')).toHaveText(`${theirs.assetCode} נמצא אצל ${h.displayName}. מה יהיה עם ${h.displayName}?`);
  await shot(page, testInfo, '4-holder');
  await flow.locator('[data-flow-choice="swap"]').click();
  await expect(flow.locator(`[data-flow-review-row="${h.displayName}"] [data-flow-after]`)).toContainText(mine.assetCode);
  await flow.getByRole('button', { name: 'שמירה', exact: true }).click();
  await expect(page.getByTestId('toasts')).toContainText('בוצעו 2 העברות.', { timeout: 20_000 });
  await page.goto(`/patients/${h.id}`);
  await expect(page.getByRole('link', { name: new RegExp(`\\(${mine.assetCode}\\)`) })).toBeVisible();
});

test('D: "סריקה" on a department page (phones) → "למי לשייך את WC-3?"; computers open the free chairs as a drawer', async ({ page, isMobile }) => {
  await loginViaApi(page, PHYSIO);
  await openDepartment(page, 'לשם');
  if (!isMobile) {
    // Computers: no camera button; the free chairs open when wanted.
    await expect(page.locator('[data-board-scan]')).toHaveCount(0);
    const toggle = page.locator('[data-free-chairs-toggle]');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('list', { name: 'כיסאות פנויים' })).toHaveCount(0);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('list', { name: 'כיסאות פנויים' })).toBeVisible();
    return;
  }
  await expect(page.locator('[data-free-chairs-toggle]')).toHaveCount(0);
  // The fake camera shows the label of WC-3 (available in the demo data).
  await page.locator('[data-board-scan]').click();
  const dialog = page.getByRole('dialog', { name: 'למי לשייך את WC-3?' });
  await expect(dialog).toBeVisible({ timeout: 20_000 });
  await expect(dialog.locator('[data-flow-chair-summary]')).toContainText('פנוי');
  // Without a choice the button says what is missing.
  await dialog.locator('[data-flow-next]').click();
  await expect(dialog.getByText('יש לבחור מטופל/ת')).toBeVisible();
  await expect(dialog.locator('[data-flow-patient]').first()).toBeVisible();
  await dialog.getByRole('button', { name: 'ביטול' }).click();
  await expect(dialog).toHaveCount(0);
});

test('review 3: "בקשה חדשה" asks two questions with one title each; dialogs rise from the bottom on a phone and sit in the middle on a computer', async ({ page, isMobile }) => {
  await loginViaApi(page, ADMIN);
  await page.goto('/requests');
  await page.getByRole('button', { name: 'בקשה חדשה' }).click();
  const dialog = page.getByRole('dialog', { name: 'לאיזה מטופל/ת הבקשה?' });
  await expect(dialog).toBeVisible();
  // One title (the question) – no second heading, no explanation text.
  await expect(dialog.getByRole('heading')).toHaveCount(1);
  await expect(dialog.getByText(/מוצגים מטופלים/)).toHaveCount(0);
  await expect(dialog.locator('[data-flow-progress]')).toContainText('שלב 1 מתוך 2');

  // Where the window is: a sheet at the bottom (with the grab line) on a phone; in the middle on a computer.
  const box = (await dialog.boundingBox())!;
  const view = page.viewportSize()!;
  if (isMobile) {
    expect(Math.abs(box.y + box.height - view.height)).toBeLessThanOrEqual(2);
    await expect(dialog.locator('[data-grab-line]')).toBeVisible();
  } else {
    expect(Math.abs(box.x + box.width / 2 - view.width / 2)).toBeLessThanOrEqual(2);
    await expect(dialog.locator('[data-grab-line]')).toBeHidden();
  }

  await dialog.locator('[data-request-next]').click();
  await expect(dialog.getByText('יש לבחור מטופל/ת')).toBeVisible();
  await dialog.locator('[data-patient-choice]').first().click();
  await dialog.locator('[data-request-next]').click();
  const details = page.getByRole('dialog', { name: 'איזה כיסא צריך?' });
  await expect(details.locator('[data-flow-progress]')).toContainText('שלב 2 מתוך 2');
  await expect(details.locator('[data-request-patient]')).toBeVisible();
  await expect(details.getByRole('button', { name: 'שליחה', exact: true })).toBeVisible();
  await details.getByRole('button', { name: 'חזרה' }).click();
  await expect(page.getByRole('dialog', { name: 'לאיזה מטופל/ת הבקשה?' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
