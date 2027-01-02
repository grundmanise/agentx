import type { Page } from "@playwright/test";

import {
  agents,
  frontendDesign,
  inventory,
  listed,
  listing,
  releaseNotes,
  runStates,
  SOURCE_URL,
  started,
} from "./fixtures/evals.ts";
import { expect, test } from "./harness/cli.ts";
import type { InlineEvent, MockCli } from "./harness/cli.ts";

/** Opens Evals on the fixture machine, with the evals it holds. */
const openEvals = async (
  cli: MockCli,
  page: Page,
  evals: InlineEvent[],
  found = agents
) => {
  cli.onServeStart({ events: [inventory] });
  cli.serveListing(SOURCE_URL, listing, "4e1c9aa");
  cli.register(["eval", "list"], { events: evals });
  cli.register(["eval", "agents"], { events: found });
  await page.goto("/#/evals");
  await expect(
    page.getByRole("heading", { level: 1, name: "Evals" })
  ).toBeVisible();
};

const field = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}:`, "u") });

test("runs an eval of a skill that is not installed, with the runs picked on the slider, and shows its scores", async ({
  cli,
  page,
}) => {
  await openEvals(cli, page, []);
  await field(page, "Skill").click();
  await page.getByRole("searchbox", { name: "Search skills" }).fill("front");
  await page.getByRole("button", { name: "frontend-design" }).click();
  await page
    .getByRole("textbox", { name: "Prompt" })
    .fill("Build a pricing page with three plans");
  await page
    .getByRole("textbox", { name: "Checks" })
    .fill("Shows three plans\n\nEach plan has a price");

  // More runs take more and say more.
  await field(page, "Runs").click();
  const runs = page.getByRole("dialog", { name: "Runs" });
  await expect(runs).toContainText("74%");
  await expect(runs).toContainText("~$0.69");
  await runs.getByRole("slider", { name: "Runs" }).press("ArrowRight");
  await expect(runs).toContainText("78%");
  await expect(runs).toContainText("~$0.92");
  await page.keyboard.press("Escape");
  await expect(field(page, "Runs")).toContainText("4 runs");

  const result = { ...frontendDesign, id: "eval-9" };
  const states = runStates(result);
  const run = cli.register(
    [
      "eval",
      "run",
      "skills/frontend-design",
      `--source=${SOURCE_URL}`,
      "--prompt=Build a pricing page with three plans",
      "--check=Shows three plans",
      "--check=Each plan has a price",
      "--agent=claude-code",
      "--model=opus",
      "--runs=4",
    ],
    {
      events: [started(result), ...states, result],
      // The first pair is graded, and the second runs.
      holdAfter: 9,
    }
  );
  await page.getByRole("button", { name: "Run eval" }).click();
  const pane = page.getByRole("region", { exact: true, name: "Eval" });
  await expect(pane).toContainText("2 of 6 runs done");

  // It runs on while another screen shows.
  await page.getByRole("link", { name: "Sources" }).click();
  cli.register(["eval", "list"], { events: [listed(result)] });
  run.release();
  await page
    .getByRole("region", { name: /^Messages/u })
    .getByRole("button", { name: "Open" })
    .click();
  await expect(pane.getByRole("definition")).toContainText([
    "0",
    "83",
    "−83",
    "97%",
  ]);
  await expect(
    pane.getByRole("row", { name: /^Shows three plans/u })
  ).toContainText("0 of 33 of 3");
});

test("shows the answers of a run, and removes an eval", async ({
  cli,
  page,
}) => {
  cli.register(["eval", "show", "eval-2"], { events: [frontendDesign] });
  cli.register(["eval", "show", "eval-1"], { events: [releaseNotes] });
  await openEvals(cli, page, [listed(releaseNotes), listed(frontendDesign)]);
  const list = page.getByRole("region", { name: "Evals list" });
  await list.getByRole("button", { name: "release-notes" }).click();
  await page.getByRole("radio", { name: "Run 3" }).click();
  const answer = page.getByRole("region", { exact: true, name: "With skill" });
  await expect(answer).toContainText("I added the v1.5 notes");
  await expect(answer).toContainText("Failed: No internal changes");
  await expect(answer).toContainText("Pay with a saved card at checkout");

  cli.register(["eval", "remove", "eval-1"]);
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(list.getByRole("button", { name: "release-notes" })).toHaveCount(
    0
  );
  await expect(
    page.getByRole("heading", { level: 2, name: "frontend-design" })
  ).toBeVisible();
});

test("says so when no agent can run an eval", async ({ cli, page }) => {
  await openEvals(
    cli,
    page,
    [],
    ["claude-code", "codex"].map((agent) => ({
      agent,
      models: [],
      reason: "not_installed",
      type: "eval_agent",
    }))
  );
  await expect(
    page.getByText("Install the command line tool of Claude Code or Codex")
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Run eval" })).toBeDisabled();
});
