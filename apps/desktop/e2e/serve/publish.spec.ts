// Publishing your own skills to a source: a new skill from its Publish dialog, then edits from the
// title bar's Publish all, a skill another machine published to first, and a source that takes no
// push. The source's folder of each skill holds what the library holds once it is published, the
// title bar counts what `agentx scan --json` says is edited, and a refusal loses nothing.
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

import {
  agentx,
  expect,
  expectScreen,
  journal,
  scan,
  sourceRepo,
  test,
} from "../harness/serve.ts";
import type { Machine } from "../harness/serve.ts";
import { openCreateSkillDialog } from "../harness/skills-header.ts";

/** The user's own source, the default one of the typical preset. */
const own = "example-dev/own-skills";

const git = (machine: Machine, ...args: string[]) => {
  const ran = spawnSync(
    "git",
    [`--git-dir=${path.join(machine.remotes, `${own}.git`)}`, ...args],
    { encoding: "utf-8", env: machine.env }
  );
  return ran.status === 0 ? ran.stdout : undefined;
};

/** The files the source holds of `name`, by path inside the skill; none before it is published. */
const inSource = (machine: Machine, name: string) => {
  const folder = `skills/${name}/`;
  const listed = git(machine, "ls-tree", "-r", "--name-only", "main", folder);
  return Object.fromEntries(
    (listed ?? "")
      .split("\n")
      .filter((file) => file !== "")
      .map((file) => [
        file.slice(folder.length),
        git(machine, "show", `main:${file}`),
      ])
  );
};

/** How many commits of the source changed `name`. */
const commitsOf = (machine: Machine, name: string) =>
  Number(git(machine, "rev-list", "--count", "main", "--", `skills/${name}`));

const skillDir = (machine: Machine, name: string) =>
  path.join(machine.home, ".agentx", "skills", name);

/** The files of the library's skill `name`, by path inside it. */
const inLibrary = (machine: Machine, name: string) => {
  const dir = skillDir(machine, name);
  const files = readdirSync(dir, { encoding: "utf-8", recursive: true }).filter(
    (file) => statSync(path.join(dir, file)).isFile()
  );
  return Object.fromEntries(
    files.map((file) => [file, readFileSync(path.join(dir, file), "utf-8")])
  );
};

/** What the title bar counts: the edited skills of a source the user can publish to. */
const edited = async (machine: Machine) => {
  const { library, sources } = await scan(machine);
  const writable = new Set(
    sources
      .filter((source) => source.access === "writable")
      .map((source) => source.url)
  );
  return library.filter(
    (entry) => entry.state === "modified" && writable.has(entry.source ?? "")
  ).length;
};

const toasts = (page: Page) => page.getByRole("region", { name: /^Messages/u });
/** Waits for the toasts to go, so that the screenshot does not depend on how fast the run was. */
const quiet = async (page: Page) => {
  await expect(toasts(page).getByRole("listitem")).toHaveCount(0);
};
const pane = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Skill details" })
    .getByRole("article", { name });
const syncPill = (page: Page) =>
  page.getByRole("banner").getByRole("button", { name: /to publish|Synced/u });

const openSkill = async (page: Page, name: string) => {
  await page
    .getByRole("navigation", { name: "Skills" })
    .getByRole("button", { exact: true, name })
    .click();
  await expect(
    pane(page, name).getByRole("heading", { level: 1, name })
  ).toBeVisible();
};

/** Publish on the banner `banner` of `name`, then Publish in its dialog. */
const publish = async (page: Page, name: string, banner: string) => {
  await pane(page, name)
    .getByRole("note", { name: banner })
    .getByRole("button", { exact: true, name: "Publish" })
    .click();
  const dialog = page.getByRole("dialog", { name: /^Publish /u });
  await dialog.getByRole("button", { exact: true, name: "Publish" }).click();
  await expect(dialog).toBeHidden();
};

/** A skill made on a machine with an agent, as a person does with `agentx skill new`. */
const memo = async (machine: Machine) => {
  mkdirSync(path.join(machine.home, ".claude"));
  await agentx(
    machine,
    "skill",
    "new",
    "memo",
    "--description",
    "Write a one-page decision memo"
  );
  return inLibrary(machine, "memo");
};

test.describe("on a machine with a default source", () => {
  test.use({ preset: "typical" });

  test("a new skill from its Publish dialog, then edits to it and another from Publish all", async ({
    machine,
    page,
  }) => {
    await page.goto("/#/skills");
    await expect(syncPill(page)).toHaveText(
      `${await edited(machine)} to publish`
    );

    await openCreateSkillDialog(page);
    const create = page.getByRole("dialog", { name: "Create skill" });
    await create.getByRole("textbox", { name: "Name" }).fill("incident-notes");
    await create
      .getByRole("textbox", { name: "Description" })
      .fill("Write up an incident: timeline, cause and follow-ups");
    await create.getByRole("button", { exact: true, name: "Create" }).click();
    await expect(pane(page, "incident-notes")).toBeVisible();
    // A skill never published is not counted.
    await expect(syncPill(page)).toHaveText("1 to publish");
    await publish(page, "incident-notes", "Only on this machine");
    await expect(
      toasts(page).getByText("Published incident-notes skill")
    ).toBeVisible();
    expect(inSource(machine, "incident-notes")).toEqual(
      inLibrary(machine, "incident-notes")
    );
    await expect(syncPill(page)).toHaveText("1 to publish");

    const skillMd = path.join(skillDir(machine, "incident-notes"), "SKILL.md");
    writeFileSync(
      skillMd,
      `${readFileSync(skillMd, "utf-8")}\n## Follow-ups\n\nGive each one an owner and a date.\n`
    );
    writeFileSync(
      path.join(skillDir(machine, "incident-notes"), "timeline.md"),
      "# Timeline\n\nOne line per event, in UTC.\n"
    );
    await expect(
      pane(page, "incident-notes").getByRole("note", {
        name: "Edits not published",
      })
    ).toBeVisible();
    await expect(syncPill(page)).toHaveText("2 to publish");
    expect(await edited(machine)).toBe(2);

    await syncPill(page).click();
    await page
      .getByRole("dialog", { name: "Sync" })
      .getByRole("button", { exact: true, name: "Publish all" })
      .click();
    await expect(toasts(page).getByText("Published 2 skills")).toBeVisible();
    await expect(syncPill(page)).toHaveText("Synced");
    expect(await edited(machine)).toBe(0);
    for (const name of ["incident-notes", "standup-summary"]) {
      expect(inSource(machine, name)).toEqual(inLibrary(machine, name));
    }
    expect(commitsOf(machine, "incident-notes")).toBe(2);
    await expect(pane(page, "incident-notes").getByRole("note")).toHaveCount(0);
    // The focus leaves the title bar's pill, whose tooltip says when the sources were checked.
    await openSkill(page, "incident-notes");
    await quiet(page);
    expect(journal(machine)).toEqual([]);
    await expectScreen(page, machine, "published.png");
  });

  test("another machine published first: the publish is refused, and both versions are kept", async ({
    machine,
    page,
    secondMachine,
  }) => {
    // The page's serve checked the sources once, at its start, before the other machine publishes.
    await expect
      .poll(async () => {
        const inventory = await scan(machine);
        return inventory.updates_checked;
      })
      .toBeDefined();
    await agentx(secondMachine, "source", "add", `https://github.com/${own}`);
    await agentx(
      secondMachine,
      "skill",
      "add",
      `https://github.com/${own}`,
      "--name",
      "release-notes"
    );
    const theirs = path.join(
      secondMachine.home,
      ".agentx",
      "skills",
      "release-notes",
      "SKILL.md"
    );
    writeFileSync(
      theirs,
      readFileSync(theirs, "utf-8").replace(
        "Write a short announcement",
        "Write a two-line announcement"
      )
    );
    await agentx(secondMachine, "skill", "publish", "release-notes");
    const published = inSource(machine, "release-notes");

    const mine = path.join(skillDir(machine, "release-notes"), "SKILL.md");
    writeFileSync(
      mine,
      `${readFileSync(mine, "utf-8")}\n## Tone\n\nThank the people who reported bugs.\n`
    );
    const mineBefore = inLibrary(machine, "release-notes");
    await page.goto("/#/skills");
    await openSkill(page, "release-notes");
    await publish(page, "release-notes", "Edits not published");
    await expect(
      toasts(page).getByText(
        `There is a newer version of release-notes skill in ${own}. Update it first, then publish your changes.`
      )
    ).toBeVisible();
    await expect(
      toasts(page).getByRole("button", { name: "Update" })
    ).toBeVisible();
    expect(inLibrary(machine, "release-notes")).toEqual(mineBefore);
    expect(inSource(machine, "release-notes")).toEqual(published);
    expect(journal(machine)).toEqual([]);
    // Alt+T opens the toasts, which then stay until they close.
    await page.keyboard.press("Alt+KeyT");
    await expectScreen(page, machine, "published-elsewhere.png");
  });
});

test("a source whose hook refuses the push: the app says so, and the skill stays unpublished", async ({
  machine,
  page,
}) => {
  const url = sourceRepo(machine, own, []);
  const hook = path.join(
    machine.remotes,
    "example-dev",
    "own-skills.git",
    "hooks",
    "pre-receive"
  );
  writeFileSync(
    hook,
    '#!/bin/sh\necho "pushes are closed for review" >&2\nexit 1\n'
  );
  chmodSync(hook, 0o755);
  const files = await memo(machine);
  await agentx(machine, "source", "add", url);
  await page.goto("/#/skills");
  await openSkill(page, "memo");
  await publish(page, "memo", "Only on this machine");
  await expect(
    toasts(page).getByText(
      `memo skill was not published. ${url} declined main: pre-receive hook declined: pushes are closed for review. It stays on this machine.`
    )
  ).toBeVisible();
  await expect(
    pane(page, "memo").getByRole("note", { name: "Only on this machine" })
  ).toBeVisible();
  expect(inSource(machine, "memo")).toEqual({});
  expect(inLibrary(machine, "memo")).toEqual(files);
  expect(journal(machine)).toEqual([]);
  await expectScreen(page, machine, "source-declined.png");
});
