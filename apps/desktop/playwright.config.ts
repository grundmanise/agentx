import { createHash } from "node:crypto";

import { defineConfig, devices } from "@playwright/test";
import type { ReporterDescription } from "@playwright/test";

// A dev server port of this checkout's own, clear of the app's 1420, so that a test never reaches
// the dev server of another checkout.
const port =
  20_000 +
  (createHash("sha256")
    .update(import.meta.dirname)
    .digest()
    .readUInt16BE(0) %
    10_000);
// To use a Chromium already on the machine instead of Playwright's download, point this at it.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
const ci = Boolean(process.env.CI);
export const reporter: ReporterDescription[] = ci
  ? [["list"], ["github"]]
  : [["list"]];

// End-to-end tests: Chromium drives the frontend on the Vite dev server, against the mocked CLI.
// The serve suite in e2e/serve has a config of its own (playwright.serve.config.ts).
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
  reporter,
  retries: 0,
  testDir: "e2e",
  testIgnore: "serve/**",
  testMatch: "*.spec.ts",
  // One locale and time zone on every machine, so a date the app formats reads the same in a test.
  use: {
    baseURL: `http://localhost:${port}`,
    locale: "en-US",
    timezoneId: "UTC",
    trace: "on-first-retry",
  },
  webServer: {
    command: `pnpm dev --port ${port}`,
    reuseExistingServer: !ci,
    url: `http://localhost:${port}`,
  },
  // CI gives the tests every core of its runner.
  workers: ci ? "100%" : undefined,
});
