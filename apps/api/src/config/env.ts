import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const booleanFlag = z
  .enum(['true', 'false', '1', '0'])
  .optional()
  .transform((v) => v === 'true' || v === '1');

const envSchema = z
  .object({
    NODE_ENV: z.string().optional(),
    DATABASE_URL: z.string().startsWith('postgresql://', 'must be a postgresql:// connection string'),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    /**
     * Network interface to listen on. Default 127.0.0.1: only this computer can
     * reach the API directly; browsers and phones go through the web dev server.
     */
    API_HOST: z.string().min(1).default('127.0.0.1'),
    /** Secret for signing access tokens (random, created by npm run setup:env). */
    JWT_ACCESS_SECRET: z.string().min(32, 'must be at least 32 characters (run npm run setup:env)'),
    /** Send the refresh cookie only over HTTPS. Required in production. */
    COOKIE_SECURE: booleanFlag,
    /**
     * Which proxies in front of the API are trusted to tell the client's real address (X-Forwarded-For) –
     * Express "trust proxy" (6e). Default: only this computer. In the production Docker setup the web
     * server (Caddy) is on the private Docker network: "loopback, uniquelocal".
     */
    TRUST_PROXY: z.string().trim().min(1).default('loopback'),
    /** Requests per user (after login) or per IP address (before it) per minute (6d) – far above a day of work; stops a runaway script. */
    API_RATE_LIMIT: z.coerce.number().int().min(1).default(600),
    /** PDF / Excel files and document reading per IP address per minute (6d). */
    API_HEAVY_RATE_LIMIT: z.coerce.number().int().min(1).default(20),
    /** WRONG login attempts allowed per IP address per 5 minutes – only against flooding (2026-12-14). */
    LOGIN_RATE_LIMIT: z.coerce.number().int().min(1).default(300),
    /** A normal login ends this many hours after it started (one shift). */
    SESSION_HOURS: z.coerce.number().int().min(1).max(24 * 7).default(12),
    /** "זכור אותי": the session lasts this many days and is extended on every use. */
    REMEMBER_ME_DAYS: z.coerce.number().int().min(1).max(90).default(14),
    /** The data is fictional: screens show the "נתוני הדגמה" badge. Default: on, except in production. */
    DEMO_MODE: z.enum(['true', 'false', '1', '0']).optional(),
    /** Fixed site address for QR labels, e.g. https://galgalook.example.org (default: the address the site is opened on). */
    PUBLIC_APP_URL: z
      .url({ protocol: /^https?$/, error: 'must be an http(s):// address, e.g. https://galgalook.example.org' })
      .optional()
      .or(z.literal('')),
    /**
     * Reading receipt photos (Phase 5c, "צילום קבלה"): an Anthropic API key turns it on (Claude).
     * Empty / missing = off – the button is not shown and orders are filled by hand.
     */
    ANTHROPIC_API_KEY: z.string().trim().optional(),
    /** Tests only: "fake" answers every receipt with a fixed reading (never sends anything anywhere). */
    RECEIPT_READER: z.enum(['claude', 'fake']).optional(),
  })
  .refine((env) => env.NODE_ENV !== 'production' || env.RECEIPT_READER !== 'fake', {
    path: ['RECEIPT_READER'],
    message: 'the fake receipt reader is for tests only',
  })
  .refine((env) => env.NODE_ENV !== 'production' || env.COOKIE_SECURE, {
    path: ['COOKIE_SECURE'],
    message: 'must be true in production (HTTPS only)',
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'production') return;
    for (const problem of productionProblems(env)) ctx.addIssue({ code: 'custom', path: [problem.path], message: problem.message });
  });

/** Passwords / secrets that are never acceptable in production (placeholders and well-known words). */
const WEAK_SECRETS = new Set(['', '__random__', 'password', 'postgres', 'galgalook', 'changeme', 'change-me', 'secret', 'admin', '123456']);

/**
 * Values once written in this repository's tests – the repository is public, so they are known to anyone
 * (found by the release check, 2026-12-20). A server must never run with them.
 */
const PUBLISHED_SECRETS = new Set(['f3K9pQ2mZ7xL0vT8wR5nY1cB6hJ4dG2sA9eU7iO3', 'Vq7mZ2pLx9RtK4wN8sYc', 'e2e-password-123']);

/**
 * Phase 6d – production refuses to start with unsafe settings: demo mode on, a placeholder or
 * weak token secret, a weak database password, or a QR-label address that is not https.
 */
export function productionProblems(env: {
  DATABASE_URL: string;
  JWT_ACCESS_SECRET: string;
  DEMO_MODE?: string;
  PUBLIC_APP_URL?: string;
}): Array<{ path: string; message: string }> {
  const problems: Array<{ path: string; message: string }> = [];
  if (env.DEMO_MODE === 'true' || env.DEMO_MODE === '1') problems.push({ path: 'DEMO_MODE', message: 'demo mode is not allowed in production' });
  const secret = env.JWT_ACCESS_SECRET;
  if (/__random__|change|example|test-secret/i.test(secret) || new Set(secret).size < 12 || PUBLISHED_SECRETS.has(secret)) {
    problems.push({ path: 'JWT_ACCESS_SECRET', message: 'looks like a placeholder – create a random secret (npm run setup:env)' });
  }
  let dbPassword = '';
  try {
    dbPassword = decodeURIComponent(new URL(env.DATABASE_URL).password);
  } catch {
    problems.push({ path: 'DATABASE_URL', message: 'is not a valid connection string' });
  }
  if (WEAK_SECRETS.has(dbPassword.toLowerCase()) || dbPassword.length < 16 || PUBLISHED_SECRETS.has(dbPassword)) {
    problems.push({ path: 'DATABASE_URL', message: 'the database password must be random and at least 16 characters' });
  }
  if (!env.PUBLIC_APP_URL || !env.PUBLIC_APP_URL.startsWith('https://')) {
    problems.push({ path: 'PUBLIC_APP_URL', message: 'must be set to the https:// address of the site (printed in the QR labels)' });
  }
  return problems;
}

export type AppConfig = {
  databaseUrl: string;
  port: number;
  host: string;
  jwtAccessSecret: string;
  cookieSecure: boolean;
  loginRateLimit: number;
  apiRateLimit: number;
  trustProxy: string;
  apiHeavyRateLimit: number;
  sessionHours: number;
  rememberMeDays: number;
  demoMode: boolean;
  /** Without a trailing slash; null = not set. */
  publicAppUrl: string | null;
  /** "צילום קבלה" (5c): Claude with this key, the test-only fake, or null = off. */
  receiptReader: { kind: 'claude'; apiKey: string } | { kind: 'fake' } | null;
};

/** DI token for the validated configuration. */
export const APP_CONFIG = Symbol('APP_CONFIG');

/** Validates environment variables; throws a readable error listing what is wrong. */
export function parseConfig(env: Record<string, string | undefined>): AppConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(
      `Invalid API configuration:\n${problems}\nCreate or complete the root .env file with: npm run setup:env`,
    );
  }
  const e = result.data;
  return {
    databaseUrl: e.DATABASE_URL,
    port: e.API_PORT,
    host: e.API_HOST,
    jwtAccessSecret: e.JWT_ACCESS_SECRET,
    cookieSecure: e.COOKIE_SECURE,
    loginRateLimit: e.LOGIN_RATE_LIMIT,
    apiRateLimit: e.API_RATE_LIMIT,
    trustProxy: e.TRUST_PROXY,
    apiHeavyRateLimit: e.API_HEAVY_RATE_LIMIT,
    sessionHours: e.SESSION_HOURS,
    rememberMeDays: e.REMEMBER_ME_DAYS,
    publicAppUrl: e.PUBLIC_APP_URL ? e.PUBLIC_APP_URL.replace(/\/+$/, '') : null,
    // The fake reader wins (tests), so a real key in the developer's .env is never used by a test run.
    receiptReader:
      e.RECEIPT_READER === 'fake' ? { kind: 'fake' } : e.ANTHROPIC_API_KEY ? { kind: 'claude', apiKey: e.ANTHROPIC_API_KEY } : null,
    demoMode: e.DEMO_MODE === undefined ? e.NODE_ENV !== 'production' : e.DEMO_MODE === 'true' || e.DEMO_MODE === '1',
  };
}

/** Loads the repo-root .env (if present) into process.env, then validates it. */
export function loadConfig(): AppConfig {
  const rootEnv = fileURLToPath(new URL('../../../../.env', import.meta.url));
  if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);
  return parseConfig(process.env);
}
