import { defineConfig, devices } from '@playwright/test';
import { E2E_API_PORT, FAKE_CAMERA_FILE, ROOT_DIR, testDatabaseUrl, WEB_PORT } from './e2e/env.ts';

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: true,
  // Keep the load modest so tests are stable on ordinary office PCs.
  workers: 2,
  timeout: 60_000,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    locale: 'he-IL',
    trace: 'retain-on-failure',
    // A fake camera that shows a QR label (see e2e/fakeCamera.ts); camera access allowed.
    permissions: ['camera'],
    launchOptions: {
      args: [
        '--use-fake-device-for-media-stream',
        '--use-fake-ui-for-media-stream',
        `--use-file-for-fake-video-capture=${FAKE_CAMERA_FILE}`,
      ],
    },
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
    // WebKit (the engine of Safari) as an iPhone (2026-12-08): the print layout, the phone forms and the patient-card swipe
    // (2026-12-22) and the department page / patient window (2026-12-22) only – the other specs use
    // Chrome-only tools (fake camera, print checks). Needs `npx playwright install webkit` once.
    // No camera here: WebKit does not know Chrome's fake-camera flags or the "camera" permission.
    { name: 'iphone', use: { ...devices['iPhone 13'], permissions: [], launchOptions: { args: [] } }, testMatch: /(print-pages|iphone-forms|swipe|department-window|chairs-screens|group5-screens|group6-screens|group7-screens|group8-screens)\.spec\.ts/ },
  ],
  webServer: [
    {
      // The API on the TEST database (never the development data).
      command: 'npm run build:api && node apps/api/dist/main.js',
      cwd: ROOT_DIR,
      url: `http://127.0.0.1:${E2E_API_PORT}/api/v1/health`,
      // RECEIPT_READER=fake: "צילום קבלה" answers with a fixed reading and never sends anything (also when
      // the developer's .env has a real ANTHROPIC_API_KEY – the fake wins).
      env: { DATABASE_URL: testDatabaseUrl(), API_PORT: String(E2E_API_PORT), LOGIN_RATE_LIMIT: '1000', API_RATE_LIMIT: '100000', API_HEAVY_RATE_LIMIT: '100000', RECEIPT_READER: 'fake' },
      reuseExistingServer: false,
      timeout: 300_000,
    },
    {
      // The production build of the web app; /api is forwarded to the test API.
      command: `npm run build && npm run preview -- --port ${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}`,
      env: { API_PORT: String(E2E_API_PORT) },
      reuseExistingServer: false,
      // The production build can take a few minutes on Windows.
      timeout: 600_000,
    },
  ],
});
