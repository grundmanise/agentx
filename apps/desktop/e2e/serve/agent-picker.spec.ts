// Add skills to chosen agents with the agent picker, on a typical machine where all 40 agents are
// detected, against the real serve: from the Add skills bar of Sources, and from the Add skill dialog, which picks skills,
// then agents. The skills land in the library once, for every universal agent, and in the folders
// of the two agents ticked, and nowhere else.
import { mkdirSync, readdirSync } from "node:fs";
import path from "node:path";

import type { Locator, Page } from "@playwright/test";

import {
  agentx,
  expect,
  expectScreen,
  journal,
  scan,
  sourceRepo,
  test,
  toastGone,
} from "../harness/serve.ts";
import type { Machine } from "../harness/serve.ts";
import { agentIds, agents } from "../presets/agents.ts";

test.use({ preset: "typical" });

/** Makes the configuration folder of every agent agentx knows, so it detects all 40. */
const everyAgent = (machine: Machine) => {
  for (const id of agentIds) {
    mkdirSync(path.join(machine.home, agents[id].config), { recursive: true });
  }
};

const toasts = (page: Page) => page.getByRole("region", { name: /^Messages/u });

const skills = [
  { description: "Fix the lint errors in the changed files", name: "lint-fix" },
  { description: "Summarize a pull request for reviewers", name: "pr-summary" },
  {
    description: "Check a release branch before tagging",
    name: "release-check",
  },
];

/** `lines` in alphabetical order, as a new array. */
const sorted = (lines: readonly string[]) => {
  const copy = [...lines];
  copy.sort((a, b) => a.localeCompare(b));
  return copy;
};

/** Every path under HOME, outside agentx's own folder, whose name is one of `names`. */
const found = (machine: Machine, names: string[]): string[] =>
  sorted(
    readdirSync(machine.home, { recursive: true, withFileTypes: true })
      .filter((entry) => names.includes(entry.name))
      .map((entry) =>
        path.relative(machine.home, path.join(entry.parentPath, entry.name))
      )
      .filter((at) => !at.startsWith(".agentx"))
  );

/** Where `names` are placed outside the library, by agent and mode, as `agentx scan --json` says. */
const placed = async (machine: Machine, names: string[]) => {
  const inventory = await scan(machine);
  return sorted(
    inventory.library
      .filter((skill) => names.includes(skill.name))
      .flatMap((skill) =>
        skill.placements
          .filter((p) => p.mode !== "library")
          .map((p) => `${skill.name} ${p.configuration} ${p.mode}`)
      )
  );
};

/** Fails unless the box of `locator` lies inside the page's window. */
const insideWindow = async (page: Page, locator: Locator) => {
  const box = await locator.boundingBox();
  const size = page.viewportSize();
  expect(box).not.toBeNull();
  expect(size).not.toBeNull();
  if (box !== null && size !== null) {
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(size.width);
    expect(box.y + box.height).toBeLessThanOrEqual(size.height);
  }
};

/** Fails unless the box of `left` ends before the box of `right` starts. */
const leftOf = async (left: Locator, right: Locator) => {
  const [a, b] = await Promise.all([left.boundingBox(), right.boundingBox()]);
  expect(a).not.toBeNull();
  expect(b).not.toBeNull();
  if (a !== null && b !== null) {
    expect(a.x + a.width).toBeLessThanOrEqual(b.x);
  }
};

/** Searches the agents of `within` for `query` and ticks the one named `name`. */
const tick = async (within: Locator, query: string, name: string) => {
  await within.getByRole("searchbox", { name: "Search agents" }).fill(query);
  const shown = within.getByRole("list", { name: "Agents" });
  await expect(shown.getByRole("checkbox")).toHaveCount(1);
  await shown.getByText(name, { exact: true }).click();
  await expect(shown.getByRole("checkbox", { name })).toBeChecked();
};

/** The two agents each test ticks, and where they keep their skills. */
const chosen = { claude: ".claude/skills", roo: ".roo/skills" };

/** What a test expects on disk: each skill in the library, Claude Code's folder and Roo's. */
const expected = (names: string[]) =>
  sorted(
    names.flatMap((name) => [
      `.agents/skills/${name}`,
      `${chosen.claude}/${name}`,
      `${chosen.roo}/${name}`,
    ])
  );

/** Adds northwind/skills as a source and selects `names` in Sources; returns the Add skills bar. */
const selectInSources = async (
  machine: Machine,
  page: Page,
  names: string[]
) => {
  const url = sourceRepo(machine, "northwind/skills", skills);
  await agentx(machine, "source", "add", url);
  await page.goto("/#/sources");
  await page
    .getByRole("group", { name: "Sources" })
    .getByRole("button", { name: "northwind/skills" })
    .click();
  for (const name of names) {
    // oxlint-disable-next-line no-await-in-loop -- each click redraws the bar
    await page
      .getByRole("button", { exact: true, name: `Select ${name}` })
      .click();
  }
  return page.getByRole("toolbar", { name: "Selected skills" });
};

/**
 * Waits for serve's update check at start to end: the count of the preset's updates beside Skills
 * shows once it does.
 */
const updatesChecked = async (page: Page) => {
  await expect(
    page
      .getByRole("navigation", { name: "Main" })
      .getByRole("button", { exact: true, name: "3 updates" })
  ).toBeVisible({ timeout: 30_000 });
};

const moreAgents = (bar: Locator) =>
  bar.getByRole("button", { name: /^\d+ more agents/u });

test("the +N agents button of the Add skills bar lies clear of its Add button", async ({
  machine,
  page,
}) => {
  everyAgent(machine);
  const bar = await selectInSources(machine, page, ["lint-fix", "pr-summary"]);
  await leftOf(
    moreAgents(bar),
    bar.getByRole("button", { exact: true, name: "Add 2" })
  );
});

test("the picker of the Add skills bar adds two skills to the two agents ticked in it", async ({
  machine,
  page,
}) => {
  everyAgent(machine);
  const names = ["lint-fix", "pr-summary"];
  const bar = await selectInSources(machine, page, names);
  // From the keyboard, which reaches the button in WebKit too, where a click does not (above).
  await moreAgents(bar).focus();
  await page.keyboard.press("Enter");

  const picker = page.getByRole("dialog", { name: "Where to install" });
  await expect(picker.getByRole("listitem")).toHaveCount(40);
  await insideWindow(page, picker);
  await picker.getByRole("button", { exact: true, name: "Clear" }).click();
  await tick(picker, "roo", "Roo Code");
  await tick(picker, "claude", "Claude Code");
  await picker.getByRole("button", { exact: true, name: "Done" }).click();
  await expect(picker).toHaveCount(0);

  await bar.getByRole("button", { exact: true, name: "Add 2" }).click();
  const added = toasts(page).getByText("Added 2 skills");
  await expect(added).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^Remove pr-summary, /u })
  ).toBeVisible();
  expect(
    found(
      machine,
      skills.map((s) => s.name)
    )
  ).toEqual(expected(names));
  expect(await placed(machine, names)).toEqual([
    "lint-fix claude-code symlink",
    "lint-fix roo symlink",
    "pr-summary claude-code symlink",
    "pr-summary roo symlink",
  ]);
  expect(journal(machine)).toEqual([]);
  await toastGone(added);
  await updatesChecked(page);
  await expectScreen(page, machine, "sources-added.png");
});

test("the Add skill dialog picks skills, then the two agents ticked, and installs them there", async ({
  machine,
  page,
}) => {
  everyAgent(machine);
  const url = sourceRepo(machine, "northwind/skills", skills);
  const names = ["pr-summary", "release-check"];
  await page.goto("/#/skills");
  await page
    .getByRole("region", { name: "Skills list" })
    .getByRole("button", { exact: true, name: "Add" })
    .click();
  const dialog = page.getByRole("dialog", {
    name: /^(?:Add skill|Where to install)$/u,
  });
  await dialog.getByRole("textbox", { name: "Link to skills" }).fill(url);
  await dialog
    .getByRole("button", { exact: true, name: "Find skills" })
    .click();
  const list = dialog.getByRole("list", { name: "Skills" });
  await expect(list.getByRole("listitem")).toHaveCount(skills.length);
  for (const name of names) {
    // oxlint-disable-next-line no-await-in-loop -- each click redraws the list
    await list.getByText(name, { exact: true }).click();
  }
  await dialog.getByRole("button", { exact: true, name: "Next" }).click();

  await expect(dialog).toHaveAccessibleName("Where to install");
  await insideWindow(page, dialog);
  // The enabled agents, here every one, start chosen; the box above them clears them.
  await dialog.getByRole("checkbox", { name: "All 32 selected" }).click();
  await expect(
    dialog.getByRole("checkbox", { name: "Select all 32" })
  ).not.toBeChecked();
  await tick(dialog, "roo", "Roo Code");
  await tick(dialog, "claude", "Claude Code");
  await dialog.getByRole("button", { exact: true, name: "Install 2" }).click();
  await expect(dialog).toBeHidden();
  const installed = toasts(page).getByText(
    "Installed 2 skills from northwind/skills"
  );
  await expect(installed).toBeVisible();
  expect(
    found(
      machine,
      skills.map((s) => s.name)
    )
  ).toEqual(expected(names));
  expect(await placed(machine, names)).toEqual([
    "pr-summary claude-code symlink",
    "pr-summary roo symlink",
    "release-check claude-code symlink",
    "release-check roo symlink",
  ]);
  expect(journal(machine)).toEqual([]);
  await toastGone(installed);
  await updatesChecked(page);
  await expectScreen(page, machine, "skill-added.png");
});
