import { expect, test, type CDPSession, type Locator, type Page } from '@playwright/test';
import { loginViaApi, openDepartment, PHYSIO } from './fixtures.ts';

// The swipe on a patient card (department page, phones). History:
// - 2026-12-22a: it had disappeared on phones – since "one door" (2026-12-09) the card is almost all name button,
//   chair band and main button, and a swipe could not start on them; and a touch swipe was reset by the
//   browser's own pointer capture. Now ONE swipe – LEFT = the name label (user decision), from anywhere on the
//   card, never from the screen edges (the phone's own "back" gesture).
// - 2026-12-22b (user): the card follows the finger 1:1 (up to 160 px); nothing happens while the finger is
//   down; past the threshold (120 px) the hint says "לשחרר להדפסה", the icon grows and the phone buzzes once;
//   letting go there prints, letting go before it (or after pulling back) slides the card home. Light turquoise
//   hint with dark turquoise icon + text.
//
// phone (Chrome / Android): real touches through the DevTools protocol (touch-action, click rules).
// iphone (WebKit): WebKit on Windows has no touch input API – touch pointer events on the touched element.

const THRESHOLD = 120;

/** One finger: down at a point, moved sideways (held as long as the test wants), then lifted. */
async function finger(page: Page, x: number, y: number) {
  const chromium = page.context().browser()?.browserType().name() === 'chromium';
  let cdp: CDPSession | null = null;
  let now = x;
  const fire = (type: string, px: number) =>
    page.evaluate(
      ({ type, px, y, sx }) => {
        // Every event goes to the element first touched (as a real touch does) – kept from the
        // pointerdown: once the card moves, another element is under the start point.
        const w = window as unknown as { touched?: Element };
        if (type === 'pointerdown') w.touched = document.elementFromPoint(sx, y)!;
        const target = w.touched!;
        target.dispatchEvent(
          new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: px, clientY: y }),
        );
      },
      { type, px, y, sx: x },
    );
  if (chromium) {
    cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  } else await fire('pointerdown', x);
  return {
    /** Slides to `dx` from the start point, in small steps (a finger, not a jump). */
    async to(dx: number) {
      const target = x + dx;
      const steps = Math.max(1, Math.round(Math.abs(target - now) / 12));
      const from = now;
      for (let i = 1; i <= steps; i++) {
        const px = from + ((target - from) * i) / steps;
        if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: px, y }] });
        else await fire('pointermove', px);
        await page.waitForTimeout(16);
      }
      now = target;
    },
    async up() {
      if (cdp) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await cdp.detach();
      } else await fire('pointerup', now);
    },
  };
}

/** The middle of an element (scrolled to the middle of the screen, away from the bottom bar). */
async function middleOf(page: Page, selector: string) {
  const el = page.locator(selector).first();
  await el.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await expect(el).toBeInViewport();
  const b = (await el.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** How far the row is moved now (its CSS transform). */
const shift = (row: Locator) => row.evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform === 'none' ? undefined : getComputedStyle(el).transform).m41);

/** WCAG contrast of the hint's text color on its background (any CSS color – resolved through a canvas). */
const hintContrast = (hint: Locator) =>
  hint.evaluate((el) => {
    const rgb = (css: string) => {
      const c = document.createElement('canvas').getContext('2d')!;
      c.fillStyle = css;
      c.fillRect(0, 0, 1, 1);
      return Array.from(c.getImageData(0, 0, 1, 1).data.slice(0, 3));
    };
    const lum = (c: number[]) => {
      const f = (v = 0) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    };
    const text = lum(rgb(getComputedStyle(el.querySelector('[data-swipe-label]')!).color));
    const back = lum(rgb(getComputedStyle(el).backgroundColor));
    return (Math.max(text, back) + 0.05) / (Math.min(text, back) + 0.05);
  });

test('patient card on a phone: swipe left = the name label – 1:1, only on release past the threshold, pull back = nothing; no swipe right; not from the edge; a tap still opens the patient', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'desktop', 'a phone gesture (the computer is covered by patients.spec.ts)');
  // Count the buzzes (navigator.vibrate – missing on iPhones, the code calls it only when it exists).
  await page.addInitScript(() => {
    const w = window as unknown as { buzz: number[] };
    w.buzz = [];
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: (ms: number) => (w.buzz.push(ms), true) });
  });
  const buzzes = () => page.evaluate(() => (window as unknown as { buzz: number[] }).buzz.length);
  await loginViaApi(page, PHYSIO);
  await openDepartment(page, 'לשם');
  const card = page.locator('[data-patient-card]').filter({ has: page.locator('a[data-chair-chip]') }).first();
  const name = (await card.getAttribute('data-patient-card'))!;
  const inCard = `[data-patient-card="${name}"]`;
  const row = page.locator(`${inCard} [data-swipe-row]`);
  const hint = page.locator(`${inCard} [data-swipe-hint="left"]`);
  const label = hint.locator('[data-swipe-label]');
  const department = page.url();

  // 0. Before any gesture: a tap on the name opens the patient window (the swipe takes nothing away).
  await page.locator(`${inCard} [data-patient-open]`).tap();
  await expect(page.locator('[data-patient-window]')).toBeVisible();
  await page.goto(department);

  // 1. Hold and pull back: the card follows the finger 1:1, the hint changes past the threshold
  //    (one buzz), and letting go after pulling back does NOTHING.
  let at = await middleOf(page, `${inCard} [data-patient-open]`);
  const f = await finger(page, at.x, at.y);
  await f.to(-60);
  expect(Math.abs((await shift(row)) + 60)).toBeLessThanOrEqual(2);
  await expect(hint).toHaveAttribute('data-swipe-armed', 'false');
  await expect(label).toHaveText('מדבקת שם');
  await f.to(-(THRESHOLD + 20));
  expect(Math.abs((await shift(row)) + THRESHOLD + 20)).toBeLessThanOrEqual(2);
  await expect(hint).toHaveAttribute('data-swipe-armed', 'true');
  await expect(label).toHaveText('לשחרר להדפסה');
  expect(await buzzes()).toBe(1);
  // The whole hint (icon + text) is uncovered: inside the strip the card moved away from.
  const li = (await card.boundingBox())!;
  const moved = (await row.boundingBox())!;
  const text = (await label.boundingBox())!;
  const icon = (await hint.locator('svg').boundingBox())!;
  for (const box of [text, icon]) {
    expect(box.x).toBeGreaterThanOrEqual(moved.x + moved.width - 1);
    expect(box.x + box.width).toBeLessThanOrEqual(li.x + li.width + 1);
  }
  // Readable: dark turquoise on light turquoise.
  expect(await hintContrast(hint)).toBeGreaterThanOrEqual(4.5);
  // Nothing has happened while the finger is down.
  expect(page.url()).toBe(department);
  // Changed my mind: back below the threshold, still holding – the hint says so – then let go.
  await f.to(-40);
  await expect(hint).toHaveAttribute('data-swipe-armed', 'false');
  await expect(label).toHaveText('מדבקת שם');
  await f.up();
  await page.waitForTimeout(400);
  expect(page.url()).toBe(department);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // The card slid home.
  await expect.poll(() => shift(row)).toBe(0);
  expect(await buzzes()).toBe(1);

  // 2. From the NAME, past the threshold and let go: the print screen with this patient
  //    (and the swipe was not also a tap – no patient window on the way).
  at = await middleOf(page, `${inCard} [data-patient-open]`);
  let g = await finger(page, at.x, at.y);
  await g.to(-(THRESHOLD + 30));
  expect(page.url()).toBe(department);
  await g.up();
  await expect(page).toHaveURL(/\/labels\?patients=/);
  await expect(page.getByRole('button', { name: `הסרת ${name} מההדפסה` })).toBeVisible();
  await page.goto(department);

  // 3. From the CHAIR BAND (a link to the chair page): the name label, not the chair page.
  at = await middleOf(page, `${inCard} a[data-chair-chip]`);
  g = await finger(page, at.x, at.y);
  await g.to(-(THRESHOLD + 30));
  await g.up();
  await expect(page).toHaveURL(/\/labels\?patients=/);
  await page.goto(department);

  // 4. Let go just before the threshold: nothing.
  at = await middleOf(page, `${inCard} [data-patient-open]`);
  g = await finger(page, at.x, at.y);
  await g.to(-(THRESHOLD - 15));
  await g.up();
  await page.waitForTimeout(400);
  expect(page.url()).toBe(department);

  // 5. To the RIGHT: nothing (assigning is a tap on the patient).
  await expect(page.locator('[data-swipe-hint="right"]')).toHaveCount(0);
  at = await middleOf(page, `${inCard} [data-patient-open]`);
  g = await finger(page, at.x, at.y);
  await g.to(THRESHOLD + 30);
  expect(await shift(row)).toBe(0);
  await g.up();
  await page.waitForTimeout(400);
  expect(page.url()).toBe(department);
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // 6. From the screen EDGE (the phone's "back" gesture lives there): not a swipe of ours.
  const width = page.viewportSize()!.width;
  at = await middleOf(page, `${inCard} [data-patient-open]`);
  g = await finger(page, width - 6, at.y);
  await g.to(-(THRESHOLD + 30));
  await g.up();
  await page.waitForTimeout(400);
  expect(page.url()).toBe(department);

  // 7. A tap on the name still opens the patient window (the way to assign a chair) – on a fresh page:
  //    Chrome itself sends no click for a tap shortly after a gesture ended, for a varying time (measured
  //    2026-12-22: pointerdown / up arrive, the click does not; ~1 s, sometimes longer) – not the app's doing.
  await page.goto(department);
  await page.locator(`${inCard} [data-patient-open]`).tap();
  await expect(page.locator('[data-patient-window]')).toBeVisible();
});
