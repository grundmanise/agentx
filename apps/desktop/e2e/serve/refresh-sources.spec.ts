// Refresh one source, then every source, after new commits upstream: each source's card and skill
// list follow its new head. A refresh fetches and checks no update; Check updates then counts the
// installed skills that changed. A source whose repository is gone fails alone, and says so, while
// the others still refresh.
import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

import {
  expect,
  expectScreen,
  journal,
  pushToSource,
  scan,
  test,
} from "../harness/serve.ts";
import type { Machine } from "../harness/serve.ts";

test.use({ preset: "typical" });

const acme = "acme-labs/agent-skills";
const paperplane = "paperplane-dev/skills";

const bare = (machine: Machine, slug: string) =>
  path.join(machine.remotes, `${slug}.git`);

const git = (machine: Machine, slug: string, ...args: string[]) =>
  spawnSync("git", [`--git-dir=${bare(machine, slug)}`, ...args], {
    encoding: "utf-8",
    env: machine.env,
  }).stdout.trim();

/** What the repo's head holds and is: its skill folders, in git's order, A to Z, and its short commit. */
const head = (machine: Machine, slug: string) => ({
  commit: git(machine, slug, "rev-parse", "--short=7", "HEAD"),
  skills: git(machine, slug, "ls-tree", "--name-only", "HEAD", "skills/")
    .split("\n")
    .map((folder) => folder.replace("skills/", "")),
});

/** The short commit agentx last fetched of the source, in `agentx scan --json`. */
const fetched = async (machine: Machine, slug: string) => {
  const { sources } = await scan(machine);
  return sources
    .find((source) => source.url === `https://github.com/${slug}`)
    ?.commit?.slice(0, 7);
};

const pills = (page: Page) => page.getByRole("group", { name: "Sources" });
const card = (page: Page) =>
  page.getByRole("region", { exact: true, name: "Source details" });
const updates = (page: Page) =>
  page
    .getByRole("navigation", { name: "Main" })
    .getByRole("button", { name: /^\d+ updates?$/u });

/** Opens the source's pill, and checks that its card and list show what `want` says. */
const shows = async (
  page: Page,
  slug: string,
  want: { commit: string; skills: string[] }
) => {
  await pills(page).getByRole("button", { exact: true, name: slug }).click();
  await expect(
    card(page).getByRole("definition").filter({ hasText: want.commit })
  ).toBeVisible();
  const names = page
    .getByRole("region", { exact: true, name: slug })
    .getByRole("heading", { level: 3 })
    .getByRole("button");
  await expect
    .poll(
      async () =>
        await names.evaluateAll((buttons) =>
          buttons.map((b) => b.getAttribute("aria-label"))
        )
    )
    .toEqual(want.skills);
};

test("Refresh and Refresh all follow each source's new head, and a source that is gone fails alone", async ({
  machine,
  page,
}) => {
  await page.goto("/#/sources");
  // Tall enough for the list to draw every skill of a source.
  await page.setViewportSize({ height: 1600, width: 1280 });
  // Serve's check at start found the preset's updates: nothing it fetched moves after this.
  await expect(updates(page)).toHaveText("3 updates");
  const before = {
    acme: head(machine, acme),
    paperplane: head(machine, paperplane),
  };

  pushToSource(
    machine,
    acme,
    {
      removed: ["sql-review"],
      skills: [
        { description: "Write in the brand's voice", name: "brand-voice" },
        {
          description: "Summarize a meeting into decisions, owners and dates",
          name: "meeting-notes",
        },
      ],
    },
    "Add brand-voice, date meeting-notes' items, drop sql-review"
  );
  pushToSource(
    machine,
    paperplane,
    {
      removed: ["docker-compose-helper"],
      skills: [
        { description: "Explain a lint rule and fix it", name: "lint-rules" },
        {
          description: "Write a conventional commit message with a scope",
          name: "commit-message",
        },
      ],
    },
    "Add lint-rules, scope commit-message, drop docker-compose-helper"
  );
  const after = {
    acme: head(machine, acme),
    paperplane: head(machine, paperplane),
  };

  await pills(page).getByRole("button", { exact: true, name: acme }).click();
  const refresh = card(page).getByRole("button", {
    exact: true,
    name: "Refresh",
  });
  await refresh.click();
  await shows(page, acme, after.acme);
  // Once that refresh ended, the other source is still on its old head, in the store and on screen.
  await expect(refresh).toHaveAttribute("aria-busy", "false");
  expect(await fetched(machine, acme)).toBe(after.acme.commit);
  expect(await fetched(machine, paperplane)).toBe(before.paperplane.commit);
  await shows(page, paperplane, before.paperplane);

  await page.getByRole("button", { exact: true, name: "Refresh all" }).click();
  await shows(page, paperplane, after.paperplane);
  await shows(page, acme, after.acme);
  // A refresh checks no update: Check updates counts the two installed skills that changed.
  await expect(updates(page)).toHaveText("3 updates");
  await page
    .getByRole("button", { name: /^Search skills or run a command/u })
    .click();
  await page
    .getByRole("option")
    .filter({ hasText: "Check skills for updates" })
    .click();
  const offered = page.getByRole("dialog", { name: "Updates available" });
  await expect(
    offered.getByRole("checkbox", { exact: true, name: "meeting-notes" })
  ).toBeVisible();
  await expect(
    offered.getByRole("checkbox", { exact: true, name: "commit-message" })
  ).toBeVisible();
  await offered.getByRole("button", { exact: true, name: "Cancel" }).click();
  await expect(updates(page)).toHaveText("5 updates");

  pushToSource(
    machine,
    acme,
    {
      skills: [
        {
          description: "Walk a new teammate through the repo",
          name: "onboarding",
        },
      ],
    },
    "Add onboarding"
  );
  const last = head(machine, acme);
  rmSync(bare(machine, paperplane), { recursive: true });
  await page.getByRole("button", { exact: true, name: "Refresh all" }).click();
  await expect(
    page
      .getByRole("region", { name: /^Messages/u })
      .getByText(`Could not fetch https://github.com/${paperplane}.`)
  ).toBeVisible();
  await shows(page, paperplane, after.paperplane);
  await shows(page, acme, last);
  expect(journal(machine)).toEqual([]);
  await page.setViewportSize({ height: 720, width: 1280 });
  await expectScreen(page, machine, "sources.png");
});
