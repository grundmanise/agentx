// The page's serve dies with SIGKILL while an install it runs is part way through its journal.
// The install's agentx outlives its serve and finishes the journal itself, leaving the home lock
// free and nothing running. The launcher starts a new serve, and the page asks for its door and
// reconnects with no reload. A tab on a second serve of the same home works the whole time.
import type { Page } from "@playwright/test";

import { slot } from "#/lib/slot.ts";

import type { Door } from "../../scripts/agentx-serve.ts";
import {
  agentx,
  expect,
  expectScreen,
  journal,
  scan,
  sourceRepo,
  test,
} from "../harness/serve.ts";
import { openCreateSkillDialog } from "../harness/skills-header.ts";
import { alive, children, slowGit } from "../harness/slow-git.ts";

test.use({ preset: "typical" });

const toasts = (page: Page) => page.getByRole("region", { name: /^Messages/u });
const skillRow = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Skills" })
    .getByRole("button", { exact: true, name });

/**
 * Answers the page's /agentx-serve.json as its launcher does: with the door of the serve it runs,
 * once that serve listens. `between()` makes the page wait for the next one.
 */
const launcher = async (page: Page, first: Door) => {
  let next = slot<Door>();
  next.put(first);
  let door = next.take();
  await page.unroute("/agentx-serve.json");
  await page.route("/agentx-serve.json", async (route) => {
    await route.fulfill({ json: await door });
  });
  return {
    between: () => {
      next = slot<Door>();
      door = next.take();
    },
    serves: (started: Door) => {
      next.put(started);
    },
  };
};

/** Creates a skill with the Create skill dialog of the Skills header. */
const createSkill = async (page: Page, name: string) => {
  await openCreateSkillDialog(page);
  const dialog = page.getByRole("dialog", { name: "Create skill" });
  await dialog.getByRole("textbox", { name: "Name" }).fill(name);
  await dialog.getByRole("button", { exact: true, name: "Create" }).click();
  await expect(dialog).toBeHidden();
  await expect(skillRow(page, name)).toBeVisible();
};

test("the page's serve dies mid-install, and the page reconnects to the next one while a tab on another serve goes on", async ({
  machine,
  openPage,
}) => {
  const git = slowGit(machine);
  sourceRepo(machine, "northwind/skills", [
    {
      description: "Summarize a pull request for reviewers",
      name: "pr-summary",
    },
  ]);
  await agentx(machine, "source", "add", "northwind/skills");
  const door = await machine.serve();
  const page = await openPage(door);
  const serves = await launcher(page, door);
  const tabDoor = await machine.serve();
  const tab = await openPage(tabDoor);
  await Promise.all([page.goto("/#/sources"), tab.goto("/#/skills")]);

  await page
    .getByRole("group", { name: "Sources" })
    .getByRole("button", { exact: true, name: "northwind/skills" })
    .click();
  await page
    .getByRole("button", { exact: true, name: "Select pr-summary" })
    .click();
  git.hold("skill add", "update-ref");
  await page
    .getByRole("toolbar", { name: "Selected skills" })
    .getByRole("button", { exact: true, name: "Add 1" })
    .click();
  await expect.poll(() => git.held().length).toBe(1);
  const [install] = git.held();
  expect(journal(machine)).toHaveLength(1);

  serves.between();
  const pid = machine.pidOf(door);
  process.kill(pid, "SIGKILL");
  await expect.poll(() => alive(pid)).toBe(false);
  // The install's agentx outlives its serve, and ends once its git goes on.
  git.letGo();
  await expect
    .poll(() => install !== undefined && alive(install.agentx))
    .toBe(false);
  expect(journal(machine)).toEqual([]);

  // The page has no serve now; the tab's serve works on.
  await createSkill(tab, "made-while-down");

  const next = await machine.serve();
  serves.serves(next);
  // The install's run ended with its connection, and says so once the page holds the next
  // serve's inventory.
  await expect(
    toasts(page).getByText(
      /^The connection to agentx serve closed with code \d+, so the app lost the command's result\.$/u
    )
  ).toBeVisible();
  await toasts(page).getByRole("button", { name: "Dismiss" }).click();
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { exact: true, name: "Skills" })
    // Its update pill sits over its right half.
    .click({ position: { x: 16, y: 8 } });
  await expect(skillRow(page, "made-while-down")).toBeVisible();
  const inventory = await scan(machine);
  await expect(
    page
      .getByRole("region", { name: "Skills list" })
      .getByText(String(inventory.skills.length), { exact: true })
  ).toBeVisible();
  await expect(skillRow(page, "pr-summary")).toBeVisible();

  await page.keyboard.press("Control+K");
  await page
    .getByRole("dialog")
    .getByRole("option")
    .filter({ hasText: "Show activity log" })
    .click();
  const log = page.getByRole("dialog", { name: "Activity log" });
  const lines = log
    .getByRole("list", { name: "Activity log lines" })
    .getByRole("listitem");
  await expect(
    lines.filter({ hasText: "background scan stopped" })
  ).toHaveCount(1);
  await expect(
    lines.filter({ hasText: "background scan started" })
  ).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(log).toBeHidden();

  expect(journal(machine)).toEqual([]);
  expect([
    ...children(machine.pidOf(next)),
    ...children(machine.pidOf(tabDoor)),
  ]).toEqual([]);
  await expectScreen(page, machine, "reconnected.png");
});
