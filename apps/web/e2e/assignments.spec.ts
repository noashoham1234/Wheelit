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

/** "One door" step 1: picks a chair by searching its code, then the "הבא: …" button. */
async function pickChair(page: Page, assetCode: string) {
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('חיפוש כיסא').fill(assetCode);
  await dialog.locator(`[data-flow-chair="${assetCode}"]`).click();
  await dialog.locator('[data-flow-next]').click();
}

test('patient page: assign a chair with a note, then return it for repair with the name-label reminder', async ({ page, isMobile }, testInfo) => {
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
  // One question only (a first assignment): no step number. "הבא" without a choice: the error is shown.
  await expect(dialog.getByText('איזה כיסא לשייך ל' + patient.displayName + '?')).toBeVisible();
  await expect(dialog.locator('[data-flow-progress]')).toHaveCount(0);
  await expect(dialog.locator('[data-flow-next]')).toHaveText('הבא');
  await dialog.locator('[data-flow-next]').click();
  await expect(dialog.getByText('יש לבחור כיסא')).toBeVisible();
  await pickChair(page, chair.assetCode);
  await expect(dialog.locator(`[data-flow-review-row="${patient.displayName}"]`)).toContainText(chair.assetCode);
  await dialog.getByLabel('הערה').fill('הכרית נשארה במחלקה');
  await dialog.getByRole('button', { name: 'שמירה', exact: true }).click();
  // One temporary message, no extra window. The patient's FIRST chair: printing a name label is offered (computers only).
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });
  const done = toastWith(page, `${chair.assetCode} שויך ל${patient.displayName}.`);
  await expect(done).toBeVisible();
  if (isMobile) await expect(done.getByRole('button', { name: 'הדפסת מדבקת שם' })).toHaveCount(0);
  else {
    await expect(done).toContainText('אין עדיין מדבקת שם.');
    await expect(done.getByRole('button', { name: 'הדפסת מדבקת שם' })).toBeVisible();
    await done.getByRole('button', { name: 'סגירת הודעה' }).click();
    await expect(done).toHaveCount(0);
  }
  await expect(page.getByRole('link', { name: new RegExp(`\\(${chair.assetCode}\\)`) })).toBeVisible();
  await expect(page.getByText('הערה: הכרית נשארה במחלקה')).toBeVisible();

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
  await expect(reminder).toContainText('להסיר את מדבקת השם.');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('[data-chair-band="none"]')).toHaveText('אין כיסא');
  await expect(page.getByText('הוחזר – צריך תיקון', { exact: false })).toBeVisible();
  await expect(page.getByText('לתיקון: הבלם השמאלי רופף')).toBeVisible();

  // A second chair later: the patient already has a name label – it goes on the new chair.
  const another = await server.newChair();
  await page.getByRole('button', { name: 'שיוך כיסא' }).click();
  await pickChair(page, another.assetCode);
  await page.getByRole('dialog').getByRole('button', { name: 'שמירה', exact: true }).click();
  const again = toastWith(page, `${another.assetCode} שויך ל${patient.displayName}.`);
  await expect(again).toContainText('להעביר את מדבקת השם.');
  await expect(again.getByRole('button', { name: 'הדפסת מדבקת שם' })).toHaveCount(0);
  await expect(again.getByRole('button', { name: /המדבקה אבדה/ })).toHaveCount(isMobile ? 0 : 1);
  // The message closes by itself after 8 seconds.
  await expect(again).toHaveCount(0, { timeout: 15_000 });

  // The first chair is in repair in that storage room, and cannot be assigned until it is fixed.
  await page.getByRole('link', { name: new RegExp(`^${chair.assetCode} ·`) }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(`${chair.assetCode} – מחסן מבואה`);
  await expect(page.getByRole('button', { name: /שיוך למטופל\/ת/ })).toBeDisabled();
});

test('chair page: assign to a patient, then replace the chair (old one back to storage)', async ({ page, isMobile }, testInfo) => {
  const server = await api(page);
  const [first, second] = [await server.newChair(), await server.newChair()];
  const patient = await server.newPatient(unique(testInfo, 'החלפה'));
  await loginViaApi(page, PHYSIO);

  await page.goto(`/wheelchairs/${first.id}`);
  await page.getByRole('button', { name: 'שיוך למטופל/ת' }).click();
  // "One door": chair first – "למי לשייך את [קוד]?", then the same flow (straight to the review).
  const dialog = page.getByRole('dialog', { name: `למי לשייך את ${first.assetCode}?` });
  await expect(dialog.locator('[data-flow-chair-summary]')).toContainText(first.assetCode);
  await dialog.getByLabel('חיפוש מטופל/ת').fill(patient.displayName);
  await dialog.locator(`[data-flow-patient="${patient.displayName}"]`).click();
  await expect(dialog.locator('[data-flow-next]')).toHaveText('הבא');
  await dialog.locator('[data-flow-next]').click();
  const review = flowDialog(page);
  await expect(review.locator('[data-flow-review]')).toContainText(first.assetCode);
  await review.getByRole('button', { name: 'שמירה', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(`${first.assetCode} – ${patient.displayName} – ברקת`);

  await page.getByRole('button', { name: 'החלפת כיסא' }).click();
  const replace = flowDialog(page);
  // Two questions: numbered, with the next step named on the button.
  await expect(replace.locator('[data-flow-progress]')).toContainText('שלב 1 מתוך 2');
  await expect(replace.locator('[data-flow-next]')).toHaveText('הבא');
  await pickChair(page, second.assetCode);
  await expect(replace.locator('[data-flow-progress]')).toContainText('שלב 2 מתוך 2');
  await replace.locator('[data-flow-choice="storage"]').click();
  await replace.getByRole('radio', { name: 'מחסן קומת כניסה' }).check();
  await replace.locator('[data-flow-next]').click();
  await expect(replace.locator('[data-flow-review]')).toContainText('מחסן קומת כניסה · פנוי');
  await replace.getByRole('button', { name: 'שמירה', exact: true }).click();

  // The name label moves with the patient: no new label, a reminder to move it.
  const done = toastWith(page, `${second.assetCode} שויך ל${patient.displayName} במקום ${first.assetCode}.`);
  await expect(done).toBeVisible();
  await expect(done.getByRole('button', { name: 'הדפסת מדבקת שם' })).toHaveCount(0);
  if (isMobile) await expect(done.getByRole('button', { name: /המדבקה אבדה/ })).toHaveCount(0);
  else {
    // "המדבקה אבדה?" opens the print screen for this patient.
    await done.getByRole('button', { name: 'המדבקה אבדה? הדפסה' }).click();
    await expect(page).toHaveURL(new RegExp(`/labels\\?patients=${patient.id}`));
    await page.goBack();
  }

  await expect(page.getByRole('heading', { level: 1 })).toContainText(`${first.assetCode} – פנוי – מחסן קומת כניסה`, { timeout: 15_000 });
  await page.goto(`/wheelchairs/${second.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(`${second.assetCode} – ${patient.displayName} – ברקת`, { timeout: 15_000 });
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
  await expect(outer.locator('[data-flow-next]')).toBeEnabled();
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

test('phone: the chair page shows only title, model and size, location and the actions', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone layout');
  const server = await api(page);
  const chair = await server.newChair();
  await loginViaApi(page, PHYSIO);
  await page.goto(`/wheelchairs/${chair.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(`${chair.assetCode} – פנוי`);
  await expect(page.getByRole('heading', { name: 'מפרט' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'מיקום' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'שיוך למטופל/ת' })).toBeVisible();
  for (const hidden of ['ברקוד', 'היסטוריית תנועות', 'היסטוריית שיוכים', 'פרטים נוספים']) {
    await expect(page.getByRole('heading', { name: hidden })).toHaveCount(0);
  }
  await expect(page.getByRole('link', { name: 'עריכה' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /הוצאה משימוש/ })).toHaveCount(0);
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
  await expect(page.getByRole('heading', { name: 'הכיסאות במחסן' })).toBeVisible();
  await expect(page.getByRole('link', { name: /WC-\d+ – (פנוי – )?מחסן מבואה/ }).first()).toBeVisible();
});
