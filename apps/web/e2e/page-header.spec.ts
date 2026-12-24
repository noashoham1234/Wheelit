import { expect, test } from '@playwright/test';
import { loginViaApi } from './fixtures.ts';

/**
 * Review 2026-12-09 (stage 5): every page's main button is on the LEFT of the title row, on one line,
 * never under the title – on a phone it shrinks to "+ הוספה" and keeps its full name for screen
 * readers.
 */
const PAGES = [
  { path: '/wheelchairs', title: 'כיסאות גלגלים', button: 'הוספת כיסאות' },
  { path: '/requests', title: 'בקשות לכיסאות', button: 'בקשה חדשה' },
  { path: '/stocktake', title: 'ספירת מלאי', button: 'ספירה חדשה' },
  { path: '/admin/accessories', title: 'ציוד נלווה', button: 'הוספת ציוד' },
  // "ניהול משתמשים": since group 7 (2026-12-23) "הוספת משתמש" is in the users' toolbar – group7-screens.spec.ts.
];

test('the main button sits on the left of the title row, on one line', async ({ page, isMobile }) => {
  await loginViaApi(page);
  for (const p of PAGES) {
    await page.goto(p.path);
    const title = page.getByRole('heading', { level: 1, name: p.title });
    await expect(title).toBeVisible();
    const button = page.locator('[data-header-main]').getByRole(p.path === '/wheelchairs' ? 'link' : 'button', { name: p.button });
    await expect(button, p.path).toBeVisible();
    const t = (await title.boundingBox())!;
    const b = (await button.boundingBox())!;
    // Left of the title (RTL: the title is on the right), and in the same row.
    expect(b.x + b.width, p.path).toBeLessThanOrEqual(t.x + 1);
    expect(b.y, p.path).toBeLessThan(t.y + t.height);
    expect(b.y + b.height, p.path).toBeGreaterThan(t.y);
    // One line: no taller than a normal button, inside the window.
    expect(b.height, p.path).toBeLessThan(60);
    expect(b.x, p.path).toBeGreaterThanOrEqual(0);
    if (isMobile) await expect(button).toContainText('הוספה');
  }
});
