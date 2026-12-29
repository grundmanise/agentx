// A fork made and published on one machine, then installed and updated on another of the same
// person, each machine on its own home, serve and page, with the source it is published to a bare repo both reach. The
// second machine holds the fork once it installed it, so forking the original under its name
// there is refused, in the Fork dialog's words.
import { spawnSync } from "node:child_process";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

import {
  agentx,
  expect,
  expectScreen,
  journal,
  scan,
  sourcePill,
  test,
} from "../harness/serve.ts";
import type { Machine } from "../harness/serve.ts";

test.use({ preset: "typical" });

const own = "https://github.com/example-dev/own-skills";
const fork = "meeting-minutes";

const skillMd = (machine: Machine) =>
  path.join(machine.home, ".agentx", "skills", fork, "SKILL.md");
const read = (machine: Machine) => readFileSync(skillMd(machine), "utf-8");
const append = (machine: Machine, text: string) => {
  writeFileSync(skillMd(machine), `${read(machine)}${text}`);
};

/** The subjects of the commits of the fork in the source it is published to, newest first. */
const publishedLog = (machine: Machine) =>
  spawnSync(
    "git",
    [
      `--git-dir=${path.join(machine.remotes, "example-dev", "own-skills.git")}`,
      "log",
      "--format=%s",
      "main",
      "--",
      `skills/${fork}`,
    ],
    { encoding: "utf-8", env: machine.env }
  )
    .stdout.trim()
    .split("\n");

/** The fork's entry in `agentx scan --json` of the machine. */
const inLibrary = async (machine: Machine) => {
  const { library } = await scan(machine);
  return library.find((entry) => entry.name === fork);
};

const toasts = (page: Page) => page.getByRole("region", { name: /^Messages/u });
const pane = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Skill details" })
    .getByRole("article", { name });
const openSkill = async (page: Page, name: string) => {
  await page
    .getByRole("navigation", { name: "Skills" })
    .getByRole("button", { exact: true, name })
    .click();
  await expect(
    pane(page, name).getByRole("heading", { level: 1, name })
  ).toBeVisible();
};
const bannerButton = (page: Page, banner: string, button: string) =>
  pane(page, fork)
    .getByRole("note", { name: banner })
    .getByRole("button", { exact: true, name: button });

/** Publish on the fork's banner, then in its dialog. */
const publish = async (page: Page, banner: string) => {
  await bannerButton(page, banner, "Publish").click();
  const dialog = page.getByRole("dialog", { name: /^Publish /u });
  // The commit's message is what the field shows, which fills once the files are read.
  await expect(
    dialog.getByRole("textbox", { name: "What changed" })
  ).not.toHaveValue("");
  await dialog.getByRole("button", { exact: true, name: "Publish" }).click();
  await expect(dialog).toBeHidden();
  await expect(toasts(page).getByText(`Published ${fork} skill`)).toBeVisible();
};

/** Fork on meeting-notes, under the name `fork`. */
const forkMeetingNotes = async (page: Page) => {
  await openSkill(page, "meeting-notes");
  await pane(page, "meeting-notes")
    .getByRole("button", { exact: true, name: "Fork" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Fork meeting-notes?" });
  await dialog
    .getByRole("switch", { exact: true, name: "Use a different name" })
    .click();
  await dialog.getByRole("textbox", { exact: true, name: "Name" }).fill(fork);
  await dialog.getByRole("button", { exact: true, name: "Fork" }).click();
  return dialog;
};

test("a fork published on one machine installs on another, which takes its next version", async ({
  machine,
  openPage,
  page,
  secondMachine,
}) => {
  // Two machines, each with its own serve and page.
  test.slow();
  await page.goto("/#/skills");
  const dialog = await forkMeetingNotes(page);
  await expect(dialog).toBeHidden();
  await expect(
    pane(page, fork).getByRole("heading", { level: 1, name: fork })
  ).toBeVisible();
  append(machine, "\n## Owners\n\nName one owner for each action item.\n");
  await publish(page, "Only on this machine");
  const published = publishedLog(machine);
  expect(published).toEqual([`Add ${fork}`]);

  mkdirSync(path.join(secondMachine.home, ".claude"));
  await agentx(secondMachine, "machine", "rename", "desktop");
  await agentx(secondMachine, "source", "add", own);
  await agentx(
    secondMachine,
    "skill",
    "add",
    "https://github.com/acme-labs/agent-skills",
    "--name",
    "meeting-notes"
  );
  const other = await openPage(await secondMachine.serve());
  await other.goto("/#/sources");
  await sourcePill(other, "example-dev/own-skills").click();
  await other
    .getByRole("button", { exact: true, name: `Select ${fork}` })
    .click();
  await other
    .getByRole("toolbar", { name: "Selected skills" })
    .getByRole("button", { exact: true, name: "Add 1" })
    .click();
  await expect(toasts(other).getByText("Added 1 skill")).toBeVisible();
  expect(read(secondMachine)).toBe(read(machine));

  append(machine, "\n## Format\n\nOne line per decision.\n");
  await publish(page, "Edits not published");
  expect(publishedLog(machine)).toEqual([
    `${fork}: edit SKILL.md`,
    ...published,
  ]);

  await other
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { exact: true, name: "Skills" })
    .click();
  await other
    .getByRole("button", { exact: true, name: "Check updates" })
    .click();
  const offered = other.getByRole("dialog", { name: "Updates available" });
  await offered
    .getByRole("button", { exact: true, name: "Update 1 skill" })
    .click();
  const updated = other.getByRole("dialog", { name: "Skills updated" });
  await expect(updated.getByRole("status")).toHaveText("1 of 1 skill updated");
  await updated.getByRole("button", { exact: true, name: "Done" }).click();
  expect(read(secondMachine)).toBe(read(machine));
  await openSkill(other, fork);
  await expect(pane(other, fork)).toContainText("One line per decision.");
  const laptop = await inLibrary(machine);
  const desktop = await inLibrary(secondMachine);
  expect(desktop?.source).toBeDefined();
  expect(desktop).toMatchObject({
    content_hash: laptop?.content_hash,
    source: laptop?.source,
    state: "current",
  });
  expect(desktop?.candidate).toBeUndefined();

  // The second machine holds the fork now: its name is taken there.
  const refused = await forkMeetingNotes(other);
  await expect(
    refused.getByText(
      `The store already holds ${fork} as a skill of a source. Choose another name.`
    )
  ).toBeVisible();
  expect(journal(machine)).toEqual([]);
  expect(journal(secondMachine)).toEqual([]);
  await expect(toasts(other).getByRole("listitem")).toHaveCount(0);
  await expectScreen(other, secondMachine, "fork-name-taken.png");
});
