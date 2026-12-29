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
  launchPassed,
  onDisk,
  sourceRepo,
  test,
  toastGone,
} from "../harness/serve.ts";
import type { Machine } from "../harness/serve.ts";
import { agents } from "../presets/agents.ts";

test.use({ preset: "typical" });

const isFocused = async (target: Locator) =>
  await target.evaluate((element) => element === document.activeElement);

/** Presses key, Tab unless named, until target has the focus, as a person tabs to a control. */
const focus = async (page: Page, target: Locator, key = "Tab") => {
  await launchPassed(page);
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

/** Waits for the toasts to go, so that a screenshot shows the screen as it stays. */
const toastsGone = async (page: Page) => {
  await toastGone(toasts(page).getByRole("listitem").first());
  await expect(toasts(page).getByRole("listitem")).toHaveCount(0);
};
const main = (page: Page) => page.getByRole("navigation", { name: "Main" });
const skillPane = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Skill details" })
    .getByRole("article", { name });

/**
 * Moves the Skills list's selection down with j until name is selected, one key at a time, each
 * after the pane shows the skill the key before selected.
 */
const selectSkill = async (page: Page, name: string) => {
  await launchPassed(page);
  const shown = page
    .getByRole("region", { name: "Skill details" })
    .getByRole("article");
  for (let presses = 0; presses < 40; presses += 1) {
    // oxlint-disable-next-line no-await-in-loop -- one key at a time
    const selected = await shown.getAttribute("aria-label");
    if (selected === name) {
      break;
    }
    // oxlint-disable-next-line no-await-in-loop -- one key at a time
    await page.keyboard.press("j");
    // oxlint-disable-next-line no-await-in-loop -- one key at a time
    await expect(shown).not.toHaveAttribute("aria-label", selected ?? "");
  }
  await expect(skillPane(page, name)).toBeVisible();
};

/** The SKILL.md of a skill published to the user's own source, in its folder skills/<name>. */
const published = (machine: Machine, name: string) =>
  execFileSync(
    "git",
    [
      `--git-dir=${path.join(machine.remotes, "example-dev", "own-skills.git")}`,
      "show",
      `main:skills/${name}/SKILL.md`,
    ],
    { encoding: "utf-8" }
  );

const librarySkillMd = (machine: Machine, name: string) =>
  readFileSync(
    path.join(machine.home, ".agentx", "skills", name, "SKILL.md"),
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
    library: at(".agentx", "skills", "pr-summary"),
    notChosen: at(".agentx", "skills", "lint-fix"),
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
  await expect(
    toasts(page).getByText("Added northwind/skills source")
  ).toBeVisible();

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
    page.getByRole("button", { name: /^Remove pr-summary, Added/u }),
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
  await toastsGone(page);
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

  const publishing = page.getByRole("dialog", {
    name: "Publish pdf-forms-house",
  });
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
  await expect(
    fork.getByRole("note", { name: "Only on this machine" })
  ).toBeHidden();
  expect(published(machine, "pdf-forms-house")).toBe(
    librarySkillMd(machine, "pdf-forms-house")
  );
  expect(journal(machine)).toEqual([]);
  await toastsGone(page);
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

  const publishing = page.getByRole("dialog", { name: "Publish triage-notes" });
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
  await expect(
    skill.getByRole("note", { name: "Only on this machine" })
  ).toBeHidden();
  expect(published(machine, "triage-notes")).toBe(
    librarySkillMd(machine, "triage-notes")
  );
  expect(journal(machine)).toEqual([]);
  await toastsGone(page);
  await expectScreen(page, machine, "publish.png");
});

test("import the skills no tool manages", async ({ machine, page }) => {
  // Each skill in Claude Code's folder moves to the library, and the folder links to it. Cursor
  // sees what Universal holds and has no placement of its own, so its folder goes and Universal
  // links to the library instead.
  const imported = [
    ["claude-code", "git-bisect-helper"],
    ["claude-code", "team-conventions"],
    ["cursor", "tailwind-tokens"],
  ] as const;
  const disk = () =>
    imported.map(([agent, name]) => [
      onDisk(path.join(machine.home, agents[agent].skills, name)),
      onDisk(path.join(machine.home, ".agentx", "skills", name)),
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
    ["symlink", "folder"],
    ["symlink", "folder"],
    ["nothing", "folder"],
  ]);
  expect(journal(machine)).toEqual([]);
  await toastsGone(page);
  await expectScreen(page, machine, "import.png");
});

interface Dialog {
  name: string;
  /** The route of the screen its opener is on. */
  route: string;
  opener: (page: Page) => Locator;
  dialog: (page: Page) => Locator;
}

const dialogs: Dialog[] = [
  {
    dialog: (page) => page.getByRole("dialog", { name: "Add source" }),
    name: "Add source",
    opener: (page) =>
      page.getByRole("button", { exact: true, name: "Add source" }),
    route: "sources",
  },
  {
    dialog: (page) => page.getByRole("alertdialog", { name: /^Remove .*\?$/u }),
    name: "Remove source",
    opener: (page) =>
      page
        .getByRole("region", { exact: true, name: "Source details" })
        .getByRole("button", { exact: true, name: "Remove" }),
    route: "sources",
  },
  {
    dialog: (page) => page.getByRole("dialog", { name: "Command palette" }),
    name: "the command palette",
    opener: (page) =>
      page.getByRole("button", { name: /^Search skills or run a command/u }),
    route: "skills",
  },
  {
    dialog: (page) => page.getByRole("dialog", { name: "Add skill" }),
    name: "Add skill",
    opener: (page) =>
      page
        .getByRole("region", { name: "Skills list" })
        .getByRole("button", { exact: true, name: "Add" }),
    route: "skills",
  },
  {
    dialog: (page) => page.getByRole("dialog", { name: "Updates available" }),
    name: "Updates available",
    opener: (page) =>
      main(page).getByRole("button", { name: /^\d+ updates?$/u }),
    route: "skills",
  },
  {
    dialog: (page) => page.getByRole("dialog", { name: "Fork pdf-forms?" }),
    name: "Fork",
    opener: (page) =>
      skillPane(page, "pdf-forms").getByRole("button", {
        exact: true,
        name: "Fork",
      }),
    route: "skills/pdf-forms",
  },
  {
    dialog: (page) => page.getByRole("dialog", { name: "What's new" }),
    name: "What's new",
    opener: (page) =>
      skillPane(page, "pdf-forms").getByRole("button", {
        exact: true,
        name: "See changes",
      }),
    route: "skills/pdf-forms",
  },
  {
    dialog: (page) => page.getByRole("dialog", { name: "Publish changes" }),
    name: "Publish changes",
    opener: (page) =>
      skillPane(page, "standup-summary").getByRole("button", {
        exact: true,
        name: "Publish",
      }),
    route: "skills/standup-summary",
  },
  {
    dialog: (page) =>
      page.getByRole("alertdialog", {
        name: "Remove standup-summary from this machine?",
      }),
    name: "Remove skill",
    opener: (page) =>
      skillPane(page, "standup-summary").getByRole("button", {
        exact: true,
        name: "Remove",
      }),
    route: "skills/standup-summary",
  },
  {
    dialog: (page) => page.getByRole("dialog"),
    name: "Run checks",
    opener: (page) =>
      page.getByRole("button", { exact: true, name: "Run checks" }),
    route: "settings",
  },
  {
    dialog: (page) => page.getByRole("dialog", { name: "Activity log" }),
    name: "the activity log",
    opener: (page) =>
      page.getByRole("button", { exact: true, name: "Show activity log" }),
    route: "settings",
  },
];

for (const { dialog, name, opener, route } of dialogs) {
  test(`Escape on ${name} gives the focus back to the control that opened it`, async ({
    page,
  }) => {
    await page.goto(`/#/${route}`);
    await press(page, opener(page));
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toBeHidden();
    await expect(opener(page)).toBeFocused();
  });
}
