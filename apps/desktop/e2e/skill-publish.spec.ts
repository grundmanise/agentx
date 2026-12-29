// Publishing a skill from the Skills detail pane: the banners that say a skill or its edits are only
// on this machine, the Publish dialog they open, with the source of a first publish, and the toast
// of each outcome of `skill publish`.
// Every button's command line is asserted as the mocked CLI recorded it.
import type { Locator, Page } from "@playwright/test";

import type { PublishOutcome, Source } from "#/cli/events.gen.ts";

import {
  ACME_ID,
  inventoryWith,
  MINE_ID,
  readOnlySources,
  showReads,
  sources,
  sourcesWithoutDefault,
} from "./fixtures/publish.ts";
import { ACME, MINE } from "./fixtures/skills.ts";
import { expect, test } from "./harness/cli.ts";
import type { InlineEvent, MockCli, Reply } from "./harness/cli.ts";

const launchLines = [
  ["version", "--json"],
  ["doctor", "--json"],
];

const isLaunch = (line: string[]) =>
  launchLines.some((known) => known.join(" ") === line.join(" "));

/** The command lines run after the launch, but the detail pane's own read of the skill it shows. */
const later = (cli: MockCli) =>
  cli.commands.filter(
    (l) => !(isLaunch(l) || l.slice(0, 2).join(" ") === "skill show")
  );

const toasts = (page: Page) => page.getByRole("region", { name: /^Messages/u });
const pane = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Skill details" })
    .getByRole("article", { name });
const banner = (article: Locator) => article.getByRole("note");
const dialog = (page: Page) => page.getByRole("dialog", { name: /^Publish/u });

/** The source `name` among those the Publish dialog lets the user pick. */
const source = (shown: Locator, name: string) =>
  shown
    .getByRole("radiogroup", { name: "Publish to" })
    .getByRole("radio", { exact: true, name });

/** Opens a skill on the fixture machine, with every read registered. */
const openSkill = async (
  cli: MockCli,
  page: Page,
  name: string,
  listed: Source[] = sources,
  /** The skills whose read holds its answer back. */
  held: string[] = []
) => {
  cli.onServeStart({ events: [inventoryWith(listed)] });
  for (const read of showReads) {
    cli.register(["skill", "show", ...read.args], {
      events: read.events,
      ...(held.includes(read.args[0] ?? "") ? { holdAfter: 0 } : {}),
    });
  }
  await page.goto(`/#/skills/${name}`);
  await expect(pane(page, name)).toBeVisible();
};

/** Opens the Publish dialog of `name` from its banner's button. */
const openDialog = async (page: Page, name: string) => {
  await banner(pane(page, name))
    .getByRole("button", { name: "Publish" })
    .click();
  const shown = dialog(page);
  await expect(shown).toBeVisible();
  return shown;
};

/** What What changed starts with, by skill: the message of a publish that leaves it as it is. */
const summaries = {
  changelog: "changelog: edit SKILL.md and add examples.md",
  draft: "Add draft",
  review: "review: edit SKILL.md, add notes.md and 1 more file",
};

/** A `skill publish <name>` reply: the `publish` event, and the error and logs when there are. */
const publishReply = (
  name: string,
  outcome: PublishOutcome | undefined,
  rest: Partial<Reply> & { error?: InlineEvent } = {}
): Reply => {
  const events: InlineEvent[] = [
    { current: 1, phase: "publish", subject: name, type: "progress" },
  ];
  if (outcome !== undefined) {
    events.push({
      name,
      outcome,
      source: name === "review" ? ACME : MINE,
      type: "publish",
    });
  }
  if (rest.error !== undefined) {
    events.push(rest.error);
  }
  const { error: _, ...reply } = rest;
  return { events, ...reply };
};

test.describe("banners", () => {
  test("a skill of this machine: Only on this machine, with Publish", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "draft");
    const note = banner(pane(page, "draft"));
    await expect(note).toHaveAccessibleName("Only on this machine");
    await expect(note).toContainText(
      "Publish it to use it on other machines or share it."
    );
    await expect(note.getByRole("button")).toHaveText(["Publish"]);
  });

  test("an edited skill of a writable source: Edits not published, with Publish", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "review");
    const note = banner(pane(page, "review"));
    await expect(note).toHaveAccessibleName("Edits not published");
    await expect(note).toContainText("Publish to share them on acme/skills.");
    await expect(note.getByRole("button")).toHaveText(["Publish"]);
    await expect(
      pane(page, "review").getByRole("region", { name: "Files" })
    ).toContainText("edited");
  });

  test("an edited skill of a read-only source: Edited locally, with the count of its edits", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "lint");
    const note = banner(pane(page, "lint"));
    await expect(note).toHaveAccessibleName("Edited locally");
    await expect(note).toContainText(
      "1 file differs from zeta/tools. Updates keep your edits."
    );
  });

  test("an edited skill of a read-only source, before its read answers: Updates keep your edits", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "lint", sources, ["lint"]);
    const note = banner(pane(page, "lint"));
    await expect(note).toHaveAccessibleName("Edited locally");
    await expect(note).toContainText("Updates keep your edits.");
  });
});

test.describe("the Publish dialog", () => {
  test("opens with the changed files the pane read; Publish sends the summary it starts with", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "changelog");
    await expect(
      pane(page, "changelog").getByRole("region", { name: "Files" })
    ).toContainText("edited");
    const shown = await openDialog(page, "changelog");
    await expect(shown).toContainText(
      "The changelog skill will be published to me/own-skills."
    );
    const field = shown.getByRole("textbox", { name: "What changed" });
    await expect(field).toHaveValue(summaries.changelog);
    await expect(field).toBeFocused();
    const changed = shown.getByRole("list", { name: "Changed files" });
    await expect(changed.getByRole("listitem")).toHaveText([
      "SKILL.mdedited",
      "examples.mdadded",
    ]);
    cli.register(
      ["skill", "publish", "changelog", "--message", summaries.changelog],
      publishReply("changelog", "pushed")
    );
    await shown.getByRole("button", { name: "Publish" }).click();
    await expect(
      toasts(page).getByText("Published changelog skill")
    ).toBeVisible();
    await expect(shown).toBeHidden();
    // The dialog read nothing: the pane's read of the skill held its files.
    expect(later(cli)).toEqual([
      [
        "skill",
        "publish",
        "changelog",
        "--message",
        summaries.changelog,
        "--json",
      ],
    ]);
  });

  test("Enter publishes, with the message typed", async ({ cli, page }) => {
    await openSkill(cli, page, "changelog");
    const shown = await openDialog(page, "changelog");
    cli.register(
      ["skill", "publish", "changelog", "--message", "Tighten the wording"],
      publishReply("changelog", "pushed")
    );
    const field = shown.getByRole("textbox", { name: "What changed" });
    await field.fill("  Tighten the wording ");
    await field.press("Enter");
    await expect(
      toasts(page).getByText("Published changelog skill")
    ).toBeVisible();
    expect(later(cli).at(-1)).toEqual([
      "skill",
      "publish",
      "changelog",
      "--message",
      "Tighten the wording",
      "--json",
    ]);
  });

  test("What changed is optional: Publish with it empty runs with no message", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "changelog");
    const shown = await openDialog(page, "changelog");
    const field = shown.getByRole("textbox", { name: "What changed" });
    await field.fill("   ");
    cli.register(
      ["skill", "publish", "changelog"],
      publishReply("changelog", "pushed")
    );
    await shown.getByRole("button", { name: "Publish" }).click();
    await expect(
      toasts(page).getByText("Published changelog skill")
    ).toBeVisible();
    expect(later(cli).at(-1)).toEqual([
      "skill",
      "publish",
      "changelog",
      "--json",
    ]);
  });

  test("shows the run's progress until it ends", async ({ cli, page }) => {
    await openSkill(cli, page, "changelog");
    const shown = await openDialog(page, "changelog");
    const run = cli.register(
      ["skill", "publish", "changelog", "--message", summaries.changelog],
      {
        events: [
          { current: 1, phase: "fetch", subject: MINE, type: "progress" },
          {
            current: 1,
            phase: "publish",
            subject: "changelog",
            type: "progress",
          },
          {
            name: "changelog",
            outcome: "pushed",
            source: MINE,
            type: "publish",
          },
        ],
        holdAfter: 1,
      }
    );
    await shown.getByRole("button", { name: "Publish" }).click();
    await run.started;
    await expect(shown.getByRole("status")).toHaveText(
      "Fetching me/own-skills…"
    );
    await expect(shown.getByRole("button", { name: "Publish" })).toBeDisabled();
    run.release();
    await expect(
      toasts(page).getByText("Published changelog skill")
    ).toBeVisible();
  });
});

test.describe("the first publish of a skill of this machine", () => {
  test("the Default is picked, another writable source can be, and every file is listed as new", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "draft");
    const shown = await openDialog(page, "draft");
    await expect(shown).toHaveAccessibleName("Publish draft");
    await expect(shown.getByRole("radio")).toHaveCount(2);
    await expect(source(shown, "me/own-skills Default")).toBeChecked();
    await expect(shown.getByRole("checkbox")).toHaveCount(0);
    // Every file goes, even of a fork that matches the commit that created it.
    await expect(shown.getByRole("listitem")).toHaveText([
      "SKILL.mdnew",
      "assets/logo.pngnew",
      "reference.pdfnew",
      "reference/forms.mdnew",
    ]);
    cli.register(
      [
        "skill",
        "publish",
        "draft",
        "--to",
        ACME_ID,
        "--message",
        summaries.draft,
      ],
      publishReply("draft", "pushed")
    );
    await source(shown, "acme/skills").click();
    await shown.getByRole("button", { name: "Publish" }).click();
    await expect(toasts(page).getByText("Published draft skill")).toBeVisible();
    expect(later(cli)).toEqual([
      [
        "skill",
        "publish",
        "draft",
        "--to",
        ACME_ID,
        "--message",
        summaries.draft,
        "--json",
      ],
    ]);
  });

  test("with no Default: a source must be picked, and can be made the default", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "draft", sourcesWithoutDefault, ["draft"]);
    const shown = await openDialog(page, "draft");
    // The message is there before the files are read.
    await expect(shown).toContainText("Reading the files…");
    await expect(
      shown.getByRole("textbox", { name: "What changed" })
    ).toHaveValue(summaries.draft);
    await expect(shown.getByRole("radio", { checked: true })).toHaveCount(0);
    const publish = shown.getByRole("button", { name: "Publish" });
    await expect(publish).toBeDisabled();
    await source(shown, "me/own-skills").click();
    await shown.getByRole("switch", { name: "Make this the default" }).click();
    cli.register(
      [
        "skill",
        "publish",
        "draft",
        "--to",
        MINE_ID,
        "--message",
        summaries.draft,
      ],
      publishReply("draft", "pushed")
    );
    cli.register(["source", "default", MINE_ID]);
    await publish.click();
    await expect(toasts(page).getByText("Published draft skill")).toBeVisible();
    expect(later(cli)).toEqual([
      [
        "skill",
        "publish",
        "draft",
        "--to",
        MINE_ID,
        "--message",
        summaries.draft,
        "--json",
      ],
      ["source", "default", MINE_ID, "--json"],
    ]);
  });

  test("a source that holds the name: the CLI's reason, and the default stays unset", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "draft", sourcesWithoutDefault);
    const shown = await openDialog(page, "draft");
    await source(shown, "me/own-skills").click();
    await shown.getByRole("switch", { name: "Make this the default" }).click();
    cli.register(
      [
        "skill",
        "publish",
        "draft",
        "--to",
        MINE_ID,
        "--message",
        summaries.draft,
      ],
      publishReply("draft", undefined, {
        error: {
          code: "refused",
          message: `${MINE} already holds a skill called draft, so yours was not published`,
          type: "error",
        },
        exitCode: 6,
      })
    );
    await shown.getByRole("button", { name: "Publish" }).click();
    await expect(
      toasts(page).getByText("already holds a skill called draft")
    ).toBeVisible();
    expect(later(cli)).toEqual([
      [
        "skill",
        "publish",
        "draft",
        "--to",
        MINE_ID,
        "--message",
        summaries.draft,
        "--json",
      ],
    ]);
  });

  test("with no source to publish to: Add source adds one, then the dialog opens again", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "draft", readOnlySources);
    const shown = await openDialog(page, "draft");
    await expect(shown).toContainText(
      "You have no source to publish to. Add one you can push to."
    );
    await shown.getByRole("button", { name: "Add source" }).click();
    const add = page.getByRole("dialog", { name: "Add source" });
    await add.getByRole("textbox").fill("me/own-skills");
    const run = cli.register(["source", "add", "me/own-skills"], {
      events: [{ access: "writable", id: MINE_ID, type: "source", url: MINE }],
      holdAfter: 0,
    });
    await add.getByRole("button", { name: "Add" }).click();
    await run.started;
    await cli.serveEmit([
      { ...inventoryWith(sourcesWithoutDefault), scan_counter: 2 },
    ]);
    run.release();
    await expect(source(dialog(page), "me/own-skills")).toBeVisible();
  });
});

test.describe("outcomes", () => {
  test("up to date: not published, as it already matches the published version", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "changelog");
    const shown = await openDialog(page, "changelog");
    cli.register(
      ["skill", "publish", "changelog", "--message", summaries.changelog],
      publishReply("changelog", "up to date")
    );
    await shown.getByRole("button", { name: "Publish" }).click();
    await expect(
      toasts(page).getByText(
        "changelog skill was not published. It already matches the published version."
      )
    ).toBeVisible();
  });

  test("moved: a newer version in the source, and Update runs skill update <name>", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "review");
    const shown = await openDialog(page, "review");
    cli.register(
      ["skill", "publish", "review", "--message", summaries.review],
      publishReply("review", "moved", {
        error: {
          code: "refused",
          hint: "run 'agentx skill update review' to take the change in, then publish again",
          message: `${ACME} changed review since it was installed, so it was not published`,
          type: "error",
        },
        exitCode: 6,
      })
    );
    await shown.getByRole("button", { name: "Publish" }).click();
    await expect(
      toasts(page).getByText(
        "There is a newer version of review skill in acme/skills. Update it first, then publish your changes."
      )
    ).toBeVisible();
    cli.register(["skill", "update", "review"], {
      events: [{ ok: true, type: "result" }],
    });
    await toasts(page).getByRole("button", { name: "Update" }).click();
    await expect(toasts(page).getByText("Updated review skill")).toBeVisible();
    expect(later(cli).slice(-2)).toEqual([
      ["skill", "publish", "review", "--message", summaries.review, "--json"],
      ["skill", "update", "review", "--json"],
    ]);
  });

  for (const [outcome, exitCode, code, message, hint, sentence] of [
    [
      "declined",
      6,
      "refused",
      `${MINE} declined main: protected branch`,
      `once ${MINE} takes it, run 'agentx skill publish changelog' again`,
      "changelog skill was not published. me/own-skills does not take direct changes. Your edits stay on this machine.",
    ],
    [
      "denied",
      3,
      "source",
      `${MINE} did not let this machine push to it: permission denied`,
      "check that the git credential helper or SSH key used for it may push there",
      `${MINE} did not let this machine push to it: permission denied. Check that the git credential helper or SSH key used for it may push there.`,
    ],
  ] as const) {
    test(`${outcome} (exit ${exitCode}): what the source refused, and what to do or what stays`, async ({
      cli,
      page,
    }) => {
      await openSkill(cli, page, "changelog");
      const shown = await openDialog(page, "changelog");
      cli.register(
        ["skill", "publish", "changelog", "--message", summaries.changelog],
        publishReply("changelog", outcome, {
          error: { code, hint, message, type: "error" },
          exitCode,
        })
      );
      await shown.getByRole("button", { name: "Publish" }).click();
      // The message and the hint as one sentence-cased paragraph.
      await expect(
        toasts(page).getByText(sentence, { exact: true })
      ).toBeVisible();
    });
  }

  test("a failure whose message and hint start with skills' names keeps their case", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "changelog");
    const shown = await openDialog(page, "changelog");
    cli.register(
      ["skill", "publish", "changelog", "--message", summaries.changelog],
      publishReply("changelog", undefined, {
        error: {
          code: "internal",
          // "draft" is another skill in the library: the error toast keeps any skill's name.
          hint: "draft went out in the same push; publish changelog again",
          message: "changelog could not be published: the push was cut off",
          type: "error",
        },
        exitCode: 10,
      })
    );
    await shown.getByRole("button", { name: "Publish" }).click();
    await expect(
      toasts(page).getByText(
        "changelog could not be published: the push was cut off. draft went out in the same push; publish changelog again.",
        { exact: true }
      )
    ).toBeVisible();
  });

  test("a hint that names a command shows the app's words: exit 5, with Add source", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "review");
    const shown = await openDialog(page, "review");
    cli.register(
      ["skill", "publish", "review", "--message", summaries.review],
      publishReply("review", undefined, {
        error: {
          code: "not_found",
          hint: `run 'agentx source add ${ACME}' to add it again, then publish again`,
          message: `review was installed from ${ACME}, which was removed from this machine, so it cannot be published`,
          type: "error",
        },
        exitCode: 5,
      })
    );
    await shown.getByRole("button", { name: "Publish" }).click();
    const toast = toasts(page).getByRole("listitem");
    await expect(
      toast.getByText(
        `review was installed from ${ACME}, which was removed from this machine, so it cannot be published. Add the source again, then publish again.`,
        { exact: true }
      )
    ).toBeVisible();
    cli.register(["source", "add", ACME], {
      events: [{ type: "source", url: ACME }],
    });
    await toast.getByRole("button", { name: "Add source" }).click();
    await expect
      .poll(() => later(cli).at(-1))
      .toEqual(["source", "add", ACME, "--json"]);
  });
});
