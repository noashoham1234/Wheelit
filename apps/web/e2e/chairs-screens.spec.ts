import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { loginViaApi, PHYSIO } from './fixtures.ts';

/**
 * Group 4 of the screen simplification (2026-12-22): the chair list, the chair page and "הוספת כיסאות" – on a computer,
 * an Android phone and an iPhone (WebKit). Compact rows, no titles over the tools, "הצגת עוד", the chair page's title
 * "WC-…" with its state, "איפה הכיסא" with the same buttons as the patient window, ⋮ for the rest; every button on one line.
 */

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
  return {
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
        storageLocationId: catalogs.locations.find((l) => l.type === 'storage')!.id,
      }),
    patient: (name: string) =>
      call<{ id: string; displayName: string }>('/patients', { firstName: name, lastName: 'כיסאות', departmentId: department.id, active: true, allowDuplicateName: true }),
    assign: (wheelchairId: string, patientId: string) => call('/assignments', { wheelchairId, patientId }),
    repair: (wheelchairId: string) => call(`/wheelchairs/${wheelchairId}/repairs`, { note: null }),
  };
}

/** Buttons and links inside these boxes stay on one line and inside their box (icon and text). */
async function expectOneLine(page: Page, scope: string) {
  const bad = await page.evaluate((selector) => {
    const out: string[] = [];
    for (const root of document.querySelectorAll(selector)) {
      const els = root.matches('button, a') ? [root as HTMLElement] : [...root.querySelectorAll<HTMLElement>('button, a, label')];
      for (const el of els) {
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

const projectWord = (name: string) => ({ desktop: 'מחשב', phone: 'טלפון', iphone: 'אייפון' })[name] ?? name;

test('the chair list (2026-12-22): compact rows with the state as a tag, the tools without titles, "הצגת עוד"', async ({ page }, testInfo) => {
  const phone = testInfo.project.name !== 'desktop';
  const api = await server(page);
  // An assigned chair in repair: both tags.
  const p = await api.patient(`רשימה${projectWord(testInfo.project.name)}${Date.now() % 100000}`);
  const chair = await api.chair();
  await api.assign(chair.id, p.id);
  await api.repair(chair.id);
  await loginViaApi(page, PHYSIO);
  await page.goto('/wheelchairs');
  const rows = page.locator('[data-chair-row]');
  await expect(rows.first()).toBeVisible();

  // The tools: the search without a title (its name for screen readers), "זמין / משויך" without "סטטוס".
  await expect(page.getByRole('searchbox', { name: 'חיפוש' })).toBeVisible();
  await expect(page.locator('label[for="wheelchair-search"]')).toHaveClass(/sr-only/);
  await expect(page.getByRole('group', { name: 'סטטוס' }).locator('legend')).toHaveClass(/sr-only/);
  // "הוספת כיסאות" with the wheelchair+ icon; a phone shows "הוספה" (the name stays).
  const add = page.locator('[data-header-main]').getByRole('link', { name: 'הוספת כיסאות' });
  await expect(add).toBeVisible();
  await expect(add.locator('svg')).toHaveCount(2);
  // The printing button: a printer; a phone says "הדפסת ברקודים".
  const pick = page.locator('[data-selection-mode]');
  await expect(pick).toHaveText(phone ? 'הדפסת ברקודים' : 'בחירה להדפסת ברקודים');
  await expect(pick.locator('svg.lucide-printer')).toHaveCount(1);
  if (!phone) {
    // The sizes in the same row as "זמין / משויך", the count at its end.
    const sameRow = await page.evaluate(() => {
      const status = document.querySelector('[data-chair-tools] fieldset label')!.getBoundingClientRect();
      const count = document.querySelector('[data-chair-count]')!.getBoundingClientRect();
      return Math.abs(status.top + status.height / 2 - (count.top + count.height / 2)) < 12;
    });
    expect(sameRow).toBe(true);
    await expect(page.locator('[data-chair-count]')).toHaveText(/^\d+ כיסאות$/);
  }
  await expectOneLine(page, '[data-chair-tools], [data-header-main]');

  // A compact row: "WC-… · model · size", under it where it is; the state as a tag.
  await page.getByRole('searchbox', { name: 'חיפוש' }).fill(chair.assetCode);
  const row = page.locator(`[data-chair-row="${chair.assetCode}"]`);
  await expect(row.locator('[data-chair-line]')).toHaveText(new RegExp(`^${chair.assetCode} · .+ · \\d+X\\d+$`));
  await expect(row.locator('[data-chair-place]')).toHaveText(`${p.displayName} · טופז`);
  await expect(row.locator('[data-chair-tags]')).toHaveText(/משויך\s*בתיקון/);
  await expect(row).not.toContainText('פנוי');
  expect(await axe(page, 'main')).toEqual([]);

  // "הצגת עוד (N)" instead of pages: more rows at the end of the list.
  await page.getByRole('searchbox', { name: 'חיפוש' }).fill('');
  await expect(rows).toHaveCount(20);
  const more = page.locator('[data-show-more]');
  await expect(more).toHaveText(/^הצגת עוד \(\d+\)$/);
  await expect(page.getByRole('button', { name: 'הקודם', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'הבא', exact: true })).toHaveCount(0);
  await expectOneLine(page, '[data-show-more]');
  await more.click();
  await expect.poll(() => rows.count()).toBeGreaterThan(20);
});

test('the chair page (2026-12-22): "WC-…" + its tags, "דגם · מידה", "איפה הכיסא" with the patient window\'s buttons, ⋮; one line each', async ({ page }, testInfo) => {
  const api = await server(page);
  const p = await api.patient(`דף${projectWord(testInfo.project.name)}${Date.now() % 100000}`);
  const chair = await api.chair();
  await api.assign(chair.id, p.id);
  await loginViaApi(page, PHYSIO);
  await page.goto(`/wheelchairs/${chair.id}`);
  const title = page.getByRole('heading', { level: 1 });
  await expect(title).toContainText(chair.assetCode);
  await expect(title).toContainText('משויך');
  // Nobody's name in the title; under it "דגם · מידה".
  await expect(title).not.toContainText(p.displayName);
  await expect(page.locator('[data-chair-subtitle]')).toHaveText(/^.+ · \d+X\d+$/);
  // "איפה הכיסא": the department with its color, "אצל [patient]" (a link), the three buttons.
  const where = page.locator('[data-chair-where]');
  await expect(where).toContainText('מחלקת טופז');
  await expect(where.locator('[data-color]')).toHaveCount(1);
  await expect(where.locator('[data-chair-holder]').getByRole('link', { name: p.displayName })).toBeVisible();
  await expect(where.locator('[data-chair-action]')).toHaveText(['החלפה', 'למחסן', 'לתיקון']);
  await expectOneLine(page, '[data-chair-where] [role="group"], [data-header-main]');
  // "פרטים נוספים" / "היסטוריה" open with an arrow pointing down.
  await expect(page.locator('[data-chair-history-section] summary svg')).toBeVisible();
  expect(await axe(page, 'main')).toEqual([]);
  // ⋮: עריכה, הדפסת ברקוד, ברקוד הכיסא (a physiotherapist – no retiring, no replacing the barcode).
  await page.getByRole('button', { name: `פעולות נוספות עבור ${chair.assetCode}` }).click();
  await expect(page.locator('[data-action-menu] button')).toHaveText(['עריכה', 'הדפסת ברקוד', 'ברקוד הכיסא']);
  expect(await axe(page, '[data-action-menu]')).toEqual([]);
  await page.keyboard.press('Escape');
  // "לתיקון" → the chair is in repair: "חזר מתיקון" in its place, and both tags in the title.
  await where.locator('[data-chair-action="repair"]').click();
  await expect(where.locator('[data-chair-action]')).toHaveText(['החלפה', 'למחסן', 'חזר מתיקון']);
  await expect(title).toContainText('בתיקון');
});

test('the department page\'s printing button and "הוספת כיסאות": a printer, one line, storage rooms in one row', async ({ page }, testInfo) => {
  const phone = testInfo.project.name !== 'desktop';
  await loginViaApi(page, PHYSIO);
  await page.goto('/locations');
  await page.locator('[data-place-row="ספיר"]').getByRole('link').click();
  const pick = page.locator('[data-selection-mode]');
  await expect(pick).toHaveText(phone ? 'הדפסה' : 'בחירה להדפסת כרטיסים');
  await expect(pick.locator('svg.lucide-printer')).toHaveCount(1);
  await expectOneLine(page, '[data-board-tools]');

  await page.goto('/wheelchairs/add');
  await expect(page.getByText('של מי הכיסא')).toHaveCount(0);
  const rooms = page.locator('[data-storage-chips]').getByRole('radio');
  await expect(rooms).toHaveCount(3);
  const tops = await rooms.evaluateAll((els) => new Set(els.map((el) => Math.round(el.getBoundingClientRect().top))).size);
  expect(tops).toBe(1);
  await expectOneLine(page, '[data-storage-chips]');
  expect(await axe(page, 'main')).toEqual([]);
});
