// The sync status at the right of the title bar: its states from the inventory, the popover it opens
// with what there is to publish by source, Publish all from that popover, one skill at a time, and
// when the sources were last checked. Every click's command line is asserted as the mocked CLI
// recorded it.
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

/** The skills Publish all publishes on the fixture machine, in order, each with its source. */
const OUTGOING = [
  ["changelog", MINE],
  ["notes", MINE],
  ["review", ACME],
] as const;

/** The `skill publish` command lines the mocked CLI ran. */
const publishes = (cli: MockCli) =>
  cli.commands.filter((l) => l.slice(0, 2).join(" ") === "skill publish");

/** Opens the popover and runs its Publish all. */
const publishAll = async (page: Page) => {
  await status(page).click();
  await popover(page).getByRole("button", { name: "Publish all" }).click();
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
  test("counts the edited skills of every source it can publish to, which a screen reader is told", async ({
    cli,
    page,
  }) => {
    launch(cli);
    await page.goto("/");
    await expect(status(page)).toHaveText("3 to publish");
    // The Skills screen may still show its own status while it reads the first skill's files.
    await expect(
      page.getByRole("status").filter({ hasText: "to publish" })
    ).toHaveText("3 to publish");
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
    await expect(status(page)).toHaveText("3 to publish");
  });
});

test.describe("popover", () => {
  test("lists what to publish by source, no skill of this machine; a row opens the skill and the popover stays open", async ({
    cli,
    page,
  }) => {
    launch(cli);
    await page.goto("/");
    await status(page).click();
    await expect(
      group(page, "To me/own-skills").getByRole("listitem")
    ).toHaveText(["changelog", "notes"]);
    await expect(
      group(page, "To acme/skills").getByRole("listitem")
    ).toHaveText(["review"]);
    await expect(popover(page).getByRole("listitem")).toHaveCount(3);
    await expect(
      popover(page).getByRole("button", { name: "Publish all" })
    ).toBeVisible();
    await expect(popover(page)).toContainText("Not checked yet");

    await group(page, "To acme/skills")
      .getByRole("button", { name: "review" })
      .click();
    await expect(page).toHaveURL(/#\/skills\/review$/u);
    await expect(pane(page, "review")).toBeVisible();
    await expect(popover(page)).toBeVisible();
  });

  test("synced: says so, with when serve last checked; a failed check leaves that time", async ({
    cli,
    page,
  }) => {
    launch(cli, "synced");
    await page.goto("/");
    await expect(status(page)).toHaveText("Synced");
    // Five and a half minutes ago: the status reads the clock once a minute.
    const checkedAt = new Date(Date.now() - 330_000).toISOString();
    await cli.serveEmit([
      {
        checked_at: checkedAt,
        ok: true,
        type: "update_check",
      },
      {
        checked_at: new Date().toISOString(),
        ok: false,
        type: "update_check",
      },
    ]);
    await status(page).hover();
    await expect(page.getByRole("tooltip")).toHaveText("Checked 5 minutes ago");
    await status(page).click();
    await expect(popover(page)).toContainText("Everything is synced");
    await expect(popover(page)).toContainText("Checked 5 minutes ago");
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
    await expect(popover(page)).toContainText("Checked 5 minutes ago");

    // Each pair of the status and the popover's check time, as the page draws them from here on.
    await page.evaluate(() => {
      const seen: string[] = [];
      window.syncStates = seen;
      const record = () => {
        const label = document.querySelector(
          'header button[aria-expanded="true"]'
        )?.textContent;
        const checked = /(?:Not checked yet|Checked .*)$/u.exec(
          document.querySelector('[role="dialog"][aria-label="Sync"]')
            ?.textContent ?? ""
        )?.[0];
        const state = `${label}, ${checked}`;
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
    await expect(
      group(page, "To me/own-skills").getByRole("listitem")
    ).toHaveText(["notes"]);
    expect(await page.evaluate(() => window.syncStates)).toEqual([
      "Synced, Checked 5 minutes ago",
      "1 to publish, Checked just now",
    ]);
  });
});

test.describe("publish", () => {
  test("Publish all runs one skill publish after another, shows its progress, then says how many", async ({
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
    await publishAll(page);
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

  test("Publish beside a source publishes its skills alone", async ({
    cli,
    page,
  }) => {
    launch(cli);
    answer(cli, OUTGOING[2], "pushed");
    await page.goto("/");
    await status(page).click();
    await popover(page)
      .getByRole("button", { name: "Publish to acme/skills" })
      .click();
    await expect(toasts(page)).toContainText("Published 1 skill");
    expect(publishes(cli)).toEqual([["skill", "publish", "review", "--json"]]);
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
    await publishAll(page);
    const toast = toasts(page);
    await expect(toast).toContainText(
      "There is a newer version of notes skill in me/own-skills. Update it first, then publish your changes."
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
    await publishAll(page);
    const toast = toasts(page).getByRole("listitem");
    await expect(toast).toContainText("Published 2 of 3 skills");
    await expect(toast).toContainText(
      `${MINE} declined main: protected branch. Publish again once ${MINE} takes it.`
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
    await publishAll(page);
    await expect(toasts(page)).toContainText(
      "No skills were published. They already match the published versions."
    );
  });
});
