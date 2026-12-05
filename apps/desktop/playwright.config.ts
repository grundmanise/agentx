import { defineConfig, devices } from "@playwright/test";

const port = 1420;
// To use a Chromium already on the machine instead of Playwright's download, point this at it.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
const ci = Boolean(process.env.CI);

// End-to-end tests: Chromium drives the frontend on the Vite dev server.
export default defineConfig({
  forbidOnly: ci,
  fullyParallel: true,
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        launchOptions: executablePath === undefined ? {} : { executablePath },
      },
    },
  ],
  reporter: ci ? [["list"], ["github"]] : [["list"]],
  retries: 0,
  testDir: "e2e",
  // The e2e/*.test.ts files test pure functions with no page, under `node --test`.
  testMatch: "*.spec.ts",
  // One locale and time zone on every machine, so a date the app formats reads the same in a test.
  use: {
    baseURL: `http://localhost:${port}`,
    locale: "en-US",
    timezoneId: "UTC",
    trace: "on-first-retry",
  },
  webServer: {
    command: "pnpm dev",
    reuseExistingServer: !ci,
    url: `http://localhost:${port}`,
  },
});
