// The page's serve dies with SIGKILL while an install it runs is part way through its journal.
// The install's agentx outlives its serve and finishes the journal itself, leaving the home lock
// free and nothing running. The launcher starts a new serve, and the page asks for its door and
// reconnects with no reload. A tab on a second serve of the same home works the whole time.
//
// Then serve and the agentx of an update of two skills die together, the journal part way: it
// stays, the next command finishes or undoes it, and each skill is whole, old or new, or absent.
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";

import type { Page } from "@playwright/test";

import { slot } from "#/lib/slot.ts";

import type { Door } from "../../scripts/agentx-serve.ts";
import type { Machine } from "../harness/serve.ts";
import {
  agentx,
  expect,
  expectScreen,
  journal,
  scan,
  sourcePill,
  sourceRepo,
  test,
} from "../harness/serve.ts";
import { openCreateSkillDialog } from "../harness/skills-header.ts";
import { alive, children, slowGit } from "../harness/slow-git.ts";

test.use({ preset: "typical" });

const toasts = (page: Page) => page.getByRole("region", { name: /^Messages/u });
const skillRow = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Skills" })
    .getByRole("button", { exact: true, name });

/**
 * Answers the page's /agentx-serve.json as its launcher does: with the door of the serve it runs,
 * once that serve listens. `between()` makes the page wait for the next one.
 */
const launcher = async (page: Page, first: Door) => {
  let next = slot<Door>();
  next.put(first);
  let door = next.take();
  await page.unroute("/agentx-serve.json");
  await page.route("/agentx-serve.json", async (route) => {
    await route.fulfill({ json: await door });
  });
  return {
    between: () => {
      next = slot<Door>();
      door = next.take();
    },
    serves: (started: Door) => {
      next.put(started);
    },
  };
};

/** The files of a skill folder, by their paths in it; none when there is no folder. */
const filesIn = (dir: string): Record<string, string> => {
  try {
    return Object.fromEntries(
      readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => {
          const file = path.join(entry.parentPath, entry.name);
          return [path.relative(dir, file), readFileSync(file, "utf-8")];
        })
    );
  } catch {
    return {};
  }
};

/** The files of the skill `name` in a commit of the store, by their paths in the skill. */
const filesAt = (
  machine: Machine,
  ref: string,
  name: string
): Record<string, string> => {
  const git = (...args: string[]) =>
    spawnSync(
      "git",
      ["--git-dir", path.join(machine.home, ".agentx", "store.git"), ...args],
      { encoding: "utf-8" }
    ).stdout;
  return Object.fromEntries(
    git("ls-tree", "-r", "--name-only", ref, `${name}/`)
      .split("\n")
      .filter((line) => line !== "")
      .map((file) => [
        file.slice(name.length + 1),
        git("show", `${ref}:${file}`),
      ])
  );
};

/** Creates a skill with the Create skill dialog of the Skills header. */
const createSkill = async (page: Page, name: string) => {
  await openCreateSkillDialog(page);
  const dialog = page.getByRole("dialog", { name: "Create skill" });
  await dialog.getByRole("textbox", { name: "Name" }).fill(name);
  await dialog.getByRole("button", { exact: true, name: "Create" }).click();
  await expect(dialog).toBeHidden();
  await expect(skillRow(page, name)).toBeVisible();
};

test("the page's serve dies mid-install, and the page reconnects to the next one while a tab on another serve goes on", async ({
  machine,
  openPage,
}) => {
  const git = slowGit(machine);
  sourceRepo(machine, "northwind/skills", [
    {
      description: "Summarize a pull request for reviewers",
      name: "pr-summary",
    },
  ]);
  await agentx(machine, "source", "add", "northwind/skills");
  const door = await machine.serve();
  const page = await openPage(door);
  const serves = await launcher(page, door);
  const tabDoor = await machine.serve();
  const tab = await openPage(tabDoor);
  await Promise.all([page.goto("/#/sources"), tab.goto("/#/skills")]);

  await sourcePill(page, "northwind/skills").click();
  await page
    .getByRole("button", { exact: true, name: "Select pr-summary" })
    .click();
  git.hold("skill add", "update-ref");
  await page
    .getByRole("toolbar", { name: "Selected skills" })
    .getByRole("button", { exact: true, name: "Add 1" })
    .click();
  await expect.poll(() => git.held().length).toBe(1);
  const [install] = git.held();
  expect(journal(machine)).toHaveLength(1);

  serves.between();
  const pid = machine.pidOf(door);
  const orphans = children(pid);
  expect(orphans).toContain(install?.agentx);
  process.kill(pid, "SIGKILL");
  await expect.poll(() => alive(pid)).toBe(false);
  // The install's agentx outlives its serve, and ends once its git goes on.
  git.letGo();
  await expect.poll(() => orphans.filter(alive)).toEqual([]);
  expect(journal(machine)).toEqual([]);

  // The page has no serve now; the tab's serve works on.
  await createSkill(tab, "made-while-down");

  const next = await machine.serve();
  serves.serves(next);
  // The install's run ended with its connection, and says so once the page holds the next
  // serve's inventory.
  await expect(
    toasts(page).getByText(
      /^The connection to agentx serve closed with code \d+, so the app lost the command's result\.$/u
    )
  ).toBeVisible();
  await toasts(page).getByRole("button", { name: "Dismiss" }).click();
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { exact: true, name: "Skills" })
    // Its update pill sits over its right half.
    .click({ position: { x: 16, y: 8 } });
  await expect(skillRow(page, "made-while-down")).toBeVisible();
  const inventory = await scan(machine);
  await expect(
    page
      .getByRole("region", { name: "Skills list" })
      .getByText(String(inventory.skills.length), { exact: true })
  ).toBeVisible();
  // The list draws the rows near its viewport only.
  const filter = page.getByRole("searchbox", { name: "Filter skills by name" });
  await filter.fill("pr-summary");
  await expect(skillRow(page, "pr-summary")).toBeVisible();
  await filter.clear();

  await page.keyboard.press("Control+K");
  await page
    .getByRole("dialog")
    .getByRole("option")
    .filter({ hasText: "Show activity log" })
    .click();
  const log = page.getByRole("dialog", { name: "Activity log" });
  const lines = log
    .getByRole("list", { name: "Activity log lines" })
    .getByRole("listitem");
  await expect(
    lines.filter({ hasText: "background scan stopped" })
  ).toHaveCount(1);
  await expect(
    lines.filter({ hasText: "background scan started" })
  ).toHaveCount(2);
  await expect(
    page.getByRole("dialog", { includeHidden: true, name: "Command palette" })
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(log).toBeHidden();

  expect(journal(machine)).toEqual([]);
  await expect
    .poll(() => [
      ...children(machine.pidOf(next)),
      ...children(machine.pidOf(tabDoor)),
    ])
    .toEqual([]);
  await expectScreen(page, machine, "reconnected.png");
});

test("serve and its agentx die together mid-update, the journal stays, and the next command leaves each skill whole", async ({
  machine,
  openPage,
}) => {
  const git = slowGit(machine);
  const door = await machine.serve();
  const page = await openPage(door);
  const serves = await launcher(page, door);
  await page.goto("/#/skills");
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("button", { exact: true, name: "3 updates" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Updates available" });
  // Its update conflicts with its edits and stops at a pending merge: it is left out.
  await dialog.getByText("changelog-house-style", { exact: true }).click();
  const names = ["changelog-writer", "pdf-forms"];
  const before = await scan(machine);
  const { library } = before.machine;
  const old = names.map((name) => filesIn(path.join(library, name)));
  const updated = names.map((name) =>
    filesAt(machine, `refs/agentx/candidate/${name}`, name)
  );
  expect(updated).not.toEqual(old);

  git.hold("skill update", "update-ref");
  await dialog
    .getByRole("button", { exact: true, name: "Update 2 skills" })
    .click();
  await expect.poll(() => git.held().length).toBe(1);
  const [update] = git.held();
  if (update === undefined) {
    throw new Error("no git of the update waited");
  }
  expect(journal(machine)).toHaveLength(1);

  serves.between();
  const pid = machine.pidOf(door);
  const orphans = children(pid);
  expect(orphans).toContain(update.agentx);
  for (const killed of [pid, update.agentx, update.git]) {
    process.kill(killed, "SIGKILL");
  }
  git.letGo();
  await expect.poll(() => [pid, ...orphans].filter(alive)).toEqual([]);
  expect(journal(machine)).toHaveLength(1);

  // The next command, a scan, takes the lock and settles the journal first.
  const inventory = await scan(machine);
  expect(journal(machine)).toEqual([]);
  let landed = 0;
  for (const [i, name] of names.entries()) {
    const files = filesIn(path.join(library, name));
    expect([old[i], updated[i], {}]).toContainEqual(files);
    if (isDeepStrictEqual(files, updated[i])) {
      landed += 1;
    }
    expect(inventory.library.some((skill) => skill.name === name)).toBe(
      Object.keys(files).length > 0
    );
  }

  const next = await machine.serve();
  serves.serves(next);
  // The run ended with its connection, and the dialog says so; once the page holds the next
  // serve's inventory, it counts each skill whose update landed.
  const ended = page.getByRole("dialog", {
    name: landed === 2 ? "Skills updated" : "Some skills not updated",
  });
  await expect(ended.getByRole("alert")).toContainText(
    "so the app lost the command's result"
  );
  await expect(ended.getByRole("status")).toHaveText(
    `${landed} of 2 skills updated`
  );
  await ended.getByRole("button", { exact: true, name: "Done" }).click();
  await expect(ended).toBeHidden();
  await expect(
    page
      .getByRole("region", { name: "Skills list" })
      .getByText(String(inventory.skills.length), { exact: true })
  ).toBeVisible();
  for (const name of names) {
    // oxlint-disable-next-line no-await-in-loop -- the rows come one after another
    await expect(skillRow(page, name)).toHaveCount(
      inventory.library.some((skill) => skill.name === name) ? 1 : 0
    );
  }
  expect(journal(machine)).toEqual([]);
  await expect.poll(() => children(machine.pidOf(next))).toEqual([]);
  await expectScreen(page, machine, "update-settled.png");
});
