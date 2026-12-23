import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { loginViaApi, PHYSIO } from './fixtures.ts';

/**
 * The department page and the patient window, simplified (2026-12-22, approved mockup): a card has one compact chair
 * line and only the dark "שיוך כיסא" / "שיוך כיסא זמני"; the window has the chair with "החלפה · למחסן · לתיקון" under
 * it and below only actions on the patient; a phone shows the usual window without scrolling. Computer, Android and
 * iPhone (WebKit).
 */

const word = (project: string) => ({ desktop: 'מחשב', phone: 'טלפון', iphone: 'אייפון' })[project] ?? project;

async function server(page: Page) {
  const login = await page.request.post('/api/v1/auth/login', { headers: { 'x-galgalook-client': 'web' }, data: PHYSIO });
  const headers = { 'x-galgalook-client': 'web', Authorization: `Bearer ${(await login.json()).accessToken}` };
  const call = async <T,>(path: string, data?: object): Promise<T> => {
    const res = data ? await page.request.post(`/api/v1${path}`, { headers, data }) : await page.request.get(`/api/v1${path}`, { headers });
    expect(res.status(), await res.text()).toBeLessThan(400);
    return (await res.json()) as T;
  };
  const catalogs = await call<{ models: Array<{ id: string }>; seatSizes: Array<{ id: string }>; departments: Array<{ id: string; name: string }>; locations: Array<{ id: string; type: string }> }>(
    '/catalogs',
  );
  const department = catalogs.departments.find((d) => d.name === 'טופז')!;
  const base = { modelId: catalogs.models[1]!.id, seatSizeId: catalogs.seatSizes[1]!.id, condition: 'ready', manufacturer: '', serialNumber: '', acquisitionDate: '', footrestType: '', armrestType: '', notes: '' };
  return {
    department,
    patient: (name: string) =>
      call<{ id: string; displayName: string }>('/patients', { firstName: name, lastName: 'חלון', departmentId: department.id, active: true, allowDuplicateName: true }),
    chair: () => call<{ id: string; assetCode: string }>('/wheelchairs', { ...base, storageLocationId: catalogs.locations.find((l) => l.type === 'storage')!.id }),
    privateChair: (ownerId: string) => call<{ id: string; assetCode: string }>('/wheelchairs', { ...base, storageLocationId: '', ownership: 'private', ownerPatientId: ownerId }),
    assign: (wheelchairId: string, patientId: string) => call('/assignments', { wheelchairId, patientId }),
    repair: (wheelchairId: string) => call(`/wheelchairs/${wheelchairId}/repairs`, { note: null }),
    leave: async (patientId: string, firstName: string) => {
      const res = await page.request.put(`/api/v1/patients/${patientId}`, {
        headers,
        data: { firstName, lastName: 'חלון', departmentId: department.id, presence: 'left', allowDuplicateName: true },
      });
      expect(res.status(), await res.text()).toBeLessThan(400);
    },
  };
}

async function openDepartmentPage(page: Page, id: string, search: string) {
  await page.goto(`/locations/department/${id}`);
  await page.getByRole('searchbox', { name: 'חיפוש מטופל/ת לפי שם' }).fill(search);
}

test('department page: the toolbar, compact cards (a chair = one line, no button; no chair = only "שיוך כיסא"), the window with the chair actions', async ({ page }, testInfo) => {
  const project = word(testInfo.project.name);
  const tag = `${project}${Date.now() % 100000}`;
  const api = await server(page);
  const withChair = await api.patient(`עם ${tag}`);
  const without = await api.patient(`בלי ${tag}`);
  const chair = await api.chair();
  await api.assign(chair.id, withChair.id);
  await loginViaApi(page, PHYSIO);
  await openDepartmentPage(page, api.department.id, tag);

  // The toolbar: no "מטופלי המחלקה" title, one search field (its name for screen readers), the tools beside / under it.
  await expect(page.getByRole('heading', { name: 'מטופלי המחלקה' })).toHaveClass(/sr-only/);
  await expect(page.getByRole('searchbox', { name: 'חיפוש מטופל/ת לפי שם' })).toHaveAttribute('placeholder', 'חיפוש מטופל/ת לפי שם');
  const tools = await page.locator('[data-board-tools]').evaluate((el) => {
    const search = el.querySelector('input[type="search"]')!.getBoundingClientRect();
    const others = [...el.querySelectorAll('select, button')].map((b) => b.getBoundingClientRect());
    return { searchBottom: search.bottom, tops: others.map((r) => Math.round(r.top)), right: Math.max(...others.map((r) => r.right)), width: el.getBoundingClientRect().right };
  });
  if (testInfo.project.name === 'desktop') {
    expect(tools.tops.every((t) => t < tools.searchBottom)).toBe(true);
  } else {
    // A phone: sort, selection and scan – one row under the search, inside the screen.
    expect(tools.tops).toHaveLength(3);
    expect(new Set(tools.tops).size).toBe(1);
    expect(tools.tops[0]).toBeGreaterThanOrEqual(tools.searchBottom - 1);
    expect(tools.right).toBeLessThanOrEqual(tools.width + 1);
  }

  // A card with a chair: ONE compact green line "WC-… · model · size", no button.
  const cardWith = page.locator(`[data-patient-card="${withChair.displayName}"]`);
  const band = cardWith.locator('[data-chair-band="chair"]');
  await expect(band).toHaveAttribute('data-chair-state', 'ready');
  await expect(band).toContainText(new RegExp(`${chair.assetCode} · .+ · \\d+X\\d+`));
  expect((await band.boundingBox())!.height).toBeLessThan(60);
  await expect(cardWith.getByRole('button', { name: /החלפת כיסא|החזרת/ })).toHaveCount(0);
  await expect(cardWith.locator('[data-main-action]')).toHaveCount(0);
  // A card without a chair: only the dark "שיוך כיסא" (no "אין כיסא" line).
  const cardWithout = page.locator(`[data-patient-card="${without.displayName}"]`);
  await expect(cardWithout.locator('[data-chair-band]')).toHaveCount(0);
  await expect(cardWithout.locator('[data-main-action="assign"]')).toHaveText('שיוך כיסא');
  await expect(cardWithout.locator('[data-main-action="assign"]')).toHaveClass(/bg-navy-900/);

  // The window of the patient with a chair: the chair, under it "החלפה · למחסן · לתיקון", then only actions on the patient.
  await cardWith.locator('[data-patient-open]').click();
  const win = page.locator('[data-patient-window]');
  await expect(win.locator('[data-chair-action]')).toHaveText(['החלפה', 'למחסן', 'לתיקון']);
  await expect(win.getByRole('group', { name: `פעולות על הכיסא ${chair.assetCode}` })).toBeVisible();
  await expect(win.locator('[data-patient-action]')).toHaveText(['עריכת פרטים', 'הדפסת כרטיס שם', 'בקשה לכיסא', 'היסטוריה ופרטים מלאים']);
  // A phone shows the usual window without scrolling.
  if (testInfo.project.name !== 'desktop') {
    const fits = await page.getByRole('dialog').evaluate((dialog) => {
      const scrollers = [...dialog.querySelectorAll<HTMLElement>('*')].filter((el) => el.scrollHeight > el.clientHeight + 1 && ['auto', 'scroll'].includes(getComputedStyle(el).overflowY));
      return scrollers.length === 0;
    });
    expect(fits, 'the window scrolls on a phone').toBe(true);
  }
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).include('[role="dialog"]').analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  // "החלפה" is the full replacement (with "מה עם הכיסא הקודם?").
  await win.locator('[data-chair-action="replace"]').click();
  await expect(page.locator('[data-flow-question]')).toBeVisible();
  await page.keyboard.press('Escape');

  // The window of the patient without a chair: grey "אין כיסא" and the dark "שיוך כיסא".
  await cardWithout.locator('[data-patient-open]').click();
  const none = win.locator('[data-chair-band="none"]');
  await expect(none).toHaveText('אין כיסא');
  await expect(none).toHaveClass(/bg-slate-50/);
  await expect(win.locator('[data-main-action="assign"]')).toHaveClass(/bg-navy-900/);
  await expect(win.locator('[data-chair-action]')).toHaveCount(0);
});

test('a private chair in repair: without a temporary chair the dark "שיוך כיסא זמני"; with one its line, and "החזרה למחסן" next to it in the window', async ({ page }, testInfo) => {
  const tag = `${word(testInfo.project.name)}${Date.now() % 100000}`;
  const api = await server(page);
  const owner = await api.patient(`פרטי ${tag}`);
  const priv = await api.privateChair(owner.id);
  await api.repair(priv.id);
  await loginViaApi(page, PHYSIO);
  await openDepartmentPage(page, api.department.id, tag);
  const card = page.locator(`[data-patient-card="${owner.displayName}"]`);
  // The private chair's line in orange: "פרטי" + "בתיקון"; no temporary chair yet → the dark button.
  await expect(card.locator('[data-chair-band="chair"]')).toHaveAttribute('data-chair-state', 'repair');
  await expect(card.locator('[data-band-tags]')).toContainText('פרטי');
  await expect(card.locator('[data-band-tags]')).toContainText('בתיקון');
  await expect(card.locator('[data-temporary-chair]')).toHaveCount(0);
  await expect(card.locator('[data-main-action="temporary"]')).toHaveText('שיוך כיסא זמני');
  await expect(card.locator('[data-main-action="temporary"]')).toHaveClass(/bg-navy-900/);
  // The window: only "חזר מתיקון" for the private chair (no "החלפה", no "למחסן"), and the dark "שיוך כיסא זמני".
  await card.locator('[data-patient-open]').click();
  const win = page.locator('[data-patient-window]');
  await expect(win.locator('[data-chair-action]')).toHaveText(['חזר מתיקון']);
  await expect(win.locator('[data-main-action="temporary"]')).toBeVisible();
  await page.keyboard.press('Escape');

  // With a temporary chair (the server gives one while the private chair is in repair).
  const spare = await api.chair();
  await api.assign(spare.id, owner.id);
  await page.reload();
  await page.getByRole('searchbox', { name: 'חיפוש מטופל/ת לפי שם' }).fill(tag);
  const line = card.locator('[data-temporary-chair]');
  await expect(line.locator('[data-temporary]')).toHaveText('זמני');
  await expect(line).toContainText(new RegExp(`${spare.assetCode} · .+ · \\d+X\\d+`));
  // The card: no button at all (returning the temporary chair is in the window).
  await expect(card.locator('[data-main-action]')).toHaveCount(0);
  await expect(card.getByRole('button', { name: /החזר/ })).toHaveCount(0);
  await card.locator('[data-patient-open]').click();
  await expect(win.locator('[data-chair-action]')).toHaveText(['חזר מתיקון', 'החזרה למחסן']);
  await expect(win.locator('[data-temporary-chair] [data-chair-action="return-temporary"]')).toBeVisible();
  await expect(win.locator('[data-main-action]')).toHaveCount(0);
  await win.locator('[data-chair-action="return-temporary"]').click();
  await expect(page.getByRole('dialog', { name: `החזרת ${spare.assetCode} למחסן` })).toBeVisible();
});

test('sort = one small button (↕ + "א"ב" / "חדשים קודם"); on "מחלקות" it joins the toolbar while searching and the results start right below', async ({ page }, testInfo) => {
  const tag = `מיון${word(testInfo.project.name)}${Date.now() % 100000}`;
  const api = await server(page);
  // Created "א…" first, then "ת…": by name א, ת; the newest first ת, א.
  const alef = await api.patient(`א${tag}`);
  const tav = await api.patient(`ת${tag}`);
  await loginViaApi(page, PHYSIO);

  // The department page: a button, not a list.
  await openDepartmentPage(page, api.department.id, tag);
  const tools = page.locator('[data-board-tools]');
  await expect(tools.locator('select')).toHaveCount(0);
  const sort = tools.locator('[data-patient-sort]');
  await expect(sort).toHaveAttribute('data-patient-sort', 'name');
  await expect(sort).toHaveAccessibleName('מיון: לפי א"ב');
  await expect(sort).toHaveAccessibleDescription('לחיצה: מיון חדשים קודם');
  await expect(sort).toContainText('א"ב');
  const names = page.locator('[data-patient-card]');
  await expect(names).toHaveCount(2);
  await expect(names.first()).toHaveAttribute('data-patient-card', alef.displayName);
  await sort.click();
  await expect(sort).toHaveAccessibleName('מיון: חדשים קודם');
  await expect(sort).toContainText('חדשים קודם');
  await expect(names.first()).toHaveAttribute('data-patient-card', tav.displayName);

  // "מחלקות": while searching the sort button is in the toolbar; "המחלקות שלי" / "הוספת מחלקה" are hidden.
  await page.goto('/locations');
  const bar = page.locator('[data-locations-tools]');
  await expect(bar.locator('[data-patient-sort]')).toHaveCount(0);
  await page.getByRole('searchbox', { name: 'חיפוש מטופל/ת לפי שם' }).fill(tag);
  const results = page.getByRole('region', { name: 'תוצאות החיפוש' });
  await expect(results.locator('[data-patient-result]')).toHaveCount(2);
  await expect(bar.locator('[data-patient-sort]')).toBeVisible();
  await expect(bar.locator('[data-add-place], [data-my-departments]')).toHaveCount(0);
  // No sort area above the results: they start right under the toolbar.
  await expect(results.locator('[data-patient-sort], select')).toHaveCount(0);
  const gap = await page.evaluate(() => document.querySelector('[aria-label="תוצאות החיפוש"]')!.getBoundingClientRect().top - document.querySelector('[data-locations-tools]')!.getBoundingClientRect().bottom);
  expect(gap).toBeLessThanOrEqual(16);
  await expect(results.locator('[data-patient-result]').first()).toHaveAttribute('data-patient-result', alef.displayName);
  await bar.locator('[data-patient-sort]').click();
  await expect(results.locator('[data-patient-result]').first()).toHaveAttribute('data-patient-result', tav.displayName);
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).include('main').analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  // Clearing the search brings the buttons back.
  await page.getByRole('searchbox', { name: 'חיפוש מטופל/ת לפי שם' }).fill('');
  await expect(bar.locator('[data-patient-sort]')).toHaveCount(0);
  await expect(bar.locator('[data-add-place="departments"]')).toBeVisible();
});

test('a patient who left with a chair: the light "החזרת הכיסא למחסן" on the card; "למחסן" in the window', async ({ page }, testInfo) => {
  const tag = `עזב${word(testInfo.project.name)}${Date.now() % 100000}`;
  const api = await server(page);
  const left = await api.patient(tag);
  const chair = await api.chair();
  await api.assign(chair.id, left.id);
  await api.leave(left.id, tag);
  await loginViaApi(page, PHYSIO);
  await openDepartmentPage(page, api.department.id, tag);
  const card = page.locator(`[data-patient-card="${left.displayName}"]`);
  await expect(card.locator('[data-presence]')).toContainText('עזב/ה את המוסד');
  const back = card.locator('[data-main-action="return"]');
  await expect(back).toHaveText('החזרת הכיסא למחסן');
  // Light, not dark (dark = giving a chair).
  await expect(back).not.toHaveClass(/bg-navy-900/);
  await expect(back).toHaveClass(/bg-white/);
  await card.locator('[data-patient-open]').click();
  const win = page.locator('[data-patient-window]');
  await expect(win.locator('[data-chair-action]')).toHaveText(['למחסן', 'לתיקון']);
  await page.keyboard.press('Escape');
  await back.click();
  await expect(page.getByRole('dialog', { name: `החזרת ${chair.assetCode} למחסן` })).toBeVisible();
});

/** The two bottom buttons (2026-12-22): equal halves, each on one line; right = ביטול / חזרה / סגירה, left = the action. */
async function expectFooter(page: Page, right: string, left: string | RegExp) {
  const buttons = page.getByRole('dialog').last().locator('[data-modal-footer] > *');
  await expect(buttons).toHaveCount(2);
  await expect(buttons.first()).toHaveText(right);
  await expect(buttons.last()).toHaveText(left);
  const boxes = await buttons.evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      const line = parseFloat(getComputedStyle(el).lineHeight) || 24;
      // Every part (icon, text) inside the button – an RTL overflow to the left is not in scrollWidth.
      const inside = [...el.querySelectorAll("*")].every((child) => {
        const c = child.getBoundingClientRect();
        return c.width === 0 || (c.left >= r.left - 1 && c.right <= r.right + 1);
      });
      const range = document.createRange();
      range.selectNodeContents(el);
      const text = range.getBoundingClientRect();
      return { x: r.x, width: r.width, oneLine: inside && text.left >= r.left - 1 && text.right <= r.right + 1 && r.height < line * 2 + 16 };
    }),
  );
  expect(Math.abs(boxes[0]!.width - boxes[1]!.width)).toBeLessThanOrEqual(2);
  expect(boxes[0]!.x).toBeGreaterThan(boxes[1]!.x);
  expect(boxes.every((b) => b.oneLine), 'a footer button wraps or is cut').toBe(true);
}

const axeDialog = async (page: Page) =>
  (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).include('[role="dialog"]').analyze()).violations.map((v) => `${v.id}: ${v.help}`);

test('the assignment flow (2026-12-22): a first chair in one step with the name-card reminder; a replacement in two steps with "מה יקרה:"', async ({ page }, testInfo) => {
  const tag = `זרימה${word(testInfo.project.name)}${Date.now() % 100000}`;
  const api = await server(page);
  const p = await api.patient(tag);
  const [first, second] = [await api.chair(), await api.chair()];
  await loginViaApi(page, PHYSIO);
  await openDepartmentPage(page, api.department.id, tag);

  // 1. A first chair: compact rows, the search without a title (+ the scan icon on a phone), one step.
  await page.locator(`[data-patient-card="${p.displayName}"] [data-main-action="assign"]`).click();
  const flow = page.getByRole('dialog').filter({ has: page.locator('[data-flow-question]') });
  await expect(flow.locator('[data-flow-chair]').first()).toBeVisible();
  await expect(flow.getByRole('searchbox', { name: 'חיפוש כיסא' })).toHaveAttribute('placeholder', 'חיפוש קוד או דגם');
  await expect(flow.getByRole('button', { name: 'סריקת ברקוד' })).toHaveCount(testInfo.project.name === 'desktop' ? 0 : 1);
  // Two small buttons under the search (2026-12-22): "גם כיסאות אצל מטופלים" and, at the end, "+ בקשה לכיסא" – one row,
  // each on one line; no folded bar or link at the bottom any more.
  const tools = flow.locator('[data-flow-tools]');
  const showHeld = tools.getByRole('button', { name: 'גם כיסאות אצל מטופלים' });
  const ask = tools.getByRole('button', { name: 'בקשה לכיסא', exact: true });
  await expect(showHeld).toHaveAttribute('aria-pressed', 'false');
  const [h, r] = [(await showHeld.boundingBox())!, (await ask.boundingBox())!];
  expect(Math.abs(h.y - r.y)).toBeLessThanOrEqual(2);
  expect(h.x).toBeGreaterThan(r.x);
  expect(Math.abs(h.height - r.height)).toBeLessThanOrEqual(1);
  await expectOneLineButtons(page, '[data-flow-tools]');
  await expect(flow.getByText('להראות גם כיסאות שנמצאים אצל מטופלים אחרים')).toHaveCount(0);
  await expect(flow.getByText(/לא מצאת\?/)).toHaveCount(0);
  await expect(flow.locator('[data-flow-held]')).toHaveCount(0);
  // On: the chairs of other patients as the last group, scrolled into view.
  await showHeld.click();
  await expect(showHeld).toHaveAttribute('aria-pressed', 'true');
  const heldGroup = flow.locator('[data-flow-held]');
  await expect(heldGroup.getByRole('heading', { name: 'אצל מטופלים אחרים' })).toBeVisible();
  await expect(heldGroup.getByRole('heading', { name: 'אצל מטופלים אחרים' })).toBeInViewport();
  await expect(heldGroup.locator('[data-flow-chair-where]').first()).toHaveText(/^אצל .+ · מחלקת .+$/);
  expect(await flow.locator('[data-flow-held] ~ *').count()).toBe(0);
  expect(await axeDialog(page)).toEqual([]);
  // Off again: back to the free chairs only.
  await showHeld.click();
  await expect(heldGroup).toHaveCount(0);
  await expectFooter(page, 'ביטול', 'בחרו כיסא');
  await flow.getByRole('searchbox', { name: 'חיפוש כיסא' }).fill(first.assetCode);
  const row = flow.locator(`[data-flow-chair="${first.assetCode}"]`);
  await expect(row.locator('[data-flow-chair-line]')).toHaveText(new RegExp(`^${first.assetCode} · .+ · \\d+X\\d+$`));
  await expect(row.locator('[data-flow-chair-where]')).not.toContainText('פנוי');
  expect((await row.boundingBox())!.height).toBeLessThan(70);
  await row.click();
  await expectFooter(page, 'ביטול', `שיוך ${first.assetCode}`);
  expect(await axeDialog(page)).toEqual([]);
  await flow.locator('[data-flow-save]').click();
  const done = page.getByRole('dialog', { name: `${first.assetCode} שויך ל${p.displayName}` });
  await expect(done.locator('[data-flow-card-reminder]')).toHaveText(`כרטיס השם: לתלות על ${first.assetCode} את כרטיס השם של ${p.displayName}.`);
  await expectFooter(page, 'סגירה', 'הדפסת כרטיס שם');
  expect(await axeDialog(page)).toEqual([]);
  await done.getByRole('button', { name: 'סגירה', exact: true }).click();

  // 2. A replacement: step 1 the chair ("הבא"), step 2 what happens to the old one – the storage rooms right under
  //    the choice, "מה יקרה:", "שמירה" (no review, no note).
  const card = page.locator(`[data-patient-card="${p.displayName}"]`);
  await expect(card.locator('[data-chair-band="chair"]')).toContainText(first.assetCode);
  await card.locator('[data-patient-open]').click();
  await page.locator('[data-chair-action="replace"]').click();
  await expect(flow.locator('[data-flow-progress]')).toContainText('שלב 1 מתוך 2');
  await flow.getByRole('searchbox', { name: 'חיפוש כיסא' }).fill(second.assetCode);
  await flow.locator(`[data-flow-chair="${second.assetCode}"]`).click();
  await expectFooter(page, 'ביטול', 'הבא');
  await flow.locator('[data-flow-next]').click();
  await expect(flow.locator('[data-flow-question]')).toHaveText(`מה לעשות עם ${first.assetCode}?`);
  await expectFooter(page, 'חזרה', 'שמירה');
  await flow.locator('[data-flow-choice="repair"]').click();
  // The repair still asks where the chair waits (as before).
  await flow.locator('[data-storage-chips]').getByRole('radio', { name: 'מחסן מבואה' }).click();
  await expect(flow.locator('[data-flow-summary]')).toContainText(`${first.assetCode} יישלח לתיקון (ימתין במחסן מבואה).`);
  await flow.locator('[data-flow-choice="storage"]').click();
  await flow.locator('[data-storage-chips]').getByRole('radio', { name: 'מחסן מבואה' }).click();
  await expect(flow.locator('[data-flow-summary]')).toContainText(`${p.displayName} יקבל/תקבל את ${second.assetCode}.`);
  await expect(flow.locator('[data-flow-summary]')).toContainText(`${first.assetCode} יחזור למחסן מבואה.`);
  await expect(flow.getByLabel('הערה')).toHaveCount(0);
  expect(await axeDialog(page)).toEqual([]);
  await flow.locator('[data-flow-save]').click();
  const replaced = page.getByRole('dialog', { name: `${second.assetCode} שויך ל${p.displayName}` });
  await expect(replaced.locator('[data-flow-done-text]')).toHaveText(`${first.assetCode} חזר למחסן מבואה.`);
  await replaced.getByRole('button', { name: 'סגירה', exact: true }).click();
  await expect(card.locator('[data-chair-band="chair"]')).toContainText(second.assetCode);
});

/** Buttons that must stay on one line, inside their box (icon and text): a dialog's footer, toolbars, the chair actions. */
async function expectOneLineButtons(page: Page, scope: string) {
  const bad = await page.evaluate((selector) => {
    const out: string[] = [];
    for (const root of document.querySelectorAll(selector)) {
      for (const el of root.querySelectorAll<HTMLElement>('button, a')) {
        const r = el.getBoundingClientRect();
        if (!r.width) continue;
        const line = parseFloat(getComputedStyle(el).lineHeight) || 24;
        const parts = [...el.querySelectorAll('*')].map((c) => c.getBoundingClientRect()).filter((c) => c.width > 1);
        const range = document.createRange();
        range.selectNodeContents(el);
        const text = range.getBoundingClientRect();
        const inside = [...parts, text].every((c) => c.left >= r.left - 1 && c.right <= r.right + 1);
        if (!inside || r.height >= line * 2 + 16) out.push(`${(el.innerText || el.getAttribute('aria-label') || '').trim()} (${Math.round(r.width)}×${Math.round(r.height)})`);
      }
    }
    return out;
  }, scope);
  expect(bad, `buttons that wrap or stick out in ${scope}`).toEqual([]);
}

test('every button stays on one line (phone, iPhone, computer): toolbars, the chair actions and the dialogs\' footers', async ({ page }, testInfo) => {
  const tag = `שורה${word(testInfo.project.name)}${Date.now() % 100000}`;
  const api = await server(page);
  const p = await api.patient(tag);
  const chair = await api.chair();
  await api.assign(chair.id, p.id);
  await loginViaApi(page, PHYSIO);
  await page.goto('/locations');
  await expectOneLineButtons(page, '[data-locations-tools], section[aria-labelledby="storage-title"] > div:first-child');
  await openDepartmentPage(page, api.department.id, tag);
  await expectOneLineButtons(page, '[data-board-tools], [data-patient-card], [data-place-color]');
  await page.locator(`[data-patient-card="${p.displayName}"] [data-patient-open]`).click();
  await expectOneLineButtons(page, '[data-chair-area] [role="group"]');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // The dialogs from the window: return, a chair request, editing the patient.
  for (const open of [
    () => page.locator('[data-chair-action="return"]').click(),
    () => page.locator('[data-patient-action="request"] button').click(),
    () => page.locator('[data-patient-action="edit"] button').click(),
  ]) {
    await page.locator(`[data-patient-card="${p.displayName}"] [data-patient-open]`).click();
    await open();
    await expect(page.locator('[data-modal-footer]').last()).toBeVisible();
    await expectOneLineButtons(page, '[data-modal-footer]');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  // Adding a patient (the banner) and the replacement flow.
  await page.locator('[data-banner-action]').click();
  await expectOneLineButtons(page, '[data-modal-footer]');
  await page.keyboard.press('Escape');
});
