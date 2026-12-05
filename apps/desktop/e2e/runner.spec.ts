import type { Page } from "@playwright/test";

import { expect, firstInventory, machineLabel, test } from "./harness/cli.ts";
import type { MockCli } from "./harness/cli.ts";

const launchLines = [
  ["version", "--json"],
  ["doctor", "--json"],
];

const toasts = (page: Page) => page.getByRole("region", { name: /^Messages/u });

/** Launches the app, waits for its checks, and loads the store harness. */
const launch = async (cli: MockCli, page: Page) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Skills" })).toBeVisible();
  await expect.poll(() => cli.commands).toEqual(launchLines);
  await page.addScriptTag({ type: "module", url: "/e2e/harness/store.tsx" });
  await page.waitForFunction(() => "store" in window);
};

const run = async (page: Page, args: string[], success?: string) => {
  await page.evaluate(
    ([a, s]) => {
      window.store.run(
        a,
        s === undefined ? { label: "test" } : { label: "test", success: s }
      );
    },
    [args, success] as const
  );
};

/** The command lines after the launch. */
const later = (cli: MockCli) => cli.commands.slice(launchLines.length);

test("names this machine from the inventory", async ({ cli, page }) => {
  await launch(cli, page);
  await expect(page.getByRole("complementary")).toContainText(machineLabel);
});

test("a command that exits 0 shows its toast and asks serve to scan again", async ({
  cli,
  page,
}) => {
  await launch(cli, page);
  cli.register(["skill", "remove", "pdf"]);

  await run(page, ["skill", "remove", "pdf"], "Removed pdf");
  await expect(toasts(page).getByText("Removed pdf")).toBeVisible();
  await expect.poll(() => cli.serveRequests.length).toBe(1);
  const [line = ""] = cli.serveRequests;
  expect(JSON.parse(line)).toEqual({
    request_id: expect.any(String),
    type: "refresh",
  });
  expect(later(cli)).toEqual([["skill", "remove", "pdf", "--json"]]);
});

test("exit 0 with warnings shows an attention toast with the success text and the warnings", async ({
  cli,
  page,
}) => {
  await launch(cli, page);
  const warning =
    "cursor: /home/me/.cursor/skills/pdf is not a placement agentx made and was left as it is";
  cli.register(["skill", "place", "pdf"], {
    events: [
      {
        ok: true,
        summary: "placed pdf in 1 configuration, 1 placement skipped",
        type: "result",
      },
    ],
    logs: [{ level: "warn", message: warning }],
  });

  await run(page, ["skill", "place", "pdf"], "Added pdf to 1 agent");
  const toast = toasts(page)
    .getByRole("listitem")
    .filter({ hasText: "Added pdf to 1 agent" });
  await expect(toast).toContainText(warning);
  await toast.getByRole("button", { name: "Dismiss" }).click();
  await expect(toast).toHaveCount(0);
  await expect.poll(() => cli.serveRequests.length).toBe(1);
});

test("exit 7 says at once that another command runs, and Retry runs it again", async ({
  cli,
  page,
}) => {
  await launch(cli, page);
  cli.register(["skill", "update", "pdf"], {
    events: [
      {
        code: "locked",
        message: "another agentx command holds the lock",
        type: "error",
      },
    ],
    exitCode: 7,
  });

  // The scan after the command waits for the lock that kept it from running: it is asked for,
  // and the toast does not wait for its answer.
  cli.answersRefreshes = false;
  await run(page, ["skill", "update", "pdf"], "Updated pdf");
  await expect(
    toasts(page).getByText("Another agentx command is running")
  ).toBeVisible();
  await expect.poll(() => cli.requestIds).toHaveLength(1);
  const [asked] = cli.requestIds;
  await cli.serveEmit([{ request_id: asked, type: "refresh_complete" }]);

  cli.answersRefreshes = true;
  cli.register(["skill", "update", "pdf"]);
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(toasts(page).getByText("Updated pdf")).toBeVisible();
  expect(later(cli)).toEqual([
    ["skill", "update", "pdf", "--json"],
    ["skill", "update", "pdf", "--json"],
  ]);
});

test("a command whose connection to serve closes while it runs says the app lost its result", async ({
  cli,
  page,
}) => {
  await launch(cli, page);
  const install = cli.register(["skill", "add", "pdf"], { holdAfter: 0 });

  await run(page, ["skill", "add", "pdf"], "Added pdf");
  await install.started;
  await cli.serveExit();
  cli.serveRestart(2);
  await cli.serveEmit([firstInventory()]);
  await expect(
    toasts(page).getByText(
      "The connection to agentx serve closed with code 1006, so the app lost the command's result.",
      { exact: true }
    )
  ).toBeVisible();
});

test("exit 4 opens the skill with the pending merge", async ({ cli, page }) => {
  await launch(cli, page);
  cli.register(["skill", "update", "pdf"], {
    events: [
      { name: "pdf", type: "conflict" },
      {
        code: "pending_merge",
        message: "pdf has a pending merge",
        type: "error",
      },
    ],
    exitCode: 4,
  });

  await run(page, ["skill", "update", "pdf"], "Updated pdf");
  await expect(page).toHaveURL(/#\/skills\/pdf$/u);
  await expect(page.getByRole("heading", { name: "Skills" })).toBeVisible();
});

test("Cancel stops a command, which says Stopped", async ({ cli, page }) => {
  await launch(cli, page);
  const update = cli.register(["skill", "update", "--all"], { holdAfter: 0 });

  await run(page, ["skill", "update", "--all"], "Updated every skill");
  await update.started;
  await page.evaluate(async () => {
    await window.store.cancel("test");
  });
  await expect(
    toasts(page).getByText("Stopped", { exact: true })
  ).toBeVisible();
  expect(cli.cancels).toHaveLength(1);
  // A cancelled command may have changed something: serve scans again all the same.
  await expect.poll(() => cli.serveRequests.length).toBe(1);
});

test("another failure shows the CLI's message, hint and warnings until dismissed", async ({
  cli,
  page,
}) => {
  await page.clock.install();
  await launch(cli, page);
  const error = {
    code: "source",
    hint: "check that the repository exists and that you can read it",
    message: "github.com/acme/skills is unreachable",
    type: "error",
  } as const;
  const warning = "skipped plugin-skill: a plugin owns it";
  cli.register(["source", "add", "github.com/acme/skills"], {
    events: [error],
    exitCode: 3,
    logs: [{ level: "warn", message: warning }],
  });

  await run(
    page,
    ["source", "add", "github.com/acme/skills"],
    "Added acme/skills"
  );
  const toast = toasts(page)
    .getByRole("listitem")
    .filter({ hasText: error.message });
  // The message and the hint as one sentence-cased paragraph.
  await expect(
    toast.getByText(
      "github.com/acme/skills is unreachable. Check that the repository exists and that you can read it.",
      { exact: true }
    )
  ).toBeVisible();
  await expect(toast).toContainText(warning);

  // A toast with a hint does not go on its own.
  await page.clock.fastForward(60_000);
  await expect(toast).toBeVisible();
  await toast.getByRole("button", { name: "Dismiss" }).click();
  await expect(toast).toHaveCount(0);
});

test("a serve restart before the refresh is answered sends it again to the new child", async ({
  cli,
  page,
}) => {
  cli.answersRefreshes = false;
  await launch(cli, page);
  cli.register(["skill", "remove", "pdf"]);

  await run(page, ["skill", "remove", "pdf"], "Removed pdf");
  await expect.poll(() => cli.serveRequests.length).toBe(1);
  await cli.serveExit();
  cli.serveRestart(2);
  await cli.serveEmit([firstInventory()]);

  await expect.poll(() => cli.serveRequests.length).toBe(2);
  const [first, second] = cli.requestIds;
  expect(second).not.toBe(first);
});
