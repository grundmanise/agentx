// Keyboard-only journeys: install and remove, fork and publish, create and publish, and import,
// with Tab, Shift+Tab, Enter, Space, Escape and the list's j key alone. Each dialog keeps the focus
// inside it, and each journey ends with the files on disk that the same flow with the mouse
// leaves. Escape gives the focus back to the control that opened each dialog.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

import type { Locator, Page } from "@playwright/test";

import {
  agentx,
  expect,
  expectScreen,
  journal,
  onDisk,
  sourceRepo,
  test,
} from "../harness/serve.ts";
import type { Machine } from "../harness/serve.ts";
import { agents } from "../presets/agents.ts";

test.use({ preset: "typical" });

const isFocused = async (target: Locator) =>
  await target.evaluate((element) => element === document.activeElement);

/** Presses key, Tab unless named, until target has the focus, as a person tabs to a control. */
const focus = async (page: Page, target: Locator, key = "Tab") => {
  await expect(target).toBeVisible();
  for (let presses = 0; presses < 150; presses += 1) {
    // oxlint-disable-next-line no-await-in-loop -- one key at a time
    if (await isFocused(target)) {
      return;
    }
    // oxlint-disable-next-line no-await-in-loop -- one key at a time
    await page.keyboard.press(key);
  }
  await expect(target).toBeFocused();
};

/** Tabs to target and presses key on it, Enter unless named. */
const press = async (page: Page, target: Locator, key = "Enter") => {
  await focus(page, target);
  await page.keyboard.press(key);
};

/**
 * Checks that a dialog keeps the focus: Tab and Shift+Tab, once round all its controls and one
 * more, never leave it.
 */
const trapsFocus = async (page: Page, dialog: Locator) => {
  await expect(dialog).toBeVisible();
  const controls = await dialog.evaluate(
    (element) =>
      element.querySelectorAll(
        "a[href], button:not(:disabled), input:not(:disabled), textarea, [tabindex='0']"
      ).length
  );
  for (const key of ["Tab", "Shift+Tab"]) {
    for (let presses = 0; presses <= controls; presses += 1) {
      // oxlint-disable-next-line no-await-in-loop -- one key at a time
      await page.keyboard.press(key);
      // oxlint-disable-next-line no-await-in-loop -- one key at a time
      const within = await dialog.evaluate((element) =>
        element.contains(document.activeElement)
      );
      expect(within, `focus after ${presses + 1} × ${key}`).toBe(true);
    }
  }
};

/** Opens a dialog from opener with Enter and checks that it keeps the focus. */
const openDialog = async (page: Page, opener: Locator, dialog: Locator) => {
  await press(page, opener);
  await trapsFocus(page, dialog);
};

const toasts = (page: Page) => page.getByRole("region", { name: /^Messages/u });
const main = (page: Page) => page.getByRole("navigation", { name: "Main" });
const skillPane = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Skill details" })
    .getByRole("article", { name });

/** Moves the Skills list's selection down with j until name is selected. */
const selectSkill = async (page: Page, name: string) => {
  const pane = skillPane(page, name);
  for (let presses = 0; presses < 40; presses += 1) {
    // oxlint-disable-next-line no-await-in-loop -- one key at a time
    if ((await pane.count()) > 0) {
      break;
    }
    // oxlint-disable-next-line no-await-in-loop -- one key at a time
    await page.keyboard.press("j");
  }
  await expect(pane).toBeVisible();
};

/** The hub's SKILL.md of a skill published as name, which publish keeps on the branch skills/<name>. */
const published = (machine: Machine, name: string, folder = name) =>
  execFileSync(
    "git",
    [
      `--git-dir=${path.join(machine.remotes, "example-dev", "agentx-hub.git")}`,
      "show",
      `skills/${name}:${folder}/SKILL.md`,
    ],
    { encoding: "utf-8" }
  );

const librarySkillMd = (machine: Machine, name: string) =>
  readFileSync(
    path.join(machine.home, ".agents", "skills", name, "SKILL.md"),
    "utf-8"
  );

test("install a skill from a new source as a link and a copy, remove it, and remove the source", async ({
  machine,
  page,
}) => {
  await agentx(machine, "config", "placement", "junie", "copy");
  sourceRepo(machine, "northwind/skills", [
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
  const disk = () => ({
    antigravity: at(".gemini", "antigravity", "skills", "pr-summary"),
    claude: at(".claude", "skills", "pr-summary"),
    junie: at(".junie", "skills", "pr-summary"),
    library: at(".agents", "skills", "pr-summary"),
    notChosen: at(".agents", "skills", "lint-fix"),
  });

  await page.goto("/#/skills");
  await press(
    page,
    main(page).getByRole("link", { exact: true, name: "Sources" })
  );
  const addSource = page.getByRole("button", {
    exact: true,
    name: "Add source",
  });
  const adding = page.getByRole("dialog", { name: "Add source" });
  await openDialog(page, addSource, adding);
  await focus(
    page,
    adding.getByRole("textbox", { name: "Git URL or owner/name" })
  );
  await page.keyboard.type("northwind/skills");
  await page.keyboard.press("Enter");
  await expect(toasts(page).getByText(/^Added .*: 2 skills$/u)).toBeVisible();

  await press(
    page,
    page.getByRole("button", { exact: true, name: "Select lint-fix" }),
    "Space"
  );
  const bar = page.getByRole("toolbar", { name: "Selected skills" });
  await press(
    page,
    bar.getByRole("button", { exact: true, name: "Antigravity" }),
    "Space"
  );
  await press(page, bar.getByRole("button", { exact: true, name: "Add 1" }));
  await expect(toasts(page).getByText("Added 1 skill")).toBeVisible();
  expect(disk()).toEqual({
    antigravity: "nothing",
    claude: "symlink",
    junie: "folder",
    library: "folder",
    notChosen: "nothing",
  });

  const removing = page.getByRole("alertdialog", {
    name: "Remove pr-summary from this machine?",
  });
  await openDialog(
    page,
    page.getByRole("button", { exact: true, name: "Remove pr-summary" }),
    removing
  );
  await press(
    page,
    removing.getByRole("button", { exact: true, name: "Remove" })
  );
  await expect(
    toasts(page).getByText("Removed pr-summary skill")
  ).toBeVisible();
  expect(disk()).toEqual({
    antigravity: "nothing",
    claude: "nothing",
    junie: "nothing",
    library: "nothing",
    notChosen: "nothing",
  });

  const sourceGoing = page.getByRole("alertdialog", {
    name: "Remove northwind/skills?",
  });
  await openDialog(
    page,
    page
      .getByRole("region", { exact: true, name: "Source details" })
      .getByRole("button", { exact: true, name: "Remove" }),
    sourceGoing
  );
  await press(
    page,
    sourceGoing.getByRole("button", { exact: true, name: "Remove" })
  );
  await expect(toasts(page).getByText("Source removed")).toBeVisible();
  expect(journal(machine)).toEqual([]);
  await expectScreen(page, machine, "install.png");
});

test("fork a skill from a source and publish the fork", async ({
  machine,
  page,
}) => {
  await page.goto("/#/skills");
  await selectSkill(page, "pdf-forms");
  const forking = page.getByRole("dialog", { name: "Fork pdf-forms?" });
  await openDialog(
    page,
    skillPane(page, "pdf-forms").getByRole("button", {
      exact: true,
      name: "Fork",
    }),
    forking
  );
  await press(
    page,
    forking.getByRole("switch", { name: "Use a different name" }),
    "Space"
  );
  await focus(page, forking.getByRole("textbox", { name: "Name" }));
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("pdf-forms-house");
  await page.keyboard.press("Enter");
  const fork = skillPane(page, "pdf-forms-house");
  await expect(fork).toBeVisible();

  const publishing = page.getByRole("dialog", { name: "Publish changes" });
  await openDialog(
    page,
    fork.getByRole("button", { exact: true, name: "Publish" }),
    publishing
  );
  await press(
    page,
    publishing.getByRole("button", { exact: true, name: "Publish" })
  );
  await expect(publishing).toBeHidden();
  await expect(fork.getByRole("note", { name: "Not published" })).toBeHidden();
  expect(published(machine, "pdf-forms-house", "pdf-forms")).toBe(
    librarySkillMd(machine, "pdf-forms-house")
  );
  expect(journal(machine)).toEqual([]);
  await expectScreen(page, machine, "fork.png");
});

test("create a skill from the command palette and publish it", async ({
  machine,
  page,
}) => {
  await page.goto("/#/skills");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await openDialog(
    page,
    page.getByRole("button", { name: /^Search skills or run a command/u }),
    palette
  );
  await page.keyboard.type("Create skill");
  await page.keyboard.press("Enter");
  const creating = page.getByRole("dialog", { name: "Create skill" });
  await trapsFocus(page, creating);
  await focus(page, creating.getByRole("textbox", { name: "Name" }));
  await page.keyboard.type("triage-notes");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Sort incoming issues by area and urgency");
  await page.keyboard.press("Enter");
  const skill = skillPane(page, "triage-notes");
  await expect(skill).toBeVisible();

  const publishing = page.getByRole("dialog", { name: "Publish changes" });
  await openDialog(
    page,
    skill.getByRole("button", { exact: true, name: "Publish" }),
    publishing
  );
  await press(
    page,
    publishing.getByRole("button", { exact: true, name: "Publish" })
  );
  await expect(publishing).toBeHidden();
  await expect(skill.getByRole("note", { name: "Not published" })).toBeHidden();
  expect(published(machine, "triage-notes")).toBe(
    librarySkillMd(machine, "triage-notes")
  );
  expect(journal(machine)).toEqual([]);
  await expectScreen(page, machine, "publish.png");
});

test("import the skills no tool manages", async ({ machine, page }) => {
  // Each skill moves to the library; Claude Code's folder links to it, and Cursor, which reads
  // the library, keeps no copy.
  const imported = [
    ["claude-code", "git-bisect-helper"],
    ["claude-code", "team-conventions"],
    ["cursor", "tailwind-tokens"],
  ] as const;
  const disk = () =>
    imported.map(([agent, name]) => [
      onDisk(path.join(machine.home, agents[agent].skills, name)),
      onDisk(path.join(machine.home, ".agents", "skills", name)),
    ]);
  expect(disk()).toEqual([
    ["folder", "nothing"],
    ["folder", "nothing"],
    ["folder", "nothing"],
  ]);
  await page.goto("/#/skills");
  const list = page.getByRole("region", { name: "Skills list" });
  await press(
    page,
    list.getByRole("button", { exact: true, name: "Collapse all" })
  );
  const importing = page.getByRole("dialog", { name: /^Import \d+ skills?$/u });
  await openDialog(
    page,
    list.getByRole("button", { exact: true, name: "Import all" }),
    importing
  );
  await press(
    page,
    importing.getByRole("button", { exact: true, name: "Import" })
  );
  await press(
    page,
    importing.getByRole("button", { exact: true, name: "Done" })
  );
  await expect(importing).toBeHidden();
  expect(disk()).toEqual([
    ["symlink", "symlink"],
    ["symlink", "symlink"],
    ["nothing", "symlink"],
  ]);
  expect(journal(machine)).toEqual([]);
  await expectScreen(page, machine, "import.png");
});

/** Each main dialog, the route its opener is on, and its opener. */
const dialogs: [string, (page: Page) => Locator, (page: Page) => Locator][] = [
  [
    "sources",
    (page) => page.getByRole("button", { exact: true, name: "Add source" }),
    (page) => page.getByRole("dialog", { name: "Add source" }),
  ],
  [
    "sources",
    (page) =>
      page
        .getByRole("region", { exact: true, name: "Source details" })
        .getByRole("button", { exact: true, name: "Remove" }),
    (page) => page.getByRole("alertdialog", { name: /^Remove .*\?$/u }),
  ],
  [
    "skills",
    (page) =>
      page.getByRole("button", { name: /^Search skills or run a command/u }),
    (page) => page.getByRole("dialog", { name: "Command palette" }),
  ],
  [
    "skills",
    (page) =>
      page
        .getByRole("region", { name: "Skills list" })
        .getByRole("button", { exact: true, name: "Add" }),
    (page) => page.getByRole("dialog", { name: "Add skill" }),
  ],
  [
    "skills",
    (page) => main(page).getByRole("button", { name: /^\d+ updates?$/u }),
    (page) => page.getByRole("dialog", { name: "Updates available" }),
  ],
  [
    "skills/pdf-forms",
    (page) =>
      skillPane(page, "pdf-forms").getByRole("button", {
        exact: true,
        name: "Fork",
      }),
    (page) => page.getByRole("dialog", { name: "Fork pdf-forms?" }),
  ],
  [
    "skills/pdf-forms",
    (page) =>
      skillPane(page, "pdf-forms").getByRole("button", {
        exact: true,
        name: "See changes",
      }),
    (page) => page.getByRole("dialog", { name: "What's new" }),
  ],
  [
    "skills/standup-summary",
    (page) =>
      skillPane(page, "standup-summary").getByRole("button", {
        exact: true,
        name: "Publish",
      }),
    (page) => page.getByRole("dialog", { name: "Publish changes" }),
  ],
  [
    "skills/standup-summary",
    (page) =>
      skillPane(page, "standup-summary").getByRole("button", {
        exact: true,
        name: "Remove",
      }),
    (page) =>
      page.getByRole("alertdialog", {
        name: "Remove standup-summary from this machine?",
      }),
  ],
  [
    "settings",
    (page) => page.getByRole("button", { exact: true, name: "Run checks" }),
    (page) => page.getByRole("dialog"),
  ],
  [
    "settings",
    (page) =>
      page.getByRole("button", { exact: true, name: "Show activity log" }),
    (page) => page.getByRole("dialog", { name: "Activity log" }),
  ],
];

test("Escape gives the focus back to the control that opened each dialog", async ({
  machine,
  page,
}) => {
  for (const [route, opener, dialog] of dialogs) {
    // A new route only changes the hash, and WebKit's Tab stays on the page's body once the
    // control that had the focus is gone: each route starts with the focus on no control.
    // oxlint-disable-next-line no-await-in-loop -- one dialog at a time
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    });
    // oxlint-disable-next-line no-await-in-loop -- one dialog at a time
    await page.goto(`/#/${route}`);
    // oxlint-disable-next-line no-await-in-loop -- one dialog at a time
    await press(page, opener(page));
    // oxlint-disable-next-line no-await-in-loop -- one dialog at a time
    await expect(dialog(page)).toBeVisible();
    // oxlint-disable-next-line no-await-in-loop -- one dialog at a time
    await page.keyboard.press("Escape");
    // oxlint-disable-next-line no-await-in-loop -- one dialog at a time
    await expect(dialog(page)).toBeHidden();
    // oxlint-disable-next-line no-await-in-loop -- one dialog at a time
    await expect.soft(opener(page), route).toBeFocused();
  }
  await expectScreen(page, machine, "focus-back.png");
});
