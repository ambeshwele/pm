import { defineConfig, devices } from "@playwright/test";

// Tests run against the app container (scripts/start.sh). Override with PLAYWRIGHT_BASE_URL.
export default defineConfig({
  testDir: "./tests",
  // Tests share one persisted board, so run them one at a time.
  workers: 1,
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:8080",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
