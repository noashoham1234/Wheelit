import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { BOARD, loginViaApi, PHYSIO, flowDialog } from './fixtures.ts';

/**
 * 4c – the assignment board, since 2026-12-01 inside each department page (לשם here):
 * drag and drop on a computer (always with a confirmation), the ⋮ menu as the keyboard /
 * phone alternative, management read-only. The old address /assignments goes to the places.
 * Every test makes its own chairs and patients (desktop and phone run in parallel).
 */

async function api(page: Page) {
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
  const catalogs = (await (await page.request.get('/api/v1/catalogs', { headers })).json()) as {
    models: Array<{ id: string; name: string }>;
    seatSizes: Array<{ id: string }>;
    departments: Array<{ id: string; name: string }>;
    locations: Array<{ id: string; name: string }>;
  };
  const departmentId = catalogs.departments.find((d) => d.name === 'לשם')!.id;
  return {
    departmentId,
    chair: () =>
      call<{ id: string; assetCode: string }>('/wheelchairs', {
        modelId: catalogs.models.find((m) => m.name === 'TIS')!.id,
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
      }),
    patient: (lastName: string, firstName: string) =>
      call<{ id: string; displayName: string }>('/patients', {
        firstName,
        lastName,
        departmentId: catalogs.departments.find((d) => d.name === 'לשם')!.id,
        active: true,
        allowDuplicateName: true,
      }),
    assign: (wheelchairId: string, patientId: string) => call('/assignments', { wheelchairId, patientId }),
  };
}

/** A last name shared by this test's patients, so the board search shows only them. */
const family = (testInfo: TestInfo) => `לוח${testInfo.project.name === 'phone' ? 'טלפון' : 'מחשב'}${Date.now() % 1_000_000}`;

/** A real mouse drag (dnd-kit starts after the pointer moved a few pixels). */
async function drag(page: Page, source: Locator, target: Locator) {
  await source.scrollIntoViewIfNeeded();
  const s = (await source.boundingBox())!;
  await page.mouse.move(s.x + s.width / 2, s.y + s.height / 2);
  await page.mouse.down();
  await page.mouse.move(s.x + s.width / 2 + 12, s.y + s.height / 2 + 12, { steps: 4 });
  const t = (await target.boundingBox())!;
  await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2, { steps: 15 });
  await page.mouse.up();
  // dnd-kit ignores clicks for 50 ms after a drop (so the drop is not also a click on the chair).
  // A person never clicks that fast; the test waits a little before pressing the dialog's buttons.
  await page.waitForTimeout(150);
}

const card = (page: Page, name: string) => page.locator(`[data-patient-card="${name}"]`);
const chip = (page: Page, code: string) => page.locator(`[data-chair-chip="${code}"]`);
const toasts = (page: Page) => page.getByTestId('toasts');
/** Closes the messages (they cover the bottom of the board for 8 seconds). */
async function closeToasts(page: Page) {
  for (const x of await toasts(page).getByRole('button', { name: 'סגירת הודעה' }).all()) await x.click();
}

async function openBoard(page: Page, departmentId: string, lastName: string, chairCode?: string) {
  await page.goto(`/locations/department/${departmentId}`);
  // The first visit loads the board's code (drag library) – allow for a busy test machine.
  await expect(page.getByRole('heading', { level: 1, name: 'לשם' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('heading', { level: 2, name: 'מטופלי המחלקה' })).toBeVisible({ timeout: 15_000 });
  await page.getByLabel('חיפוש מטופל/ת').fill(lastName);
  // Wait until the searches have filtered the lists: a drag must start where the chair IS,
  // not where it was a moment ago in the longer list.
  await expect(page.locator('[data-patient-card]').first()).toBeVisible();
  await expect(page.locator('[data-patient-card]').filter({ hasNotText: lastName })).toHaveCount(0);
  // "One door": the free chairs are a drawer (computers), and the patients' chairs can be dragged only while it is open.
  const toggle = page.locator('[data-free-chairs-toggle]');
  if (await toggle.count()) await toggle.click();
  if (chairCode) {
    await page.getByLabel('חיפוש כיסא').fill(chairCode);
    await expect(page.getByRole('list', { name: 'כיסאות פנויים' }).locator('[data-chair-chip]')).toHaveCount(1);
  }
}

/**
 * "שמירה" in the flow after a drag. dnd-kit swallows the first click after a drop for a moment; under a
 * heavy full run that moment can land on this click (nothing saved, no message). Click again while the
 * window is still open – never twice for one save: while saving the button is disabled ("שומרים…").
 */
async function saveFlow(dialog: Locator) {
  await expect(async () => {
    const save = dialog.getByRole('button', { name: 'שמירה', exact: true });
    if (await save.isEnabled().catch(() => false)) await save.click({ timeout: 2000 });
    await expect(dialog).toHaveCount(0, { timeout: 5000 });
  }).toPass({ timeout: 40_000 });
}

/** A plain first chair after a drag: "שיוך WC-…" saves (same retry as saveFlow), then the window shows what happened. */
async function assignAfterDrop(dialog: Locator, page: Page, assetCode: string) {
  const done = page.getByRole('dialog', { name: new RegExp(`^${assetCode} שויך ל`) });
  await expect(async () => {
    const save = dialog.locator('[data-flow-save]');
    if (await save.isEnabled().catch(() => false)) await save.click({ timeout: 2000 });
    await expect(done).toBeVisible({ timeout: 5000 });
  }).toPass({ timeout: 40_000 });
  return done;
}

test('drag a free chair onto a patient: a confirmation first, nothing saved before it', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'dragging is for computers');
  // The board sits under the department title: a tall window keeps every card away from the
  // bottom edge, where dragging scrolls the page.
  await page.setViewportSize({ width: 1280, height: 1200 });
  const server = await api(page);
  const last = family(testInfo);
  const chair = await server.chair();
  const patient = await server.patient(last, 'חדש');
  await loginViaApi(page, PHYSIO);
  await openBoard(page, server.departmentId, last, chair.assetCode);
  // No chair (2026-12-22): no chair line on the card.
  await expect(card(page, patient.displayName).locator('[data-chair-band="chair"]')).toHaveCount(0);

  await drag(page, chip(page, chair.assetCode), card(page, patient.displayName));
  // "One door": a drop opens the flow with that chair chosen; a plain first chair = one button "שיוך WC-…" (2026-12-22).
  const confirm = flowDialog(page);
  await expect(confirm.locator(`[data-flow-chair="${chair.assetCode}"]`).first()).toHaveAttribute('aria-checked', 'true');
  await expect(confirm.locator('[data-flow-save]')).toHaveText(`שיוך ${chair.assetCode}`);
  await confirm.getByRole('button', { name: 'ביטול' }).click();
  // Cancelled: nothing changed.
  // No chair (2026-12-22): no chair line on the card.
  await expect(card(page, patient.displayName).locator('[data-chair-band="chair"]')).toHaveCount(0);

  await drag(page, chip(page, chair.assetCode), card(page, patient.displayName));
  const done = await assignAfterDrop(flowDialog(page), page, chair.assetCode);
  await expect(done.locator('[data-flow-card-reminder]')).toContainText(`לתלות על ${chair.assetCode} את כרטיס השם של ${patient.displayName}`);
  await done.getByRole('button', { name: 'סגירה', exact: true }).click();
  await expect(card(page, patient.displayName).locator('[data-chair-chip]')).toHaveAttribute('data-chair-chip', chair.assetCode);
});

test('drag a chair from one patient to another: the first is left without a chair; onto "מחסנים" = return', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'dragging is for computers');
  // The board sits under the department title: a tall window keeps every card away from the
  // bottom edge, where dragging scrolls the page.
  await page.setViewportSize({ width: 1280, height: 1200 });
  const server = await api(page);
  const last = family(testInfo);
  const [chairA, chairC] = [await server.chair(), await server.chair()];
  const a = await server.patient(last, 'אלף');
  const b = await server.patient(last, 'בית');
  const c = await server.patient(last, 'גימל');
  await server.assign(chairA.id, a.id);
  await server.assign(chairC.id, c.id);
  await loginViaApi(page, PHYSIO);
  await openBoard(page, server.departmentId, last);

  // A → B (B has no chair): a plain move.
  await drag(page, chip(page, chairA.assetCode), card(page, b.displayName));
  // "One door": one question about A; here A waits.
  const move = flowDialog(page);
  await expect(move.locator('[data-flow-question]')).toContainText(`${chairA.assetCode} נמצא אצל ${a.displayName}. מה יהיה עם ${a.displayName}?`);
  await move.locator('[data-flow-choice="wait"]').click();
  await expect(move.locator(`[data-flow-review-row="${a.displayName}"]`)).toContainText('בלי כיסא – מחכה לכיסא');
  await saveFlow(move);
  await expect(toasts(page)).toContainText(`${chairA.assetCode} עבר מ${a.displayName} ל`, { timeout: 20_000 });
  await expect(toasts(page)).toContainText('להחליף את כרטיסי השם.', { timeout: 20_000 });
  // No chair (2026-12-22): no chair line on the card.
  await expect(card(page, a.displayName).locator('[data-chair-band="chair"]')).toHaveCount(0);
  await expect(card(page, a.displayName).locator('[data-waiting]')).toHaveText('מחכה לכיסא');
  await expect(card(page, b.displayName)).toContainText(chairA.assetCode);

  // B → C (C has a chair): a replacement for C, with the choice for C's old chair.
  await closeToasts(page);
  await drag(page, chip(page, chairA.assetCode), card(page, c.displayName));
  const replace = flowDialog(page);
  await replace.locator('[data-flow-choice="wait"]').click();
  await expect(replace.locator('[data-flow-question]')).toContainText(`מה לעשות עם ${chairC.assetCode}?`);
  await replace.locator('[data-flow-choice="storage"]').click();
  // Two patients change (B waits): "הבא" to the review – disabled until the storage room is chosen (right under the choice).
  await expect(replace.locator('[data-flow-next]')).toBeDisabled();
  await replace.locator('[data-storage-chips]').getByRole('radio', { name: 'מחסן מבואה' }).click();
  await replace.locator('[data-flow-next]').click();
  await saveFlow(replace);
  await expect(toasts(page)).toContainText(`${chairA.assetCode} עבר מ${b.displayName} ל${c.displayName}. ${b.displayName} מחכה לכיסא.`, { timeout: 20_000 });
  await expect(card(page, c.displayName)).toContainText(chairA.assetCode);

  // C's chair onto "מחסנים": the normal return dialog.
  await closeToasts(page);
  await drag(page, chip(page, chairA.assetCode), page.locator('[data-storage-drop]'));
  const back = page.getByRole('dialog', { name: `החזרת ${chairA.assetCode} למחסן` });
  await back.getByRole('radio', { name: 'מחסן קומת כניסה' }).check();
  await back.getByRole('radio', { name: 'הכיסא תקין' }).check();
  await back.getByRole('button', { name: 'החזרה', exact: true }).click();
  // No chair (2026-12-22): no chair line on the card.
  await expect(card(page, c.displayName).locator('[data-chair-band="chair"]')).toHaveCount(0);
});

test('a transfer chain from the ⋮ menu: B takes A\'s chair, A gets a free one – saved together at the end', async ({ page }, testInfo) => {
  const server = await api(page);
  const last = family(testInfo);
  const [chair, free] = [await server.chair(), await server.chair()];
  const a = await server.patient(last, 'ראשון');
  const b = await server.patient(last, 'שני');
  await server.assign(chair.id, a.id);
  await loginViaApi(page, PHYSIO);
  await openBoard(page, server.departmentId, last);
  // "One door": the card's one main button.
  await card(page, b.displayName).locator('[data-main-action="assign"]').click();
  const dialog = flowDialog(page);
  // A chair of another patient: found by the search (or under "להראות גם כיסאות שנמצאים אצל מטופלים אחרים").
  await dialog.getByLabel('חיפוש כיסא').fill(chair.assetCode);
  await expect(dialog.locator(`[data-flow-chair="${chair.assetCode}"]`)).toContainText(`אצל ${a.displayName}`);
  await dialog.locator(`[data-flow-chair="${chair.assetCode}"]`).click();
  await expect(dialog.locator('[data-flow-next]')).toHaveText('הבא');
  await dialog.locator('[data-flow-next]').click();
  // A needs a chair now: another chair, the same way.
  await dialog.locator('[data-flow-choice="another"]').click();
  await expect(dialog.locator('[data-flow-question]')).toHaveText(`איזה כיסא לשייך ל${a.displayName}?`);
  await dialog.getByLabel('חיפוש כיסא').fill(free.assetCode);
  await dialog.locator(`[data-flow-chair="${free.assetCode}"]`).click();
  await dialog.locator('[data-flow-next]').click();
  // Before ← after for both, then one save.
  await expect(dialog.locator(`[data-flow-review-row="${b.displayName}"] [data-flow-after]`)).toContainText(chair.assetCode);
  await expect(dialog.locator(`[data-flow-review-row="${a.displayName}"] [data-flow-before]`)).toContainText(chair.assetCode);
  await expect(dialog.locator(`[data-flow-review-row="${a.displayName}"] [data-flow-after]`)).toContainText(free.assetCode);
  // No chair (2026-12-22): no chair line on the card.
  await expect(card(page, b.displayName).locator('[data-chair-band="chair"]')).toHaveCount(0);
  await saveFlow(dialog);
  await expect(toasts(page)).toContainText('בוצעו 2 העברות', { timeout: 20_000 });
  await expect(card(page, b.displayName)).toContainText(chair.assetCode);
  await expect(card(page, a.displayName)).toContainText(free.assetCode);
  await expect(card(page, a.displayName).locator('[data-waiting]')).toHaveCount(0);
});

test('the old board address goes to "מחלקות"; the board is no longer in the menu', async ({ page }) => {
  await loginViaApi(page, PHYSIO);
  await page.goto('/assignments');
  await expect(page).toHaveURL(/\/locations$/);
  await expect(page.getByRole('heading', { level: 1, name: 'מחלקות' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'לוח שיוכים' })).toHaveCount(0);
});

test('management sees the board read-only: no dragging, no menus, no explanation', async ({ page }) => {
  const server = await api(page);
  await loginViaApi(page, BOARD);
  await page.goto(`/locations/department/${server.departmentId}`);
  // The first visit loads the board's code (drag library) – allow for a busy test machine.
  await expect(page.getByRole('heading', { level: 2, name: 'מטופלי המחלקה' })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-patient-card]').first()).toBeVisible();
  await expect(page.locator('[aria-roledescription="כיסא לגרירה"]')).toHaveCount(0);
  await expect(page.locator('[data-storage-drop]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^פעולות עבור / })).toHaveCount(0);
  await expect(page.locator('[data-main-action]')).toHaveCount(0);
  await expect(page.getByText(/הרשאת צפייה בלבד|מותרת רק ל|אין לך הרשאה לפעולה/)).toHaveCount(0);
});
