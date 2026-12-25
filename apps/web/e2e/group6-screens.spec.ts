import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { ADMIN, loginViaApi, PHYSIO, rgbOf } from './fixtures.ts';

/**
 * Group 6 of the screen simplification (2026-12-23): "הדפסה" – the two start buttons (smaller on a phone, no explanation
 * line), one toolbar (search without a title, "מיון", a small "כרטיס ידני" – "ידני" on a phone), the departments in one row
 * that scrolls sideways on a phone, compact rows ("נוסף/ה ב-…" only for a repeated name, a chosen row light turquoise,
 * "(N)" by "בחירת כל המטופלים"), and the same rows for "ברקודים לכיסאות" – on a computer, an Android phone and an iPhone.
 * (The reports screen is computer-only – its row and buttons are checked in reports.spec.ts.)
 */

async function createTwins(page: Page): Promise<string> {
  const login = await page.request.post('/api/v1/auth/login', { headers: { 'x-galgalook-client': 'web' }, data: PHYSIO });
  const headers = { 'x-galgalook-client': 'web', Authorization: `Bearer ${(await login.json()).accessToken}` };
  const catalogs = (await (await page.request.get('/api/v1/catalogs', { headers })).json()) as { departments: Array<{ id: string; name: string }> };
  const department = catalogs.departments.find((d) => d.name === 'טופז')!;
  const first = `תאום${Date.now() % 100000}${Math.floor(Math.random() * 1000)}`;
  for (let i = 0; i < 2; i++) {
    const res = await page.request.post('/api/v1/patients', {
      headers,
      data: { firstName: first, lastName: 'קבוצהשש', departmentId: department.id, active: true, allowDuplicateName: true },
    });
    expect(res.status(), await res.text()).toBeLessThan(400);
  }
  return first;
}

async function axe(page: Page, where: string) {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(
    result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
    where,
  ).toEqual([]);
}

/** Every button of the box on one line (and inside the window, unless it is in a row that scrolls sideways). */
async function oneLine(buttons: Locator, inWindow = true) {
  const width = await buttons.first().evaluate(() => window.innerWidth);
  for (const b of await buttons.all()) {
    if (!(await b.isVisible())) continue;
    const box = (await b.boundingBox())!;
    const line = Number.parseFloat(await b.evaluate((el) => getComputedStyle(el).lineHeight)) || 24;
    expect(await b.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), await b.innerText()).toBe(true);
    expect(box.height, await b.innerText()).toBeLessThan(Math.max(48, line * 1.6) + 1);
    if (!inWindow) continue;
    expect(box.x).toBeGreaterThanOrEqual(-1);
    expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
  }
}

test('"כרטיסי שם": start buttons, one toolbar, departments, compact rows, the chosen row and "(N)"', async ({ page }, testInfo) => {
  const phone = testInfo.project.name !== 'desktop';
  const twin = await createTwins(page);
  await loginViaApi(page, ADMIN);
  await page.goto('/labels');

  // The two start buttons stay on top; a phone: smaller, without the explanation line.
  const start = page.locator('[data-labels-start] button');
  await expect(start).toHaveCount(2);
  const names = page.getByRole('button', { name: /^כרטיסי שם/ });
  if (phone) {
    await expect(page.getByText('בוחרים מחלקה ומטופלים')).toHaveCount(0);
    expect((await names.boundingBox())!.height).toBeLessThan(72);
    const [a, b] = await Promise.all((await start.all()).map((s) => s.boundingBox()));
    expect(Math.abs(a!.y - b!.y)).toBeLessThan(1);
  } else {
    await expect(page.getByText('בוחרים מחלקה ומטופלים')).toBeVisible();
  }
  await names.click();
  await expect(names).toHaveAttribute('aria-pressed', 'true');

  // One toolbar: the search (no visible title), "מיון", "כרטיס ידני" – in one row; the separate button is gone.
  const tools = page.locator('[data-labels-tools]');
  const search = tools.getByRole('searchbox', { name: 'חיפוש מטופל/ת לפי שם' }).or(tools.getByRole('textbox', { name: 'חיפוש מטופל/ת לפי שם' }));
  await expect(search).toHaveAttribute('placeholder', phone ? 'חיפוש שם' : 'חיפוש מטופל/ת לפי שם');
  // The text fits in the field.
  expect(await search.evaluate((el: HTMLInputElement) => {
    const c = document.createElement('canvas').getContext('2d')!;
    const st = getComputedStyle(el);
    c.font = `${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
    return c.measureText(el.placeholder).width <= el.clientWidth - parseFloat(st.paddingInlineStart) - parseFloat(st.paddingInlineEnd);
  })).toBe(true);
  await expect(tools.locator('label')).toHaveClass(/sr-only/);
  const manual = tools.getByRole('button', { name: 'כרטיס ידני' });
  await expect(manual).toHaveText(phone ? 'ידני' : 'כרטיס ידני');
  await expect(page.locator('[data-manual-start]')).toHaveCount(1);
  const sort = tools.locator('[data-patient-sort]');
  const [s, o, m] = await Promise.all([search.boundingBox(), sort.boundingBox(), manual.boundingBox()]);
  for (const box of [o, m]) expect(Math.abs(box!.y + box!.height / 2 - (s!.y + s!.height / 2))).toBeLessThan(3);
  expect(Math.abs(o!.height - m!.height)).toBeLessThan(1);
  await oneLine(tools.getByRole('button'));

  // The departments: a phone – one row that scrolls sideways; the page itself never scrolls sideways.
  const departments = page.locator('[data-labels-departments]');
  const chips = departments.getByRole('button');
  if (phone) {
    const ys = await Promise.all((await chips.all()).map((c) => c.evaluate((el) => (el as HTMLElement).offsetTop)));
    expect(new Set(ys).size).toBe(1);
    expect(await departments.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  }
  // The chosen department as before group 6 (user, 2026-12-24): a turquoise frame, a light turquoise background,
  // dark turquoise bold text – never navy with white text.
  const all = chips.filter({ hasText: 'כל המחלקות' });
  await expect(all).toHaveAttribute('aria-pressed', 'true');
  await expect(all).toHaveClass(/border-teal-600/);
  await expect(all).toHaveClass(/bg-teal-50/);
  await expect(all).toHaveClass(/text-teal-900/);
  await expect(all).toHaveClass(/font-semibold/);
  const [br = 0, bg = 0, bb = 0] = await rgbOf(all, 'background-color');
  expect(br + bg + bb).toBeGreaterThan(650);
  // (On a phone the row scrolls sideways, so some departments are outside the window.)
  await oneLine(chips, !phone);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

  // Compact rows: "[name] · [department]" (the name bold), under it the chair or "אין כיסא".
  const rows = page.getByRole('list', { name: 'מטופלים' }).locator('[data-label-patient]');
  await expect(rows.first()).toBeVisible();
  const firstLine = rows.first().locator('[data-patient-line]');
  await expect(firstLine).toContainText(' · ');
  expect(await firstLine.locator('span').first().evaluate((el) => Number(getComputedStyle(el).fontWeight))).toBeGreaterThanOrEqual(600);
  await expect(rows.first().locator('[data-patient-facts]')).toHaveText(/^(WC-\d+ · .+ · \d+X\d+|אין כיסא)/);
  // "(N)" = the number of rows.
  const count = await rows.count();
  await expect(page.locator('label').filter({ has: page.locator('[data-labels-select-all]') })).toContainText(`(${count})`);

  // "נוסף/ה ב-…" only for a name that appears twice.
  await search.fill(twin);
  await expect(rows).toHaveCount(2);
  await expect(rows.locator('[data-patient-added]')).toHaveCount(2);
  await expect(rows.first().locator('[data-patient-line]')).toHaveText(`קבוצהשש ${twin} · טופז`);
  await expect(rows.first().locator('[data-patient-facts]')).toContainText('אין כיסא');
  await search.fill('הדגמה מטופל/ת 07');
  await expect(rows).toHaveCount(1);
  await expect(rows.locator('[data-patient-added]')).toHaveCount(0);

  // A chosen row – light turquoise.
  await rows.first().click();
  await expect(rows.first()).toHaveAttribute('data-selected', 'on');
  const [r = 0, g = 0, b = 0] = await rgbOf(rows.first(), 'background-color');
  expect(g).toBeGreaterThan(r + 10);
  expect(r + g + b).toBeGreaterThan(650);
  await expect(page.locator('[data-print-bar]')).toBeVisible();
  await axe(page, 'כרטיסי שם');
});

test('"ברקודים לכיסאות": the same toolbar and compact rows – "WC-1 · model · size" and the place / patient', async ({ page }) => {
  await loginViaApi(page, ADMIN);
  await page.goto('/labels');
  await page.getByRole('button', { name: /^ברקודים לכיסאות/ }).click();
  const tools = page.locator('[data-labels-tools]');
  await expect(tools.locator('label')).toHaveClass(/sr-only/);
  const rows = page.getByRole('list', { name: 'כיסאות' }).locator('[data-label-chair]');
  await expect(rows.first()).toBeVisible();
  await expect(rows.first().locator('[data-chair-line]')).toHaveText(/^WC-\d+ · .+ · \d+X\d+$/);
  expect(await rows.first().locator('[data-chair-line] span').first().evaluate((el) => Number(getComputedStyle(el).fontWeight))).toBeGreaterThanOrEqual(600);
  await expect(rows.first().locator('[data-chair-place]')).not.toBeEmpty();
  // A chair of a patient: "[patient] · [department]".
  await page.getByLabel('חיפוש כיסא').fill('הדגמה');
  await expect(rows.locator('[data-chair-place]').filter({ hasText: /^הדגמה .+ · .+/ }).first()).toBeVisible();
  await page.getByRole('list', { name: 'כיסאות' }).getByRole('checkbox').first().check();
  const row = page.getByRole('list', { name: 'כיסאות' }).locator('label').first();
  await expect(row).toHaveAttribute('data-selected', 'on');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await axe(page, 'ברקודים לכיסאות');
});
