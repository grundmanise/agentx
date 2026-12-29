// The sync status at the right of the title bar: its states from the inventory, the popover it opens
// with what there is to publish by source, the publish of the skills checked there, one at a time,
// the dialog that edits how one is published, the setting that leaves new skills out, and when the
// sources were last checked. Every click's command line is asserted as the mocked CLI recorded it.
import type { Page } from "@playwright/test";

import type { PublishOutcome } from "#/cli/events.gen.ts";

import {
  inventoryOf,
  launch,
  sources,
  syncedLibrary,
} from "./fixtures/palette-publish.ts";
import { ACME, MINE } from "./fixtures/skills.ts";
import { expect, test } from "./harness/cli.ts";
import type { MockCli } from "./harness/cli.ts";

declare global {
  interface Window {
    /** Each pair of the sync status and the popover's check time the page drew, as a test records them. */
    syncStates?: string[];
  }
}

const status = (page: Page) =>
  page.getByRole("banner").getByRole("button", { name: /publish|sync/iu });
const popover = (page: Page) => page.getByRole("dialog", { name: "Sync" });
const group = (page: Page, name: string) =>
  popover(page).getByRole("region", { name });
const toasts = (page: Page) => page.getByRole("region", { name: /^Messages/u });
const pane = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Skill details" })
    .getByRole("article", { name });

/** The edited skills of the fixture machine, in order, each with its source. */
const OUTGOING = [
  ["changelog", MINE],
  ["notes", MINE],
  ["review", ACME],
] as const;

/** The `skill publish` command lines the mocked CLI ran. */
const publishes = (cli: MockCli) =>
  cli.commands.filter((l) => l.slice(0, 2).join(" ") === "skill publish");

const publishButton = (page: Page) =>
  popover(page).getByRole("button", { exact: true, name: "Publish" });
const checkbox = (page: Page, name: string) =>
  popover(page).getByRole("checkbox", { exact: true, name });

/** Opens the popover and publishes the edited skills, without the new one. */
const publishEdited = async (page: Page) => {
  await status(page).click();
  await checkbox(page, "draft").click();
  await publishButton(page).click();
};

/** Opens the Publish dialog of `name` from its row in the open popover. */
const edit = async (page: Page, name: string, title: string) => {
  await popover(page)
    .getByRole("button", { exact: true, name: `Edit ${name}` })
    .click();
  const dialog = page.getByRole("dialog", { name: title });
  await expect(dialog).toBeVisible();
  return dialog;
};

/** Answers the publish of `name` to `source` with `outcome`, and an error for one that failed. */
const answer = (
  cli: MockCli,
  [name, source]: readonly [string, string],
  outcome: PublishOutcome | undefined,
  failed?: { exitCode: number; message: string; hint?: string }
) =>
  cli.register(["skill", "publish", name], {
    events: [
      ...(outcome === undefined
        ? []
        : [{ name, outcome, source, type: "publish" } as const]),
      ...(failed === undefined
        ? []
        : [
            {
              code: failed.exitCode === 3 ? "source" : "refused",
              message: failed.message,
              type: "error",
              ...(failed.hint === undefined ? {} : { hint: failed.hint }),
            } as const,
          ]),
    ],
    exitCode: failed?.exitCode ?? 0,
  });

test.describe("states", () => {
  test("counts the edited and the new skills, which a screen reader is told", async ({
    cli,
    page,
  }) => {
    launch(cli);
    await page.goto("/");
    await expect(status(page)).toHaveText("4 to publish");
    // The Skills screen may still show its own status while it reads the first skill's files.
    await expect(
      page.getByRole("status").filter({ hasText: "to publish" })
    ).toHaveText("4 to publish");
  });

  test("no source to publish to: no status", async ({ cli, page }) => {
    launch(cli, "read-only");
    await page.goto("/");
    await expect(pane(page, "draft")).toBeVisible();
    await expect(status(page)).toHaveCount(0);
  });

  test("is hidden while the startup layer shows", async ({ cli, page }) => {
    launch(cli);
    cli.register(["doctor"], {
      events: [
        {
          check: "store",
          detail: "/home/me/.agentx/store.git: not a git repository",
          status: "fail",
          type: "doctor",
        },
      ],
      exitCode: 8,
    });
    await page.goto("/");
    await expect(
      page.getByRole("region", { name: "Startup checks" })
    ).toBeVisible();
    await expect(status(page)).toHaveCount(0);

    cli.register(["doctor"]);
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(status(page)).toHaveText("4 to publish");
  });
});

test.describe("popover", () => {
  test("lists the edited and the new skills, checked, by the source they go to", async ({
    cli,
    page,
  }) => {
    launch(cli);
    await page.goto("/");
    await status(page).click();
    await expect(
      group(page, "To me/own-skills").getByRole("checkbox")
    ).toHaveCount(3);
    await expect(checkbox(page, "changelog")).toBeChecked();
    await expect(checkbox(page, "notes")).toBeChecked();
    await expect(checkbox(page, "draft")).toBeChecked();
    await expect(
      group(page, "To me/own-skills")
        .getByRole("listitem")
        .filter({ hasText: "New" })
    ).toHaveCount(1);
    await expect(
      group(page, "To acme/skills").getByRole("checkbox", { name: "review" })
    ).toBeChecked();

    for (const name of ["changelog", "draft", "notes", "review"]) {
      // oxlint-disable-next-line no-await-in-loop -- one click at a time
      await popover(page).getByText(name, { exact: true }).click();
    }
    await expect(publishButton(page)).toBeDisabled();
  });

  test("synced: says so, with when serve last checked, also when that check found nothing new", async ({
    cli,
    page,
  }) => {
    launch(cli, "synced", {
      checked: new Date(Date.now() - 930_000).toISOString(),
    });
    await page.goto("/");
    await expect(status(page)).toHaveText("Synced");
    // Five and a half minutes ago: the status reads the clock once a minute.
    await cli.serveEmit([
      {
        checked_at: new Date(Date.now() - 330_000).toISOString(),
        type: "update_check",
      },
    ]);
    await status(page).hover();
    await expect(page.getByRole("tooltip")).toHaveText(
      "Sources checked 5 minutes ago"
    );
    await status(page).click();
    await expect(popover(page)).toContainText("Everything is synced");
    await expect(popover(page)).toContainText("Sources checked 5 minutes ago");
  });

  test("synced, and no check ended yet: the popover and the tooltip name no time", async ({
    cli,
    page,
  }) => {
    launch(cli, "synced");
    await page.goto("/");
    await status(page).hover();
    await expect(page.getByRole("tooltip")).toHaveCount(0);
    await status(page).click();
    await expect(popover(page)).toHaveText("Everything is synced");
  });

  test("List new skills to publish off, in Settings: a new skill is neither counted nor listed", async ({
    cli,
    page,
  }) => {
    launch(cli);
    await page.goto("/#/settings");
    await expect(status(page)).toHaveText("4 to publish");
    const setting = page.getByRole("switch", {
      name: "List new skills to publish",
    });
    await expect(setting).toBeChecked();
    await setting.click();
    await expect(status(page)).toHaveText("3 to publish");
    await status(page).click();
    await expect(popover(page).getByRole("checkbox")).toHaveCount(3);
    await expect(checkbox(page, "draft")).toHaveCount(0);

    await page.reload();
    await expect(status(page)).toHaveText("3 to publish");
  });

  test("what a check found comes with the time of that check, in one change", async ({
    cli,
    page,
  }) => {
    // Five and a half minutes ago: the status reads the clock once a minute.
    launch(cli, "synced", {
      checked: new Date(Date.now() - 330_000).toISOString(),
    });
    await page.goto("/");
    await status(page).click();
    await expect(popover(page)).toContainText("Sources checked 5 minutes ago");

    // Each pair of the status and the popover's check time, as the page draws them from here on.
    await page.evaluate(() => {
      const seen: string[] = [];
      window.syncStates = seen;
      const record = () => {
        const label = document.querySelector(
          'header button[aria-expanded="true"]'
        )?.textContent;
        const checked = /Sources checked .*$/u.exec(
          document.querySelector('[role="dialog"][aria-label="Sync"]')
            ?.textContent ?? ""
        )?.[0];
        const state = `${label}, ${checked ?? "no time"}`;
        if (seen.at(-1) !== state) {
          seen.push(state);
        }
      };
      record();
      new MutationObserver(record).observe(document.body, {
        attributes: true,
        characterData: true,
        childList: true,
        subtree: true,
      });
    });
    await cli.serveEmit([
      {
        ...inventoryOf(
          syncedLibrary.map((entry) =>
            entry.name === "notes" ? { ...entry, state: "modified" } : entry
          ),
          sources,
          new Date().toISOString()
        ),
        scan_counter: 2,
      },
    ]);
    await expect(checkbox(page, "notes")).toBeChecked();
    expect(await page.evaluate(() => window.syncStates)).toEqual([
      "Synced, Sources checked 5 minutes ago",
      "1 to publish, no time",
    ]);
  });
});

test.describe("publish", () => {
  test("Publish runs one skill publish after another, shows its progress, then says how many", async ({
    cli,
    page,
  }) => {
    launch(cli);
    const [changelog, notes, review] = OUTGOING;
    answer(cli, changelog, "pushed");
    const run = cli.register(["skill", "publish", "notes"], {
      events: [
        { name: "notes", outcome: "pushed", source: MINE, type: "publish" },
      ],
      holdAfter: 0,
    });
    answer(cli, review, "pushed");
    await page.goto("/");
    await publishEdited(page);
    await run.started;
    await expect(status(page)).toHaveText("Publishing 2 of 3");
    await expect(status(page)).toHaveAttribute("aria-busy", "true");
    // Its progress runs on the pill's rim.
    await expect(status(page).locator("canvas[data-progress]")).toBeAttached();
    run.release();

    await expect(toasts(page)).toContainText("Published 3 skills");
    expect(notes[0]).toBe("notes");
    expect(publishes(cli)).toEqual([
      ["skill", "publish", "changelog", "--json"],
      ["skill", "publish", "notes", "--json"],
      ["skill", "publish", "review", "--json"],
    ]);
  });

  test("Edit picks where a new skill goes and what changed: Done checks it and runs nothing, Publish sends them all", async ({
    cli,
    page,
  }) => {
    launch(cli);
    const runs = [
      ["draft", "--to", "1111111111111111", "--message", "Add draft"],
      ["review", "--message", "Shorter checklist"],
    ] as const;
    for (const [name, ...flags] of runs) {
      cli.register(["skill", "publish", name, ...flags], {
        events: [{ name, outcome: "pushed", source: ACME, type: "publish" }],
      });
    }
    await page.goto("/");
    await status(page).click();
    await checkbox(page, "changelog").click();
    await checkbox(page, "notes").click();
    await checkbox(page, "draft").click();

    const first = await edit(page, "draft", "Publish draft");
    await expect(
      first.getByRole("radio", { name: "me/own-skills Default" })
    ).toBeChecked();
    await first.getByRole("radio", { name: "acme/skills" }).click();
    await first.getByRole("button", { name: "Done" }).click();
    await expect(first).toHaveCount(0);
    await expect(
      group(page, "To acme/skills").getByRole("checkbox", { name: "draft" })
    ).toBeChecked();

    const second = await edit(page, "review", "Publish changes");
    await second.getByLabel("What changed").fill("Shorter checklist");
    await second.getByRole("button", { name: "Done" }).click();
    // What was typed is still there, and Cancel keeps it.
    const again = await edit(page, "review", "Publish changes");
    await expect(again.getByLabel("What changed")).toHaveValue(
      "Shorter checklist"
    );
    await again.getByLabel("What changed").fill("Something else");
    await again.getByRole("button", { name: "Cancel" }).click();
    await expect(popover(page)).toBeVisible();
    expect(publishes(cli)).toEqual([]);

    await publishButton(page).click();
    await expect(toasts(page)).toContainText("Published 2 skills");
    expect(publishes(cli)).toEqual(
      runs.map((run) => ["skill", "publish", ...run, "--json"])
    );
  });

  test("a skill its source changed: the others are published, and Update runs skill update", async ({
    cli,
    page,
  }) => {
    launch(cli);
    const [changelog, notes, review] = OUTGOING;
    answer(cli, changelog, "pushed");
    answer(cli, notes, "moved", {
      exitCode: 6,
      message: `${MINE} changed notes since it was installed, so it was not published`,
    });
    answer(cli, review, "pushed");
    cli.register(["skill", "update", "notes"], {
      events: [{ name: "notes", state: "current", type: "library_skill" }],
    });
    await page.goto("/");
    await publishEdited(page);
    const toast = toasts(page);
    await expect(toast).toContainText(
      "Published 2 of 3 skills. There is a newer version of notes skill in me/own-skills. Update it first, then publish your changes."
    );
    expect(publishes(cli)).toHaveLength(3);
    await toast.getByRole("button", { name: "Update" }).click();
    await expect
      .poll(() => cli.commands.at(-1))
      .toEqual(["skill", "update", "notes", "--json"]);
  });

  test("a refusal: how many were published, and the first reason in the app's words", async ({
    cli,
    page,
  }) => {
    launch(cli);
    const [changelog, notes, review] = OUTGOING;
    answer(cli, changelog, "pushed");
    answer(cli, notes, "declined", {
      exitCode: 6,
      hint: `once ${MINE} takes it, run 'agentx skill publish notes' again`,
      message: `${MINE} declined main: protected branch`,
    });
    answer(cli, review, "pushed");
    await page.goto("/");
    await publishEdited(page);
    const toast = toasts(page).getByRole("listitem");
    await expect(toast).toContainText("Published 2 of 3 skills");
    await expect(toast).toContainText(
      "notes skill was not published. me/own-skills does not take direct changes. Your edits stay on this machine."
    );
    expect(publishes(cli)).toHaveLength(3);
  });

  test("every skill already matches: no skills were published, and why", async ({
    cli,
    page,
  }) => {
    launch(cli);
    for (const skill of OUTGOING) {
      answer(cli, skill, "up to date");
    }
    await page.goto("/");
    await publishEdited(page);
    await expect(toasts(page)).toContainText(
      "No skills were published. They already match the published versions."
    );
  });
});
