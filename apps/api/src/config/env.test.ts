import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { parseConfig, productionProblems } from './env.ts';

/** Random on every run: a value written here would be public (the repository is public) – 2026-12-20. */
const randomSecret = (bytes: number) => randomBytes(bytes).toString('base64url');

const valid = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  JWT_ACCESS_SECRET: 'x'.repeat(48),
};

/** A production configuration that passes every check (6d). */
const production = {
  NODE_ENV: 'production',
  COOKIE_SECURE: 'true',
  DATABASE_URL: `postgresql://galgalook:${randomSecret(18)}@db:5432/galgalook`,
  JWT_ACCESS_SECRET: randomSecret(32),
  PUBLIC_APP_URL: 'https://galgalook.example.org',
};

describe('parseConfig', () => {
  it('accepts a valid configuration and applies safe defaults', () => {
    expect(parseConfig(valid)).toEqual({
      databaseUrl: 'postgresql://u:p@localhost:5432/db',
      port: 3000,
      host: '127.0.0.1',
      jwtAccessSecret: 'x'.repeat(48),
      cookieSecure: false,
      loginRateLimit: 300,
      apiRateLimit: 600,
      trustProxy: 'loopback',
      apiHeavyRateLimit: 20,
      sessionHours: 12,
      rememberMeDays: 14,
      demoMode: true,
      publicAppUrl: null,
      receiptReader: null,
    });
  });

  it('receipt reading (5c): off without a key, Claude with one, the fake only outside production', () => {
    expect(parseConfig({ ...valid, ANTHROPIC_API_KEY: '' }).receiptReader).toBeNull();
    expect(parseConfig({ ...valid, ANTHROPIC_API_KEY: ' sk-test ' }).receiptReader).toEqual({ kind: 'claude', apiKey: 'sk-test' });
    // The fake wins over a real key (a test run never sends anything).
    expect(parseConfig({ ...valid, ANTHROPIC_API_KEY: 'sk-test', RECEIPT_READER: 'fake' }).receiptReader).toEqual({ kind: 'fake' });
    expect(() => parseConfig({ ...production, RECEIPT_READER: 'fake' })).toThrow(/RECEIPT_READER/);
  });

  it('reads the fixed site address for QR labels without a trailing slash', () => {
    expect(parseConfig({ ...valid, PUBLIC_APP_URL: 'https://galgalook.example.org/' }).publicAppUrl).toBe('https://galgalook.example.org');
    expect(parseConfig({ ...valid, PUBLIC_APP_URL: '' }).publicAppUrl).toBeNull();
    expect(() => parseConfig({ ...valid, PUBLIC_APP_URL: 'galgalook.example.org' })).toThrow(/PUBLIC_APP_URL/);
  });

  it('explains how to fix a missing database URL or secret', () => {
    expect(() => parseConfig({})).toThrow(/DATABASE_URL[\s\S]*JWT_ACCESS_SECRET[\s\S]*npm run setup:env/);
  });

  it('rejects a short secret and an invalid port', () => {
    expect(() => parseConfig({ ...valid, JWT_ACCESS_SECRET: 'short' })).toThrow(/JWT_ACCESS_SECRET/);
    expect(() => parseConfig({ ...valid, API_PORT: 'abc' })).toThrow(/API_PORT/);
  });

  it('requires secure cookies in production', () => {
    expect(() => parseConfig({ ...valid, NODE_ENV: 'production' })).toThrow(/COOKIE_SECURE/);
    expect(parseConfig({ ...production }).cookieSecure).toBe(true);
  });

  it('6d: production refuses unsafe settings', () => {
    expect(parseConfig(production).demoMode).toBe(false);
    expect(productionProblems(production)).toEqual([]);
    expect(() => parseConfig({ ...production, DEMO_MODE: 'true' })).toThrow(/DEMO_MODE/);
    expect(() => parseConfig({ ...production, JWT_ACCESS_SECRET: 'x'.repeat(48) })).toThrow(/JWT_ACCESS_SECRET/);
    expect(() => parseConfig({ ...production, JWT_ACCESS_SECRET: '__RANDOM____RANDOM____RANDOM____RANDOM__' })).toThrow(/JWT_ACCESS_SECRET/);
    expect(() => parseConfig({ ...production, DATABASE_URL: 'postgresql://galgalook:postgres@db:5432/galgalook' })).toThrow(/DATABASE_URL/);
    expect(() => parseConfig({ ...production, DATABASE_URL: 'postgresql://galgalook:short1@db:5432/galgalook' })).toThrow(/DATABASE_URL/);
    expect(() => parseConfig({ ...production, PUBLIC_APP_URL: '' })).toThrow(/PUBLIC_APP_URL/);
    expect(() => parseConfig({ ...production, PUBLIC_APP_URL: 'http://galgalook.example.org' })).toThrow(/PUBLIC_APP_URL/);
    // Outside production the same weak values are fine (local development, tests).
    expect(() => parseConfig({ ...valid, DEMO_MODE: 'true' })).not.toThrow();
  });

  it('release check (2026-12-20): values once published in this public repository are refused in production', () => {
    const published = ['f3K9', 'pQ2mZ7xL0vT8wR5nY1cB6hJ4dG2sA9eU7iO3'].join('');
    expect(() => parseConfig({ ...production, JWT_ACCESS_SECRET: published })).toThrow(/JWT_ACCESS_SECRET/);
    expect(() => parseConfig({ ...production, DATABASE_URL: `postgresql://galgalook:${['Vq7mZ2pLx9', 'RtK4wN8sYc'].join('')}@db:5432/galgalook` })).toThrow(/DATABASE_URL/);
    expect(() => parseConfig({ ...production, DATABASE_URL: 'postgresql://galgalook:e2e-password-123@db:5432/galgalook' })).toThrow(/DATABASE_URL/);
  });
});
