import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { E2E_QR_CHAIR } from './env.ts';
import { BOARD, loginViaApi, PHYSIO, flowDialog } from './fixtures.ts';

/**
 * Phase 4a: assign, return, replace. Every test makes its OWN chairs and
 * patient through the API (desktop and phone run in parallel on one test DB).
 */

type Api = Awaited<ReturnType<typeof api>>;

/** Logs in through the API and returns helpers that call it as that user. */
async function api(page: Page, user = PHYSIO) {
  const login = await page.request.post('/api/v1/auth/login', {
    headers: { 'x-galgalook-client': 'web' },
    data: { fullName: user.fullName, password: user.password },
  });
  expect(login.status()).toBe(200);
  const headers = { 'x-galgalook-client': 'web', Authorization: `Bearer ${(await login.json()).accessToken}` };
  const call = async <T>(method: 'get' | 'post', path: string, data?: object): Promise<T> => {
    const res = await page.request[method](`/api/v1${path}`, { headers, data });
    expect(res.status(), await res.text()).toBeLessThan(400);
    return (await res.json()) as T;
  };
  const catalogs = await call<{ models: Array<{ id: string; name: string }>; seatSizes: Array<{ id: string }>; departments: Array<{ id: string; name: string }>; locations: Array<{ id: string; name: string }> }>('get', '/catalogs');
  return {
    call,
    async newChair(): Promise<{ id: string; assetCode: string }> {
      return call('post', '/wheelchairs', {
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
      });
    },
    async newPatient(firstName: string): Promise<{ id: string; displayName: string }> {
      return call('post', '/patients', {
        firstName,
        lastName: 'שיוכים',
        departmentId: catalogs.departments.find((d) => d.name === 'ברקת')!.id,
        active: true,
        allowDuplicateName: true,
      });
    },
  };
}

const unique = (testInfo: TestInfo, word: string) => `${word} ${testInfo.project.name === 'phone' ? 'טלפון' : 'מחשב'} ${Date.now() % 100000}`;

/** The temporary message (toast) that contains this text. */
const toastWith = (page: Page, text: string | RegExp) => page.getByTestId('toasts').locator('[data-toast]').filter({ hasText: text });

/** "One door" step 1: picks a chair by searching its code (the button then reads "שיוך WC-…" or "הבא"). */
async function pickChair(page: Page, assetCode: string) {
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('חיפוש כיסא').fill(assetCode);
  await dialog.locator(`[data-flow-chair="${assetCode}"]`).click();
}

/** After a one-patient save the window shows what happened and the name-card reminder (2026-12-22). */
async function expectDone(page: Page, assetCode: string, patientName: string, oldLine?: string) {
  const done = page.getByRole('dialog', { name: `${assetCode} שויך ל${patientName}` });
  await expect(done).toBeVisible({ timeout: 15_000 });
  await expect(done.locator('[data-flow-card-reminder]')).toHaveText(`כרטיס השם: לתלות על ${assetCode} את כרטיס השם של ${patientName}.`);
  if (oldLine) await expect(done.locator('[data-flow-done-text]')).toHaveText(oldLine);
  // Two equal buttons: "סגירה" (right) and "הדפסת כרטיס שם" (left).
  const close = done.getByRole('button', { name: 'סגירה', exact: true });
  const print = done.getByRole('button', { name: 'הדפסת כרטיס שם' });
  const [c, p] = [(await close.boundingBox())!, (await print.boundingBox())!];
  expect(Math.abs(c.width - p.width)).toBeLessThanOrEqual(2);
  expect(c.x).toBeGreaterThan(p.x);
  return { done, close, print };
}

test('patient page: assign a chair in ONE step, then return it for repair with the name-card reminder', async ({ page }, testInfo) => {
  const server: Api = await api(page);
  const chair = await server.newChair();
  const patient = await server.newPatient(unique(testInfo, 'שיוך'));
  await loginViaApi(page, PHYSIO);

  // The patient search on "מחלקות" opens the patient page.
  await page.goto('/locations');
  await page.getByLabel('חיפוש מטופל/ת').fill(patient.displayName);
  await page.locator(`[data-patient-result="${patient.displayName}"]`).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(patient.displayName);
  await expect(page.locator('[data-chair-band="none"]')).toHaveText('אין כיסא');

  await page.getByRole('button', { name: 'שיוך כיסא' }).click();
  const dialog = flowDialog(page);
  // A first chair = ONE step (2026-12-22): no step number, no note, no review; the button names what it does.
  await expect(dialog.getByText('איזה כיסא לשייך ל' + patient.displayName + '?')).toBeVisible();
  await expect(dialog.locator('[data-flow-progress]')).toHaveCount(0);
  const action = dialog.locator('[data-modal-footer] button').last();
  await expect(action).toHaveText('בחרו כיסא');
  await expect(action).toBeDisabled();
  await expect(dialog.getByLabel('הערה')).toHaveCount(0);
  await pickChair(page, chair.assetCode);
  await expect(dialog.locator('[data-flow-save]')).toHaveText(`שיוך ${chair.assetCode}`);
  await dialog.locator('[data-flow-save]').click();
  // Saved at once: the window says what happened and reminds about the name card.
  const { close } = await expectDone(page, chair.assetCode, patient.displayName);
  await expect(page.locator('[data-flow-review]')).toHaveCount(0);
  await close.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('link', { name: new RegExp(`\\(${chair.assetCode}\\)`) })).toBeVisible();

  // Return: storage room + "צריך תיקון" + what to fix.
  // 2026-12-22: the chair's actions are under it ("החלפה · למחסן · לתיקון").
  await page.locator('[data-chair-area]').getByRole('button', { name: 'למחסן', exact: true }).click();
  const back = page.getByRole('dialog', { name: `החזרת ${chair.assetCode} למחסן` });
  await back.getByRole('button', { name: 'החזרה', exact: true }).click();
  await expect(back.getByText('יש לבחור מחסן')).toBeVisible();
  // The storage names never wrap or overflow their boxes (one line each).
  for (const box of await back.locator('[data-choice]').all()) {
    const size = await box.evaluate((el) => ({ h: el.getBoundingClientRect().height, overflow: el.scrollWidth > el.clientWidth }));
    expect(size.overflow).toBe(false);
    expect(size.h).toBeLessThan(60);
  }
  await back.getByRole('radio', { name: 'מחסן מבואה' }).check();
  await back.getByRole('radio', { name: 'צריך תיקון' }).check();
  await back.getByLabel('מה צריך לתקן?').fill('הבלם השמאלי רופף');
  await back.getByRole('button', { name: 'החזרה', exact: true }).click();

  const reminder = toastWith(page, `${chair.assetCode} הוחזר למחסן מבואה.`);
  await expect(reminder).toContainText('להוריד את כרטיס השם.');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('[data-chair-band="none"]')).toHaveText('אין כיסא');
  // The chair history is a closed card with its number (2026-12-23).
  const chairHistory = page.locator('[data-chair-history-fold]');
  await expect(chairHistory.locator('[data-fold-count]')).toHaveText('(1)');
  await chairHistory.locator('summary').click();
  await expect(page.getByText('הוחזר – צריך תיקון', { exact: false })).toBeVisible();
  await expect(page.getByText('לתיקון: הבלם השמאלי רופף')).toBeVisible();

  // A second chair later: the patient already has a name label – it goes on the new chair.
  const another = await server.newChair();
  await page.getByRole('button', { name: 'שיוך כיסא' }).click();
  await pickChair(page, another.assetCode);
  await page.getByRole('dialog').locator('[data-flow-save]').click();
  // "הדפסת כרטיס שם" opens the print screen for this patient.
  const { print } = await expectDone(page, another.assetCode, patient.displayName);
  await print.click();
  await expect(page).toHaveURL(new RegExp(`/labels\\?patients=${patient.id}`));
  await page.goBack();

  // The first chair is in repair in that storage room, and cannot be assigned until it is fixed.
  await expect(chairHistory.locator('[data-fold-count]')).toHaveText('(2)');
  if ((await chairHistory.getAttribute('open')) === null) await chairHistory.locator('summary').click();
  await page.getByRole('link', { name: new RegExp(`^${chair.assetCode} ·`) }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(chair.assetCode);
  await expect(page.locator('[data-chair-where]')).toContainText(`מחסן מבואה`);
  await expect(page.getByRole('button', { name: /שיוך למטופל\/ת/ })).toBeDisabled();
});

test('chair page: assign to a patient, then replace the chair (old one back to storage)', async ({ page }, testInfo) => {
  const server = await api(page);
  const [first, second] = [await server.newChair(), await server.newChair()];
  const patient = await server.newPatient(unique(testInfo, 'החלפה'));
  await loginViaApi(page, PHYSIO);

  await page.goto(`/wheelchairs/${first.id}`);
  await page.getByRole('button', { name: 'שיוך למטופל/ת' }).click();
  // "One door": chair first – "למי לשייך את [קוד]?", then the same flow with the chair chosen.
  const dialog = page.getByRole('dialog', { name: `למי לשייך את ${first.assetCode}?` });
  await expect(dialog.locator('[data-flow-chair-summary]')).toContainText(first.assetCode);
  await dialog.getByLabel('חיפוש מטופל/ת').fill(patient.displayName);
  await dialog.locator(`[data-flow-patient="${patient.displayName}"]`).click();
  await expect(dialog.locator('[data-flow-next]')).toHaveText('הבא');
  await dialog.locator('[data-flow-next]').click();
  // The same flow, the chair already chosen: one click "שיוך WC-…" saves (a first chair – no review).
  const flow = flowDialog(page);
  await expect(flow.locator(`[data-flow-chair="${first.assetCode}"]`).first()).toHaveAttribute('aria-checked', 'true');
  await flow.locator('[data-flow-save]').click();
  await (await expectDone(page, first.assetCode, patient.displayName)).close.click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(first.assetCode);
  await expect(page.locator('[data-chair-where]')).toContainText(`${patient.displayName}`);
  await expect(page.locator('[data-chair-where]')).toContainText(`ברקת`);

  await page.locator('[data-chair-where] [data-chair-action="replace"]').click();
  const replace = flowDialog(page);
  // Two questions: numbered, with the next step named on the button.
  await expect(replace.locator('[data-flow-progress]')).toContainText('שלב 1 מתוך 2');
  await expect(replace.locator('[data-modal-footer] button').last()).toHaveText('בחרו כיסא');
  await pickChair(page, second.assetCode);
  await replace.locator('[data-flow-next]').click();
  await expect(replace.locator('[data-flow-progress]')).toContainText('שלב 2 מתוך 2');
  await expect(replace.locator('[data-flow-question]')).toHaveText(`מה לעשות עם ${first.assetCode}?`);
  const save = replace.locator('[data-flow-save]');
  await expect(save).toBeDisabled();
  // "החזרה למחסן": the storage rooms as small choices right under it, then "מה יקרה:" and "שמירה" (no review).
  await replace.locator('[data-flow-choice="storage"]').click();
  await replace.locator('[data-storage-chips]').getByRole('radio', { name: 'מחסן קומת כניסה' }).click();
  await expect(replace.locator('[data-flow-summary]')).toContainText(`${patient.displayName} יקבל/תקבל את ${second.assetCode}.`);
  await expect(replace.locator('[data-flow-summary]')).toContainText(`${first.assetCode} יחזור למחסן קומת כניסה.`);
  await expect(replace.getByLabel('הערה')).toHaveCount(0);
  await save.click();
  const { close } = await expectDone(page, second.assetCode, patient.displayName, `${first.assetCode} חזר למחסן קומת כניסה.`);
  await close.click();

  await expect(page.getByRole('heading', { level: 1 })).toContainText(first.assetCode, { timeout: 15_000 });
  await expect(page.locator('[data-chair-where]')).toContainText(`מחסן קומת כניסה`, { timeout: 15_000 });
  await expect(page.locator('[data-chair-holder]')).toHaveCount(0);
  await page.goto(`/wheelchairs/${second.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(second.assetCode, { timeout: 15_000 });
  await expect(page.locator('[data-chair-where]')).toContainText(`${patient.displayName}`, { timeout: 15_000 });
  await expect(page.locator('[data-chair-where]')).toContainText(`ברקת`, { timeout: 15_000 });
});

test('management sees no assignment buttons and no permission hints', async ({ page }) => {
  const server = await api(page);
  const chair = await server.newChair();
  const patient = await server.newPatient('הנהלה רואה');
  await loginViaApi(page, BOARD);
  await page.goto(`/wheelchairs/${chair.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(chair.assetCode);
  for (const name of [/שיוך למטופל\/ת/, /עריכה/, /הוצאה משימוש/, /החלפת ברקוד/]) {
    await expect(page.getByRole('button', { name })).toHaveCount(0);
    await expect(page.getByRole('link', { name })).toHaveCount(0);
  }
  // No greyed-out buttons and no "no permission" hints anywhere (decided 2026-11-29).
  await expect(page.getByText(/הרשאת צפייה בלבד|מותרת רק ל|אין לך הרשאה לפעולה/)).toHaveCount(0);
  await page.goto(`/patients/${patient.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('הנהלה רואה');
  await expect(page.getByRole('button', { name: /שיוך כיסא|עריכה|החזרה|החלפת/ })).toHaveCount(0);
  // No greyed-out buttons and no "no permission" hints anywhere (decided 2026-11-29).
  await expect(page.getByText(/הרשאת צפייה בלבד|מותרת רק ל|אין לך הרשאה לפעולה/)).toHaveCount(0);
});

test('phone: "סריקת כיסא" in the chair picker chooses the scanned chair', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'camera scanning is for phones');
  const server = await api(page);
  const patient = await server.newPatient(unique(testInfo, 'סריקה'));
  await loginViaApi(page, PHYSIO);
  await page.goto(`/patients/${patient.id}`);
  await page.getByRole('button', { name: 'שיוך כיסא' }).click();
  await page.getByRole('button', { name: 'סריקת ברקוד' }).click();
  // The fake camera shows the label of WC-3 (available in the demo data). Not saved: cancelled below.
  const outer = flowDialog(page);
  await expect(outer.locator(`[data-flow-chair="${E2E_QR_CHAIR}"]`).first()).toHaveAttribute('aria-checked', 'true', { timeout: 20_000 });
  // A free chair for a patient without one: the button saves at once (not pressed here).
  await expect(outer.locator('[data-flow-save]')).toHaveText(`שיוך ${E2E_QR_CHAIR}`);
  await outer.getByRole('button', { name: 'ביטול' }).click();
});

test('dialogs (computer): title and buttons stay in view; only the middle scrolls, with one scroll bar', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop window size');
  await page.setViewportSize({ width: 1280, height: 700 });
  const server = await api(page);
  const patient = await server.newPatient(unique(testInfo, 'חלון'));
  await loginViaApi(page, PHYSIO);
  await page.goto(`/patients/${patient.id}`);
  await page.getByRole('button', { name: 'שיוך כיסא' }).click();
  const dialog = flowDialog(page);
  await expect(dialog.getByRole('radio').first()).toBeVisible();
  await expect(dialog.locator('[data-flow-next]')).toBeInViewport();
  await expect(dialog.getByRole('heading', { name: `איזה כיסא לשייך ל${patient.displayName}?` })).toBeInViewport();
  // Exactly one element inside the dialog scrolls (the list part in the middle), and its scroll bar is on
  // the right like the page's: the scrolling box is left-to-right, its content right-to-left again.
  const scrollers = await dialog.evaluate((root) =>
    [root, ...root.querySelectorAll('*')]
      .filter((el) => {
        const style = getComputedStyle(el);
        return /(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 1;
      })
      .map((el) => getComputedStyle(el).direction),
  );
  expect(scrollers).toEqual(['ltr']);
  await expect(dialog.getByRole('radio').first()).toHaveCSS('direction', 'rtl');
  const box = await dialog.boundingBox();
  expect(box!.height).toBeLessThanOrEqual(700);
});

test('the chair page (2026-12-22, computer and phone): "WC-…" + its state, "דגם · מידה", ⋮ for the rest, "איפה הכיסא" with the actions', async ({ page }, testInfo) => {
  const server = await api(page);
  const chair = await server.newChair();
  await loginViaApi(page, PHYSIO);
  await page.goto(`/wheelchairs/${chair.id}`);
  const title = page.getByRole('heading', { level: 1 });
  await expect(title).toContainText(chair.assetCode);
  await expect(title).toContainText('זמין');
  await expect(title).not.toContainText('–');
  await expect(page.locator('[data-chair-subtitle]')).toHaveText(/^.+ · \d+X\d+$/);
  // No "מפרט" card (the model and the size are under the title) and no dark "עריכה" – it is in ⋮.
  await expect(page.getByRole('heading', { name: 'מפרט' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'עריכה' })).toHaveCount(0);
  const where = page.locator('[data-chair-where]');
  await expect(where.getByRole('heading', { name: 'איפה הכיסא' })).toBeVisible();
  await expect(where.locator('[data-chair-action="assign"]')).toHaveText('שיוך למטופל/ת');
  await expect(where.locator('[data-chair-action="repair"]')).toHaveText('לתיקון');
  await page.getByRole('button', { name: `פעולות נוספות עבור ${chair.assetCode}` }).click();
  const menu = page.locator('[data-action-menu]');
  await expect(menu.getByRole('button', { name: 'עריכה' })).toBeVisible();
  await expect(menu.getByRole('button', { name: 'הדפסת ברקוד' })).toBeVisible();
  await expect(menu.getByRole('button', { name: 'ברקוד הכיסא' })).toBeVisible();
  // A physiotherapist cannot retire a chair: not shown at all.
  await expect(menu.getByRole('button', { name: /הוצאה משימוש/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  // The history opens with an arrow pointing down (it turns when open).
  const history = page.locator('[data-chair-history-section]');
  await expect(history.locator('summary svg')).toBeVisible();
  await history.locator('summary').click();
  await expect(history).toHaveAttribute('open', '');
  testInfo.annotations.push({ type: 'device', description: testInfo.project.name });
});

test('place pages: a department card opens its patients (and the board on a computer); a storage room its chairs', async ({ page, isMobile }) => {
  await loginViaApi(page, PHYSIO);
  await page.goto('/locations');
  await page.getByRole('link', { name: 'אודם', exact: true }).click();
  await expect(page).toHaveURL(/\/locations\/department\//);
  await expect(page.getByRole('heading', { level: 1, name: 'אודם' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'מטופלי המחלקה' })).toBeVisible();
  // The department's patients; on a computer also the board's free chairs. No statistics (dashboard only).
  await expect(page.locator('[data-department-board]')).toBeVisible();
  // "One door": a drawer, closed until its button opens it (computers only).
  await expect(page.getByRole('heading', { name: 'כיסאות פנויים' })).toHaveCount(0);
  if (!isMobile) {
    await page.locator('[data-free-chairs-toggle]').click();
    await expect(page.getByRole('heading', { name: 'כיסאות פנויים' })).toHaveCount(1);
  }
  await expect(page.getByRole('heading', { name: 'כיסאות לפי דגם' })).toHaveCount(0);
  // A patient card opens the patient window, which links to the patient page.
  await page.locator('[data-patient-open]').first().click();
  await page.locator('[data-patient-window]').getByRole('link', { name: 'היסטוריה ופרטים מלאים' }).click();
  await expect(page).toHaveURL(/\/patients\//);

  await page.goto('/locations');
  await page.getByRole('link', { name: 'מחסן מבואה', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'מחסן מבואה' })).toBeVisible();
  // Compact rows in "פנויים (N)" / "בתיקון (N)" (2026-12-23): "WC-3 · model · size", no place line.
  await expect(page.getByRole('heading', { name: 'הכיסאות במחסן' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /^פנויים \(\d+\)$/ })).toBeVisible();
  await expect(page.locator('[data-storage-chair]').first()).toHaveText(/^WC-\d+ · .+ · \d+X\d+/);
  await expect(page.locator('[data-storage-chair]').first()).not.toContainText('מחסן מבואה');
});
