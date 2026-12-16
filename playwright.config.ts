import { defineConfig, devices } from '@playwright/test';

process.env.PLAYWRIGHT_BROWSERS_PATH ||= '0';

import fs from 'fs';
import path from 'path';

/** Načte CRON_SECRET z .env.local (bez další závislosti); proměnná prostředí má přednost. */
function readCronSecret(): string | undefined {
  if (process.env.CRON_SECRET) return process.env.CRON_SECRET;
  try {
    const text = fs.readFileSync(path.resolve(__dirname, '.env.local'), 'utf8');
    const match = text.match(/^\s*CRON_SECRET\s*=\s*(.*)$/m);
    return match?.[1].trim().replace(/^(['"])(.*)\1$/, '$2') || undefined;
  } catch {
    return undefined;
  }
}

// CRON_SECRET z .env.local slouží jako hlavička `x-pupen-test-bypass`, aby testy z Claude Code
// neblokoval IP whitelist sandboxu (viz proxy.ts). Test 403 pošle `x-force-ip-check: 1`.
const TEST_BYPASS = readCronSecret();
const BASE_URL = 'http://127.0.0.1:3001';

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  testDir: './Ostatní/tests',
  outputDir: './Ostatní/test-results',
  timeout: 60_000,
  /* Run tests in files in parallel */
  fullyParallel: true,
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  // Testy běží proti živému serveru na :3001; ojedinělé přerušení spojení (ECONNRESET, E-009) se jednou zopakuje.
  // Opakovaný test se v reportu ukáže jako „flaky“, skutečná chyba selže i podruhé.
  retries: process.env.CI ? 2 : 1,
  /* Opt out of parallel tests on CI. */
  workers: process.env.CI ? 1 : undefined,
  /* Reporter to use. See https://playwright.dev/docs/test-reporters */
  reporter: [['html', { outputFolder: './Ostatní/playwright-report', open: 'never' }]],
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    /* Base URL to use in actions like `await page.goto('')`. */
    baseURL: BASE_URL,
    extraHTTPHeaders: TEST_BYPASS ? { 'x-pupen-test-bypass': TEST_BYPASS } : {},
    navigationTimeout: 60_000,
    actionTimeout: 15_000,

    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: 'on-first-retry',
  },

  /* Configure projects for major browsers */
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'mobile-chrome',
      use: { ...devices['Pixel 5'] },
    },
  ],

  /* Run your local dev server before starting the tests */
  webServer: {
    command: `"${process.execPath}" node_modules/next/dist/bin/next start -p 3001`,
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 120 * 1000,
  },
});
