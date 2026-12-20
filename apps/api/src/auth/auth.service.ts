import { HttpException, HttpStatus, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { AUTH_RULES, normalizeLoginName, type AuthUser, type ClientKind, type UserRole } from '@galgalook/shared';
import { writeAudit } from '../audit/write-audit.ts';
import { APP_CONFIG, type AppConfig } from '../config/env.ts';
import type { User } from '../generated/prisma/client.ts';
import { PrismaService } from '../prisma/prisma.service.ts';
import { replaceUserDepartments } from '../users/user-departments.ts';
import { toAuthUser } from './auth-user.ts';
import { LoginRateLimiter } from './login-rate-limiter.ts';
import { hashPassword, verifyPassword } from './password.ts';
import { ACCESS_TOKEN_SECONDS, hashRefreshToken, newRefreshToken, signAccessToken } from './tokens.ts';

/** A refresh token used again within this time (e.g. two tabs refreshing at once) is not treated as theft. */
export const REFRESH_REUSE_GRACE_MS = 30_000;

export const AUTH_MESSAGES = {
  wrongCredentials: 'השם המלא או הסיסמה שגויים',
  locked: (minutes: number) =>
    `בוצעו יותר מדי ניסיונות כניסה שגויים לשם הזה. אפשר לנסות שוב בעוד ${minutes === 1 ? 'דקה' : `${minutes} דקות`}, או לבחור "שכחתי סיסמה".`,
  tooManyFromHere: (minutes: number) =>
    `יותר מדי ניסיונות כניסה שגויים מהרשת הזו. אפשר לנסות שוב בעוד ${minutes === 1 ? 'דקה' : `${minutes} דקות`}.`,
  inactive: 'המשתמש הושבת. לחידוש הגישה פנו למנהל/ת הפיזיותרפיה.',
  sessionEnded: 'החיבור הסתיים. יש להתחבר מחדש.',
  wrongCurrentPassword: 'הסיסמה הנוכחית שגויה',
} as const;

export interface IssuedTokens {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  /** When the session (and the refresh cookie) ends. */
  sessionExpiresAt: Date;
  user: AuthUser;
}

export interface RequestContext {
  ip: string;
  client: ClientKind;
}

const minutesUntil = (date: Date, now: Date) => Math.max(1, Math.ceil((date.getTime() - now.getTime()) / 60_000));

@Injectable()
export class AuthService {
  private readonly rateLimiter: LoginRateLimiter;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {
    this.rateLimiter = new LoginRateLimiter(config.loginRateLimit);
  }

  /** When a session that starts (or is used) now should end. */
  private sessionEnd(remember: boolean, from: Date): Date {
    const ms = remember ? this.config.rememberMeDays * 86_400_000 : this.config.sessionHours * 3_600_000;
    return new Date(from.getTime() + ms);
  }

  /** Login with the full name (spaces and English case do not matter). */
  async login(fullName: string, password: string, ctx: RequestContext, rememberMe = false): Promise<IssuedTokens> {
    // Per address: only wrong attempts count (a whole institution may share one address – 2026-12-14).
    const waitSeconds = this.rateLimiter.waiting(ctx.ip);
    if (waitSeconds > 0) {
      throw new HttpException(AUTH_MESSAGES.tooManyFromHere(Math.ceil(waitSeconds / 60)), HttpStatus.TOO_MANY_REQUESTS);
    }

    const now = new Date();
    const user = await this.prisma.user.findUnique({ where: { loginName: normalizeLoginName(fullName) } });

    if (user?.lockedUntil && user.lockedUntil > now) {
      throw new HttpException(AUTH_MESSAGES.locked(minutesUntil(user.lockedUntil, now)), HttpStatus.TOO_MANY_REQUESTS);
    }

    const passwordOk = await verifyPassword(user?.passwordHash ?? null, password);
    if (!user || !passwordOk) {
      this.rateLimiter.hit(ctx.ip);
      if (user) await this.recordFailedLogin(user, now);
      throw new UnauthorizedException(AUTH_MESSAGES.wrongCredentials);
    }
    if (!user.active) throw new HttpException(AUTH_MESSAGES.inactive, HttpStatus.FORBIDDEN);

    const sessionExpiresAt = this.sessionEnd(rememberMe, now);
    const refresh = newRefreshToken();
    const session = await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { failedLoginCount: 0, failedLoginSince: null, lockedUntil: null, lastLoginAt: now },
      });
      const created = await tx.session.create({
        data: {
          userId: user.id,
          expiresAt: sessionExpiresAt,
          remember: rememberMe,
          client: ctx.client,
          refreshTokens: { create: { tokenHash: refresh.hash } },
        },
      });
      await writeAudit(tx, {
        actorId: user.id,
        action: 'auth.login',
        entityType: 'session',
        entityId: created.id,
        targetUserId: user.id,
        after: { client: ctx.client, remember: rememberMe },
      });
      return created;
    });

    return this.issue(user, session.id, refresh.token, session.expiresAt);
  }

  /** Counts a wrong password; the 5th within 15 minutes locks this user (only) for 15 minutes. */
  private async recordFailedLogin(user: User, now: Date) {
    const windowMs = AUTH_RULES.failedLoginWindowMinutes * 60_000;
    const inWindow = user.failedLoginSince !== null && now.getTime() - user.failedLoginSince.getTime() < windowMs;
    const failed = inWindow ? user.failedLoginCount + 1 : 1;
    const since = inWindow ? user.failedLoginSince! : now;
    const lock = failed >= AUTH_RULES.maxFailedLogins;
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: lock
          ? { failedLoginCount: 0, failedLoginSince: null, lockedUntil: new Date(now.getTime() + AUTH_RULES.lockoutMinutes * 60_000) }
          : { failedLoginCount: failed, failedLoginSince: since },
      });
      await writeAudit(tx, {
        actorId: null,
        action: lock ? 'auth.locked' : 'auth.login_failed',
        entityType: 'user',
        entityId: user.id,
        targetUserId: user.id,
        after: { failedAttempts: failed },
      });
    });
    if (lock) {
      throw new HttpException(AUTH_MESSAGES.locked(AUTH_RULES.lockoutMinutes), HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  /**
   * Exchanges a refresh token for a new pair (rotation). Using an already exchanged token after the grace
   * period means it was copied – the whole session is revoked – UNLESS no token made from it was ever used:
   * then the answer never reached the browser (network lost, app closed, computer asleep; 2026-12-20) and
   * the exchange is simply repeated. The tokens issued before are marked superseded, so presenting one of
   * them later (a copy that did get the answer) revokes the session too.
   */
  async refresh(token: string | undefined): Promise<IssuedTokens> {
    if (!token) throw new UnauthorizedException(AUTH_MESSAGES.sessionEnded);
    const now = new Date();
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashRefreshToken(token) },
      include: { session: { include: { user: true } } },
    });
    if (!stored) throw new UnauthorizedException(AUTH_MESSAGES.sessionEnded);
    const { session } = stored;
    const { user } = session;

    if (session.revokedAt || session.expiresAt <= now || !user.active) {
      throw new UnauthorizedException(AUTH_MESSAGES.sessionEnded);
    }

    const revokeForReuse = async () => {
      await this.prisma.$transaction(async (tx) => {
        await tx.session.update({ where: { id: session.id }, data: { revokedAt: now, revokeReason: 'refresh_token_reuse' } });
        await writeAudit(tx, {
          actorId: null,
          action: 'auth.refresh_token_reuse',
          entityType: 'session',
          entityId: session.id,
          targetUserId: user.id,
        });
      });
      throw new UnauthorizedException(AUTH_MESSAGES.sessionEnded);
    };

    // A token that never reached its owner (its parent was exchanged again) is a copy.
    if (stored.supersededAt) return revokeForReuse();

    let lostAnswer = false;
    if (stored.usedAt && now.getTime() - stored.usedAt.getTime() > REFRESH_REUSE_GRACE_MS) {
      const childUsed = await this.prisma.refreshToken.count({ where: { parentId: stored.id, usedAt: { not: null } } });
      if (childUsed > 0) return revokeForReuse();
      lostAnswer = true;
    }

    const next = newRefreshToken();
    // "זכור אותי" sessions stay alive while they are used; normal ones keep their end time.
    const expiresAt = session.remember ? this.sessionEnd(true, now) : session.expiresAt;
    await this.prisma.$transaction(async (tx) => {
      // Only the first use stamps used_at; a parallel request within the grace period gets its own new token.
      await tx.refreshToken.updateMany({ where: { id: stored.id, usedAt: null }, data: { usedAt: now } });
      if (lostAnswer) {
        await tx.refreshToken.updateMany({ where: { parentId: stored.id, usedAt: null, supersededAt: null }, data: { supersededAt: now } });
        await writeAudit(tx, {
          actorId: null,
          action: 'auth.refresh_answer_lost',
          entityType: 'session',
          entityId: session.id,
          targetUserId: user.id,
        });
      }
      await tx.refreshToken.create({ data: { sessionId: session.id, tokenHash: next.hash, parentId: stored.id } });
      await tx.session.update({ where: { id: session.id }, data: { lastUsedAt: now, expiresAt } });
    });

    return this.issue(user, session.id, next.token, expiresAt);
  }

  /** Ends the session of this refresh token. Unknown tokens are ignored (logout always "works"). */
  async logout(token: string | undefined): Promise<void> {
    if (!token) return;
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashRefreshToken(token) },
      include: { session: true },
    });
    if (!stored || stored.session.revokedAt) return;
    await this.prisma.$transaction(async (tx) => {
      await tx.session.update({ where: { id: stored.sessionId }, data: { revokedAt: new Date(), revokeReason: 'logout' } });
      await writeAudit(tx, {
        actorId: stored.session.userId,
        action: 'auth.logout',
        entityType: 'session',
        entityId: stored.sessionId,
        targetUserId: stored.session.userId,
      });
    });
  }

  /** "יציאה מכל המכשירים": ends every session of the user, including this one. */
  async logoutAll(userId: string): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date(), revokeReason: 'logout_all' },
      });
      await writeAudit(tx, {
        actorId: userId,
        action: 'auth.logout_all',
        entityType: 'user',
        entityId: userId,
        targetUserId: userId,
        after: { sessionsEnded: count },
      });
      return count;
    });
  }

  async me(userId: string): Promise<AuthUser> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    return toAuthUser(user, await this.departmentsOf(userId));
  }

  /**
   * Stars (2026-12-02): a user marks / unmarks their own departments ("המחלקות שלי").
   * A display preference, not a permission; recorded in the audit log like the
   * manager's change.
   */
  async setMyDepartments(userId: string, departmentIds: string[]): Promise<AuthUser> {
    await this.prisma.$transaction(async (tx) => {
      const changed = await replaceUserDepartments(tx, userId, departmentIds);
      if (changed) {
        await writeAudit(tx, {
          actorId: userId,
          action: 'user.updated',
          entityType: 'user',
          entityId: userId,
          targetUserId: userId,
          before: { departments: changed.before },
          after: { departments: changed.after },
        });
      }
    });
    return this.me(userId);
  }

  /** "המחלקות שלי" of the user (a list preference). */
  private async departmentsOf(userId: string): Promise<string[]> {
    const rows = await this.prisma.userDepartment.findMany({ where: { userId }, select: { departmentId: true } });
    return rows.map((r) => r.departmentId);
  }

  /**
   * Changes the user's own password. Other sessions of the user (other devices)
   * are ended; the current one stays logged in.
   */
  async changePassword(userId: string, sessionId: string, currentPassword: string, newPassword: string): Promise<AuthUser> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await verifyPassword(user.passwordHash, currentPassword))) {
      throw new HttpException(
        { statusCode: 400, message: AUTH_MESSAGES.wrongCurrentPassword, errors: [{ path: 'currentPassword', message: AUTH_MESSAGES.wrongCurrentPassword }] },
        HttpStatus.BAD_REQUEST,
      );
    }
    const passwordHash = await hashPassword(newPassword);
    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.user.update({
        where: { id: userId },
        data: { passwordHash, mustChangePassword: false, passwordChangedAt: now },
      });
      await tx.session.updateMany({
        where: { userId, revokedAt: null, id: { not: sessionId } },
        data: { revokedAt: now, revokeReason: 'password_changed' },
      });
      await writeAudit(tx, {
        actorId: userId,
        action: 'auth.password_changed',
        entityType: 'user',
        entityId: userId,
        targetUserId: userId,
        before: { mustChangePassword: user.mustChangePassword },
        after: { mustChangePassword: false },
      });
      return saved;
    });
    return toAuthUser(updated, await this.departmentsOf(userId));
  }

  private async issue(user: User, sessionId: string, refreshToken: string, sessionExpiresAt: Date): Promise<IssuedTokens> {
    const accessToken = await signAccessToken(
      { userId: user.id, sessionId, role: user.role as UserRole },
      this.config.jwtAccessSecret,
    );
    return { accessToken, expiresIn: ACCESS_TOKEN_SECONDS, refreshToken, sessionExpiresAt, user: toAuthUser(user, await this.departmentsOf(user.id)) };
  }
}
