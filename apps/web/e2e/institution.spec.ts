import { deflateSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, BOARD, loginViaApi, openDepartment, openPatient, PHYSIO, patientMenu } from './fixtures.ts';

/** A small fictional PNG (solid color) – a stand-in for a logo. */
function solidPng(width: number, height: number): Buffer {
  const crc = (buf: Buffer) => {
    let c = ~0;
    for (const byte of buf) {
      c ^= byte;
      for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    }
    return ~c >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x40)]);
  const pixels = deflateSync(Buffer.concat(Array.from({ length: height }, () => row)));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', pixels), chunk('IEND', Buffer.alloc(0))]);
}

async function stubPrint(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __printed: number };
    w.__printed = 0;
    window.print = () => {
      w.__printed += 1;
    };
  });
}

test('physio manager: institution settings – name, logo, colors, with a live name-label preview', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'one shared settings row: changed by one browser project only');
  await loginViaApi(page, ADMIN);
  await page.goto('/');
  await page.getByRole('navigation', { name: 'ניווט ראשי' }).getByRole('link', { name: 'הגדרות מוסד' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'הגדרות מוסד' })).toBeVisible();

  await page.getByLabel('שם המוסד').fill('בית אבות הדגמה');
  await page.getByLabel('לוגו').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: solidPng(40, 20) });
  await expect(page.getByRole('img', { name: 'לוגו – תצוגה' })).toBeVisible();
  // The label background: none / color / picture (2026-12-01).
  await expect(page.getByRole('radio', { name: 'ללא רקע (אפור בהיר)' })).toBeChecked();
  await page.getByRole('radio', { name: 'תמונת רקע' }).check();
  // A file that is not PNG/JPG is refused in Hebrew.
  await page.getByRole('button', { name: 'תמונת רקע' }).setInputFiles({ name: 'notes.gif', mimeType: 'image/gif', buffer: Buffer.from('GIF89a') });
  await expect(page.getByText('יש לבחור תמונה מסוג PNG או JPG')).toBeVisible();
  await page.getByLabel('צבע הפס העליון').fill('#336699');

  const preview = page.getByTestId('label-page-preview');
  await expect(preview.locator('rect[fill="#336699"]')).toHaveCount(1);
  await expect(preview.locator('image')).toHaveCount(1); // the logo
  await expect(preview.getByText('HADGAMA PATIENT')).toBeVisible();

  // "צבע רקע": the preview fills the label at once; a dark color gets white text.
  await page.getByRole('radio', { name: 'צבע רקע' }).check();
  await page.getByLabel('צבע רקע', { exact: true }).and(page.locator('input[type="color"]')).fill('#1b3354');
  await expect(preview.locator('rect[fill="#1b3354"]')).toHaveCount(1);
  await expect(preview.getByText('HADGAMA PATIENT')).toHaveAttribute('fill', '#ffffff');
  await page.getByRole('radio', { name: 'ללא רקע (אפור בהיר)' }).check();
  await expect(preview.locator('rect[fill="#1b3354"]')).toHaveCount(0);

  await page.getByRole('button', { name: 'שמירה' }).click();
  await expect(page.getByTestId('toasts').getByText('נשמר.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('שם המוסד')).toHaveValue('בית אבות הדגמה');
  await expect(page.getByRole('img', { name: 'לוגו – תצוגה' })).toBeVisible();

  // Back to the sample colors (other tests do not depend on them, but keep the data tidy).
  await page.getByRole('button', { name: 'חזרה לצבע המקורי' }).click();
  await page.getByRole('button', { name: 'שמירה' }).click();
  await expect(page.getByTestId('toasts').getByText('נשמר.')).toBeVisible();
});

test('accessories catalog: the physio manager adds and deactivates; a physiotherapist may add too; no institution settings for them', async ({ page }, testInfo) => {
  const name = `כרית בדיקה ${testInfo.project.name}`;
  await loginViaApi(page, ADMIN);
  await page.goto('/admin/accessories');
  await expect(page.getByText('כרית ויסקואלסטית')).toBeVisible();
  await page.getByRole('button', { name: 'הוספת ציוד' }).click();
  const dialog = page.getByRole('dialog', { name: 'הוספת ציוד נלווה' });
  await dialog.getByLabel('שם').fill('כרית ויסקואלסטית');
  await dialog.getByRole('button', { name: 'שמירה' }).click();
  await expect(dialog.getByText('כבר קיים ציוד נלווה בשם הזה.')).toBeVisible();
  await dialog.getByLabel('שם').fill(name);
  await dialog.getByRole('button', { name: 'שמירה' }).click();
  const row = page.getByRole('listitem').filter({ hasText: name });
  await expect(row).toContainText('אין מטופלים עם הציוד הזה');
  await row.getByRole('button', { name: `פעולות עבור ${name}` }).click();
  await page.locator('[data-action-menu]').getByRole('button', { name: 'השבתה' }).click();
  await expect(row).toContainText('מושבת');

  const physio = await page.context().browser()!.newContext({ viewport: { width: 1280, height: 720 }, isMobile: false, hasTouch: false });
  const physioPage = await physio.newPage();
  await loginViaApi(physioPage, PHYSIO);
  await physioPage.goto('/admin/accessories');
  await expect(physioPage.getByText('כרית ויסקואלסטית')).toBeVisible();
  // A physiotherapist may edit the list too (2026-12-02).
  await expect(physioPage.getByRole('button', { name: 'הוספת ציוד' })).toBeVisible();
  await expect(physioPage.getByRole('button', { name: /פעולות עבור/ }).first()).toBeVisible();
  // Institution settings are for the physio manager and management only (and on a computer).
  await expect(physioPage.getByRole('link', { name: 'הגדרות מוסד' })).toHaveCount(0);
  await physioPage.goto('/admin/institution');
  await expect(physioPage.getByRole('heading', { level: 1, name: 'אין הרשאה' })).toBeVisible();
  await physio.close();
});

test('patient form: a name typed in one language is suggested in the other, marked, and can be corrected', async ({ page }, testInfo) => {
  // A different (fictional) last name per browser project, so the same-name warning never interferes.
  const lastEn = testInfo.project.name === 'phone' ? 'Golan' : 'Barak';
  const lastHe = testInfo.project.name === 'phone' ? 'גולן' : 'ברק';
  await loginViaApi(page, PHYSIO);
  await openDepartment(page, 'ספיר');
  await page.getByRole('button', { name: 'הוספת מטופל/ת' }).click();
  const dialog = page.getByRole('dialog', { name: 'הוספת מטופל/ת' });
  // Nothing at all → each part is required in at least one language.
  await dialog.getByRole('button', { name: 'שמירה' }).click();
  await expect(dialog.getByText('יש להזין שם משפחה, בעברית או באנגלית')).toBeVisible();
  // The cursor goes to the first field with an error.
  await expect(dialog.getByRole('textbox', { name: 'שם משפחה', exact: true })).toBeFocused();

  const heLast = dialog.getByRole('textbox', { name: 'שם משפחה', exact: true });
  const heFirst = dialog.getByRole('textbox', { name: 'שם פרטי', exact: true });
  // English → Hebrew (less accurate: marked for checking).
  await dialog.getByLabel('שם משפחה באנגלית').fill(lastEn);
  await dialog.getByLabel('שם משפחה באנגלית').blur();
  await expect(heLast).toHaveValue(lastHe);
  // The suggested text is IN the field; the mark is a small line under it.
  await expect(dialog.getByText('הוצע מאנגלית – כדאי לבדוק')).toBeVisible();
  // Hebrew → English, and it follows a change of the Hebrew while it is still automatic ("נעה" → "חיי").
  await heFirst.fill('דנה');
  await expect(dialog.getByLabel('שם פרטי באנגלית')).toHaveValue('Dana');
  await expect(dialog.getByText('הוצע אוטומטית, אפשר לתקן')).toBeVisible();
  await heFirst.fill('נעה');
  await expect(dialog.getByLabel('שם פרטי באנגלית')).toHaveValue('Noa');
  // Corrected by hand: the mark goes, and a later Hebrew change does not overwrite it.
  await dialog.getByLabel('שם פרטי באנגלית').fill('Noah');
  await expect(dialog.getByText('הוצע אוטומטית, אפשר לתקן')).toHaveCount(0);
  await heFirst.fill('דנה');
  await expect(dialog.getByLabel('שם פרטי באנגלית')).toHaveValue('Noah');
  await dialog.getByLabel('שם פרטי באנגלית').fill('Danna');
  await dialog.getByRole('button', { name: 'שמירה' }).click();
  await expect(page.getByText(`${lastHe} דנה נוסף/ה.`)).toBeVisible();
});

test('name labels: a missing English name is completed before printing (editable, can be saved); preview and print', async ({ page, isMobile }, testInfo) => {
  test.skip(isMobile, 'printing is a computer-only screen');
  // One demo patient per browser project; both have a chair with accessories.
  const firstName = testInfo.project.name === 'desktop' ? 'מטופל/ת 12' : 'מטופל/ת 13';
  await stubPrint(page);
  await loginViaApi(page, PHYSIO);
  await openPatient(page, `הדגמה ${firstName}`);
  // Remove the English name, so the print screen must complete it.
  await patientMenu(page, 'עריכה');
  const dialog = page.getByRole('dialog', { name: /עריכת/ });
  await dialog.getByLabel('שם משפחה באנגלית').fill('');
  await dialog.getByLabel('שם פרטי באנגלית').fill('');
  await dialog.getByRole('button', { name: 'שמירה' }).click();
  await expect(page.getByTestId('toasts').getByText('נשמר.')).toBeVisible();

  await patientMenu(page, 'כרטיס שם');
  await expect(page).toHaveURL(/\/labels\?patients=/);
  const completions = page.getByRole('region', { name: 'השלמות שם לבדיקה לפני ההדפסה' });
  await expect(completions.getByLabel('שם משפחה באנגלית')).toHaveValue('Hadgama');
  await expect(completions.getByText('הוצע אוטומטית, אפשר לתקן').first()).toBeVisible();
  await completions.getByLabel('שם פרטי באנגלית').fill('Patient');
  const preview = page.getByTestId('label-page-preview');
  await expect(preview.getByText('HADGAMA PATIENT', { exact: true })).toBeVisible();
  await expect(preview.getByText(`הדגמה ${firstName}`)).toBeVisible();
  await expect(preview.getByText(/^ציוד נלווה: /)).toBeVisible();
  await expect(preview.getByText(/^מחלקת /)).toBeVisible();
  // Saved to the patient: nothing is left to complete.
  await completions.getByRole('button', { name: 'שמירה למטופל/ת' }).click();
  await expect(completions).toHaveCount(0);
  await expect(preview.getByText('HADGAMA PATIENT', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'הדפסה', exact: true }).click();
  expect(await page.evaluate(() => (window as unknown as { __printed: number }).__printed)).toBe(1);
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByTestId('print-page')).toHaveCount(1);
  await expect(page.getByTestId('print-page')).toBeVisible();
});

test('management: institution settings (computer) but no name-label printing and no accessory editing', async ({ page, isMobile }) => {
  await loginViaApi(page, BOARD);
  await openPatient(page, 'הדגמה מטופל/ת 01');
  // No ⋮ at all: nothing to edit or print.
  await expect(page.getByRole('button', { name: /^פעולות עבור / })).toHaveCount(0);
  // Since 2026-12-02 management sees and edits "הגדרות מוסד" (a computer-only screen).
  if (isMobile) await expect(page.getByRole('link', { name: 'הגדרות מוסד' })).toHaveCount(0);
  else await expect(page.getByRole('navigation', { name: 'ניווט ראשי' }).getByRole('link', { name: 'הגדרות מוסד' })).toBeVisible();
  // No "ציוד נלווה" for "מנהל/ת מוסד" (2026-12-17).
  await page.goto('/admin/accessories');
  await expect(page.getByRole('heading', { level: 1, name: 'אין הרשאה' })).toBeVisible();
});
