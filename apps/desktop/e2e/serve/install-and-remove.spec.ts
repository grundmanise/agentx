// Install a skill from a new source into two agents, one that links and one that copies, then
// remove the skill and the source. Each step lands on disk and in `agentx scan --json`, and shows
// on screen with no reload.
import path from "node:path";

import type { Page } from "@playwright/test";

import {
  agentx,
  expect,
  expectScreen,
  journal,
  onDisk,
  scan,
  sourceRepo,
  test,
  toastGone,
} from "../harness/serve.ts";
import type { Machine } from "../harness/serve.ts";

test.use({ preset: "typical", recordAs: "install-and-remove" });

const toasts = (page: Page) => page.getByRole("region", { name: /^Messages/u });
const bar = (page: Page) =>
  page.getByRole("toolbar", { name: "Selected skills" });

const sourceUrls = async (machine: Machine) => {
  const inventory = await scan(machine);
  return inventory.sources.map((source) => source.url);
};

/** Where the library's skill of that name is placed, by agent and mode, when it is there. */
const placements = async (machine: Machine, name: string) => {
  const inventory = await scan(machine);
  return inventory.library
    .find((skill) => skill.name === name)
    ?.placements.map(({ configuration, mode }) => ({ configuration, mode }));
};

test("a skill installs from a new source as a link and as a copy, then goes, and so does its source", async ({
  machine,
  page,
}) => {
  await agentx(machine, "config", "placement", "junie", "copy");
  const url = sourceRepo(machine, "northwind/skills", [
    {
      description: "Fix the lint errors in the changed files",
      name: "lint-fix",
    },
    {
      description: "Summarize a pull request for reviewers",
      name: "pr-summary",
    },
  ]);
  const at = (...parts: string[]) => onDisk(path.join(machine.home, ...parts));
  /** What the library and the direct agents' folders hold of the two skills. */
  const disk = () => ({
    antigravity: at(".gemini", "antigravity", "skills", "pr-summary"),
    claude: at(".claude", "skills", "pr-summary"),
    junie: at(".junie", "skills", "pr-summary"),
    library: at(".agentx", "skills", "pr-summary"),
    notChosen: at(".agentx", "skills", "lint-fix"),
  });

  await page.goto("/#/sources");
  await page.getByRole("button", { name: "Add source" }).click();
  const dialog = page.getByRole("dialog", { name: "Add source" });
  await dialog
    .getByRole("textbox", { name: "Git URL or owner/name" })
    .fill("northwind/skills");
  await dialog.getByRole("button", { exact: true, name: "Add" }).click();
  await expect(
    toasts(page).getByText("Added northwind/skills source")
  ).toBeVisible();
  expect(await sourceUrls(machine)).toContain(url);

  // A new source opens with all its skills selected, for every agent.
  await page
    .getByRole("button", { exact: true, name: "Select lint-fix" })
    .click();
  await bar(page)
    .getByRole("button", { exact: true, name: "Antigravity" })
    .click();
  await bar(page).getByRole("button", { exact: true, name: "Add 1" }).click();
  await expect(toasts(page).getByText("Added 1 skill")).toBeVisible();
  // An added skill's row offers Remove in place of its check.
  const remove = page.getByRole("button", {
    name: /^Remove pr-summary, Added/u,
  });
  await expect(remove).toBeVisible();
  expect(disk()).toEqual({
    antigravity: "nothing",
    claude: "symlink",
    junie: "folder",
    library: "folder",
    notChosen: "nothing",
  });
  // Universal holds it too, and the agents that read Universal see it there.
  const placed = await placements(machine, "pr-summary");
  expect(placed?.filter(({ mode }) => mode !== "universal")).toEqual([
    { configuration: "claude-code", mode: "symlink" },
    { configuration: "junie", mode: "copy" },
    { configuration: "universal", mode: "symlink" },
  ]);

  await remove.click();
  await page
    .getByRole("alertdialog", { name: "Remove pr-summary from this machine?" })
    .getByRole("button", { exact: true, name: "Remove" })
    .click();
  await expect(
    toasts(page).getByText("Removed pr-summary skill")
  ).toBeVisible();
  await expect(
    page.getByRole("button", { exact: true, name: "Select pr-summary" })
  ).toBeVisible();
  expect(disk()).toEqual({
    antigravity: "nothing",
    claude: "nothing",
    junie: "nothing",
    library: "nothing",
    notChosen: "nothing",
  });
  expect(await placements(machine, "pr-summary")).toBeUndefined();

  await page
    .getByRole("region", { exact: true, name: "Source details" })
    .getByRole("button", { exact: true, name: "Remove" })
    .click();
  await page
    .getByRole("alertdialog", { name: "Remove northwind/skills?" })
    .getByRole("button", { exact: true, name: "Remove" })
    .click();
  const removed = toasts(page).getByText("Source removed");
  await expect(removed).toBeVisible();
  await expect(
    page
      .getByRole("group", { name: "Sources" })
      .getByRole("button", { name: "northwind/skills" })
  ).toHaveCount(0);
  expect(await sourceUrls(machine)).not.toContain(url);
  expect(journal(machine)).toEqual([]);
  // The screen as it stays, once the toast has gone.
  await toastGone(removed);
  await expectScreen(page, machine, "sources.png");
});
