import { defineConfig, devices } from "@playwright/test";

import mocked, { reporter } from "./playwright.config.ts";

const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;

// The serve suite: Chromium and WebKit drive the frontend on the Vite dev server against a real
// `agentx serve` per test (e2e/harness/serve.ts). Its screenshots are taken in the container
// (`make test-desktop`), whose fonts are pinned, and kept in e2e/serve/__screenshots__.
export default defineConfig({
  ...mocked,
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.001 } },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        launchOptions: executablePath === undefined ? {} : { executablePath },
      },
    },
    {
      name: "webkit",
      use: { ...devices["Desktop Safari"], deviceScaleFactor: 1 },
    },
  ],
  reporter: [...reporter, ["./scripts/serve-durations.ts"]],
  snapshotPathTemplate:
    "{testDir}/__screenshots__/{testFilePath}/{arg}-{projectName}{ext}",
  testDir: "e2e/serve",
  // The random walk runs nightly, each night with a new seed, and when WALK_SEED replays one.
  testIgnore:
    (process.env.WALK_SEED ?? "") === "" ? "random-walk.spec.ts" : undefined,
  // Each test builds a home and starts serve before the page loads.
  timeout: 60_000,
  // Reduced motion, so that no screen is acted on or photographed mid-animation.
  use: { ...mocked.use, reducedMotion: "reduce", trace: "retain-on-failure" },
});
