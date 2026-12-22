import { expect, test } from '@playwright/test';
import { loginViaApi, openDepartment, PHYSIO } from './fixtures.ts';

/** Luminance contrast between two CSS colors ("rgb(…)"), as in WCAG. */
const contrast = (a: string, b: string) => {
  const lum = (c: string) => {
    const [r, g, bl] = c.match(/\d+/g)!.slice(0, 3).map((v) => {
      const s = Number(v) / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

/**
 * After the 4R review (2026-12-03): the department banner holds the name, "קומה · מטופלים · כיסאות"
 * and the white "הוספת מטופל/ת" button (since 2026-12-22 small, "מטופל/ת" on every device); every text reads on its background – a dark department (אודם) and a light one (תרשיש).
 */
for (const name of ['אודם', 'תרשיש']) {
  test(`the department banner of ${name}: counts and the add button inside, readable colors`, async ({ page }, testInfo) => {
    await loginViaApi(page, PHYSIO);
    await openDepartment(page, name);
    const banner = page.locator('[data-place-color]').filter({ has: page.getByRole('heading', { level: 1, name }) });
    await expect(banner.locator('[data-place-facts]')).toContainText(/מטופל/);
    await expect(banner.locator('[data-place-facts]')).toContainText(/כיס/);
    const button = banner.locator('[data-banner-action]');
    await expect(button).toHaveAccessibleName('הוספת מטופל/ת');
    // A small white button with the person + icon and the word "מטופל/ת" on every device (2026-12-22).
    // Only the visible words (the screen-reader part is 1 px wide).
    expect(await button.evaluate((el) => { const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let t = ""; while (w.nextNode()) if (w.currentNode.parentElement!.getBoundingClientRect().width > 1) t += w.currentNode.textContent; return t.trim(); })).toBe('מטופל/ת');

    const colors = await banner.evaluate((el) => {
      const s = getComputedStyle(el);
      const b = getComputedStyle(el.querySelector('[data-banner-action]')!);
      return { bg: s.backgroundColor, text: s.color, buttonBg: b.backgroundColor, buttonText: b.color };
    });
    expect(contrast(colors.bg, colors.text)).toBeGreaterThanOrEqual(4.5);
    expect(colors.buttonBg).toBe('rgb(255, 255, 255)');
    expect(contrast(colors.buttonBg, colors.buttonText)).toBeGreaterThanOrEqual(4.5);

    // Computer: name and buttons side by side; phone: the buttons may go under the name – always inside the banner.
    const h = (await banner.getByRole('heading', { level: 1 }).boundingBox())!;
    const b = (await button.boundingBox())!;
    const box = (await banner.boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(box.x);
    expect(b.y + b.height).toBeLessThanOrEqual(box.y + box.height);
    if (testInfo.project.name === 'desktop') {
      expect(b.y).toBeLessThan(h.y + h.height + 30);
      expect(b.x + b.width).toBeLessThan(h.x);
    }
  });
}
