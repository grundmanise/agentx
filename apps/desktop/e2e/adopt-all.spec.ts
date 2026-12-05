// Importing unmanaged skills all at once: the Import skills row of Settings, one button per tool,
// and the Unmanaged group's Import all, both opening the import dialog. Before the run the dialog
// lists the skills by origin, open, with the ones `skill import` cannot take under them; while
// `skill import --all` (or `--from <tool> --all`) runs, the list stays and the footer counts over a
// bar; once it ended, the same groups count what they imported and mark each skill, with why under
// the ones that failed. A run that fails as a whole says why in the dialog.
import type { Locator, Page } from "@playwright/test";

import {
  allNames,
  allRun,
  allUnreachableRun,
  allUnreachableWarnings,
  allWarnings,
  inventoryWith,
  LOOSE,
  MOVED,
  skillsCliNames,
  skillsCliNoneRun,
  skillsCliRun,
  skillsCliWarnings,
  skillshareNames,
  skillshareRun,
} from "./fixtures/adopt-all.ts";
import { filesOf, registerShowReads } from "./fixtures/skills.ts";
import { expect, test } from "./harness/cli.ts";
import type { MockCli } from "./harness/cli.ts";

const list = (page: Page) => page.getByRole("navigation", { name: "Skills" });
const unmanaged = (page: Page) =>
  list(page).getByRole("region", { name: /^UNMANAGED/u });
const pane = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Skill details" })
    .getByRole("article", { name });
const settingsSection = (page: Page) =>
  page.getByRole("region", { exact: true, name: "Hub" });
const dialog = (page: Page) => page.getByRole("dialog");
/** The headers of the dialog's groups, each read as its caption, then its count. */
const headers = (where: Locator) =>
  where.getByRole("region", { name: "Skills" }).getByRole("button");
const group = (where: Locator, name: string) =>
  where
    .getByRole("region", { name: "Skills" })
    .getByRole("region", { exact: true, name });
/** A group's header, which folds and opens it. */
const toggle = (where: Locator, name: string) =>
  group(where, name).getByRole("button");
/** A group's rows, each read as the skill's name, where it is from, then any reason. */
const rows = (where: Locator, name: string) =>
  group(where, name).getByRole("listitem");
/** A group's rows marked `mark`: imported or not. */
const marked = (where: Locator, name: string, mark: string) =>
  rows(where, name).getByTitle(mark, { exact: true });
/** The mark of a group's header, by what it says: all, none or some of its skills imported. */
const groupMark = (where: Locator, name: string, mark: string) =>
  toggle(where, name).getByTitle(mark, { exact: true });
const status = (where: Locator) => where.getByRole("status");
const bar = (where: Locator) => where.getByRole("progressbar");

/**
 * The command lines the screens ran: everything but the launch and the pane's reads,
 * and the read of the store's size Settings runs as it shows.
 */
const ran = (cli: MockCli) =>
  cli.commands.filter(
    (l) =>
      !["version", "doctor", "machine"].includes(l[0] ?? "") &&
      l.slice(0, 2).join(" ") !== "skill show"
  );

/** Registers the reads the Skills screen runs for the skills it may select. */
const registerReads = (cli: MockCli) => {
  registerShowReads(cli);
  for (const name of [...skillsCliNames, ...skillshareNames, "legacy"]) {
    cli.register(["skill", "show", name], { events: filesOf(name) });
  }
};

/** Opens the Skills screen on the machine with skills of both tools to adopt. */
const openSkills = async (cli: MockCli, page: Page, path = "/#/skills") => {
  cli.onServeStart({ events: [inventoryWith()] });
  registerReads(cli);
  await page.goto(path);
  await expect(page.getByRole("heading", { name: "Skills" })).toBeVisible();
  await expect(list(page).getByRole("region").first()).toBeVisible();
};

/** Opens Settings on that machine, with `managed` adopted already. */
const openSettings = async (
  cli: MockCli,
  page: Page,
  managed: string[] = []
) => {
  cli.onServeStart({ events: [inventoryWith(managed)] });
  await page.goto("/#/settings");
  await expect(settingsSection(page)).toBeVisible();
};

/** The inventory that follows a run that adopted `managed`. */
const afterRun = async (cli: MockCli, managed: string[]) => {
  await expect.poll(() => cli.requestIds.length).toBeGreaterThan(0);
  await cli.serveEmit([inventoryWith(managed)]);
};

const logsOf = (messages: string[]) =>
  messages.map((message) => ({ level: "warn" as const, message }));

/** Why legacy can't be imported, as its row says it. */
const legacyRow =
  "legacyLibraryA symlink to /home/me/work/legacy. To import it, move that folder to /home/me/.agents/skills/legacy.";

test.describe("Import skills in the Hub card of Settings", () => {
  test("has a button for each tool that has skills to adopt", async ({
    cli,
    page,
  }) => {
    await openSettings(cli, page);
    await expect(
      settingsSection(page).getByRole("button", { name: /^Import from/u })
    ).toHaveText(["Import from Skills CLI", "Import from Skillshare"]);
  });

  test("shows only the tool that has skills to adopt", async ({
    cli,
    page,
  }) => {
    await openSettings(cli, page, skillshareNames);
    await expect(
      settingsSection(page).getByRole("button", { name: /^Import from/u })
    ).toHaveText(["Import from Skills CLI"]);
  });

  test("keeps its line when no tool has skills to adopt", async ({
    cli,
    page,
  }) => {
    await openSettings(cli, page, [...skillsCliNames, ...skillshareNames]);
    const section = settingsSection(page);
    await expect(section).toContainText(
      "Let agentx manage the skills another tool installed."
    );
    await expect(section).toContainText(
      "No skills from the Skills CLI or Skillshare to import"
    );
  });

  test("the dialog lists the tool's skills open, the one it can't take with why, and Escape closes it", async ({
    cli,
    page,
  }) => {
    await openSettings(cli, page);
    await settingsSection(page)
      .getByRole("button", { name: "Import from Skills CLI" })
      .click();
    const open = dialog(page);
    await expect(open).toHaveAccessibleName("Import 3 skills");
    await expect(headers(open)).toHaveText([
      "Skills CLI3",
      "Can't be imported1",
    ]);
    // Every group starts open; the warning on edits shows in a tool's group.
    await expect(rows(open, "Skills CLI")).toHaveText([
      "Custom edits to these skills will be lost.",
      "commit-stylevercel/skills",
      "deck-outlinevercel/skills",
      "scratchvercel/skills",
    ]);
    await expect(rows(open, "Can't be imported")).toHaveText([legacyRow]);
    // One button, Import: no Cancel.
    await expect(open.getByRole("button", { name: "Cancel" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(open).toHaveCount(0);
  });

  test("the dialog for one skill says so", async ({ cli, page }) => {
    await openSettings(cli, page, ["api-docs"]);
    await settingsSection(page)
      .getByRole("button", { name: "Import from Skillshare" })
      .click();
    const open = dialog(page);
    await expect(open).toHaveAccessibleName("Import 1 skill");
    await expect(rows(open, "Skillshare")).toHaveText([
      "Custom edits to these skills will be lost.",
      "frontend__uiteam/skills",
    ]);
  });

  test("Import runs in the dialog: the list stays while it runs, then each skill is marked", async ({
    cli,
    page,
  }) => {
    await openSettings(cli, page);
    const run = cli.register(
      ["skill", "import", "--from", "skills-cli", "--all"],
      {
        events: skillsCliRun,
        exitCode: 5,
        // The fetch of the source, then deck-outline's first two steps.
        holdAfter: 3,
        logs: logsOf(skillsCliWarnings),
      }
    );
    await settingsSection(page)
      .getByRole("button", { name: "Import from Skills CLI" })
      .click();
    const open = dialog(page);
    // A group folded before the run stays folded after it.
    await toggle(open, "Can't be imported").click();
    const adopt = open.getByRole("button", { exact: true, name: "Import" });
    // The dialog keeps its size, and its button its width, through the three phases.
    const sizes = async () => {
      const box = await open.boundingBox();
      const button = await open
        .getByRole("button", { name: /^(?:Import|Done)$/u })
        .boundingBox();
      return [box?.width, box?.height, button?.width];
    };
    const before = await sizes();
    await adopt.click();
    await run.started;
    await expect(status(open)).toHaveText("Importing 1 of 3");
    await expect(bar(open)).toBeVisible();
    // The list is as it was before the run.
    await expect(headers(open)).toHaveText([
      "Skills CLI3",
      "Can't be imported1",
    ]);
    await expect(rows(open, "Skills CLI")).toHaveCount(4);
    await expect(adopt).toBeDisabled();
    await expect(adopt).toHaveAttribute("aria-busy", "true");
    expect(await sizes()).toEqual(before);
    // Nothing closes it while it runs.
    await page.keyboard.press("Escape");
    await expect(open).toBeVisible();
    // The button behind it, hidden by the dialog, waits too.
    await expect(
      page
        .getByRole("region", {
          exact: true,
          includeHidden: true,
          name: "Hub",
        })
        .getByRole("button", {
          includeHidden: true,
          name: "Import from Skillshare",
        })
    ).toBeDisabled();

    run.release();
    await expect(status(open)).toHaveText("Imported 2 of 3");
    await expect(bar(open)).toHaveAttribute("aria-valuenow", "67");
    // The same groups, each counting what it imported, and each skill marked.
    await expect(headers(open)).toHaveText([
      "Skills CLI2 of 3",
      "Can't be imported1",
    ]);
    await expect(
      groupMark(open, "Skills CLI", "Some not imported")
    ).toBeVisible();
    // The row shows the source, so the reason does not repeat it.
    await expect(rows(open, "Skills CLI")).toHaveText([
      "commit-stylevercel/skillsNo longer in source.",
      "deck-outlinevercel/skills",
      "scratchvercel/skills",
    ]);
    await expect(marked(open, "Skills CLI", "Not imported")).toHaveCount(1);
    await expect(marked(open, "Skills CLI", "Imported")).toHaveCount(2);
    await expect(rows(open, "Can't be imported")).toHaveCount(0);
    await expect(
      groupMark(open, "Can't be imported", "None imported")
    ).toBeVisible();
    expect(await sizes()).toEqual(before);
    // The warnings about skills the groups say already; none is repeated.
    await expect(open.getByRole("paragraph")).toHaveCount(0);
    await open.getByRole("button", { name: "Done" }).click();
    await expect(open).toHaveCount(0);
    expect(ran(cli)).toEqual([
      ["skill", "import", "--from", "skills-cli", "--all", "--json"],
    ]);
  });

  test("a tool's button goes once its skills are imported", async ({
    cli,
    page,
  }) => {
    await openSettings(cli, page);
    cli.register(["skill", "import", "--from", "skillshare", "--all"], {
      events: skillshareRun,
    });
    await settingsSection(page)
      .getByRole("button", { name: "Import from Skillshare" })
      .click();
    const open = dialog(page);
    await open.getByRole("button", { exact: true, name: "Import" }).click();
    await expect(status(open)).toHaveText("Imported 2 of 2");
    await expect(headers(open)).toHaveText(["Skillshare2 of 2"]);
    await expect(groupMark(open, "Skillshare", "All imported")).toBeVisible();
    await open.getByRole("button", { name: "Done" }).click();
    await afterRun(cli, skillshareNames);
    await expect(
      settingsSection(page).getByRole("button", { name: /^Import from/u })
    ).toHaveText(["Import from Skills CLI"]);
  });

  test("a run that imports none says so in the dialog", async ({
    cli,
    page,
  }) => {
    await openSettings(cli, page);
    cli.register(["skill", "import", "--from", "skills-cli", "--all"], {
      events: skillsCliNoneRun,
      exitCode: 5,
    });
    await settingsSection(page)
      .getByRole("button", { name: "Import from Skills CLI" })
      .click();
    const open = dialog(page);
    await open.getByRole("button", { exact: true, name: "Import" }).click();
    await expect(status(open)).toHaveText("Imported 0 of 3");
    await expect(groupMark(open, "Skills CLI", "None imported")).toBeVisible();
    await expect(rows(open, "Skills CLI")).toHaveText([
      "commit-stylevercel/skillsNo longer in source.",
      "deck-outlinevercel/skillsNo longer in source.",
      "scratchvercel/skillsNo longer in source.",
    ]);
  });

  test("a run that fails before any skill says why in the dialog and keeps the list", async ({
    cli,
    page,
  }) => {
    await openSettings(cli, page);
    cli.register(["skill", "import", "--from", "skillshare", "--all"], {
      events: [
        {
          hint: "fix the file, or move it aside",
          message: "the store of Skillshare is not JSON",
          type: "error",
        },
      ],
      exitCode: 10,
    });
    await settingsSection(page)
      .getByRole("button", { name: "Import from Skillshare" })
      .click();
    const open = dialog(page);
    await open.getByRole("button", { exact: true, name: "Import" }).click();
    await expect(open.getByRole("alert")).toHaveText(
      "The store of Skillshare is not JSON. Fix the file, or move it aside."
    );
    await expect(headers(open)).toHaveText(["Skillshare2"]);
    await expect(status(open)).toHaveCount(0);
    await open.getByRole("button", { name: "Done" }).click();
    await expect(open).toHaveCount(0);
  });
});

test.describe("Import all in the Unmanaged header", () => {
  test("covers every unmanaged skill, by origin, in one run", async ({
    cli,
    page,
  }) => {
    await openSkills(cli, page);
    const run = cli.register(["skill", "import", "--all"], {
      events: allRun,
      exitCode: 5,
      // notes, imported as it is; the fetch of both sources; deck-outline's first step.
      holdAfter: 4,
      logs: logsOf(allWarnings),
    });
    await unmanaged(page).getByRole("button", { name: "Import all" }).click();
    const open = dialog(page);
    await expect(open).toHaveAccessibleName(`Import ${allNames.length} skills`);
    await expect(headers(open)).toHaveText([
      "Skills CLI3",
      "Skillshare2",
      "Other1",
      "Can't be imported1",
    ]);
    // A skill no tool recorded keeps its files, so its group has no warning on edits.
    await expect(rows(open, "Other")).toHaveText([`${LOOSE}Cursor`]);
    await open.getByRole("button", { exact: true, name: "Import" }).click();
    await run.started;
    await expect(status(open)).toHaveText("Importing 2 of 6");
    run.release();
    await expect(status(open)).toHaveText("Imported 5 of 6");
    await expect(headers(open)).toHaveText([
      "Skills CLI2 of 3",
      "Skillshare2 of 2",
      "Other1 of 1",
      "Can't be imported1",
    ]);
    await expect(rows(open, "Skills CLI")).toHaveText([
      `${MOVED}vercel/skillsNo longer in source.`,
      "deck-outlinevercel/skills",
      "scratchvercel/skills",
    ]);
    await expect(rows(open, "Skillshare")).toHaveText([
      "api-docsteam/skills",
      "frontend__uiteam/skills",
    ]);
    await expect(rows(open, "Other")).toHaveText([`${LOOSE}Cursor`]);
    await open.getByRole("button", { name: "Done" }).click();
    await expect(open).toHaveCount(0);
    expect(ran(cli)).toEqual([["skill", "import", "--all", "--json"]]);
  });

  test("says why under each skill it failed", async ({ cli, page }) => {
    await openSkills(cli, page);
    cli.register(["skill", "import", "--all"], {
      events: allUnreachableRun,
      exitCode: 5,
      logs: logsOf(allUnreachableWarnings),
    });
    await unmanaged(page).getByRole("button", { name: "Import all" }).click();
    const open = dialog(page);
    await open.getByRole("button", { exact: true, name: "Import" }).click();
    await expect(status(open)).toHaveText("Imported 2 of 6");
    await expect(headers(open)).toHaveText([
      "Skills CLI2 of 3",
      "Skillshare0 of 2",
      "Other0 of 1",
      "Can't be imported1",
    ]);
    await expect(
      groupMark(open, "Skills CLI", "Some not imported")
    ).toBeVisible();
    await expect(groupMark(open, "Skillshare", "None imported")).toBeVisible();
    await expect(rows(open, "Skillshare")).toHaveText([
      "api-docsteam/skillsCouldn't reach source.",
      "frontend__uiteam/skillsCouldn't reach source.",
    ]);
    // Any other reason shows in the CLI's words.
    await expect(rows(open, "Other")).toHaveText([
      `${LOOSE}CursorIts folder changed while it was read.`,
    ]);
    await expect(open.getByRole("alert")).toHaveCount(0);
  });

  test("a skill the run could not import keeps its note and details on its own detail pane", async ({
    cli,
    page,
  }) => {
    await openSkills(cli, page, `/#/skills/${MOVED}`);
    cli.register(["skill", "import", "--all"], {
      events: allRun,
      exitCode: 5,
    });
    await unmanaged(page).getByRole("button", { name: "Import all" }).click();
    const open = dialog(page);
    await open.getByRole("button", { exact: true, name: "Import" }).click();
    await expect(status(open)).toHaveText("Imported 5 of 6");
    await open.getByRole("button", { name: "Done" }).click();
    await afterRun(cli, ["deck-outline", "scratch", ...skillshareNames]);
    const article = pane(page, MOVED);
    await expect(
      article.getByRole("note", { name: "Added by Skills CLI" })
    ).toBeVisible();
    const details = article.getByRole("region", { name: "Details" });
    await expect(details.getByRole("term")).toHaveText([
      "Found at",
      "Installed by",
    ]);
  });
});
