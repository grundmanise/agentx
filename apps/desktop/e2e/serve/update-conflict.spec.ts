// An update that conflicts with local edits, and the three ways out of its banner: Keep my edits,
// Force update after its confirm, and Apply merge once the merge folder holds the merged text.
// Each lands on disk and in `agentx scan --json`, and the conflict banner goes with no reload.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

import {
  agentx,
  expect,
  expectScreen,
  journal,
  onDisk,
  pushToSource,
  scan,
  sourceRepo,
  test,
} from "../harness/serve.ts";
import type { Machine, Skill } from "../harness/serve.ts";

test.use({ preset: "typical" });

const name = "tone-guide";
const description = "Keep the voice of release notes consistent";

/** The skill, whose second line of guidance is `tone`. */
const toneGuide = (tone: string): Skill => ({
  body: `# Tone guide\n\nWrite in the present tense.\n${tone}\n`,
  description,
  name,
});

/** The SKILL.md of `toneGuide(tone)`. */
const skillMd = (tone: string) =>
  `---\nname: ${name}\ndescription: ${description}\n---\n\n${toneGuide(tone).body}`;

const friendly = "Keep it friendly.";
const formal = "Keep it formal.";
const both = "Keep it friendly but formal.";

const toasts = (page: Page) => page.getByRole("region", { name: /^Messages/u });
/** Waits for the toasts to go, so that the screenshot does not depend on how fast the run was. */
const quiet = async (page: Page) => {
  await expect(toasts(page).getByRole("listitem")).toHaveCount(0);
};
const pane = (page: Page) =>
  page
    .getByRole("region", { name: "Skill details" })
    .getByRole("article", { name });
const conflict = (page: Page) =>
  pane(page).getByRole("note", { name: "Update has conflicts" });
const newVersion = (page: Page) =>
  pane(page).getByRole("note", { name: "New version from acme-design/skills" });

const libraryFile = (machine: Machine) =>
  path.join(machine.home, ".agents", "skills", name, "SKILL.md");
const mergeFolder = (machine: Machine) =>
  path.join(machine.home, ".agentx", "merges", name);
const library = (machine: Machine) =>
  readFileSync(libraryFile(machine), "utf-8");

const libraryEntry = async (machine: Machine) => {
  const inventory = await scan(machine);
  return inventory.library.find((skill) => skill.name === name);
};

/**
 * Installs the skill from a new source, edits it locally and pushes an upstream version that
 * changes the same line, then runs its Update from the banner, which leaves a merge pending.
 */
const conflicted = async (machine: Machine, page: Page) => {
  sourceRepo(machine, "acme-design/skills", [toneGuide("Keep it short.")]);
  await agentx(
    machine,
    "skill",
    "add",
    "https://github.com/acme-design/skills",
    "--name",
    name
  );
  writeFileSync(libraryFile(machine), skillMd(friendly));
  pushToSource(machine, "acme-design/skills", { skills: [toneGuide(formal)] });

  await page.goto("/#/skills");
  await page
    .getByRole("button", { exact: true, name: "Check updates" })
    .click();
  const offered = page.getByRole("dialog", { name: "Updates available" });
  await expect(
    offered.getByRole("checkbox", { exact: true, name })
  ).toBeChecked();
  await offered.getByRole("button", { exact: true, name: "Cancel" }).click();
  await page
    .getByRole("navigation", { name: "Skills" })
    .getByRole("button", { exact: true, name })
    .click();
  await newVersion(page)
    .getByRole("button", { exact: true, name: "Update" })
    .click();
  await expect(
    toasts(page).getByText(
      `${name} skill has conflicts. Resolve them to finish the update`
    )
  ).toBeVisible();
  await expect(
    conflict(page).getByText(
      "Your edits and the update changed the same lines in SKILL.md."
    )
  ).toBeVisible();
  expect(library(machine)).toBe(skillMd(friendly));
  const after = await libraryEntry(machine);
  expect(after?.pending_merge).toBe(true);
};

/** The merge is over: no checkout of it is left, so no index holds its unmerged files. */
const settled = async (machine: Machine) => {
  expect(onDisk(mergeFolder(machine))).toBe("nothing");
  const after = await libraryEntry(machine);
  expect(after?.pending_merge).not.toBe(true);
  expect(journal(machine)).toEqual([]);
};

test("Keep my edits gives the merge up: the edits stay and the update is still offered", async ({
  machine,
  page,
}) => {
  await conflicted(machine, page);
  await conflict(page)
    .getByRole("button", { exact: true, name: "Keep my edits" })
    .click();
  await expect(
    toasts(page).getByText(`Kept your edits to ${name} skill`)
  ).toBeVisible();
  await expect(conflict(page)).toHaveCount(0);
  await expect(newVersion(page)).toBeVisible();
  expect(library(machine)).toBe(skillMd(friendly));
  const after = await libraryEntry(machine);
  expect(after?.candidate).toBeDefined();
  await settled(machine);
  await quiet(page);
  await expectScreen(page, machine, "keep-my-edits.png");
});

test("Force update, once confirmed, drops the edits for the upstream version", async ({
  machine,
  page,
}) => {
  await conflicted(machine, page);
  await conflict(page)
    .getByRole("button", { exact: true, name: "Force update" })
    .click();
  await page
    .getByRole("alertdialog", { name: "Update discarding local edits?" })
    .getByRole("button", { exact: true, name: "Force update" })
    .click();
  await expect(toasts(page).getByText(`Updated ${name} skill`)).toBeVisible();
  await expect(conflict(page)).toHaveCount(0);
  await expect(pane(page).getByRole("note")).toHaveCount(0);
  expect(library(machine)).toBe(skillMd(formal));
  const after = await libraryEntry(machine);
  expect(after?.candidate).toBeUndefined();
  await settled(machine);
  await quiet(page);
  await expectScreen(page, machine, "force-update.png");
});

test("Apply merge takes the merge folder's files as the user left them", async ({
  machine,
  page,
}) => {
  await conflicted(machine, page);
  writeFileSync(
    path.join(mergeFolder(machine), name, "SKILL.md"),
    skillMd(both)
  );
  await conflict(page)
    .getByRole("button", { exact: true, name: "Merge by hand" })
    .click();
  await page
    .getByRole("menuitem", { exact: true, name: "Apply merge" })
    .click();
  await expect(
    toasts(page).getByText(
      `Updated ${name} skill. Merged with your local edits`
    )
  ).toBeVisible();
  await expect(conflict(page)).toHaveCount(0);
  await expect(newVersion(page)).toHaveCount(0);
  expect(library(machine)).toBe(skillMd(both));
  const after = await libraryEntry(machine);
  expect(after?.candidate).toBeUndefined();
  await settled(machine);
  await quiet(page);
  await expectScreen(page, machine, "apply-merge.png");
});
