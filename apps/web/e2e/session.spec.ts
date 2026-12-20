import { expect, test } from '@playwright/test';
import { ADMIN, loginViaApi } from './fixtures';

// 2026-12-20: on 2026-12-19 a long phone test suddenly landed on "כניסה למערכת". Cause: the server had
// already exchanged the refresh token, but the answer (with the new cookie) never reached the browser –
// a phone losing its network, an app closed in the middle, a sleeping computer. More than 30 seconds later
// the browser sent the old token again, and the server took that for a stolen copy and ended the session.
test('a refresh answer that never arrives does not log the user out on the next page load', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the rule is on the server – one project is enough');
  test.setTimeout(120_000);
  await loginViaApi(page, ADMIN);
  // Playwright's route.fetch() would put the new cookie into the browser anyway – keep the one it held, so
  // the browser really never sees the answer.
  const before = await page.context().cookies();
  const tokenCookie = () => page.context().cookies().then((all) => all.find((c) => c.name === 'galgalook_rt')?.value);
  const oldToken = await tokenCookie();
  expect(oldToken).toBeTruthy();

  // The first page load renews the login: the server exchanges the token, the answer is lost on the way,
  // and the network stays down (no retry reaches the server) until the app is closed.
  let lost = false;
  await page.route('**/api/v1/auth/refresh', async (route) => {
    if (!lost) {
      await route.fetch();
      lost = true;
    }
    await route.abort('connectionreset');
  });
  await page.goto('/locations');
  await expect.poll(() => lost).toBe(true);
  await page.goto('about:blank');
  await page.unroute('**/api/v1/auth/refresh');
  await page.context().clearCookies();
  await page.context().addCookies(before);
  expect(await tokenCookie()).toBe(oldToken);

  // Later than the 30-second grace (REFRESH_REUSE_GRACE_MS) the app is opened again with the old token.
  await page.waitForTimeout(31_000);
  await page.goto('/locations');
  await expect(page.getByRole('heading', { level: 1, name: 'מחלקות' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'כניסה למערכת' })).toHaveCount(0);
});
