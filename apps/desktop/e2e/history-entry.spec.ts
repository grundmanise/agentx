// History: the subject of the commit that created a fork links to the skill it came from, and a
// skill of a writable source shows the history the source has, with who made each commit.
import type { Page } from "@playwright/test";

import type { HistoryEvent } from "#/cli/events.gen.ts";

import { inventoryWith, showReads } from "./fixtures/publish.ts";
import { ACME, inventory, registerShowReads } from "./fixtures/skills.ts";
import { expect, test } from "./harness/cli.ts";
import type { MockCli } from "./harness/cli.ts";

const sheet = (page: Page) => page.getByRole("dialog", { name: "History" });
const details = (page: Page) =>
  page.getByRole("region", { name: "Skill details" });

/** Starts the app on the fixture machine, with the read of every skill. */
const start = (cli: MockCli) => {
  cli.onServeStart({ events: [inventory] });
  registerShowReads(cli);
};

/** Opens pdf-letters, a fork, and its History sheet. */
const openSheet = async (cli: MockCli, page: Page) => {
  start(cli);
  await page.goto("/#/skills/pdf-letters");
  await details(page).getByRole("button", { name: "Show all 4" }).click();
  await expect(sheet(page)).toBeVisible();
};

test("the subject of a fork's first commit links to the skill it came from", async ({
  cli,
  page,
}) => {
  await openSheet(cli, page);
  const subject = "Fork pdf-letters from https://github.com/acme/skills";
  const files = sheet(page).getByRole("button", {
    name: `Show the files of ${subject}`,
  });
  await files.click();
  await expect(files).toHaveAttribute("aria-expanded", "true");

  // The fork's name leads to the skill's folder in its source, as Forked from does.
  const links = sheet(page).getByRole("link");
  await expect(links).toHaveText(["pdf-letters"]);
  await links.click();
  await expect.poll(() => cli.openedUrls).toEqual([`${ACME}/tree/HEAD/pdf`]);
});

/** A commit of a skill in its source, by `author`. */
const sourceCommit = (
  name: string,
  subject: string,
  author: string
): HistoryEvent => ({
  author: `${author} <someone@example.com>`,
  commit: `${name} ${subject}`,
  files: [{ path: "SKILL.md", status: "modified" }],
  message: subject,
  name,
  parents: [],
  schema_version: 9,
  subject,
  time: "2026-10-02T14:03:00Z",
  type: "history",
});

test("a skill of a writable source shows what skill show holds, then its source's history with each author, again after a publish", async ({
  cli,
  page,
}) => {
  const added = sourceCommit("changelog", "Add changelog", "Robin");
  const theirs = sourceCommit("changelog", "Shorten the intro", "Kim");
  const mine = sourceCommit("changelog", "Add examples", "Robin");
  const machine = inventoryWith();
  cli.onServeStart({ events: [machine] });
  for (const read of showReads) {
    cli.register(["skill", "show", ...read.args], {
      events: [
        ...read.events,
        ...(read.args[0] === "changelog" ? [added] : []),
      ],
    });
  }
  const fetching = cli.register(["skill", "history", "changelog"], {
    events: [theirs, added],
    holdAfter: 0,
  });
  await page.goto("/#/skills/changelog");
  const entries = details(page)
    .getByRole("region", { name: "History" })
    .getByRole("listitem");
  await expect(entries).toHaveText([/^Add changelog.* · Robin · 1 file$/u]);
  await fetching.started;
  fetching.release();
  await expect(entries).toHaveText([
    /^Shorten the intro.* · Kim · 1 file$/u,
    /^Add changelog.* · Robin · 1 file$/u,
  ]);

  // The publish gives the skill a new version.
  cli.register(["skill", "history", "changelog"], {
    events: [mine, theirs, added],
  });
  await cli.serveEmit([
    {
      ...machine,
      library: machine.library.map((entry) =>
        entry.name === "changelog"
          ? { ...entry, source_hash: entry.content_hash, state: "current" }
          : entry
      ),
      scan_counter: 2,
    },
  ]);
  await expect(entries.first()).toHaveText(/^Add examples/u);
});

test("the arrow keys go through the list without fetching the history of each skill", async ({
  cli,
  page,
}) => {
  cli.onServeStart({ events: [inventoryWith()] });
  registerShowReads(cli, showReads);
  for (const name of ["pdf", "review", "changelog"]) {
    cli.register(["skill", "history", name], {
      events: [sourceCommit(name, `Add ${name}`, "Robin")],
    });
  }
  await page.goto("/#/skills/pdf");
  await expect(details(page).getByText("Add pdf")).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(details(page).getByText("Add changelog")).toBeVisible();
  expect(
    cli.commands
      .filter((l) => l.slice(0, 2).join(" ") === "skill history")
      .map((l) => l[2])
  ).toEqual(["pdf", "changelog"]);
});
