// Importing unmanaged skills all at once: Import in the Import skills row of Settings and Import all
// in the Unmanaged group's header, both opening the import dialog. Before the run the dialog lists the
// skills by origin, open, with the ones `skill import` cannot take under them; while
// `skill import --all` runs, the list stays and the footer counts over a bar; once it ended, the same groups count what they imported and mark each skill, with why under
// the ones that failed. A run that fails as a whole says why in the dialog. Folders dropped on the
// window first run `skill import --dry-run <folder>...`, which the same dialog shows; Add runs
// `skill import <folder>...` and the dialog follows it from its second phase, and Cancel runs nothing.
import type { Locator, Page } from "@playwright/test";

import type { FolderImportEvent } from "#/cli/events.gen.ts";

import {
  allNames,
  allRun,
  allUnreachableRun,
  allUnreachableWarnings,
  allWarnings,
  inventoryWith,
  LOOSE,
  MOVED,
  nothingToImport,
  RENAMED,
  renamedInventory,
  TAKEN,
  renamedRun,
  skillsCliNames,
  skillshareNames,
} from "./fixtures/adopt-all.ts";
import { filesOf, registerShowReads } from "./fixtures/skills.ts";
import { expect, test } from "./harness/cli.ts";
import type { InlineEvent, MockCli } from "./harness/cli.ts";

const list = (page: Page) => page.getByRole("navigation", { name: "Skills" });
const unmanaged = (page: Page) =>
  list(page).getByRole("region", { name: /^UNMANAGED/u });
const pane = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Skill details" })
    .getByRole("article", { name });
const settingsSection = (page: Page) =>
  page.getByRole("region", { exact: true, name: "Skills" });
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
/** The rows listed first with no header: dropped folders' skills nothing special happens to. */
const ungrouped = (where: Locator) =>
  where
    .getByRole("region", { name: "Skills" })
    .getByRole("list")
    .first()
    .getByRole("listitem");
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

/** A warning about a skill's placement, which names no skill of the dialog. */
const placementWarning =
  "/home/me/.claude/skills/deck-outline is a link of your own and was kept; no placement was made for claude-code";

/** Why legacy can't be imported, as its row says it. */
const legacyRow =
  "legacyLibraryA symlink to /home/me/work/legacy. To import it, move that folder to /home/me/.agents/skills/legacy.";

test.describe("Import in the Skills card of Settings", () => {
  test("lists every unmanaged skill by origin, open, the one it can't take with why, and Escape closes it", async ({
    cli,
    page,
  }) => {
    await openSettings(cli, page);
    await settingsSection(page)
      .getByRole("button", { exact: true, name: "Import" })
      .click();
    const open = dialog(page);
    await expect(open).toHaveAccessibleName(`Import ${allNames.length} skills`);
    await expect(headers(open)).toHaveText([
      "Skills CLI3",
      "Skillshare2",
      "Other1",
      "Can't be imported1",
    ]);
    // Every group starts open; the warning on edits shows in a tool's group.
    await expect(rows(open, "Skills CLI")).toHaveText([
      "Custom edits to these skills will be lost.",
      "commit-stylevercel/skills",
      "deck-outlinevercel/skills",
      "scratchvercel/skills",
    ]);
    await expect(rows(open, "Other")).toHaveText([`${LOOSE}Cursor`]);
    await expect(rows(open, "Can't be imported")).toHaveText([legacyRow]);
    // One button, Import: no Cancel.
    await expect(open.getByRole("button", { name: "Cancel" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(open).toHaveCount(0);
  });

  test("keeps Import while only skills no tool recorded are left", async ({
    cli,
    page,
  }) => {
    await openSettings(cli, page, [...skillsCliNames, ...skillshareNames]);
    await settingsSection(page)
      .getByRole("button", { exact: true, name: "Import" })
      .click();
    const open = dialog(page);
    await expect(open).toHaveAccessibleName("Import 1 skill");
    await expect(headers(open)).toHaveText(["Other1", "Can't be imported1"]);
  });

  test("keeps its line when no skill can be imported", async ({
    cli,
    page,
  }) => {
    cli.onServeStart({ events: [nothingToImport] });
    await page.goto("/#/settings");
    const section = settingsSection(page);
    await expect(section).toContainText(
      "Let agentx manage skills other tools installed."
    );
    await expect(section).toContainText("No skills to import");
  });

  test("Import runs in the dialog: the list stays while it runs, then each skill is marked", async ({
    cli,
    page,
  }) => {
    await openSettings(cli, page);
    const run = cli.register(["skill", "import", "--all"], {
      events: allRun,
      // notes, imported as it is; both sources and their skills' files; each import commit;
      // deck-outline's install: two skills done.
      holdAfter: 12,
      logs: logsOf([...allWarnings, placementWarning]),
    });
    await settingsSection(page)
      .getByRole("button", { exact: true, name: "Import" })
      .click();
    const open = dialog(page);
    // A group folded before the run stays folded after it.
    await toggle(open, "Can't be imported").click();
    // The list fits its rows, so the dialog has its size once the group has folded.
    await expect(rows(open, "Can't be imported")).toHaveCount(0);
    const adopt = open.getByRole("button", { exact: true, name: "Import" });
    // The dialog keeps its size while the run goes, and its width and its button's through the
    // three phases: once the run ends, the list fits the reasons it shows.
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
    // The count and the bar say the same: the skills the run is done with.
    await expect(status(open)).toHaveText("Importing 2 of 6");
    await expect(bar(open)).toHaveAttribute("aria-valuenow", "33");
    // The list is as it was before the run.
    await expect(headers(open)).toHaveText([
      "Skills CLI3",
      "Skillshare2",
      "Other1",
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
          name: "Skills",
        })
        .getByRole("button", {
          exact: true,
          includeHidden: true,
          name: "Import",
        })
    ).toBeDisabled();

    run.release();
    await expect(status(open)).toHaveText("Imported 5 of 6");
    await expect(bar(open)).toHaveAttribute("aria-valuenow", "83");
    // The same groups, each counting what it imported, and each skill marked.
    await expect(headers(open)).toHaveText([
      "Skills CLI2 of 3",
      "Skillshare2 of 2",
      "Other1 of 1",
      "Can't be imported1",
    ]);
    await expect(
      groupMark(open, "Skills CLI", "Some not imported")
    ).toBeVisible();
    await expect(groupMark(open, "Skillshare", "All imported")).toBeVisible();
    await expect(groupMark(open, "Other", "All imported")).toBeVisible();
    // The row shows the source, so the reason does not repeat it.
    await expect(rows(open, "Skills CLI")).toHaveText([
      `${MOVED}vercel/skillsNo longer in source.`,
      "deck-outlinevercel/skills",
      "scratchvercel/skills",
    ]);
    await expect(marked(open, "Skills CLI", "Not imported")).toHaveCount(1);
    await expect(marked(open, "Skills CLI", "Imported")).toHaveCount(2);
    await expect(rows(open, "Can't be imported")).toHaveCount(0);
    const [width, , button] = await sizes();
    expect([width, button]).toEqual([before[0], before[2]]);
    // No warning shows as the CLI wrote it: the groups say the skills' own, and the activity log
    // keeps the rest.
    await expect(open.getByRole("paragraph")).toHaveCount(0);
    await open.getByRole("button", { name: "Done" }).click();
    await expect(open).toHaveCount(0);
    expect(ran(cli)).toEqual([["skill", "import", "--all", "--json"]]);
  });

  test("Import goes once no skill is left to import", async ({ cli, page }) => {
    await openSettings(cli, page);
    await expect(
      settingsSection(page).getByRole("button", { exact: true, name: "Import" })
    ).toBeVisible();
    await cli.serveEmit([nothingToImport]);
    await expect(
      settingsSection(page).getByRole("button", { exact: true, name: "Import" })
    ).toHaveCount(0);
    await expect(settingsSection(page)).toContainText("No skills to import");
  });

  test("a run that fails before any skill says why in the dialog and keeps the list", async ({
    cli,
    page,
  }) => {
    await openSettings(cli, page);
    cli.register(["skill", "import", "--all"], {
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
      .getByRole("button", { exact: true, name: "Import" })
      .click();
    const open = dialog(page);
    await open.getByRole("button", { exact: true, name: "Import" }).click();
    await expect(open.getByRole("alert")).toHaveText(
      "The store of Skillshare is not JSON. Fix the file, or move it aside."
    );
    await expect(headers(open)).toHaveText([
      "Skills CLI3",
      "Skillshare2",
      "Other1",
      "Can't be imported1",
    ]);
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
      // notes, imported as it is; the Skills CLI's source and its two skills' files.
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
    // notes landed; the sources' skills wait on their install.
    await expect(status(open)).toHaveText("Importing 1 of 6");
    await expect(bar(open)).toHaveAttribute("aria-valuenow", "17");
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

  test("a skill its SKILL.md names otherwise says it will be renamed, then that it was, or that it keeps its name when that one is taken", async ({
    cli,
    page,
  }) => {
    cli.onServeStart({ events: [renamedInventory] });
    registerReads(cli);
    await page.goto("/#/skills");
    const run = cli.register(["skill", "import", "--all"], {
      events: renamedRun,
      logs: logsOf(allWarnings),
    });
    await unmanaged(page).getByRole("button", { name: "Import all" }).click();
    const open = dialog(page);
    await expect(rows(open, "Skillshare")).toHaveText([
      "Custom edits to these skills will be lost.",
      `api-docsteam/skillsKeeps its folder name: "${TAKEN}" is already taken`,
      `frontend__uiteam/skillsSkill folder will be renamed to "${RENAMED}" to match its SKILL.md name`,
    ]);
    await open.getByRole("button", { exact: true, name: "Import" }).click();
    await run.started;
    await expect(status(open)).toHaveText("Imported 5 of 6");
    await expect(groupMark(open, "Skillshare", "All imported")).toBeVisible();
    await expect(rows(open, "Skillshare")).toHaveText([
      `api-docsteam/skillsKeeps its folder name: "${TAKEN}" is already taken`,
      `frontend__uiteam/skillsSkill folder renamed to "${RENAMED}" to match its SKILL.md name`,
    ]);
  });

  test("says why under each skill it failed", async ({ cli, page }) => {
    await openSkills(cli, page);
    cli.register(["skill", "import", "--all"], {
      events: allUnreachableRun,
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

const CODE = "/home/me/Code/skills";
const overlay = (page: Page) =>
  page.getByRole("status", { name: "Drop skills to add them to your hub" });
/** A skill folder of the dry run of dropped folders, as its `folder_import` event says. */
const previewed = (
  name: string,
  folder: string,
  fields: Partial<Omit<FolderImportEvent, "type">> = {}
): InlineEvent => ({
  action: "keep",
  folder: `${folder}/${name}`,
  name,
  state: "candidate",
  type: "folder_import",
  ...fields,
});
/** A hub skill a run of dropped folders imported in its folder, as its `library_skill` event says. */
const landed = (name: string, folder: string): InlineEvent => ({
  content_hash: `h-${name}`,
  kind: "managed",
  name,
  placements: [],
  skill_folder: `${folder}/${name}`,
  state: "current",
  type: "library_skill",
  universal: [],
});
/** The dry run of the drop of `CODE` and a file: two skills it would add, and the file it would not. */
const NOTES = "/home/me/notes.txt";
const registerPreview = (cli: MockCli, hold = false) =>
  cli.register(["skill", "import", "--dry-run", CODE, NOTES], {
    events: [
      previewed("docx", CODE),
      previewed("notes.txt", "/home/me", {
        reason: `${NOTES} is a file; use a skill folder`,
        state: "refused",
      }),
      previewed("pdf", CODE),
      {
        ok: true,
        summary: "2 to import, 1 that cannot be imported",
        type: "result",
      },
    ],
    ...(hold ? { holdAfter: 0 } : {}),
  });

test.describe("Folders dropped on the window", () => {
  test("dragging shows the overlay; a drop shows what adding the folders would do, and Add adds them", async ({
    cli,
    page,
  }) => {
    await openSkills(cli, page);
    await cli.dragOver([`${CODE}/pdf`]);
    await expect(overlay(page)).toHaveText(
      "Drop skills to add them to your hubYou can drop several skills or skill folders at once"
    );
    await cli.dragLeave();
    await expect(overlay(page)).toHaveCount(0);

    const preview = registerPreview(cli, true);
    await cli.dragOver([CODE, NOTES]);
    await cli.drop([CODE, NOTES]);
    await expect(overlay(page)).toHaveCount(0);
    const open = dialog(page);
    await preview.started;
    await expect(open).toHaveAccessibleName("Add to hub");
    await expect(status(open)).toHaveText("Collecting skills");
    await expect(open.getByRole("button", { name: "Add" })).toBeDisabled();
    preview.release();
    await expect(headers(open)).toHaveText(["Can't be added1"]);
    await expect(ungrouped(open)).toHaveText([
      "docx~/Code/skills",
      "pdf~/Code/skills",
    ]);
    await expect(rows(open, "Can't be added")).toHaveText([
      "notes.txt~Not a folder.",
    ]);

    const run = cli.register(
      ["skill", "import", `${CODE}/docx`, `${CODE}/pdf`],
      {
        events: [
          landed("docx", CODE),
          landed("pdf", CODE),
          {
            ok: true,
            summary: `imported docx skill from ${CODE}/docx; imported pdf skill from ${CODE}/pdf`,
            type: "result",
          },
        ],
        holdAfter: 1,
      }
    );
    await open.getByRole("button", { name: "Add 2 skills" }).click();
    await run.started;
    await expect(status(open)).toHaveText("Adding 1 of 2");
    run.release();
    await expect(status(open)).toHaveText("Added 2 of 2");
    await expect(headers(open)).toHaveText(["Can't be added1"]);
    await expect(
      ungrouped(open).getByTitle("Imported", { exact: true })
    ).toHaveCount(2);
    await open.getByRole("button", { name: "Done" }).click();
    await expect(open).toHaveCount(0);
    expect(ran(cli)).toEqual([
      ["skill", "import", "--dry-run", CODE, NOTES, "--json"],
      ["skill", "import", `${CODE}/docx`, `${CODE}/pdf`, "--json"],
    ]);
  });

  test("a dropped folder that moves or takes its SKILL.md name lists with the rest, and says so under it", async ({
    cli,
    page,
  }) => {
    await openSkills(cli, page);
    const claude = "/home/me/.claude/skills";
    const moved = "/home/me/Skills";
    const jot = `${claude}/jot__pad`;
    cli.register(["skill", "import", "--dry-run", CODE, jot], {
      events: [
        previewed("docs-kit", CODE, { as: "docs" }),
        previewed("jot__pad", claude, {
          action: "move",
          as: "jot",
          to: `${moved}/jot`,
        }),
        previewed("pdf-old", CODE, { taken: "pdf" }),
        { ok: true, summary: "3 to import", type: "result" },
      ],
    });
    await cli.drop([CODE, jot]);
    const open = dialog(page);
    await expect(ungrouped(open)).toHaveText([
      'docs-kit~/Code/skillsSkill folder will be renamed to "docs" to match its SKILL.md name',
      'jot__pad~/.claude/skillsSkill folder will be moved to ~/SkillsSkill folder will be renamed to "jot" to match its SKILL.md name',
      'pdf-old~/Code/skillsKeeps its folder name: "pdf" is already taken',
    ]);
    await expect(headers(open)).toHaveCount(0);

    cli.register(
      ["skill", "import", `${CODE}/docs-kit`, jot, `${CODE}/pdf-old`],
      {
        events: [
          landed("docs", CODE),
          landed("jot", moved),
          landed("pdf-old", CODE),
          { ok: true, summary: "imported 3 skills", type: "result" },
        ],
      }
    );
    await open.getByRole("button", { name: "Add 3 skills" }).click();
    await expect(status(open)).toHaveText("Added 3 of 3");
    await expect(ungrouped(open)).toHaveText([
      'docs-kit~/Code/skillsSkill folder renamed to "docs" to match its SKILL.md name',
      'jot__pad~/.claude/skillsSkill folder moved to ~/SkillsSkill folder renamed to "jot" to match its SKILL.md name',
      'pdf-old~/Code/skillsKeeps its folder name: "pdf" is already taken',
    ]);
  });

  test("Cancel closes the preview of a drop and adds nothing", async ({
    cli,
    page,
  }) => {
    await openSkills(cli, page);
    registerPreview(cli);
    await cli.drop([CODE, NOTES]);
    const open = dialog(page);
    await expect(
      open.getByRole("button", { name: "Add 2 skills" })
    ).toBeEnabled();
    await open.getByRole("button", { name: "Cancel" }).click();
    await expect(open).toHaveCount(0);
    expect(ran(cli)).toEqual([
      ["skill", "import", "--dry-run", CODE, NOTES, "--json"],
    ]);
  });

  test("a drop with nothing to add says why, and only closes", async ({
    cli,
    page,
  }) => {
    await openSkills(cli, page);
    const folder = `${CODE}/pdf`;
    cli.register(["skill", "import", "--dry-run", folder], {
      events: [
        previewed("pdf", CODE, {
          reason: `${folder} is already pdf's skill folder`,
          state: "refused",
        }),
        {
          ok: true,
          summary: "nothing to import, 1 that cannot be imported",
          type: "result",
        },
      ],
    });
    await cli.drop([folder]);
    const open = dialog(page);
    await expect(rows(open, "Can't be added")).toHaveText([
      "pdf~/Code/skillsAlready linked to pdf skill.",
    ]);
    await expect(open.getByRole("button")).toHaveText([
      "Can't be added1",
      "Close",
    ]);
    await open.getByRole("button", { name: "Close" }).click();
    await expect(open).toHaveCount(0);
  });
});
