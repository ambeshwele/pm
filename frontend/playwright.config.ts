import { defineConfig, devices } from "@playwright/test";
import { TEST_PORT } from "./tests/global-setup";

// By default the tests build and start a throwaway `pm-test` container on port 8081
// (tests/global-setup.ts) and remove it afterwards, so the real app's board on 8080 is
// never touched. Set PLAYWRIGHT_BASE_URL to test an already running server instead;
// the tests reset the board on that server.
const externalUrl = process.env.PLAYWRIGHT_BASE_URL;

export default defineConfig({
  testDir: "./tests",
  globalSetup: externalUrl ? undefined : "./tests/global-setup.ts",
  // Tests share one persisted board, so run them one at a time.
  workers: 1,
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  use: {
    baseURL: externalUrl ?? `http://localhost:${TEST_PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
