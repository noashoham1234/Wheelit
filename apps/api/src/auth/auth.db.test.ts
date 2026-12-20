import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, createTestUser, TEST_PASSWORD } from '../../test/app.ts';
import { clearTestDatabase, testDatabaseUrl } from '../../test/db.ts';
import { createPrismaClient } from '../prisma/create-client.ts';
import { REFRESH_COOKIE } from './auth.controller.ts';

const url = testDatabaseUrl();
const prisma = createPrismaClient(url);
let app: NestExpressApplication;

const web = { 'x-galgalook-client': 'web' };
const native = { 'x-galgalook-client': 'native' };
const api = () => request(app.getHttpServer());

/** The refresh cookie value from a response, if set. */
function refreshCookie(res: request.Response): string | undefined {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const line = cookies.find((c) => c.startsWith(`${REFRESH_COOKIE}=`));
  const value = line?.split(';')[0]?.slice(REFRESH_COOKIE.length + 1);
  return value || undefined;
}

const login = (username: string, password = TEST_PASSWORD, headers = web) =>
  api().post('/api/v1/auth/login').set(headers).send({ fullName: username, password });

beforeAll(async () => {
  app = await createTestApp();
});
beforeEach(() => clearTestDatabase(prisma, url));
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe('login', () => {
  it('logs in, returns an access token and sets an httpOnly, SameSite=Strict refresh cookie', async () => {
    await createTestUser(prisma, { name: 'דנה' });
    const res = await login('  דנה ');
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ fullName: 'דנה', role: 'physiotherapist', mustChangePassword: false });
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.body.refreshToken).toBeUndefined();
    const cookie = ([] as string[]).concat(res.headers['set-cookie'] ?? []).join(';');
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(cookie).toMatch(/Path=\/api\/v1\/auth/i);
    expect(await prisma.auditLog.count({ where: { action: 'auth.login' } })).toBe(1);
  });

  it('logs in with the full name: spaces at the ends, double spaces and English case do not matter', async () => {
    await createTestUser(prisma, { name: 'Dana Levi' });
    expect((await login('  dana   LEVI ')).status).toBe(200);
    expect((await login('DanaLevi')).status).toBe(401);
  });

  it('gives the same Hebrew message for a wrong password and an unknown user', async () => {
    await createTestUser(prisma, { name: 'dana' });
    const wrong = await login('dana', 'wrong-password-1');
    const unknown = await login('nobody', 'wrong-password-1');
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.message).toBe('השם המלא או הסיסמה שגויים');
    expect(unknown.body.message).toBe(wrong.body.message);
  });

  it('requires the client header (CSRF protection) and validates the body in Hebrew', async () => {
    expect((await api().post('/api/v1/auth/login').send({ fullName: 'a', password: 'b' })).status).toBe(400);
    const empty = await api().post('/api/v1/auth/login').set(web).send({ fullName: '', password: '' });
    expect(empty.status).toBe(400);
    expect(empty.body.message).toBe('יש להזין שם מלא');
  });

  it('locks the account for 15 minutes after 5 wrong passwords within 15 minutes, even for the right password', async () => {
    const user = await createTestUser(prisma, { name: 'dana' });
    for (let i = 0; i < 4; i++) expect((await login('dana', 'wrong-password-1')).status).toBe(401);
    const fifth = await login('dana', 'wrong-password-1');
    expect(fifth.status).toBe(429);
    expect(fifth.body.message).toContain('15 דקות');
    expect(fifth.body.message).toContain('לשם הזה');
    expect((await login('dana')).status).toBe(429);

    // After the wait, the right password works again.
    await prisma.user.update({ where: { id: user.id }, data: { lockedUntil: new Date(Date.now() - 1000) } });
    expect((await login('dana')).status).toBe(200);
    expect(await prisma.auditLog.count({ where: { action: 'auth.locked' } })).toBe(1);
  });

  it('refuses a deactivated user with a clear message', async () => {
    await createTestUser(prisma, { name: 'dana', active: false });
    const res = await login('dana');
    expect(res.status).toBe(403);
    expect(res.body.message).toContain('הושבת');
  });

  it('wrong passwords older than 15 minutes no longer count', async () => {
    const user = await createTestUser(prisma, { name: 'dana' });
    for (let i = 0; i < 4; i++) expect((await login('dana', 'wrong-password-1')).status).toBe(401);
    // The four were 16 minutes ago: the next wrong one starts a new count.
    await prisma.user.update({ where: { id: user.id }, data: { failedLoginSince: new Date(Date.now() - 16 * 60_000) } });
    expect((await login('dana', 'wrong-password-1')).status).toBe(401);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).failedLoginCount).toBe(1);
    // A successful login clears the count.
    expect((await login('dana')).status).toBe(200);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).failedLoginCount).toBe(0);
  });

  it('per address only WRONG attempts count, and only against flooding', async () => {
    const limited = await createTestApp({ LOGIN_RATE_LIMIT: '3' });
    try {
      await createTestUser(prisma, { name: 'dana' });
      const server = limited.getHttpServer();
      const attempt = (fullName: string, password: string) => request(server).post('/api/v1/auth/login').set(web).send({ fullName, password });
      // Successful logins never count.
      for (let i = 0; i < 5; i++) expect((await attempt('dana', TEST_PASSWORD)).status).toBe(200);
      for (let i = 0; i < 3; i++) expect((await attempt('x', 'wrong-password-1')).status).toBe(401);
      const blocked = await attempt('x', 'wrong-password-1');
      expect(blocked.status).toBe(429);
      expect(blocked.body.message).toContain('מהרשת הזו');
    } finally {
      await limited.close();
    }
  });

  it('a shift starts (user request 2026-12-14): 60 people of one address log in within a minute – nobody is blocked; 6 wrong passwords block only that person', async () => {
    // The real defaults (not the raised test values).
    const shift = await createTestApp({ LOGIN_RATE_LIMIT: '300', API_RATE_LIMIT: '600' });
    try {
      const server = shift.getHttpServer();
      for (let i = 0; i < 61; i++) await createTestUser(prisma, { name: `עובד/ת משמרת ${i + 1}` });
      const attempt = (fullName: string, password = TEST_PASSWORD) => request(server).post('/api/v1/auth/login').set(web).send({ fullName, password });
      // A few typing mistakes on the way, like a real morning.
      for (let i = 0; i < 10; i++) expect((await attempt(`עובד/ת משמרת ${i + 1}`, 'typo-password-1')).status).toBe(401);
      const statuses = [];
      for (let i = 0; i < 60; i++) statuses.push((await attempt(`עובד/ת משמרת ${i + 1}`)).status);
      expect(statuses.filter((s) => s !== 200)).toEqual([]);

      const wrong = [];
      for (let i = 0; i < 6; i++) wrong.push((await attempt('עובד/ת משמרת 61', 'wrong-password-1')).status);
      expect(wrong).toEqual([401, 401, 401, 401, 429, 429]);
      expect((await attempt('עובד/ת משמרת 61')).status).toBe(429);
      // Everybody else from the same address still logs in.
      expect((await attempt('עובד/ת משמרת 1')).status).toBe(200);
    } finally {
      await shift.close();
    }
  }, 120_000);
});

describe('protected endpoints and sessions', () => {
  it('rejects requests without a valid token', async () => {
    expect((await api().get('/api/v1/auth/me')).status).toBe(401);
    expect((await api().get('/api/v1/auth/me').set('Authorization', 'Bearer forged.token.value')).status).toBe(401);
    expect((await api().get('/api/v1/health')).status).toBe(200);
  });

  it('returns the current user for a valid token', async () => {
    await createTestUser(prisma, { name: 'dana', role: 'physio_manager' });
    const { body } = await login('dana');
    const me = await api().get('/api/v1/auth/me').set('Authorization', `Bearer ${body.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ fullName: 'dana', role: 'physio_manager' });
    expect(me.body.passwordHash).toBeUndefined();
  });

  it('stops accepting the access token right after logout or deactivation', async () => {
    const user = await createTestUser(prisma, { name: 'dana' });
    const first = await login('dana');
    const token = first.body.accessToken;
    await api().post('/api/v1/auth/logout').set(web).set('Cookie', `${REFRESH_COOKIE}=${refreshCookie(first)}`).expect(204);
    expect((await api().get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).status).toBe(401);

    const second = await login('dana');
    await prisma.user.update({ where: { id: user.id }, data: { active: false } });
    expect((await api().get('/api/v1/auth/me').set('Authorization', `Bearer ${second.body.accessToken}`)).status).toBe(401);
  });
});

describe('refresh tokens', () => {
  it('rotates the refresh cookie on every refresh', async () => {
    await createTestUser(prisma, { name: 'dana' });
    const first = refreshCookie(await login('dana'))!;
    const res = await api().post('/api/v1/auth/refresh').set(web).set('Cookie', `${REFRESH_COOKIE}=${first}`);
    expect(res.status).toBe(200);
    const second = refreshCookie(res)!;
    expect(second).toBeDefined();
    expect(second).not.toBe(first);
    expect(res.body.user.fullName).toBe('dana');
  });

  const refreshWith = (token: string) => api().post('/api/v1/auth/refresh').set(web).set('Cookie', `${REFRESH_COOKIE}=${token}`);
  const backdateUsed = () => prisma.refreshToken.updateMany({ where: { usedAt: { not: null } }, data: { usedAt: new Date(Date.now() - 60_000) } });

  it('tolerates a parallel reuse within the grace period, but revokes the session on later reuse once the next token was used', async () => {
    await createTestUser(prisma, { name: 'dana' });
    const first = refreshCookie(await login('dana'))!;
    expect((await refreshWith(first)).status).toBe(200);
    // Same token again immediately (e.g. two tabs): still fine.
    const parallel = await refreshWith(first);
    expect(parallel.status).toBe(200);
    // The browser goes on with the token it got.
    const later = await refreshWith(refreshCookie(parallel)!);
    expect(later.status).toBe(200);

    // Pretend the first use was a minute ago: reuse now – after a newer token was used – means a copy.
    await backdateUsed();
    expect((await refreshWith(first)).status).toBe(401);
    // The whole session is gone, including the newest token.
    expect((await refreshWith(refreshCookie(later)!)).status).toBe(401);
    expect(await prisma.auditLog.count({ where: { action: 'auth.refresh_token_reuse' } })).toBe(1);
  });

  it('a refresh answer that never arrived: the old token works again later; the lost token is a copy (2026-12-20)', async () => {
    await createTestUser(prisma, { name: 'dana' });
    const first = refreshCookie(await login('dana'))!;
    // The server exchanges the token, the answer is lost on the way (network gone, app closed, computer asleep).
    const lost = refreshCookie(await refreshWith(first))!;

    // A minute later the browser still holds the old token: the session goes on.
    await backdateUsed();
    const again = await refreshWith(first);
    expect(again.status).toBe(200);
    expect(again.body.user.fullName).toBe('dana');
    const current = refreshCookie(again)!;
    expect(current).not.toBe(lost);
    expect(await prisma.auditLog.count({ where: { action: 'auth.refresh_answer_lost' } })).toBe(1);
    expect(await prisma.session.count({ where: { revokedAt: null } })).toBe(1);
    // The lost token is marked; the browser goes on with the new one.
    expect(await prisma.refreshToken.count({ where: { supersededAt: { not: null } } })).toBe(1);
    const next = await refreshWith(current);
    expect(next.status).toBe(200);

    // Someone presenting the lost token later had a copy: the whole session ends.
    expect((await refreshWith(lost)).status).toBe(401);
    expect((await refreshWith(refreshCookie(next)!)).status).toBe(401);
    expect(await prisma.auditLog.count({ where: { action: 'auth.refresh_token_reuse' } })).toBe(1);
  });

  it('a copy used after the owner went on: the session ends at once (2026-12-20)', async () => {
    await createTestUser(prisma, { name: 'dana' });
    const first = refreshCookie(await login('dana'))!;
    const second = refreshCookie(await refreshWith(first))!;
    const third = refreshCookie(await refreshWith(second))!;
    await backdateUsed();
    // The first token again: a newer one was already used → a copy.
    expect((await refreshWith(first)).status).toBe(401);
    expect((await refreshWith(third)).status).toBe(401);
    expect(await prisma.auditLog.count({ where: { action: 'auth.refresh_answer_lost' } })).toBe(0);
  });

  it('SQL: a token is superseded only while unused', async () => {
    await createTestUser(prisma, { name: 'dana' });
    await refreshWith(refreshCookie(await login('dana'))!);
    const used = await prisma.refreshToken.findFirstOrThrow({ where: { usedAt: { not: null } } });
    await expect(prisma.refreshToken.update({ where: { id: used.id }, data: { supersededAt: new Date() } })).rejects.toThrow();
  });

  it('ends a session after 12 hours', async () => {
    await createTestUser(prisma, { name: 'dana' });
    const cookie = `${REFRESH_COOKIE}=${refreshCookie(await login('dana'))}`;
    await prisma.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    const res = await api().post('/api/v1/auth/refresh').set(web).set('Cookie', cookie);
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('החיבור הסתיים. יש להתחבר מחדש.');
  });

  it('native apps receive and send the refresh token in the body instead of a cookie', async () => {
    await createTestUser(prisma, { name: 'dana' });
    const res = await login('dana', TEST_PASSWORD, native);
    expect(res.body.refreshToken).toEqual(expect.any(String));
    expect(refreshCookie(res)).toBeUndefined();
    const refreshed = await api().post('/api/v1/auth/refresh').set(native).send({ refreshToken: res.body.refreshToken });
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.refreshToken).not.toBe(res.body.refreshToken);
  });
});

describe('"זכור אותי" (remember me)', () => {
  const DAY = 86_400_000;
  const cookieExpiry = (res: request.Response) => {
    const line = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith(`${REFRESH_COOKIE}=`))!;
    return new Date(/Expires=([^;]+)/i.exec(line)![1]!).getTime();
  };

  it('without it, the session ends 12 hours after login and is not extended', async () => {
    await createTestUser(prisma, { name: 'dana' });
    const res = await login('dana');
    expect(cookieExpiry(res) - Date.now()).toBeGreaterThan(11.9 * 3600_000);
    expect(cookieExpiry(res) - Date.now()).toBeLessThan(12.1 * 3600_000);
    const before = await prisma.session.findFirstOrThrow();
    expect(before.remember).toBe(false);
    await api().post('/api/v1/auth/refresh').set(web).set('Cookie', `${REFRESH_COOKIE}=${refreshCookie(res)}`).expect(200);
    expect((await prisma.session.findFirstOrThrow()).expiresAt).toEqual(before.expiresAt);
  });

  it('with it, the session lasts 14 days and moves forward on every use', async () => {
    await createTestUser(prisma, { name: 'dana' });
    const res = await api().post('/api/v1/auth/login').set(web).send({ fullName: 'dana', password: TEST_PASSWORD, rememberMe: true });
    expect(res.status).toBe(200);
    expect(cookieExpiry(res) - Date.now()).toBeGreaterThan(13.9 * DAY);
    const session = await prisma.session.findFirstOrThrow();
    expect(session.remember).toBe(true);

    // Pretend it was last used 10 days ago: using it now extends it to 14 days from now.
    await prisma.session.update({ where: { id: session.id }, data: { expiresAt: new Date(Date.now() + 4 * DAY) } });
    const refreshed = await api().post('/api/v1/auth/refresh').set(web).set('Cookie', `${REFRESH_COOKIE}=${refreshCookie(res)}`);
    expect(refreshed.status).toBe(200);
    expect(cookieExpiry(refreshed) - Date.now()).toBeGreaterThan(13.9 * DAY);
    expect((await prisma.session.findFirstOrThrow()).expiresAt.getTime() - Date.now()).toBeGreaterThan(13.9 * DAY);
  });

  it('the lengths come from the settings and are shown to the login page', async () => {
    const custom = await createTestApp({ SESSION_HOURS: '8', REMEMBER_ME_DAYS: '30' });
    try {
      const res = await request(custom.getHttpServer()).get('/api/v1/auth/settings');
      expect(res.body).toEqual({ sessionHours: 8, rememberMeDays: 30, demoMode: true, publicAppUrl: null, receiptReading: false });
      await createTestUser(prisma, { name: 'dana' });
      const short = await request(custom.getHttpServer()).post('/api/v1/auth/login').set(web).send({ fullName: 'dana', password: TEST_PASSWORD });
      expect(cookieExpiry(short) - Date.now()).toBeLessThan(8.1 * 3600_000);
    } finally {
      await custom.close();
    }
  });
});

describe('change password', () => {
  it('with a temporary password, only "me" and "change password" are allowed until it is changed', async () => {
    await createTestUser(prisma, { name: 'dana', mustChangePassword: true });
    const { body } = await login('dana');
    const bearer = { Authorization: `Bearer ${body.accessToken}` };
    expect(body.user.mustChangePassword).toBe(true);
    expect((await api().get('/api/v1/auth/me').set(bearer)).status).toBe(200);

    const wrong = await api()
      .post('/api/v1/auth/change-password')
      .set(bearer)
      .send({ currentPassword: 'nope-nope-nope', newPassword: 'brand-new-pass-1', confirmPassword: 'brand-new-pass-1' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.message).toBe('הסיסמה הנוכחית שגויה');

    const ok = await api()
      .post('/api/v1/auth/change-password')
      .set(bearer)
      .send({ currentPassword: TEST_PASSWORD, newPassword: 'brand-new-pass-1', confirmPassword: 'brand-new-pass-1' });
    expect(ok.status).toBe(200);
    expect(ok.body.mustChangePassword).toBe(false);
    expect((await login('dana', 'brand-new-pass-1')).status).toBe(200);
    expect((await login('dana', TEST_PASSWORD)).status).toBe(401);
  });

  it('ends the other sessions of the user but keeps the current one', async () => {
    await createTestUser(prisma, { name: 'dana' });
    const phone = await login('dana');
    const desktop = await login('dana');
    await api()
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${desktop.body.accessToken}`)
      .send({ currentPassword: TEST_PASSWORD, newPassword: 'brand-new-pass-1', confirmPassword: 'brand-new-pass-1' })
      .expect(200);
    expect((await api().get('/api/v1/auth/me').set('Authorization', `Bearer ${desktop.body.accessToken}`)).status).toBe(200);
    expect((await api().get('/api/v1/auth/me').set('Authorization', `Bearer ${phone.body.accessToken}`)).status).toBe(401);
  });

  it('accepts passwords with Hebrew, English, digits and symbols', async () => {
    await createTestUser(prisma, { name: 'dana' });
    const { body } = await login('dana');
    const mixed = 'סיסמה-Secret 123!@#';
    await api()
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${body.accessToken}`)
      .send({ currentPassword: TEST_PASSWORD, newPassword: mixed, confirmPassword: mixed })
      .expect(200);
    expect((await login('dana', mixed)).status).toBe(200);
  });

  it('rejects a short new password with the Hebrew message', async () => {
    await createTestUser(prisma, { name: 'dana' });
    const { body } = await login('dana');
    const res = await api()
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${body.accessToken}`)
      .send({ currentPassword: TEST_PASSWORD, newPassword: 'short', confirmPassword: 'short' });
    expect(res.status).toBe(400);
    expect(res.body.errors).toContainEqual({ path: 'newPassword', message: 'הסיסמה צריכה להכיל לפחות 10 תווים' });
  });
});
