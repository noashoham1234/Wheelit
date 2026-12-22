import { expect, test, type Page } from '@playwright/test';
import { loginViaApi, openDepartment, PHYSIO } from './fixtures.ts';

// 2026-12-22: the swipe on a patient card had disappeared on phones. Since "one door" (2026-12-09) the
// card is almost all name button, chair band (a link) and main button, and a swipe could not start on
// any of them – the old test swiped with a mouse 5 px below the card's top edge, where no finger lands.
// Now: ONE swipe – LEFT = the name label (user decision 2026-12-22), from anywhere on the card, never
// from the screen edges (the phone's own "back" gesture).
//
// phone (Chrome / Android): real touches through the DevTools protocol (touch-action, click rules).
// iphone (WebKit): WebKit on Windows has no touch input API – touch pointer events on the element.

/** Moves a finger from (x, y) sideways by dx in small steps, then lifts it. */
async function fingerSwipe(page: Page, x: number, y: number, dx: number) {
  const steps = 10;
  if (page.context().browser()?.browserType().name() === 'chromium') {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= steps; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (dx * i) / steps, y }] });
      await page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    return;
  }
  const fire = (type: string, px: number) =>
    page.evaluate(
      ({ type, px, y, sx }) => {
        // Every event goes to the element under the first touch (as a real touch does).
        const target = document.elementFromPoint(sx, y)!;
        target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: px, clientY: y }));
      },
      { type, px, y, sx: x },
    );
  await fire('pointerdown', x);
  for (let i = 1; i <= steps; i++) {
    await fire('pointermove', x + (dx * i) / steps);
    await page.waitForTimeout(16);
  }
  await fire('pointerup', x + dx);
}

/** The middle of an element (scrolled to the middle of the screen, away from the bottom bar). */
async function middleOf(page: Page, selector: string) {
  const el = page.locator(selector).first();
  await el.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await expect(el).toBeInViewport();
  const b = (await el.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

test('patient card on a phone: swipe left from the name or the chair band = the name label; no swipe right; not from the screen edge; a tap still opens the patient', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'desktop', 'a phone gesture (the computer is covered by patients.spec.ts)');
  await loginViaApi(page, PHYSIO);
  await openDepartment(page, 'לשם');
  const card = page.locator('[data-patient-card]').filter({ has: page.locator('[data-chair-band="chair"] , a[data-chair-chip]') }).first();
  const name = (await card.getAttribute('data-patient-card'))!;
  const inCard = `[data-patient-card="${name}"]`;
  const department = page.url();

  // 1. From the NAME (a button – where a finger lands): the print screen with this patient.
  let at = await middleOf(page, `${inCard} [data-patient-open]`);
  await fingerSwipe(page, at.x, at.y, -130);
  await expect(page).toHaveURL(/\/labels\?patients=/);
  await expect(page.getByRole('button', { name: `הסרת ${name} מההדפסה` })).toBeVisible();
  // …and the swipe was not also a tap: no patient window opened on the way.
  await page.goto(department);

  // 2. From the CHAIR BAND (a link to the chair page): the name label, not the chair page.
  at = await middleOf(page, `${inCard} a[data-chair-chip]`);
  await fingerSwipe(page, at.x, at.y, -130);
  await expect(page).toHaveURL(/\/labels\?patients=/);
  await page.goto(department);

  // 3. To the RIGHT: nothing (assigning is a tap on the patient since 2026-12-22).
  await expect(page.locator('[data-swipe-hint="right"]')).toHaveCount(0);
  at = await middleOf(page, `${inCard} [data-patient-open]`);
  await fingerSwipe(page, at.x, at.y, 130);
  await page.waitForTimeout(300);
  expect(page.url()).toBe(department);
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // 4. From the screen EDGE (the phone's "back" gesture lives there): not a swipe of ours.
  const width = page.viewportSize()!.width;
  at = await middleOf(page, `${inCard} [data-patient-open]`);
  await fingerSwipe(page, width - 6, at.y, -130);
  await page.waitForTimeout(300);
  expect(page.url()).toBe(department);

  // 5. A short sideways move is no swipe either.
  at = await middleOf(page, `${inCard} [data-patient-open]`);
  await fingerSwipe(page, at.x, at.y, -40);
  await page.waitForTimeout(300);
  expect(page.url()).toBe(department);

  // 6. A tap on the name still opens the patient window (the way to assign a chair). Chrome itself sends
  //    no click for a tap within ~1 s after a gesture ended (measured 2026-12-22: pointerdown / up arrive,
  //    the click does not) – a person's next tap comes later; the test waits like one.
  await page.waitForTimeout(1500);
  await page.locator(`${inCard} [data-patient-open]`).tap();
  await expect(page.locator('[data-patient-window]')).toBeVisible();
});
