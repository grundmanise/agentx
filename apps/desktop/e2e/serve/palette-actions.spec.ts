// Every action of the ⌘K palette, from the keyboard alone, against the real serve: each has its
// real effect on the hub, the sources, the library and the screen, and GO TO and SKILLS land on
// the screen and the skill they name.
import { spawnSync } from "node:child_process";
import { renameSync } from "node:fs";
import path from "node:path";

import type { Locator, Page } from "@playwright/test";

import {
  expect,
  expectScreen,
  journal,
  onDisk,
  scan,
  sourceRepo,
  test,
} from "../harness/serve.ts";
import type { Machine } from "../harness/serve.ts";
import { commit, skillTree } from "../presets/kit.ts";

test.use({ preset: "typical" });

const toasts = (page: Page) => page.getByRole("region", { name: /^Messages/u });
const palette = (page: Page) =>
  page.getByRole("dialog").filter({ has: page.getByRole("combobox") });

/** Opens the palette with its shortcut, types `text` and presses Enter on the first option. */
const run = async (page: Page, text: string) => {
  await page.keyboard.press("ControlOrMeta+K");
  await expect(palette(page)).toBeVisible();
  await page.keyboard.type(text);
  await expect(palette(page).getByRole("option").first()).toContainText(text);
  await page.keyboard.press("Enter");
  await expect(palette(page)).toHaveCount(0);
};

/** Presses Tab until `target` has the focus, as a person moving through a dialog does. */
const tabTo = async (page: Page, target: Locator) => {
  for (let presses = 0; presses < 50; presses += 1) {
    // oxlint-disable-next-line no-await-in-loop -- each press moves the focus once
    const focused = await target.evaluate(
      (element) => element === document.activeElement
    );
    if (focused) {
      return;
    }
    // oxlint-disable-next-line no-await-in-loop -- each press moves the focus once
    await page.keyboard.press("Tab");
  }
  throw new Error("Tab never reached the control");
};

/** What the file at `file` of a branch of a bare repo holds. */
const shown = (bare: string, branch: string, file: string) =>
  spawnSync("git", ["--git-dir", bare, "show", `${branch}:${file}`], {
    encoding: "utf-8",
  }).stdout;

/** The bare repo and work folder the typical preset made for owner/repo on GitHub. */
const remote = (machine: Machine, slug: string) => ({
  bare: path.join(machine.remotes, `${slug}.git`),
  home: machine.home,
  url: `https://github.com/${slug}`,
  work: path.join(machine.remotes, ".work", slug),
});

test("every palette action does what it says, from the keyboard alone", async ({
  machine,
  page,
}) => {
  test.slow();
  await page.goto("/#/skills");
  await expect(
    page.getByRole("button", { exact: true, name: "1 to publish" })
  ).toBeVisible();

  const hub = remote(machine, "example-dev/agentx-hub").bare;
  await run(page, "Publish all");
  await expect(toasts(page).getByText("Published 1 skill")).toBeVisible();
  expect(
    shown(hub, "skills/standup-summary", "standup-summary/SKILL.md")
  ).toContain("Keep it under five lines.");

  commit(
    remote(machine, "acme-labs/agent-skills"),
    skillTree([
      {
        description:
          "Summarize a meeting transcript into decisions, owners and dates",
        name: "meeting-notes",
      },
    ]),
    "Name owners and dates in meeting-notes"
  );
  await run(page, "Check skills for updates");
  const updates = page.getByRole("dialog", { name: "Updates available" });
  await expect(
    updates.getByRole("checkbox", { exact: true, name: "meeting-notes" })
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(updates).toHaveCount(0);

  const url = sourceRepo(machine, "northwind/skills", [
    {
      description: "Fix the lint errors in the changed files",
      name: "lint-fix",
    },
  ]);
  await run(page, "Add skill");
  const add = page.getByRole("dialog", { name: "Add skill" });
  await expect(
    add.getByRole("textbox", { name: "Link to skills" })
  ).toBeFocused();
  await page.keyboard.type(url);
  await page.keyboard.press("Enter");
  // The link's one skill comes checked.
  await expect(
    add
      .getByRole("list", { name: "Skills" })
      .getByRole("checkbox", { name: "lint-fix" })
  ).toBeChecked();
  await tabTo(page, add.getByRole("button", { exact: true, name: "Next" }));
  await page.keyboard.press("Enter");
  const where = page.getByRole("dialog", { name: "Where to install" });
  await tabTo(page, where.getByRole("button", { name: "Install 1" }));
  await page.keyboard.press("Enter");
  await expect(where).toHaveCount(0);
  // The skill installed first is the one shown.
  await expect(page).toHaveURL(/#\/skills\/lint-fix$/u);
  expect(onDisk(path.join(machine.home, ".agents", "skills", "lint-fix"))).toBe(
    "folder"
  );

  await run(page, "Create skill");
  const create = page.getByRole("dialog", { name: "Create skill" });
  await expect(create.getByRole("textbox", { name: "Name" })).toBeFocused();
  await page.keyboard.type("standup-agenda");
  await page.keyboard.press("Enter");
  await expect(create).toHaveCount(0);
  expect(
    onDisk(
      path.join(machine.home, ".agents", "skills", "standup-agenda", "SKILL.md")
    )
  ).toBe("file");

  // A skills folder renamed away and back is one change the watcher misses; Rescan finds it.
  await run(page, "meeting-notes");
  const claude = page
    .getByRole("region", { name: "Skill details" })
    .getByRole("article", { name: "meeting-notes" })
    .getByRole("region", { name: "Agents" })
    .getByRole("switch", { exact: true, name: "Claude Code" });
  await expect(claude).toBeChecked();
  const skills = path.join(machine.home, ".claude", "skills");
  renameSync(skills, `${skills}-moved`);
  await expect(claude).not.toBeChecked();
  renameSync(`${skills}-moved`, skills);
  await run(page, "Rescan this machine");
  await expect(toasts(page).getByText("Rescanned")).toBeVisible();
  await expect(claude).toBeChecked();

  await run(page, "Show activity log");
  const log = page.getByRole("dialog", { name: "Activity log" });
  await expect(
    log.getByRole("list", { name: "Activity log lines" })
  ).toContainText("agentx skill publish standup-summary");
  await page.keyboard.press("Escape");
  await expect(log).toHaveCount(0);

  await run(page, "Agents");
  await expect(
    page.getByRole("heading", { exact: true, level: 1, name: "Agents" })
  ).toBeVisible();
  await run(page, "lint-fix");
  await expect(
    page
      .getByRole("region", { name: "Skill details" })
      .getByRole("heading", { level: 1, name: "lint-fix" })
  ).toBeVisible();
  await expect(page).toHaveURL(/#\/skills\/lint-fix$/u);

  const inventory = await scan(machine);
  expect(
    new Set(
      inventory.library
        .filter((skill) => ["lint-fix", "standup-agenda"].includes(skill.name))
        .map((skill) => skill.name)
    )
  ).toEqual(new Set(["lint-fix", "standup-agenda"]));
  expect(journal(machine)).toEqual([]);
  await expectScreen(page, machine, "palette-jump.png");
});
