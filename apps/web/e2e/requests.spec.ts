import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { ADMIN, BOARD, loginViaApi, phoneMenuButton, PHYSIO, flowDialog, choose, rgbOf } from './fixtures.ts';

/**
 * 4d – chair requests (waiting list) and the bell for every user.
 * Each test makes its own patients and chairs (desktop and phone run in parallel).
 */

// The tests of one project share a model + size (a chair made by one would answer another's request):
// in this file they run one after the other (the two projects still run side by side).
test.describe.configure({ mode: 'default' });

/** Desktop and phone run in parallel: each uses its own size, so their requests never match each other's chairs. */
const sizeOf = (testInfo: TestInfo) => (testInfo.project.name === 'phone' ? { w: 45, d: 40, label: '45X40' } : { w: 55, d: 40, label: '55X40' });

async function api(page: Page, testInfo: TestInfo, user = PHYSIO) {
  const login = await page.request.post('/api/v1/auth/login', {
    headers: { 'x-galgalook-client': 'web' },
    data: { fullName: user.fullName, password: user.password },
  });
  const headers = { 'x-galgalook-client': 'web', Authorization: `Bearer ${(await login.json()).accessToken}` };
  const catalogs = await (await page.request.get('/api/v1/catalogs', { headers })).json();
  const model = catalogs.models.find((m: { name: string }) => m.name === 'כורסת דיאליזה');
  const want = sizeOf(testInfo);
  const size = catalogs.seatSizes.find((s: { widthCm: number; depthCm: number }) => s.widthCm === want.w && s.depthCm === want.d);
  const post = async (path: string, data: object) => {
    const res = await page.request.post(`/api/v1${path}`, { headers, data });
    expect(res.status(), await res.text()).toBeLessThan(400);
    return res.json();
  };
  return {
    model,
    size,
    patient: (firstName: string): Promise<{ id: string; displayName: string }> =>
      post('/patients', {
        firstName,
        lastName: 'בקשות',
        departmentId: catalogs.departments.find((d: { name: string }) => d.name === 'טופז').id,
        active: true,
        allowDuplicateName: true,
      }),
    chair: (): Promise<{ id: string; assetCode: string }> =>
      post('/wheelchairs', {
        modelId: model.id,
        seatSizeId: size.id,
        condition: 'ready',
        storageLocationId: catalogs.locations.find((l: { name: string }) => l.name === 'מחסן קומת כניסה').id,
        manufacturer: '',
        serialNumber: '',
        acquisitionDate: '',
        footrestType: '',
        armrestType: '',
        accessoryIds: [],
        notes: '',
      }),
  };
}

const unique = (testInfo: TestInfo, word: string) => `${word} ${testInfo.project.name === 'phone' ? 'טלפון' : 'מחשב'} ${Date.now() % 100000}`;

/** Closes every message – always the first one still there (a message may close by itself meanwhile). */
async function closeToasts(page: Page) {
  const close = page.getByTestId('toasts').getByRole('button', { name: 'סגירת הודעה' });
  for (let i = 0; i < 10 && (await close.count()) > 0; i += 1) await close.first().click({ timeout: 2000 }).catch(() => undefined);
}

/** Opens the bell list. */
async function openBell(page: Page) {
  await closeToasts(page);
  await page.getByRole('button', { name: /^התראות/ }).click();
  return page.getByRole('region', { name: 'התראות' });
}

test('request → "נשלחה בקשה לכיסא" → matching chair → bell → "שיוך ל…" (the request stays as it is)', async ({ page }, testInfo) => {
  const server = await api(page, testInfo);
  const patient = await server.patient(unique(testInfo, 'ממתין'));
  await loginViaApi(page, PHYSIO);

  // 1. "בקשה לכיסא" from the patient page: the patient is known, so straight to model, size, urgency.
  await page.goto(`/patients/${patient.id}`);
  await page.getByRole('button', { name: 'בקשה לכיסא' }).click();
  const dialog = page.getByRole('dialog', { name: 'איזה כיסא צריך?' });
  // Urgency in three levels, default "רגיל" (2026-12-23): three equal buttons in one row.
  const levels = dialog.locator('[data-urgency-option]');
  await expect(levels).toHaveText(['רגיל', 'דחוף', 'דחוף מאוד']);
  await expect(dialog.getByRole('radio', { name: 'רגיל', exact: true })).toBeChecked();
  const boxes = await levels.evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => ({ top: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) })));
  expect(new Set(boxes.map((b) => b.top)).size).toBe(1);
  expect(Math.max(...boxes.map((b) => b.width)) - Math.min(...boxes.map((b) => b.width))).toBeLessThanOrEqual(2);
  expect(Math.max(...boxes.map((b) => b.height))).toBeLessThan(60);
  await dialog.getByRole('button', { name: 'שליחה', exact: true }).click();
  await expect(dialog.getByText('יש לבחור דגם')).toBeVisible();
  // The first field with an error gets the cursor.
  await expect(dialog.getByLabel('דגם')).toBeFocused();
  await choose(dialog, 'דגם', 'כורסת דיאליזה');
  await choose(dialog, 'מידה', sizeOf(testInfo).label);
  await dialog.getByRole('radio', { name: 'דחוף', exact: true }).check({ force: true });
  await dialog.getByRole('radio', { name: 'דחוף מאוד', exact: true }).check({ force: true });
  // Only the chosen level is colored (the colors and contrast: group5-screens.spec).
  expect(await rgbOf(dialog.locator('[data-urgency-option="urgent"]'))).toEqual([255, 255, 255]);
  expect(await rgbOf(dialog.locator('[data-urgency-option="very_urgent"]'))).not.toEqual([255, 255, 255]);
  await expect(dialog.getByLabel(/הערה/)).toHaveCount(0);
  await dialog.getByLabel(/סיבה/).fill('צריך עם משענות רגליים');
  await dialog.getByRole('button', { name: 'שליחה', exact: true }).click();
  await expect(page.getByTestId('toasts')).toContainText('הבקשה נשלחה.');
  const onPatient = page.locator('[data-request-row]').first();
  await expect(onPatient.locator('[data-urgency]')).toHaveText('דחיפות: דחוף מאוד');
  await expect(onPatient).toContainText('סיבה: צריך עם משענות רגליים');
  await expect(onPatient).toContainText('פתוחה');
  // Nobody answered yet: the tag, and the band says so ("one door": the one button stays).
  const tag = page.locator('[data-request-sent]');
  await expect(tag).toContainText('נשלחה בקשה לכיסא');
  await expect(tag).toContainText('דחוף מאוד');
  await expect(page.locator('[data-chair-band="none"]')).toHaveText('אין כיסא · בקשה נשלחה');

  // 2. A matching chair is added → "כיסא מתאים התפנה" in the bell (nothing is assigned by itself).
  const chair = await server.chair();
  await page.reload();
  // A "כיסא מתאים התפנה" notification was sent for the request: it counts as answered.
  await expect(page.locator('[data-request-sent]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'שיוך כיסא' })).toBeVisible();
  const bell = await openBell(page);
  const note = bell.getByRole('listitem').filter({ hasText: `כיסא מתאים התפנה: ${chair.assetCode}` });
  await expect(note).toContainText(`לבקשה כורסת דיאליזה · ${sizeOf(testInfo).label} עבור ${patient.displayName} (דחוף מאוד)`);
  await expect(note.getByRole('button', { name: 'לדף הכיסא' })).toBeVisible();

  // 3. "שיוך ל…" opens the confirmation with this chair and this patient; the request is mentioned, never marked (2026-12-08).
  await note.getByRole('button', { name: `שיוך ל${patient.displayName}` }).click();
  const assign = flowDialog(page);
  // The chair is chosen; a first chair saves in one step (2026-12-22).
  await expect(assign.locator('[data-flow-save]')).toHaveText(`שיוך ${chair.assetCode}`);
  await expect(assign).toContainText(patient.displayName);
  await expect(assign.locator('[data-request-note]')).toContainText('למטופל/ת יש בקשה לכיסא');
  await expect(assign.getByRole('checkbox')).toHaveCount(0);
  await expect(assign.getByText('הדגם או המידה של הכיסא שנבחר שונים מהבקשה')).toHaveCount(0);
  await assign.locator('[data-flow-save]').click();
  await expect(page.getByRole('dialog', { name: `${chair.assetCode} שויך ל${patient.displayName}` })).toBeVisible({ timeout: 10_000 });

  await page.goto(`/patients/${patient.id}`);
  await expect(page.locator('[data-request-row]').first()).toContainText('פתוחה');
});

test('"+ בקשה לכיסא" (under the search) in the assignment flow opens the request form; the tag can be opened and cancelled', async ({
  page,
}, testInfo) => {
  const server = await api(page, testInfo);
  const patient = await server.patient(unique(testInfo, 'מהשיוך'));
  await loginViaApi(page, PHYSIO);
  await page.goto(`/patients/${patient.id}`);
  await page.getByRole('button', { name: 'שיוך כיסא' }).click();
  const picker = flowDialog(page);
  // Without a chair the button says so and waits (2026-12-22).
  await expect(picker.locator('[data-modal-footer] button').last()).toHaveText('בחרו כיסא');
  await expect(picker.locator('[data-modal-footer] button').last()).toBeDisabled();
  await picker.getByRole('button', { name: 'בקשה לכיסא', exact: true }).click();
  const request = page.getByRole('dialog', { name: 'איזה כיסא צריך?' });
  await choose(request, 'דגם', 'כורסת דיאליזה');
  await choose(request, 'מידה', sizeOf(testInfo).label);
  await request.getByRole('button', { name: 'שליחה', exact: true }).click();
  await expect(request).toHaveCount(0);

  // The tag with model · size · urgency; opening it shows the request with "שיוך בכל זאת" / "ביטול הבקשה".
  const tag = page.locator('[data-request-sent]');
  await expect(tag).toContainText(`כורסת דיאליזה · ${sizeOf(testInfo).label}`);
  await expect(tag).toContainText('רגיל');
  await tag.click();
  const details = page.getByRole('dialog', { name: `הבקשה לכיסא עבור ${patient.displayName}` });
  await expect(details.getByRole('button', { name: 'שיוך בכל זאת' })).toBeVisible();
  await details.getByRole('button', { name: 'ביטול הבקשה' }).click();
  await page.getByRole('alertdialog', { name: 'ביטול הבקשה' }).getByRole('button', { name: 'ביטול הבקשה' }).click();
  await expect(page.getByTestId('toasts')).toContainText('הבקשה בוטלה');
  await expect(page.locator('[data-request-sent]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'שיוך כיסא' })).toBeVisible();
});

test('the assignment flow shows chairs matching the request first ("הכי מתאים"), as a suggestion', async ({ page }, testInfo) => {
  const server = await api(page, testInfo);
  const patient = await server.patient(unique(testInfo, 'התאמה'));
  const chair = await server.chair();
  await loginViaApi(page, PHYSIO);
  await page.goto(`/patients/${patient.id}`);
  await page.getByRole('button', { name: 'בקשה לכיסא' }).click();
  const dialog = page.getByRole('dialog');
  await choose(dialog, 'דגם', 'כורסת דיאליזה');
  await choose(dialog, 'מידה', sizeOf(testInfo).label);
  await dialog.getByRole('button', { name: 'שליחה', exact: true }).click();
  await expect(dialog).toHaveCount(0);

  // An older free chair of this size may already have answered the request; otherwise the tag leads to it.
  const tag = page.locator('[data-request-sent]');
  if (await tag.count()) {
    await tag.click();
    await page.getByRole('button', { name: 'שיוך בכל זאת' }).click();
  } else {
    await page.getByRole('button', { name: 'שיוך כיסא' }).click();
  }
  const picker = flowDialog(page);
  // The open request wins over "מתאים ל…": its model + size are the target.
  await expect(picker.locator('[data-flow-target]')).toHaveText(`לפי הבקשה: כורסת דיאליזה · ${sizeOf(testInfo).label}`);
  const first = picker.locator('[data-flow-chair]').first();
  await expect(first.locator('[data-flow-badge="best"]')).toHaveText('הכי מתאים');
  await expect(picker.locator(`[data-flow-chair="${chair.assetCode}"] [data-flow-badge]`)).toHaveCount(1);
});

test('the full flow (2026-12-17): new request → the manager bell → a new chair, the request chosen for it → "התקבל" → the requester assigns from the bell', async ({
  page,
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name === 'phone', 'one run is enough – "הוספת כיסאות" is the same screen');
  const server = await api(page, testInfo);
  const patient = await server.patient(unique(testInfo, 'הזמנה'));
  const physioApi = await api(page, testInfo);
  // The physiotherapist asks (through the API, as in the tests above).
  const login = await page.request.post('/api/v1/auth/login', { headers: { 'x-galgalook-client': 'web' }, data: { fullName: PHYSIO.fullName, password: PHYSIO.password } });
  const token = (await login.json()).accessToken;
  const created = await page.request.post('/api/v1/chair-requests', {
    headers: { 'x-galgalook-client': 'web', Authorization: `Bearer ${token}` },
    data: { patientId: patient.id, modelId: physioApi.model.id, seatSizeId: physioApi.size.id, urgency: 6 },
  });
  expect(created.status()).toBe(201);

  await loginViaApi(page, ADMIN);
  // "בקשה חדשה לכיסא" in the manager's bell → "לבקשה" opens the requests screen at that request.
  await page.goto('/');
  const managerBell = await openBell(page);
  const newNotice = managerBell.getByRole('listitem').filter({ hasText: `בקשה חדשה לכיסא: כורסת דיאליזה · ${sizeOf(testInfo).label} עבור ${patient.displayName}` });
  await expect(newNotice).toContainText('דחיפות: דחוף');
  await newNotice.getByRole('button', { name: 'לבקשה' }).click();
  await expect(page).toHaveURL(/\/requests\?request=/);
  const group = page.getByRole('region', { name: `כורסת דיאליזה ${sizeOf(testInfo).label}` });
  const row = group.locator(`[data-request-row="${patient.displayName}"]`);
  await expect(row).toHaveAttribute('data-highlight', 'true');
  await expect(row).toContainText('ביקש/ה פיזיותרפיסט בדיקות');
  await expect(row.locator('[data-urgency]')).toHaveText('דחיפות: דחוף');
  await row.getByRole('button', { name: `פעולות לבקשה של ${patient.displayName}` }).click();
  // "הוזמן" is gone (2026-12-17): only "התקבל" by hand and cancelling.
  await expect(page.locator('[data-action-menu]').getByRole('button')).toHaveText(['סימון "התקבל"', 'ביטול הבקשה']);
  await page.keyboard.press('Escape');

  // The chair arrives: in "הוספת כיסאות" the waiting requests of its model + size are offered, none marked.
  await page.goto('/wheelchairs/add');
  const line = page.locator('[data-addition-line="0"]');
  await choose(line, 'דגם', 'כורסת דיאליזה', { exact: true });
  await choose(line, 'מידה', sizeOf(testInfo).label, { exact: true });
  const requests = line.locator('[data-request-choice]');
  await expect(requests).toContainText('לאיזו בקשה הכיסא?');
  const mine = requests.getByRole('checkbox', { name: new RegExp(patient.displayName) });
  await expect(mine).not.toBeChecked();
  await mine.check();
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  await page.getByRole('radio', { name: 'מחסן מבואה' }).check();
  await page.getByRole('button', { name: 'הוספת כיסא אחד' }).click();
  await expect(page.locator('[data-requests-received]')).toContainText('סומנה "התקבל": בקשה אחת');
  const code = ((await page.locator('[data-addition-codes]').textContent()) ?? '').trim();

  // "היסטוריה": the handled request with its status; the summary counts it per model and size.
  await page.goto('/requests');
  await page.getByRole('tab', { name: 'היסטוריה' }).click();
  await expect(page.locator('[data-history-rows] li').filter({ hasText: patient.displayName })).toContainText('התקבל');
  const summaryRow = page.locator('[data-history-summary] tr').filter({ hasText: `כורסת דיאליזה · ${sizeOf(testInfo).label}` });
  await expect(summaryRow).toBeVisible();

  const other = await browser.newContext(testInfo.project.use);
  const physioPage = await other.newPage();
  await loginViaApi(physioPage, PHYSIO);
  await physioPage.goto('/locations');
  // The requester: "הכיסא שביקשת הגיע" with "שיוך ל…" – a confirmation, then saved.
  const arrivedBell = await openBell(physioPage);
  const arrived = arrivedBell.getByRole('listitem').filter({ hasText: `הכיסא שביקשת הגיע: ${code}` });
  await expect(arrived).toContainText(patient.displayName);
  await arrived.getByRole('button', { name: `שיוך ל${patient.displayName}` }).click();
  const assign = flowDialog(physioPage);
  await expect(assign.locator('[data-flow-save]')).toHaveText(`שיוך ${code}`);
  await assign.locator('[data-flow-save]').click();
  await expect(physioPage.getByRole('dialog', { name: new RegExp(`^${code} שויך ל`) })).toBeVisible({ timeout: 20_000 });
  await other.close();
});

test('"מנהל/ת מוסד" has no "בקשות לכיסאות" screen (2026-12-17 – the open requests are on its dashboard)', async ({ page }) => {
  await loginViaApi(page, BOARD);
  await page.goto('/requests');
  await expect(page.getByRole('heading', { level: 1, name: 'אין הרשאה' })).toBeVisible();
  // Everyone has the bell now.
  await expect(page.getByRole('button', { name: /^התראות/ })).toBeVisible();
});

test('phone (2026-12-08): the physio manager handles requests from the menu – "התקבל", cancel, history – on a narrow screen', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'the phone menu and a narrow screen');
  const setup = await api(page, testInfo);
  const received = await setup.patient(unique(testInfo, 'מתקבל'));
  const cancelled = await setup.patient(unique(testInfo, 'מבוטל'));
  const login = await page.request.post('/api/v1/auth/login', {
    headers: { 'x-galgalook-client': 'web' },
    data: { fullName: PHYSIO.fullName, password: PHYSIO.password },
  });
  const headers = { 'x-galgalook-client': 'web', Authorization: `Bearer ${(await login.json()).accessToken}` };
  for (const p of [received, cancelled]) {
    const res = await page.request.post('/api/v1/chair-requests', {
      headers,
      data: { patientId: p.id, modelId: setup.model.id, seatSizeId: setup.size.id, urgency: 5, note: '' },
    });
    expect(res.status(), await res.text()).toBeLessThan(400);
  }

  // A physiotherapist: no "בקשות לכיסאות" in the phone menu.
  await loginViaApi(page, PHYSIO);
  await page.goto('/locations');
  await phoneMenuButton(page).click();
  await expect(page.getByRole('dialog', { name: 'תפריט' }).getByRole('link', { name: 'בקשות לכיסאות' })).toHaveCount(0);

  // The physio manager: from the menu (group "כלים").
  await loginViaApi(page, ADMIN);
  await page.goto('/locations');
  await phoneMenuButton(page).click();
  await page.getByRole('dialog', { name: 'תפריט' }).getByRole('link', { name: 'בקשות לכיסאות' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'בקשות לכיסאות' })).toBeVisible();

  const row = (p: { displayName: string }) => page.locator(`[data-request-row="${p.displayName}"]`);
  const act = async (p: { displayName: string }, item: string) => {
    await closeToasts(page);
    await row(p).getByRole('button', { name: `פעולות לבקשה של ${p.displayName}` }).click();
    await page.locator('[data-action-menu]').getByRole('button', { name: item }).click();
  };
  await act(received, 'סימון "התקבל"');
  await expect(row(received)).toHaveCount(0);
  await act(cancelled, 'ביטול הבקשה');
  await page.getByRole('alertdialog', { name: 'ביטול הבקשה' }).getByRole('button', { name: 'ביטול הבקשה', exact: true }).click();
  await expect(row(cancelled)).toHaveCount(0);

  // History: both rows and the summary, nothing wider than the screen.
  await page.getByRole('tab', { name: 'היסטוריה' }).click();
  const history = page.locator('[data-history-rows]');
  await expect(history).toContainText(received.displayName);
  await expect(history).toContainText(cancelled.displayName);
  await expect(page.locator('[data-history-summary]')).toContainText(sizeOf(testInfo).label);
  const fits = await page.evaluate(() => {
    const table = document.querySelector('[data-history-summary]')!;
    // A one-word heading ("התקבלו", "בוטלו") stays on one line – never broken inside the word.
    const brokenWords = [...table.querySelectorAll('th')]
      .filter((th) => !th.textContent!.trim().includes(' '))
      .filter((th) => {
        const range = document.createRange();
        range.selectNodeContents(th);
        return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1;
      })
      .map((th) => th.textContent);
    return {
      page: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      table: table.scrollWidth <= table.parentElement!.clientWidth,
      brokenWords,
    };
  });
  expect(fits).toEqual({ page: true, table: true, brokenWords: [] });
  if (process.env.SCREENSHOTS_DIR) await page.screenshot({ path: `${process.env.SCREENSHOTS_DIR}/requests-phone-history-data.png`, fullPage: true });
});
