import { defineConfig, devices } from "@playwright/test";

import { APP_PORT, APP_URL, E2E_FEATURES, EMULATOR_PORT, e2eEnv } from "./tests/e2e/e2e-env";

/**
 * E2E suite: a production build of the app talking to the in-memory Appwrite
 * emulator, with the scripted AI model. No external services are used.
 */
export default defineConfig({
  testDir: "tests/e2e",
  testMatch: /.*\.spec\.ts/,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: {
    baseURL: APP_URL,
    trace: "retain-on-failure",
    timezoneId: "Asia/Calcutta",
    locale: "en-US",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: `npx tsx tests/e2e/emulator-server.ts`,
      port: EMULATOR_PORT,
      env: { EMULATOR_PORT: String(EMULATOR_PORT), EMULATOR_FEATURES: E2E_FEATURES },
      reuseExistingServer: false,
    },
    {
      // Build first with `npm run build:e2e` (npm run test:e2e does both).
      command: `npx next start -p ${APP_PORT}`,
      port: APP_PORT,
      env: e2eEnv,
      timeout: 120_000,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
