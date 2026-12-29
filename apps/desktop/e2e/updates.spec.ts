// Updates on the Skills screen: Check updates, which opens the Update skills dialog when it finds
// an update, the banners of an update and their Update button, the banner of a pending merge with
// Resolve, which opens the merge dialog, and its More menu, and the Update skills dialog the sidebar's update pill opens.
// Each button runs exactly one command line, which the mocked CLI records, and its outcome is the
// toast of the results table; the dialog runs one for every skill selected and shows the outcome
// itself.
import type { Page } from "@playwright/test";

import { registerShowReads, showReads } from "./fixtures/skills.ts";
import {
  lettersHubDiffs,
  lettersUpdateDiffs,
  pdfUpdateDiffs,
  updateDiffsOf,
} from "./fixtures/update-diffs.ts";
import {
  ACME,
  allUpdates,
  inventoryOf,
  libraryWith,
  pdfUpdate,
  reviewUpdate,
  updated as withUpdates,
  updatesLibrary,
  ZETA,
} from "./fixtures/updates.ts";
import { settled } from "./harness/animations.ts";
import { expect, test } from "./harness/cli.ts";
import type { InlineEvent, MockCli } from "./harness/cli.ts";

declare global {
  interface Window {
    /** The texts the toast showed, in order, with its width, as a test records them. */
    toastTexts?: { text: string; width: number }[];
    /** Each pair of the dialog's skills and its check time the page drew, as a test records them. */
    dialogStates?: string[];
  }
}

const launchLines = [
  ["version", "--json"],
  ["doctor", "--json"],
];

/** The command lines the buttons ran: everything but the launch and the pane's reads. */
const later = (cli: MockCli) =>
  cli.commands.filter(
    (l) =>
      !launchLines.some((k) => k.join(" ") === l.join(" ")) &&
      l.slice(0, 2).join(" ") !== "skill show"
  );

/** What `skill show <name>` emits when the update of the fixture skill `name` changes `diffs`. */
const showOf = (name: string, diffs: InlineEvent[]): InlineEvent[] => [
  ...(showReads.find((read) => read.args[0] === name)?.events ?? []).filter(
    (e) => !(e.type === "diff" && e.update === true)
  ),
  ...diffs,
];

const pane = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Skill details" })
    .getByRole("article", { name });
/** The Update of `name`'s banner, in the detail pane while `name` is selected. */
const update = (page: Page, name: string) =>
  pane(page, name).getByRole("button", { exact: true, name: "Update" });
/** The Update pill of `name`'s row in the list. */
const updatePill = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Skills" })
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { exact: true, name }) })
    .getByText("Update", { exact: true });
const toasts = (page: Page) => page.getByRole("region", { name: /^Messages/u });
const checkButton = (page: Page) =>
  page.getByRole("button", { exact: true, name: "Check updates" });
const updateDialog = (page: Page) =>
  page.getByRole("dialog", { name: "Updates available" });
/** The row of `name` in the Update skills dialog, before its run. */
const dialogRow = (page: Page, name: string) =>
  updateDialog(page)
    .getByRole("listitem")
    .filter({ has: page.getByRole("checkbox", { exact: true, name }) });

/** The library entry of `name` as `skill update` emits it once it updated the skill. */
const updated = (name: string, state: "current" | "modified"): InlineEvent => {
  const entry = updatesLibrary.find((e) => e.name === name);
  return { ...entry, state, type: "library_skill" };
};

/** The `progress` event of a `skill update` of several names once it is done with `subject`. */
const updateDone = (
  subject: string,
  current: number,
  total: number
): InlineEvent => ({
  current,
  phase: "update",
  subject,
  total,
  type: "progress",
});

/** The scan that follows a command: an inventory whose library has an update for each skill of `names`. */
const rescan = async (cli: MockCli, names: readonly string[]) => {
  await cli.serveEmit([
    { ...inventoryOf(libraryWith(names)), scan_counter: 2 },
  ]);
};

/**
 * Opens the Skills screen on the fixture machine, on `name`, with serve's first inventory offering
 * an update for each skill of `names`, or the updates of `library`, and `updateDiffs` as what
 * the read of a skill says its update changes, by skill.
 */
const open = async (
  cli: MockCli,
  page: Page,
  name: string,
  names: readonly string[] = withUpdates,
  library = libraryWith(names),
  updateDiffs = updateDiffsOf
) => {
  cli.onServeStart({ events: [inventoryOf(library)] });
  registerShowReads(cli);
  for (const [skill, diffs] of Object.entries(updateDiffs)) {
    cli.register(["skill", "show", skill], { events: showOf(skill, diffs) });
  }
  await page.goto(`/#/skills/${encodeURIComponent(name)}`);
  await expect(pane(page, name)).toBeVisible();
};

test.describe("Update", () => {
  test("the banner's Update records skill update <name>, is pending, and leaves with the row's pill once it updated", async ({
    cli,
    page,
  }) => {
    await open(cli, page, "pdf");
    await expect(updatePill(page, "pdf")).toBeVisible();
    const run = cli.register(["skill", "update", "pdf"], {
      events: [updated("pdf", "current")],
      holdAfter: 0,
    });
    await update(page, "pdf").click();
    await run.started;
    await expect(update(page, "pdf")).toHaveAttribute("aria-busy", "true");
    run.release();
    await expect(toasts(page).getByText("Updated pdf skill")).toBeVisible();
    // The scan that follows the update offers it no more.
    await rescan(
      cli,
      withUpdates.filter((n) => n !== "pdf")
    );
    await expect(update(page, "pdf")).toHaveCount(0);
    await expect(updatePill(page, "pdf")).toHaveCount(0);
    expect(later(cli)).toEqual([["skill", "update", "pdf", "--json"]]);
  });

  const cases: {
    name: string;
    events: InlineEvent[];
    toast: string;
  }[] = [
    {
      events: [updated("pdf", "current")],
      name: "pdf",
      toast: "Updated pdf skill",
    },
    {
      events: [updated("review", "modified")],
      name: "review",
      toast: "Updated review skill. Merged with your local edits",
    },
    {
      events: [updated("pdf-letters", "modified")],
      name: "pdf-letters",
      toast: "Updated pdf-letters skill. Publish when ready.",
    },
    {
      events: [
        {
          ok: true,
          summary: "pdf is up to date as of the last update check",
          type: "result",
        },
      ],
      name: "pdf",
      toast: "pdf skill is already up to date",
    },
  ];
  for (const c of cases) {
    test(`${c.name}: "${c.toast}"`, async ({ cli, page }) => {
      await open(cli, page, c.name);
      cli.register(["skill", "update", c.name], { events: c.events });
      await pane(page, c.name)
        .getByRole("button", { exact: true, name: "Update" })
        .click();
      await expect(
        toasts(page).getByText(c.toast, { exact: true })
      ).toBeVisible();
      // Updated or up to date already, the scan that follows offers it no more.
      await rescan(
        cli,
        withUpdates.filter((n) => n !== c.name)
      );
      await expect(update(page, c.name)).toHaveCount(0);
      expect(later(cli)).toEqual([["skill", "update", c.name, "--json"]]);
    });
  }

  test("exit 4: the merge waits for the user to resolve its conflicts", async ({
    cli,
    page,
  }) => {
    await open(cli, page, "review");
    const run = cli.register(["skill", "update", "review"], {
      events: [
        {
          files: [],
          kind: "managed",
          name: "review",
          type: "conflict",
        },
        {
          code: "pending_merge",
          message: "the update of review conflicts with its edits",
          type: "error",
        },
      ],
      exitCode: 4,
      holdAfter: 0,
    });
    await update(page, "review").click();
    await run.started;
    await page.getByRole("link", { name: "Agents" }).click();
    await expect(page.getByRole("heading", { name: "Agents" })).toBeVisible();
    run.release();
    await expect(
      toasts(page).getByText(
        "review skill has conflicts. Resolve them to finish the update",
        { exact: true }
      )
    ).toBeVisible();
    // The runner opens the skill whose merge waits, from wherever the user went meanwhile.
    await expect(page).toHaveURL(/#\/skills\/review$/u);
    await expect(pane(page, "review")).toBeVisible();
    expect(later(cli)).toEqual([["skill", "update", "review", "--json"]]);
  });

  test("exit 5: the CLI's message, and Add source records source add <source>", async ({
    cli,
    page,
  }) => {
    await open(cli, page, "pdf");
    const message = `pdf was installed from ${ACME}, which was removed from this machine, so it is not updated`;
    cli.register(["skill", "update", "pdf"], {
      events: [
        {
          code: "not_found",
          hint: `run 'agentx source add ${ACME}' to add it again`,
          message,
          type: "error",
        },
      ],
      exitCode: 5,
    });
    await update(page, "pdf").click();
    await expect(toasts(page).getByText(message)).toBeVisible();
    cli.register(["source", "add", ACME]);
    await toasts(page)
      .getByRole("button", { exact: true, name: "Add source" })
      .click();
    await expect(
      toasts(page).getByText("Added acme/skills source")
    ).toBeVisible();
    expect(later(cli)).toEqual([
      ["skill", "update", "pdf", "--json"],
      ["source", "add", ACME, "--json"],
    ]);
  });

  test("another failure: the runner's error toast", async ({ cli, page }) => {
    await open(cli, page, "pdf");
    cli.register(["skill", "update", "pdf"], {
      events: [
        {
          code: "refused",
          hint: "move it out of the skill, then run 'agentx skill update pdf' again",
          message: "pdf holds .venv, which git cannot record",
          type: "error",
        },
      ],
      exitCode: 6,
    });
    await update(page, "pdf").click();
    await expect(
      toasts(page).getByText("pdf holds .venv, which git cannot record")
    ).toBeVisible();
    await expect(
      toasts(page).getByText(
        "move it out of the skill, then run 'agentx skill update pdf' again"
      )
    ).toBeVisible();
  });
});

test.describe("banners", () => {
  const cases = [
    {
      name: "pdf",
      text: "SKILL.md · scripts/convert.py",
      title: "New version from acme/skills",
    },
    {
      name: "review",
      text: "SKILL.md · Your local edits are kept.",
      title: "New version from acme/skills",
    },
    // A hub skill: the update comes from the upstream it was forked from.
    {
      name: "pdf-letters",
      text: "SKILL.md · examples.md · Your local edits are kept.",
      title: "New version from acme/skills",
    },
    {
      name: "release-notes",
      text: "template.md",
      title: "Published from another machine",
    },
  ];
  for (const c of cases) {
    test(`${c.name}: "${c.title}"`, async ({ cli, page }) => {
      await open(cli, page, c.name);
      const banner = pane(page, c.name).getByRole("note", { name: c.title });
      await expect(banner).toBeVisible();
      await expect(banner.getByText(c.text, { exact: true })).toBeVisible();
      await expect(
        banner.getByRole("button", { exact: true, name: "Update" })
      ).toBeVisible();
    });
  }

  test("a hub skill with both updates: what the hub holds first, then the upstream's once it is taken in", async ({
    cli,
    page,
  }) => {
    const both = updatesLibrary.map((entry) =>
      entry.name === "pdf-letters"
        ? {
            ...entry,
            hub_ahead: { commit: "77e1d0c0ffee", time: "2026-10-01T18:30:00Z" },
          }
        : entry
    );
    await open(cli, page, "pdf-letters", withUpdates, both, {
      ...updateDiffsOf,
      "pdf-letters": lettersHubDiffs,
    });
    const hub = pane(page, "pdf-letters").getByRole("note", {
      name: "Published from another machine",
    });
    await expect(hub).toBeVisible();
    await expect(hub.getByText("template.md", { exact: true })).toBeVisible();
    await expect(pane(page, "pdf-letters").getByRole("note")).toHaveCount(1);

    cli.register(["skill", "update", "pdf-letters"], {
      events: [updated("pdf-letters", "modified")],
    });
    cli.register(["skill", "show", "pdf-letters"], {
      events: showOf("pdf-letters", lettersUpdateDiffs),
    });
    await update(page, "pdf-letters").click();
    await expect(
      toasts(page).getByText("Updated pdf-letters skill. Publish when ready.")
    ).toBeVisible();
    // The scan that follows: the hub holds nothing new, and the candidate stays.
    await cli.serveEmit([{ ...inventoryOf(updatesLibrary), scan_counter: 2 }]);
    const upstream = pane(page, "pdf-letters").getByRole("note", {
      name: "New version from acme/skills",
    });
    await expect(upstream).toBeVisible();
    await expect(
      upstream.getByText(
        "SKILL.md · examples.md · Your local edits are kept.",
        {
          exact: true,
        }
      )
    ).toBeVisible();
    expect(later(cli)).toEqual([["skill", "update", "pdf-letters", "--json"]]);
  });
});

/** The progress of a check of 10 sources, `current` of them fetched. */
const fetched = (current: number): InlineEvent => ({
  current,
  phase: "fetch",
  total: 10,
  type: "progress",
});

test.describe("Check updates", () => {
  test("records skill check-updates, counts the sources while it fetches, and opens the Update skills dialog with what it found", async ({
    cli,
    page,
  }) => {
    await open(cli, page, "pdf", []);
    const run = cli.register(["skill", "check-updates"], {
      events: [
        // Before the first fetch: the total at once.
        { current: 0, phase: "fetch", total: 2, type: "progress" },
        {
          current: 1,
          phase: "fetch",
          subject: ACME,
          total: 2,
          type: "progress",
        },
        {
          current: 2,
          phase: "fetch",
          subject: ZETA,
          total: 2,
          type: "progress",
        },
        ...allUpdates,
      ],
      holdAfter: 1,
    });
    await checkButton(page).click();
    await run.started;
    await expect(checkButton(page)).toHaveAttribute("aria-busy", "true");
    await expect(
      toasts(page).getByText("Checking for updates… 0/2")
    ).toBeVisible();
    run.release();
    // The scan that follows the check offers what it found.
    await rescan(cli, withUpdates);
    // draft's pending merge comes first: four skills are offered an update, in the dialog.
    await expect(updateDialog(page)).toBeVisible();
    await expect(updateDialog(page).getByRole("listitem")).toHaveCount(4);
    await expect(dialogRow(page, "pdf-letters")).toBeVisible();
    await expect(dialogRow(page, "release-notes")).toBeVisible();
    // The dialog says what the check found: its progress toast is gone.
    await expect(toasts(page).getByText(/^Checking for updates/u)).toHaveCount(
      0
    );
    expect(later(cli)).toEqual([["skill", "check-updates", "--json"]]);
  });

  test("keeps the toast's width as the count comes", async ({ cli, page }) => {
    await open(cli, page, "pdf", []);
    // Each text the toast shows, with its width, as the page draws them.
    await page.evaluate(() => {
      const seen: { text: string; width: number }[] = [];
      window.toastTexts = seen;
      new MutationObserver(() => {
        const toast = document.querySelector("[data-sonner-toast]");
        const text = toast?.querySelector("[data-title]")?.textContent ?? "";
        if (toast !== null && text !== "" && seen.at(-1)?.text !== text) {
          seen.push({ text, width: toast.getBoundingClientRect().width });
        }
      }).observe(document.body, {
        characterData: true,
        childList: true,
        subtree: true,
      });
    });
    const run = cli.register(["skill", "check-updates"], {
      events: [fetched(0), fetched(1), fetched(10)],
      holdAfter: 0,
    });
    await checkButton(page).click();
    await run.started;
    await expect(
      toasts(page).getByText("Checking for updates…", { exact: true })
    ).toBeVisible();
    run.release();
    await expect(
      toasts(page).getByText("All skills are up to date")
    ).toBeVisible();
    const seen = (await page.evaluate(() => window.toastTexts)) ?? [];
    const checking = seen.filter((s) => s.text.startsWith("Checking"));
    expect(checking.map((s) => s.text.trim())).toEqual([
      "Checking for updates…",
      "Checking for updates… 0/10",
      "Checking for updates… 1/10",
      "Checking for updates… 10/10",
    ]);
    expect(new Set(checking.map((s) => s.width)).size).toBe(1);
  });

  test("is an icon button that shows its name in a tooltip, and is busy while the check runs", async ({
    cli,
    page,
  }) => {
    await open(cli, page, "pdf", []);
    await expect(checkButton(page)).toHaveText("");
    await checkButton(page).hover();
    await expect(page.getByRole("tooltip")).toHaveText("Check updates");
    // Away in a few steps, as a pointer moves: the tooltip closes once it is past the grace area
    // between the button and the tooltip.
    await page.mouse.move(1, 1, { steps: 5 });
    await expect(page.getByRole("tooltip")).toHaveCount(0);

    // From the keyboard too: the focus shows the tooltip.
    await checkButton(page).focus();
    await expect(page.getByRole("tooltip")).toHaveText("Check updates");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("tooltip")).toHaveCount(0);

    const run = cli.register(["skill", "check-updates"], { holdAfter: 0 });
    await checkButton(page).click();
    await run.started;
    // Still named Check updates while it runs, and busy.
    await expect(checkButton(page)).toHaveAttribute("aria-busy", "true");
    run.release();
    await expect(
      toasts(page).getByText("All skills are up to date")
    ).toBeVisible();
    await expect(checkButton(page)).toHaveAttribute("aria-busy", "false");
  });

  test("nothing new: All skills are up to date, and the updates the inventory offered are gone with the scan that follows", async ({
    cli,
    page,
  }) => {
    await open(cli, page, "pdf");
    await expect(update(page, "pdf")).toBeVisible();
    cli.register(["skill", "check-updates"]);
    await checkButton(page).click();
    await rescan(cli, []);
    await expect(
      toasts(page).getByText("All skills are up to date")
    ).toBeVisible();
    await expect(update(page, "pdf")).toHaveCount(0);
  });

  test("exit 3: names the source it could not reach, with a line of the app's own, and opens the dialog with the updates found", async ({
    cli,
    page,
  }) => {
    await open(cli, page, "pdf", []);
    const hint =
      "check that you can reach the source and that a private one has a git credential helper";
    cli.register(["skill", "check-updates"], {
      events: [
        {
          current: 1,
          phase: "fetch",
          subject: ACME,
          total: 2,
          type: "progress",
        },
        {
          current: 2,
          phase: "fetch",
          subject: ZETA,
          total: 2,
          type: "progress",
        },
        pdfUpdate,
        reviewUpdate,
        {
          code: "source",
          hint,
          message: `could not check ${ZETA}: git fetch: could not resolve host; not checked: gone`,
          type: "error",
        },
      ],
      exitCode: 3,
      logs: [
        {
          level: "warn",
          message: `${ZETA}: git fetch: could not resolve host; not checked: gone`,
        },
      ],
    });
    await checkButton(page).click();
    await rescan(cli, ["pdf", "review"]);
    // The app's own hint, in place of the CLI's, in one sentence-cased paragraph.
    await expect(
      toasts(page).getByText(
        "Couldn't reach zeta/tools. Verify that you can reach the source.",
        { exact: true }
      )
    ).toBeVisible();
    await expect(dialogRow(page, "pdf")).toBeVisible();
    await expect(dialogRow(page, "review")).toBeVisible();
  });

  test("exit 3 with no update found: opens the dialog with the update the inventory still offers", async ({
    cli,
    page,
  }) => {
    await open(cli, page, "pdf", ["pdf"]);
    // The source of pdf is the one it could not reach, so the check gives no event for pdf.
    cli.register(["skill", "check-updates"], {
      events: [
        {
          current: 1,
          phase: "fetch",
          subject: ACME,
          total: 1,
          type: "progress",
        },
        {
          code: "source",
          hint: "check that you can reach the source",
          message: `could not check ${ACME}: git fetch: could not resolve host; not checked: pdf`,
          type: "error",
        },
      ],
      exitCode: 3,
    });
    await checkButton(page).click();
    await rescan(cli, ["pdf"]);
    await expect(
      toasts(page).getByText(
        "Couldn't reach acme/skills. Verify that you can reach the source.",
        { exact: true }
      )
    ).toBeVisible();
    await expect(dialogRow(page, "pdf")).toBeVisible();
  });
});

test.describe("the Update skills dialog", () => {
  test("the sidebar's pill opens it with every update offered selected, by source, and it updates the selection in one command", async ({
    cli,
    page,
  }) => {
    await open(cli, page, "pdf");
    const nav = page.getByRole("navigation", { name: "Main" });
    // draft's pending merge comes first: its update is not counted.
    await nav.getByRole("button", { exact: true, name: "4 updates" }).click();
    await expect(page).toHaveURL(/#\/skills\/pdf$/u);
    const dialog = updateDialog(page);
    const skillRow = (name: string) => dialogRow(page, name);
    // A section per source, A to Z, each open, each skill under the source its update comes
    // from: a fork's upstream for pdf-letters.
    await expect(dialog.getByRole("button", { expanded: true })).toHaveText([
      "acme/skills",
      "me/hub",
    ]);
    const acme = dialog.getByRole("region", { name: "acme/skills" });
    await expect(acme.getByRole("listitem")).toHaveCount(3);
    await expect(
      dialog.getByRole("region", { name: "me/hub" }).getByRole("checkbox")
    ).toHaveCount(1);
    // Every skill and the select-all row, all checked.
    await expect(dialog.getByRole("checkbox", { checked: true })).toHaveCount(
      5
    );
    await expect(dialog.getByText("All 4 selected")).toBeVisible();
    await expect(skillRow("review")).toContainText(
      "Skill has local changes; update merges with edits."
    );

    // See changes opens What's new above the dialog; once it is open, Escape closes the sheet
    // alone and puts the focus back on See changes.
    cli.register(["skill", "show", "pdf"], {
      events: showOf("pdf", pdfUpdateDiffs),
    });
    const seeChanges = skillRow("pdf").getByRole("button", {
      exact: true,
      name: "See changes",
    });
    await seeChanges.click();
    const sheet = page.getByRole("dialog", { name: "What's new" });
    await expect(sheet).toBeVisible();
    await settled(sheet);
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await expect(seeChanges).toBeFocused();
    await expect(
      dialog.getByRole("checkbox", { exact: true, name: "pdf" })
    ).toBeChecked();

    // A click on the row's name leaves the skill out.
    await dialog.getByText("release-notes", { exact: true }).click();
    await expect(dialog.getByText("3 of 4 selected")).toBeVisible();

    // The group headers hold no Select all or Deselect all; the select-all row selects every skill.
    await expect(
      dialog.getByRole("button", { exact: true, name: "Select all" })
    ).toHaveCount(0);
    await expect(
      dialog.getByRole("button", { exact: true, name: "Deselect all" })
    ).toHaveCount(0);
    await dialog.getByText("3 of 4 selected").click();
    await expect(dialog.getByText("All 4 selected")).toBeVisible();
    // pdf is left out of the run.
    await dialog.getByText("pdf", { exact: true }).click();
    await expect(dialog.getByText("3 of 4 selected")).toBeVisible();

    // A source's header collapses its skills, and expands them again.
    const acmeToggle = acme.getByRole("button", {
      exact: true,
      name: "acme/skills",
    });
    await acmeToggle.click();
    await expect(acmeToggle).toHaveAttribute("aria-expanded", "false");
    await expect(acme.getByRole("listitem")).toHaveCount(0);
    await acmeToggle.click();
    await expect(acme.getByRole("listitem")).toHaveCount(3);

    const warning =
      "pdf-letters: skipped the copy in codex, which differs from the library\nto replace it with the library version: agentx skill place pdf-letters --to codex --copy";
    // One command for the selection, in the dialog's order: each skill's outcome, then its progress.
    const run = cli.register(
      ["skill", "update", "pdf-letters", "review", "release-notes"],
      {
        events: [
          updated("pdf-letters", "modified"),
          updateDone("pdf-letters", 1, 3),
          { files: [], kind: "managed", name: "review", type: "conflict" },
          {
            code: "pending_merge",
            message: "the update of review conflicts with its edits",
            skill: "review",
            type: "error",
          },
          updateDone("review", 2, 3),
          updated("release-notes", "current"),
          updateDone("release-notes", 3, 3),
          {
            code: "pending_merge",
            message: "1 of 3 skills could not be updated: review",
            type: "error",
          },
        ],
        exitCode: 4,
        holdAfter: 0,
        logs: [{ level: "warn", message: warning, skill: "pdf-letters" }],
      }
    );
    // The run's state takes the checkbox's place before the name: the name stays where it was.
    const releaseNotesName = dialog
      .getByRole("listitem")
      .filter({ hasText: "release-notes" })
      .getByText("release-notes");
    const nameBefore = await releaseNotesName.boundingBox();
    expect(nameBefore).not.toBeNull();
    await dialog
      .getByRole("button", { exact: true, name: "Update 3 skills" })
      .click();
    await run.started;
    await expect(dialog.getByRole("status")).toHaveText("Updating 1 of 3…");
    const nameRunning = await releaseNotesName.boundingBox();
    expect(nameRunning?.x).toBe(nameBefore?.x);
    // The run lists the selected skills alone, all updating at once: pdf, left out, is gone.
    await expect(dialog.getByRole("listitem")).toHaveText([
      /Updating: pdf-letters/u,
      /Updating: review/u,
      /Updating: release-notes/u,
    ]);
    run.release();

    // Once it ended, the title says a skill did not update, and the footer counts the run.
    const ended = page.getByRole("dialog", { name: "Some skills not updated" });
    const endedAcme = ended.getByRole("region", { name: "acme/skills" });
    await expect(ended.getByRole("status")).toHaveText("2 of 3 skills updated");
    // Every skill of the run stays under its source, which counts the skills updated beside its
    // mark: some for acme/skills, where review conflicts, all for me/hub.
    await expect(ended.getByRole("button", { expanded: true })).toHaveText([
      "acme/skills,1 skipped",
      "me/hub",
    ]);
    await expect(endedAcme.getByLabel("Some not updated")).toBeVisible();
    await expect(
      ended.getByRole("region", { name: "me/hub" }).getByLabel("All updated")
    ).toBeVisible();
    // The warning under its row leaves out the name the row shows, as a sentence.
    await expect(endedAcme.getByRole("listitem")).toHaveText([
      /pdf-letters[^:]*Skipped the copy in codex, which differs from the library\.$/u,
      /review/u,
    ]);
    // release-notes updated with no warning: its row says nothing more.
    await expect(
      ended.getByRole("region", { name: "me/hub" }).getByRole("listitem")
    ).toHaveText(["Updated: release-notes·Oct 1"]);
    // pdf-letters updated with a warning: it takes the attention mark, not the updated one.
    await expect(
      ended.getByRole("listitem").filter({ hasText: "pdf-letters" })
    ).toContainText("Updated with a warning: pdf-letters");
    // A conflict says where to resolve it, in place of the note on local changes.
    const reviewRow = ended.getByRole("listitem").filter({ hasText: "review" });
    await expect(reviewRow).toContainText(
      "Merge conflict. Open the skill to resolve it."
    );
    await expect(reviewRow).not.toContainText(
      "Skill has local changes; update merges with edits."
    );
    // The merge waits on its row: the dialog opens no skill.
    await expect(page).toHaveURL(/#\/skills\/pdf$/u);
    expect(later(cli)).toEqual([
      ["skill", "update", "pdf-letters", "review", "release-notes", "--json"],
    ]);

    await ended.getByRole("button", { exact: true, name: "Done" }).click();
    await expect(ended).toHaveCount(0);
    // The inventory that follows has review's merge pending: pdf, left out, is left.
    await cli.serveEmit([
      {
        ...inventoryOf(
          libraryWith(["draft", "pdf", "review"]).map((entry) =>
            entry.name === "review" ? { ...entry, pending_merge: true } : entry
          )
        ),
        scan_counter: 2,
      } satisfies InlineEvent,
    ]);
    await expect(
      nav.getByRole("button", { exact: true, name: "1 update" })
    ).toBeVisible();
  });
  test("an update a check found while it is open comes with the time of that check, in one change", async ({
    cli,
    page,
  }) => {
    await open(cli, page, "pdf", ["pdf"]);
    // Five and a half minutes ago: the dialog reads the clock once a minute.
    await cli.serveEmit([
      {
        ...inventoryOf(libraryWith(["pdf"])),
        scan_counter: 2,
        updates_checked: new Date(Date.now() - 330_000).toISOString(),
      },
    ]);
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("button", { exact: true, name: "1 update" })
      .click();
    const dialog = updateDialog(page);
    await expect(dialog.getByRole("listitem")).toHaveCount(1);
    await expect(dialog.getByRole("status")).toHaveText(
      "Checked 5 minutes ago"
    );

    // Each pair of the skills listed and the check time, as the page draws them from here on.
    await page.evaluate(() => {
      const seen: string[] = [];
      window.dialogStates = seen;
      const record = () => {
        const shown = document.querySelector('[role="dialog"]');
        const state = `${shown?.querySelectorAll("li").length} listed, ${shown?.querySelector("output")?.textContent}`;
        if (seen.at(-1) !== state) {
          seen.push(state);
        }
      };
      record();
      new MutationObserver(record).observe(document.body, {
        characterData: true,
        childList: true,
        subtree: true,
      });
    });
    await cli.serveEmit([
      {
        ...inventoryOf(libraryWith(["pdf", "review"])),
        scan_counter: 3,
        updates_checked: new Date().toISOString(),
      },
    ]);
    await expect(dialogRow(page, "review")).toBeVisible();
    expect(await page.evaluate(() => window.dialogStates)).toEqual([
      "1 listed, Checked 5 minutes ago",
      "2 listed, Checked just now",
    ]);
  });

  test("a run whose connection to serve closed counts the skills the next serve's inventory has updated", async ({
    cli,
    page,
  }) => {
    await open(cli, page, "pdf");
    const nav = page.getByRole("navigation", { name: "Main" });
    await nav.getByRole("button", { exact: true, name: "4 updates" }).click();
    const dialog = updateDialog(page);
    await dialog.getByText("pdf", { exact: true }).click();
    await dialog.getByText("release-notes", { exact: true }).click();
    const run = cli.register(["skill", "update", "pdf-letters", "review"], {
      events: [],
      holdAfter: 0,
    });
    await dialog
      .getByRole("button", { exact: true, name: "Update 2 skills" })
      .click();
    await run.started;

    // Serve dies, and the next serve's first inventory has pdf-letters updated and review still
    // behind.
    cli.onServeStart({
      events: [inventoryOf(libraryWith(["pdf", "release-notes", "review"]))],
    });
    await cli.serveExit();
    const ended = page.getByRole("dialog", { name: "Some skills not updated" });
    await expect(ended.getByRole("alert")).toContainText(
      "so the app lost the command's result"
    );
    await expect(ended.getByRole("status")).toHaveText("1 of 2 skills updated");
    await expect(ended.getByRole("alert")).toContainText(
      "so the app lost the command's result"
    );
    await ended.getByRole("button", { exact: true, name: "Done" }).click();
    await expect(ended).toHaveCount(0);
    await expect(
      nav.getByRole("button", { exact: true, name: "3 updates" })
    ).toBeVisible();
  });

  test("Cancel stops the update that runs and closes the dialog", async ({
    cli,
    page,
  }) => {
    await open(cli, page, "pdf");
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("button", { exact: true, name: "4 updates" })
      .click();
    const dialog = updateDialog(page);
    await dialog.getByText("pdf", { exact: true }).click();
    await dialog.getByText("release-notes", { exact: true }).click();
    const run = cli.register(["skill", "update", "pdf-letters", "review"], {
      events: [],
      holdAfter: 0,
    });
    await dialog
      .getByRole("button", { exact: true, name: "Update 2 skills" })
      .click();
    await run.started;
    await dialog.getByRole("button", { exact: true, name: "Cancel" }).click();
    await expect(dialog).toHaveCount(0);
    expect(cli.cancels).toHaveLength(1);
  });
});

/** The banner of draft's pending merge. */
const conflictBanner = (page: Page) =>
  pane(page, "draft").getByRole("note", { name: "Update has conflicts" });
const mergeDialog = (page: Page) =>
  page.getByRole("dialog", { name: "Resolve draft update" });
/** Presses Keep local or Keep remote under the open file of the merge dialog. */
const keep = async (page: Page, side: "local" | "remote") => {
  await mergeDialog(page)
    .getByRole("button", { exact: true, name: `Keep ${side}` })
    .click();
};

/** What `skill update draft --continue` or `--theirs` emits once it applied the merge. */
const applied = (state: "current" | "modified"): { events: InlineEvent[] } => ({
  events: [
    {
      ...updatesLibrary.find((e) => e.name === "draft"),
      pending_merge: false,
      state,
      type: "library_skill",
    },
    {
      ok: true,
      summary: "updated draft with the merge you resolved",
      type: "result",
    },
  ],
});

test.describe("a pending merge", () => {
  const banner = conflictBanner;
  const button = (page: Page, name: string) =>
    banner(page).getByRole("button", { exact: true, name });
  const menuItem = async (page: Page, name: string) => {
    await button(page, "Merge by hand").click();
    await page.getByRole("menuitem", { exact: true, name }).click();
  };

  test("says so in attention, with More and Resolve in that order", async ({
    cli,
    page,
  }) => {
    await open(cli, page, "draft");
    // draft's read has its pending merge's conflict, which counts the files.
    await expect(
      banner(page).getByText(
        "Your edits and the update changed the same lines in 2 files.",
        { exact: true }
      )
    ).toBeVisible();
    expect(
      await banner(page)
        .getByRole("button")
        .evaluateAll((buttons) =>
          buttons.map((b) => b.getAttribute("aria-label") ?? b.textContent)
        )
    ).toEqual(["Merge by hand", "Resolve"]);
  });

  test("Resolve shows each file side by side; Apply update records skill update <name> with the side of each file picked", async ({
    cli,
    page,
  }) => {
    await open(cli, page, "draft");
    await button(page, "Resolve").click();
    const dialog = mergeDialog(page);
    await expect(dialog).toBeVisible();
    const files = dialog.getByRole("tablist", { name: "Files" });
    await expect(files.getByRole("tab")).toHaveText([
      "SKILL.md",
      "references/tone.md",
      "references/example.mdMerged",
    ]);
    await expect(
      dialog.getByText("Keep the list under 30 tasks.", { exact: false })
    ).toBeVisible();
    const apply = dialog.getByRole("button", {
      exact: true,
      name: "Apply update",
    });
    await expect(apply).toBeDisabled();

    await keep(page, "local");
    await expect(dialog.getByText("Deleted in update")).toBeVisible();
    await keep(page, "remote");
    await expect(dialog.getByText("2 of 2 files resolved")).toBeVisible();
    await files.getByRole("tab", { name: /example\.md/u }).click();
    await keep(page, "local");
    await keep(page, "local");
    await expect(files.getByRole("tab").nth(2)).toHaveText(
      "references/example.mdMerged"
    );
    await keep(page, "remote");

    cli.register(
      [
        "skill",
        "update",
        "draft",
        "--keep-local",
        "SKILL.md",
        "--keep-remote",
        "references/tone.md",
        "--keep-remote",
        "references/example.md",
      ],
      applied("modified")
    );
    await apply.click();
    await expect(dialog).toBeHidden();
    await expect(
      toasts(page).getByText("Updated draft skill. Publish when ready.", {
        exact: true,
      })
    ).toBeVisible();
    expect(later(cli)).toEqual([
      [
        "skill",
        "update",
        "draft",
        "--keep-local",
        "SKILL.md",
        "--keep-remote",
        "references/tone.md",
        "--keep-remote",
        "references/example.md",
        "--json",
      ],
    ]);
  });

  test("Show merge folder reveals the skill's folder in the merge folder", async ({
    cli,
    page,
  }) => {
    await open(cli, page, "draft");
    await menuItem(page, "Show merge folder");
    await expect
      .poll(() => cli.reveals)
      .toEqual([["/home/me/.agentx/merges/draft/draft"]]);
  });

  test("Show merge folder reveals the merge folder when the skill's folder there is named otherwise", async ({
    cli,
    page,
  }) => {
    await open(cli, page, "draft");
    cli.missing("/home/me/.agentx/merges/draft/draft");
    await menuItem(page, "Show merge folder");
    await expect
      .poll(() => cli.reveals)
      .toEqual([
        ["/home/me/.agentx/merges/draft/draft"],
        ["/home/me/.agentx/merges/draft"],
      ]);
    await expect(toasts(page).getByText(/doesn't exist/u)).toHaveCount(0);
  });

  test("Apply merge with a conflict marker left shows the CLI's refusal", async ({
    cli,
    page,
  }) => {
    await open(cli, page, "draft");
    const message =
      'failed to update the skill: "/home/me/.agentx/merges/draft/draft/SKILL.md" still holds a conflict marker';
    cli.register(["skill", "update", "draft", "--continue"], {
      events: [{ code: "pending_merge", message, type: "error" }],
      exitCode: 4,
    });
    await menuItem(page, "Apply merge");
    await expect(toasts(page).getByText(message)).toBeVisible();
    await expect(banner(page)).toBeVisible();
  });

  test("Apply merge that conflicts again: the banner counts the files", async ({
    cli,
    page,
  }) => {
    await open(cli, page, "draft");
    cli.register(["skill", "update", "draft", "--continue"], {
      events: [
        {
          files: [
            { base: "b1", mine: "m1", path: "SKILL.md", theirs: "t1" },
            { base: null, mine: "m2", path: "notes.md", theirs: "t2" },
            { base: "b3", mine: "m3", path: "README.md", theirs: "t3" },
          ],
          kind: "managed",
          name: "draft",
          type: "conflict",
        },
        {
          code: "pending_merge",
          message: "draft conflicts with its update in 3 files",
          type: "error",
        },
      ],
      exitCode: 4,
    });
    await menuItem(page, "Apply merge");
    await expect(
      toasts(page).getByText(
        "draft skill has conflicts. Resolve them to finish the update",
        { exact: true }
      )
    ).toBeVisible();
    await expect(
      banner(page).getByText(
        "Your edits and the update changed the same lines in 3 files.",
        { exact: true }
      )
    ).toBeVisible();
    expect(later(cli)).toEqual([
      ["skill", "update", "draft", "--continue", "--json"],
    ]);
  });
});
