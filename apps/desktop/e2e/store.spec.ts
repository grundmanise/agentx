import type { Page } from "@playwright/test";

import { expect, firstInventory, test } from "./harness/cli.ts";
import type { MockCli } from "./harness/cli.ts";
import { paintedFrames, recordFrames } from "./harness/frames.ts";

const launchLines = [
  ["version", "--json"],
  ["doctor", "--json"],
];

const value = (page: Page, term: string) =>
  page.getByLabel(term, { exact: true });

// The title bar's publish status is a status region too, for screen readers alone: the bar is the
// one on screen.
const staleBar = (page: Page) =>
  page.getByRole("status").and(page.locator(":not(.sr-only)"));

// Each test answers the refresh requests itself, to say when and with what.
test.beforeEach(({ cli }) => {
  cli.answersRefreshes = false;
});

/** Launches the app, waits for its checks, and shows the store. */
const launch = async (cli: MockCli, page: Page) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Skills" })).toBeVisible();
  await expect.poll(() => cli.commands).toEqual(launchLines);
  await page.addScriptTag({ type: "module", url: "/e2e/harness/store.tsx" });
  await page.waitForFunction(() => "store" in window);
  await expect(value(page, "Counter")).toHaveText("1");
};

/** Sends one refresh request, as after a command, and gives its id. */
const refresh = async (cli: MockCli, page: Page) => {
  const before = cli.serveRequests.length;
  await page.evaluate(() => {
    window.store.refresh();
  });
  await expect.poll(() => cli.serveRequests).toHaveLength(before + 1);
  return cli.requestIds.at(-1) ?? "";
};

/** The activity log's lines whose text holds `text`, read through the store harness. */
const logLines = (page: Page, text: string) =>
  page
    .getByRole("list", { exact: true, name: "Activity log" })
    .getByRole("listitem")
    .filter({ hasText: text });

test("after a restart, shows the inventory as stale until the new child's first one", async ({
  cli,
  page,
}) => {
  await launch(cli, page);
  await cli.serveEmit([{ ...firstInventory(), scan_counter: 4 }]);
  await expect(value(page, "Counter")).toHaveText("4");

  await cli.serveExit({
    failed: true,
    reason: "agentx serve exited with code 1: lost the store",
  });
  await expect(staleBar(page)).toHaveText("Reconnecting to agentx…");
  await expect(value(page, "Freshness")).toHaveText("stale");
  // The activity log says why, as a failure.
  await expect(logLines(page, "background scan stopped")).toHaveAttribute(
    "data-tone",
    "failed"
  );
  await expect(logLines(page, "lost the store")).toHaveAttribute(
    "data-tone",
    "failed"
  );
  // The inventory shown stays while the new child scans.
  await expect(value(page, "Agents")).toHaveText("2");

  cli.serveRestart(2);
  await cli.serveEmit([firstInventory(["codex"])]);
  // A new instance applies its counter 1, lower than the last child's 4.
  await expect(value(page, "Instance")).toHaveText("instance-2");
  await expect(value(page, "Counter")).toHaveText("1");
  await expect(value(page, "Agents")).toHaveText("1");
  await expect(staleBar(page)).toHaveCount(0);
});

test("what a command ends with shows in the frame of the inventory that follows it", async ({
  cli,
  page,
}) => {
  await launch(cli, page);
  cli.register(["skill", "remove", "pdf"], {});
  await recordFrames(page, [
    '[aria-label="Counter"]',
    '[aria-label="Running"]',
    '[aria-label^="Messages"]',
  ]);

  await page.evaluate(() => {
    window.store.run(["skill", "remove", "pdf"], {
      label: "remove pdf",
      success: "Removed pdf",
    });
  });
  await expect.poll(() => cli.serveRequests).toHaveLength(1);
  const [id] = cli.requestIds;
  await cli.serveEmit([{ ...firstInventory(["codex"]), scan_counter: 2 }]);

  await cli.serveEmit([
    { ok: true, request_id: id, scan_counter: 2, type: "refresh_complete" },
  ]);
  // Sonner adds a toast on a timer, so the toast may come one frame after the inventory.
  await expect
    .poll(async () => {
      const frames = await paintedFrames(page);
      return frames.filter((f) => f !== "2||");
    })
    .toEqual(["1||", "1|remove pdf|", "2||Removed pdf"]);
});

test("a failed refresh says so, and Retry asks again", async ({
  cli,
  page,
}) => {
  await launch(cli, page);
  const id = await refresh(cli, page);

  await cli.serveEmit([
    {
      error: "skills folder changed during the scan",
      ok: false,
      request_id: id,
      type: "refresh_complete",
    },
  ]);
  await expect(staleBar(page)).toContainText(
    "Couldn't read this machine: skills folder changed during the scan"
  );
  await expect(value(page, "Freshness")).toHaveText("failed");

  await staleBar(page).getByRole("button", { name: "Retry" }).click();
  await expect.poll(() => cli.serveRequests.length).toBe(2);
  const [, retried] = cli.requestIds;
  expect(retried).not.toBe(id);
  // The serve child already runs: Retry starts none.
  expect(cli.serveStarts).toBe(1);

  await cli.serveEmit([
    {
      ok: true,
      request_id: retried,
      scan_counter: 1,
      type: "refresh_complete",
    },
  ]);
  await expect(staleBar(page)).toHaveCount(0);
});
