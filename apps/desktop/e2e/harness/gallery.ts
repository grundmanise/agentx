// The app's screens and main dialogs, each a state a test opens on a page just loaded: the screen
// gallery photographs every one, and the axe check scans every one. A state names the presets it
// opens on: a screen on every preset of the gallery, a dialog that shows nothing of the machine on
// typical alone, and a dialog that needs a skill, an update or many agents where the preset has it.
import { readFileSync } from "node:fs";
import path from "node:path";

import type { Locator, Page } from "@playwright/test";

import type { PresetName } from "../presets/index.ts";
import { expect, scan } from "./serve.ts";
import type { Machine } from "./serve.ts";
import { openCreateSkillDialog, skillsHeader } from "./skills-header.ts";

export interface State {
  /** The state's name, which its screenshots carry, such as "skills". */
  name: string;
  presets: PresetName[];
  /** The route of the screen it opens on. */
  route: string;
  /** Opens the state from its screen and returns its screen or dialog once its content shows. */
  open: (page: Page, preset: PresetName) => Promise<Locator>;
  /** What changes from run to run in the state beyond what every state hides. */
  mask?: (page: Page) => Locator[];
  /** The product bug that keeps the state from opening, by browser project. */
  fails?: Partial<Record<string, string>>;
}

export interface WindowSize {
  width: number;
  height: number;
}

const tauriConfig = readFileSync(
  path.join(import.meta.dirname, "..", "..", "src-tauri", "tauri.conf.json"),
  "utf-8"
);

/** A whole number tauri.conf.json gives its window under key. */
const windowSetting = (key: string): number => {
  const value = new RegExp(`"${key}":\\s*(?<value>\\d+)`, "u").exec(tauriConfig)
    ?.groups?.value;
  if (value === undefined) {
    throw new Error(`tauri.conf.json names no ${key}`);
  }
  return Number(value);
};

/** The smallest window the app allows, from tauri.conf.json. */
export const smallestWindow: WindowSize = {
  height: windowSetting("minHeight"),
  width: windowSetting("minWidth"),
};

/** The window sizes each state is photographed at: a common laptop's and the app's smallest. */
export const windowSizes: WindowSize[] = [
  { height: 720, width: 1280 },
  smallestWindow,
];

export const gallery: PresetName[] = ["empty", "typical", "heavy"];

/** Waits for the page's first inventory, and on a machine with updates for the launch's check. */
export const launched = async (page: Page, machine: Machine) => {
  const inventory = await scan(machine);
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav).toBeVisible();
  const updates = inventory.library.filter(
    (skill) => skill.candidate !== undefined
  ).length;
  if (updates > 0) {
    await expect(
      nav.getByRole("button", {
        name: `${updates} update${updates === 1 ? "" : "s"}`,
      })
    ).toBeVisible();
  }
};

/** What changes from run to run on any state beyond what expectScreen hides: the machine's id, a store's size and serve's port. */
export const unstable = (page: Page): Locator[] => [
  page.getByText(/^[\da-f]{32}$/u),
  page.getByText(/^\d+(?:\.\d+)? (?:B|KiB|MiB|GiB)$/u),
  page.getByText(/ws:\/\/127\.0\.0\.1:\d+/u),
];

const screen = (name: string, route: string, title: string): State => ({
  name,
  open: async (page) => {
    const heading = page.getByRole("heading", {
      exact: true,
      level: 1,
      name: title,
    });
    await expect(heading).toBeVisible();
    return page.getByRole("main");
  },
  presets: gallery,
  route,
});

/** Waits for the page's animations that end, such as a fade in, to end. */
export const animationsEnded = async (page: Page) => {
  await page.evaluate(async () => {
    await Promise.all(
      document
        .getAnimations()
        .filter(
          (animation) =>
            animation.effect?.getComputedTiming().endTime !==
            Number.POSITIVE_INFINITY
        )
        .map(async (animation) => {
          await animation.finished.catch(() => null);
        })
    );
  });
};

const opened = async (dialog: Locator) => {
  await expect(dialog).toBeVisible();
  await animationsEnded(dialog.page());
  return dialog;
};

/** The detail pane of the skill a state's route selects. */
const skillPane = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Skill details" })
    .getByRole("article", { name });

/** Typical's and heavy's skill from a source, which Fork forks. */
const forked: Partial<Record<PresetName, string>> = {
  heavy: "api-convert",
  typical: "pdf-forms",
};

export const states: State[] = [
  screen("skills", "skills", "Skills"),
  screen("sources", "sources", "Sources"),
  screen("agents", "agents", "Agents"),
  screen("mcp-servers", "servers", "MCP servers"),
  screen("plugins", "plugins", "Plugins"),
  screen("settings", "settings", "Settings"),
  {
    name: "command-palette",
    open: async (page) => {
      await page
        .getByRole("button", { name: /^Search skills or run a command/u })
        .click();
      return await opened(
        page.getByRole("dialog", { name: "Command palette" })
      );
    },
    presets: gallery,
    route: "skills",
  },
  {
    name: "run-checks",
    open: async (page) => {
      await page
        .getByRole("button", { exact: true, name: "Run checks" })
        .click();
      const dialog = page.getByRole("dialog");
      const checks = dialog.getByRole("list", { name: "Checks" });
      await expect(checks.getByRole("listitem")).not.toHaveCount(0);
      await expect(
        checks.getByRole("listitem").filter({ hasNotText: /^Passed: /u })
      ).toHaveCount(0);
      return dialog;
    },
    presets: gallery,
    route: "settings",
  },
  {
    mask: (page) => [
      page.getByRole("list", { name: "Activity log lines" }),
      page.getByText(/ of 500 lines kept/u),
    ],
    name: "activity-log",
    open: async (page) => {
      await page
        .getByRole("button", { exact: true, name: "Show activity log" })
        .click();
      return await opened(page.getByRole("dialog", { name: "Activity log" }));
    },
    presets: ["typical"],
    route: "settings",
  },
  {
    name: "add-skill",
    open: async (page) => {
      await skillsHeader(page)
        .getByRole("button", { exact: true, name: "Add" })
        .click();
      return await opened(page.getByRole("dialog", { name: "Add skill" }));
    },
    presets: ["typical"],
    route: "skills",
  },
  {
    name: "create-skill",
    open: async (page) => {
      await openCreateSkillDialog(page);
      return await opened(page.getByRole("dialog", { name: "Create skill" }));
    },
    presets: ["typical"],
    route: "skills",
  },
  {
    name: "add-source",
    open: async (page) => {
      await page
        .getByRole("button", { exact: true, name: "Add source" })
        .click();
      return await opened(page.getByRole("dialog", { name: "Add source" }));
    },
    presets: ["typical"],
    route: "sources",
  },
  {
    name: "updates",
    open: async (page) => {
      await page
        .getByRole("navigation", { name: "Main" })
        .getByRole("button", { name: /^\d+ updates?$/u })
        .click();
      return await opened(
        page.getByRole("dialog", { name: "Updates available" })
      );
    },
    presets: ["typical"],
    route: "skills",
  },
  {
    name: "whats-new",
    open: async (page) => {
      await skillPane(page, "pdf-forms")
        .getByRole("button", { exact: true, name: "See changes" })
        .click();
      const sheet = page.getByRole("dialog", { name: "What's new" });
      await expect(
        sheet.getByRole("region", { name: "Changes to SKILL.md" })
      ).toBeVisible();
      return sheet;
    },
    presets: ["typical"],
    route: "skills/pdf-forms",
  },
  {
    name: "publish",
    open: async (page) => {
      await skillPane(page, "standup-summary")
        .getByRole("button", { exact: true, name: "Publish" })
        .click();
      return await opened(
        page.getByRole("dialog", { name: "Publish changes" })
      );
    },
    presets: ["typical"],
    route: "skills/standup-summary",
  },
  {
    name: "fork",
    open: async (page, preset) => {
      const name = forked[preset] ?? "";
      // The filter lists the skill alone, so the list behind the dialog sits in one place.
      await page
        .getByRole("searchbox", { name: "Filter skills by name" })
        .fill(name);
      await page
        .getByRole("navigation", { name: "Skills" })
        .getByRole("button", { exact: true, name })
        .click();
      await skillPane(page, name)
        .getByRole("button", { exact: true, name: "Fork" })
        .click();
      return await opened(page.getByRole("dialog", { name: `Fork ${name}?` }));
    },
    presets: ["typical", "heavy"],
    route: "skills",
  },
  {
    name: "import",
    open: async (page) => {
      const header = skillsHeader(page);
      await header
        .getByRole("button", { exact: true, name: "Collapse all" })
        .click();
      await header
        .getByRole("button", { exact: true, name: "Import all" })
        .click();
      return await opened(
        page.getByRole("dialog", { name: /^Import \d+ skills?$/u })
      );
    },
    presets: ["typical", "heavy"],
    route: "skills",
  },
  {
    fails: {
      webkit:
        "WebKit lays the toolbar's more agents button under Add, so no click reaches it",
    },
    name: "where-to-install",
    open: async (page) => {
      // Heavy installs all but the last ten skills of lattice-ops/ops-skills.
      await page
        .getByRole("group", { name: "Sources" })
        .getByRole("button", { exact: true, name: "lattice-ops/ops-skills" })
        .click();
      await page.getByRole("checkbox", { name: /^Select all/u }).check();
      // A click while the toolbar slides in scrolls the list by a few pixels.
      await animationsEnded(page);
      await page
        .getByRole("toolbar", { name: "Selected skills" })
        .getByRole("button", { name: /^\d+ more agents/u })
        .click({ timeout: 10_000 });
      return await opened(
        page.getByRole("dialog", { name: "Where to install" })
      );
    },
    presets: ["heavy"],
    route: "sources",
  },
];
