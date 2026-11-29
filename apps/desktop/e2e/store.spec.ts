import type { Page } from "@playwright/test";

import { pdfUpdate } from "./fixtures/updates.ts";
import { expect, firstInventory, loadLines, test } from "./harness/cli.ts";
import type { MockCli } from "./harness/cli.ts";
import { paintedFrames, recordFrames } from "./harness/frames.ts";

const launchLines = [
  ["version", "--json"],
  ["doctor", "--json"],
];

const value = (page: Page, term: string) =>
  page.getByLabel(term, { exact: true });

// The title bar's sync status is a status region too, for screen readers alone: the bar is the
// one on screen.
const staleBar = (page: Page) =>
  page.getByRole("status").and(page.locator(":not(.sr-only)"));

// Each test answers the refresh requests itself, to say when and with what.
test.beforeEach(({ cli }) => {
  cli.answersRefreshes = false;
});

/** Launches the app, waits for the store's reads, and shows the store. */
const launch = async (cli: MockCli, page: Page) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Skills" })).toBeVisible();
  await expect.poll(() => cli.commands).toEqual([...launchLines, ...loadLines]);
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

test("applies a serve child's inventories in order", async ({ cli, page }) => {
  await launch(cli, page);
  await expect(value(page, "Instance")).toHaveText("instance-1");

  await cli.serveEmit([{ ...firstInventory(["codex"]), scan_counter: 2 }]);
  await expect(value(page, "Counter")).toHaveText("2");
  await expect(value(page, "Agents")).toHaveText("1");
  await expect(value(page, "Freshness")).toHaveText("fresh");
});

test("drops an inventory whose counter is lower or equal", async ({
  cli,
  page,
}) => {
  await launch(cli, page);
  await cli.serveEmit([{ ...firstInventory(["codex"]), scan_counter: 2 }]);
  await expect(value(page, "Counter")).toHaveText("2");

  await cli.serveEmit([
    { ...firstInventory(["codex", "cursor", "zed"]), scan_counter: 2 },
    { ...firstInventory([]), scan_counter: 1 },
    { ...firstInventory(["codex", "cursor"]), scan_counter: 3 },
  ]);
  // The counter 3 inventory shows: the two before it were dropped, not applied and replaced.
  await expect(value(page, "Counter")).toHaveText("3");
  await expect(value(page, "Agents")).toHaveText("2");
});

test("after a restart, shows the inventory as stale until the new child's first one", async ({
  cli,
  page,
}) => {
  await launch(cli, page);
  await cli.serveEmit([{ ...firstInventory(), scan_counter: 4 }]);
  await expect(value(page, "Counter")).toHaveText("4");

  await cli.serveExit(null);
  await expect(staleBar(page)).toHaveText("Reconnecting to agentx…");
  await expect(value(page, "Freshness")).toHaveText("stale");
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

test("a restarted child that ends for good before its first line says so", async ({
  cli,
  page,
}) => {
  await launch(cli, page);
  await cli.serveExit(null);
  await expect(staleBar(page)).toHaveText("Reconnecting to agentx…");

  cli.serveRestart(2);
  await cli.serveExit(6, ["another agentx serve is running"], null);
  await expect(staleBar(page)).toContainText(
    "Couldn't read this machine: another agentx serve is running"
  );
  await expect(
    staleBar(page).getByRole("button", { name: "Retry" })
  ).toBeVisible();
});

test("ignores an old child's events after a restart", async ({ cli, page }) => {
  await launch(cli, page);
  const sentToOld = await refresh(cli, page);

  await cli.serveExit(null);
  cli.serveRestart(2);
  await cli.serveEmit([firstInventory(["codex"])]);
  // The request the old child did not answer went to the new one, with a new id.
  await expect.poll(() => cli.serveRequests.length).toBe(2);
  const [, sentToNew = ""] = cli.requestIds;
  expect(sentToNew).not.toBe(sentToOld);

  await cli.serveEmit(
    [
      { ...firstInventory(["codex", "cursor", "zed"]), scan_counter: 9 },
      { ok: false, request_id: sentToOld, type: "refresh_complete" },
      { ok: false, request_id: sentToNew, type: "refresh_complete" },
    ],
    1
  );
  // The old child's events are handled before serveEmit returns: none changed the store. The
  // new child's first inventory waits for the answer to the request it got.
  const after = await page.evaluate(() => window.store.state());
  expect(after.applied).toMatchObject({ counter: 1, instanceId: "instance-1" });
  expect(after.freshness).toEqual({ kind: "stale" });
  expect(Object.keys(after.refreshes)).toEqual([sentToNew]);

  await cli.serveEmit([
    {
      ok: true,
      request_id: sentToNew,
      scan_counter: 1,
      type: "refresh_complete",
    },
  ]);
  await expect(value(page, "Pending refreshes")).toHaveText("0");
  await expect(value(page, "Instance")).toHaveText("instance-2");
  await expect(value(page, "Agents")).toHaveText("1");
  await expect(value(page, "Freshness")).toHaveText("fresh");
});

/** The activity log's lines whose text holds `text`, read through the store harness. */
const logLines = (page: Page, text: string) =>
  page
    .getByRole("list", { exact: true, name: "Activity log" })
    .getByRole("listitem")
    .filter({ hasText: text });

test("logs serve's warnings in its own words, not its debug lines or an old child's", async ({
  cli,
  page,
}) => {
  await launch(cli, page);
  const warning =
    "update check: https://github.com/me/skills: git fetch: could not resolve host; not checked: pdf";

  await cli.serveLog([
    { level: "debug", message: "update check: 1 source" },
    { level: "warn", message: warning },
  ]);
  await expect(logLines(page, "update check:")).toHaveText([warning]);

  await cli.serveExit(null);
  cli.serveRestart(2);
  await cli.serveEmit([firstInventory(["codex"])]);
  await expect(value(page, "Instance")).toHaveText("instance-2");
  await cli.serveLog([{ level: "warn", message: "reconcile: pdf" }], 1);
  // The old child's warning was handled before serveLog returned: it added nothing.
  await expect(logLines(page, "reconcile: pdf")).toHaveCount(0);
  await expect(logLines(page, "update check:")).toHaveText([warning]);
});

test("logs a failed scan and update check in serve's words, and nothing of what serve noticed change", async ({
  cli,
  page,
}) => {
  await launch(cli, page);
  const id = await refresh(cli, page);

  await cli.serveEmit([
    { ...firstInventory(["codex"]), scan_counter: 2 },
    pdfUpdate,
    { checked_at: "2026-11-24T09:00:00Z", ok: false, type: "update_check" },
    {
      error: "skills folder changed during the scan",
      ok: false,
      request_id: id,
      type: "refresh_complete",
    },
  ]);
  await expect(value(page, "Freshness")).toHaveText("failed");
  // Serve's lines, the commands left out. The update check says nothing in words, so its line is
  // the event; no line says the inventory or the update.
  const serveLines = page
    .getByRole("list", { exact: true, name: "Activity log" })
    .getByRole("listitem")
    .filter({ hasNotText: /^agentx /u });
  await expect(serveLines).toHaveText([
    "background scan started",
    /^update_check \{.*"ok":false/u,
    "skills folder changed during the scan",
  ]);
  await expect(serveLines.nth(1)).toHaveAttribute("data-tone", "failed");
  await expect(serveLines.nth(2)).toHaveAttribute("data-tone", "failed");
});

test("ignores the inventory a one-shot writes, and keeps its outcome", async ({
  cli,
  page,
}) => {
  await launch(cli, page);
  cli.answersRefreshes = true;
  cli.register(["scan"], {
    events: [{ ...firstInventory(["codex"]), scan_counter: 7 }],
  });

  await page.evaluate(() => {
    window.store.run(["scan"], { label: "scan", success: "Scanned" });
  });
  await expect(
    page
      .getByRole("region", { name: /^Notifications/u })
      .getByText("Scanned", { exact: true })
  ).toBeVisible();
  await expect(value(page, "Counter")).toHaveText("1");
  await expect(value(page, "Agents")).toHaveText("2");
});

test("an inventory that arrives while a refresh waits is applied with the answer", async ({
  cli,
  page,
}) => {
  await launch(cli, page);
  const id = await refresh(cli, page);
  await expect(value(page, "Pending refreshes")).toHaveText("1");

  await cli.serveEmit([{ ...firstInventory(["codex"]), scan_counter: 2 }]);
  // The inventory is handled before serveEmit returns: the store did not take it.
  const held = await page.evaluate(() => window.store.state());
  expect(held.applied).toMatchObject({ counter: 1 });
  expect(Object.keys(held.refreshes)).toEqual([id]);

  await cli.serveEmit([
    { ok: true, request_id: id, scan_counter: 2, type: "refresh_complete" },
  ]);
  await expect(value(page, "Pending refreshes")).toHaveText("0");
  await expect(value(page, "Counter")).toHaveText("2");
  await expect(value(page, "Agents")).toHaveText("1");
});

test("an inventory that arrives while a command that writes runs is applied with the answer to its refresh", async ({
  cli,
  page,
}) => {
  await launch(cli, page);
  const remove = cli.register(["skill", "remove", "pdf"], { holdAfter: 0 });

  await page.evaluate(() => {
    window.store.run(["skill", "remove", "pdf"], {
      label: "remove pdf",
      success: "Removed pdf",
    });
  });
  await remove.started;
  await cli.serveEmit([{ ...firstInventory(["codex"]), scan_counter: 2 }]);
  const running = await page.evaluate(() => window.store.state());
  expect(running.applied).toMatchObject({ counter: 1 });

  remove.release();
  await expect.poll(() => cli.serveRequests).toHaveLength(1);
  const [id] = cli.requestIds;
  await cli.serveEmit([
    { ok: true, request_id: id, scan_counter: 2, type: "refresh_complete" },
  ]);
  await expect(value(page, "Counter")).toHaveText("2");
  await expect(value(page, "Agents")).toHaveText("1");
});

test("the answer to a command's refresh applies the held inventory while another command that writes runs", async ({
  cli,
  page,
}) => {
  await launch(cli, page);
  const docx = cli.register(["skill", "remove", "docx"], { holdAfter: 0 });
  cli.register(["skill", "remove", "pdf"], {});

  await page.evaluate(() => {
    window.store.run(["skill", "remove", "docx"], { label: "remove docx" });
  });
  await docx.started;
  await page.evaluate(() => {
    window.store.run(["skill", "remove", "pdf"], { label: "remove pdf" });
  });
  await expect.poll(() => cli.serveRequests).toHaveLength(1);
  const [id] = cli.requestIds;
  await cli.serveEmit([{ ...firstInventory(["codex"]), scan_counter: 2 }]);
  await cli.serveEmit([
    { ok: true, request_id: id, scan_counter: 2, type: "refresh_complete" },
  ]);
  await expect(value(page, "Counter")).toHaveText("2");
  await expect(value(page, "Running")).toHaveText("remove docx");

  docx.release();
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
    '[aria-label^="Notifications"]',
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

test("a command is over when serve ended and does not come back", async ({
  cli,
  page,
}) => {
  await launch(cli, page);
  cli.register(["skill", "remove", "pdf"], {});

  await page.evaluate(() => {
    window.store.run(["skill", "remove", "pdf"], {
      label: "remove pdf",
      success: "Removed pdf",
    });
  });
  await expect.poll(() => cli.serveRequests).toHaveLength(1);
  await expect(value(page, "Running")).toHaveText("remove pdf");

  await cli.serveExit(1, [], null);
  await expect(value(page, "Running")).toHaveText("");
  await expect(
    page
      .getByRole("region", { name: /^Notifications/u })
      .getByText("Removed pdf", { exact: true })
  ).toBeVisible();
});

test("accepts an acknowledgement for an unchanged inventory", async ({
  cli,
  page,
}) => {
  await launch(cli, page);
  const id = await refresh(cli, page);

  await cli.serveEmit([
    { ok: true, request_id: id, scan_counter: 1, type: "refresh_complete" },
  ]);
  await expect(value(page, "Pending refreshes")).toHaveText("0");
  await expect(value(page, "Freshness")).toHaveText("fresh");
  await expect(value(page, "Counter")).toHaveText("1");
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
