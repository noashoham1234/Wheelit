import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';
import { E2E_PASSWORD } from './env.ts';

/** Test users (TEST database only). Users log in with their full name. */
export const ADMIN = { fullName: 'מנהלת בדיקות', password: E2E_PASSWORD };
export const PHYSIO = { fullName: 'פיזיותרפיסט בדיקות', password: E2E_PASSWORD };
/** "מנהל/ת מוסד" (the role value is `management`). */
export const BOARD = { fullName: 'הנהלת בדיקות', password: E2E_PASSWORD };
/** "הנהלה בכירה" (2026-12-17): the dashboard and the reports only. */
export const SENIOR = { fullName: 'הנהלה בכירה בדיקות', password: E2E_PASSWORD };
const projectWord = (testInfo: TestInfo) => (testInfo.project.name === 'phone' ? 'טלפון' : 'מחשב');
/** Per browser project, for tests that end all of a user's sessions. */
export const logoutAllUser = (testInfo: TestInfo) => ({ fullName: `יציאה כללית ${projectWord(testInfo)}`, password: E2E_PASSWORD });

/** Asks for a new password ("שכחתי סיסמה") in this browser project; has a mobile phone. */
export const forgetfulUser = (testInfo: TestInfo) => ({ fullName: `שכחה ${projectWord(testInfo)}`, password: E2E_PASSWORD });

/** A physiotherapist who stars departments ("המחלקות שלי") in this browser project. */
export const starUser = (testInfo: TestInfo) => ({ fullName: `כוכבים ${projectWord(testInfo)}`, password: E2E_PASSWORD });

/** The test user with a temporary password for this browser project. */
export const tempUser = (testInfo: TestInfo) => ({ fullName: `משתמש זמני ${projectWord(testInfo)}`, password: E2E_PASSWORD });

/**
 * Logs in through the API (fast). The browser context receives the refresh
 * cookie, so the app restores the session when a page is opened.
 */
export async function loginViaApi(page: Page, user: { fullName: string; password: string } = ADMIN): Promise<void> {
  const response = await page.request.post('/api/v1/auth/login', {
    headers: { 'x-galgalook-client': 'web' },
    data: { fullName: user.fullName, password: user.password },
  });
  expect(response.status(), await response.text()).toBe(200);
}

/** Opens the account actions (side bar on desktop, "תפריט" on phones). */
export async function openAccountMenu(page: Page): Promise<void> {
  const more = page.getByRole('navigation', { name: 'ניווט מהיר' }).getByRole('button', { name: 'תפריט' });
  if (await more.isVisible()) await more.click();
}

/** The first screen after login: the dashboard on a computer, "מחלקות" on a phone (2026-12-02). */
export const homeHeading = (page: Page) => page.getByRole('heading', { level: 1, name: /^(לוח בקרה|מחלקות( ומיקומים)?)$/ });

/** The phone bottom bar's "תפריט" button. */
export const phoneMenuButton = (page: Page) => page.getByRole('navigation', { name: 'ניווט מהיר' }).getByRole('button', { name: 'תפריט' });

/** Opens a department page from "מחלקות" (the main screen since 2026-12-02). */
export async function openDepartment(page: Page, name: string) {
  await page.goto('/locations');
  await page.getByRole('region', { name: 'מחלקות' }).getByRole('link', { name, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

/** The patient search on "מחלקות" (all departments) → the patient page. */
export async function openPatient(page: Page, name: string) {
  await page.goto('/locations');
  await page.getByLabel('חיפוש מטופל/ת').fill(name);
  await page.locator(`[data-patient-result="${name}"]`).first().click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(name);
}

/**
 * The patient's actions list ("one door", 2026-12-09 – it replaced the patient ⋮): "עריכה" →
 * "עריכת פרטים", "כרטיס שם" → "הדפסת כרטיס שם" (old names still accepted).
 */
export async function patientMenu(page: Page, item: string) {
  const name = item === 'עריכה' ? 'עריכת פרטים' : item === 'כרטיס שם' ? 'הדפסת כרטיס שם' : item;
  await page.locator('[data-patient-actions]').first().getByRole('button', { name, exact: true }).click();
}

/** The computer chair page's ⋮ ("הדפסת ברקוד", "ברקוד הכיסא", "הוצאה משימוש" – 4R-f). */
export async function openChairMenu(page: Page) {
  await page.getByRole('button', { name: /^פעולות נוספות עבור WC-/ }).click();
}

/** The assignment flow's window ("one door"): its title is the question of the step, so it is found by that title, not a fixed name. */
export function flowDialog(page: Page) {
  return page.getByRole('dialog').filter({ has: page.locator('[data-flow-question]') });
}

/**
 * Chooses an option in a choice field (`AppSelect`, 2026-12-09) whatever form it has on this device:
 * the computer's select, the phone's choice buttons, or the phone's sheet from the bottom.
 */
export async function choose(scope: Page | Locator, label: string | RegExp, option: string, options: { exact?: boolean } = {}) {
  const page = 'goto' in scope ? (scope as Page) : (scope as Locator).page();
  const field = choiceField(scope, label, options);
  const sheet = page.locator('[role="dialog"]').filter({ has: page.locator('[data-sheet-option]') }).last();
  // The field may still change its form when this starts (2026-12-22): while the catalog loads it has few
  // options and shows as buttons; with 7 models it becomes a sheet. So the form is read again on each try.
  await expect(async () => {
    const kind = await field.evaluate((el) => (el.tagName === 'SELECT' ? 'select' : (el.getAttribute('data-app-select') ?? '')), undefined, { timeout: 2000 });
    if (kind === 'select') {
      await field.selectOption({ label: option }, { timeout: 2000 });
      return;
    }
    if (kind === 'buttons') {
      await field.getByRole('radio', { name: option, exact: true }).click({ timeout: 2000 });
      return;
    }
    if (!(await sheet.count())) await field.click({ timeout: 2000 });
    await sheet.locator(`[data-sheet-option="${option}"]`).click({ timeout: 2000 });
  }).toPass({ timeout: 15_000 });
  await expect(sheet).toHaveCount(0);
}

/** A choice field by its name (the accessible name – a required field's "*" is not part of it). */
export function choiceField(scope: Page | Locator, label: string | RegExp, options: { exact?: boolean } = {}) {
  const byName = { name: label, exact: options.exact };
  return scope
    .getByRole('combobox', byName)
    .or(scope.getByRole('radiogroup', byName).and(scope.locator('[data-app-select]')))
    .or(scope.getByRole('button', byName).and(scope.locator('[data-app-select]')))
    .first();
}

/** The option a choice field (`AppSelect`) shows as chosen, whatever its form on this device. */
export function chosen(scope: Page | Locator, label: string, options: { exact?: boolean } = {}) {
  return choiceField(scope, label, options).locator('option:checked, [role="radio"][aria-checked="true"], :scope[data-app-select="sheet"] > span').first();
}

/**
 * A computed color as [r, g, b] (Tailwind 4 gives oklch, so the browser's canvas turns it into sRGB). `prop` is a CSS
 * property such as 'background-color' or 'color'.
 */
export async function rgbOf(locator: Locator, prop = 'background-color'): Promise<number[]> {
  return locator.evaluate((el, p) => {
    const c = document.createElement('canvas').getContext('2d')!;
    c.fillStyle = getComputedStyle(el).getPropertyValue(p);
    c.fillRect(0, 0, 1, 1);
    return Array.from(c.getImageData(0, 0, 1, 1).data.slice(0, 3));
  }, prop);
}

/** WCAG contrast of two sRGB colors. */
export function contrast(a: number[], b: number[]): number {
  const lum = (rgb: number[]) => {
    const [r, g, bl] = rgb.map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}
