// An update that conflicts with local edits, and the ways out of its banner: Resolve, whose merge
// dialog takes Keep local or Keep remote for each file before Apply update, and Apply merge in its
// More menu once the merge folder holds the merged text. Each lands on disk and in
// `agentx scan --json`, and the conflict banner goes with no reload.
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
const toneGuide = (tone: string, files?: Record<string, string>): Skill => ({
  body: `# Tone guide\n\nWrite in the present tense.\n${tone}\n`,
  description,
  files,
  name,
});

/** The SKILL.md of `toneGuide(tone)`. */
const skillMd = (tone: string) =>
  `---\nname: ${name}\ndescription: ${description}\n---\n\n${toneGuide(tone).body}`;

const friendly = "Keep it friendly.";
const formal = "Keep it formal.";
const both = "Keep it friendly but formal.";
const localNote = "Avoid jargon, explain each term.";
const upstreamNote = "Avoid jargon and acronyms.";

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

const libraryFile = (machine: Machine, file = "SKILL.md") =>
  path.join(machine.home, ".agents", "skills", name, file);
const mergeFolder = (machine: Machine) =>
  path.join(machine.home, ".agentx", "merges", name);
const library = (machine: Machine, file = "SKILL.md") =>
  readFileSync(libraryFile(machine, file), "utf-8");

const libraryEntry = async (machine: Machine) => {
  const inventory = await scan(machine);
  return inventory.library.find((skill) => skill.name === name);
};

/** The skill's notes.md, whose one line is `note`. */
const notesMd = (note: string) => `# Notes\n\n${note}\n`;

/**
 * Installs the skill from a new source, edits it locally and pushes an upstream version that
 * changes the same line, then runs its Update from the banner, which leaves a merge pending.
 * With `notes`, the skill has a notes.md too, edited on both sides the same way.
 */
const conflicted = async (machine: Machine, page: Page, notes = false) => {
  const notesFile = (note: string) =>
    notes ? { "notes.md": notesMd(note) } : undefined;
  sourceRepo(machine, "acme-design/skills", [
    toneGuide("Keep it short.", notesFile("Avoid jargon.")),
  ]);
  await agentx(
    machine,
    "skill",
    "add",
    "https://github.com/acme-design/skills",
    "--name",
    name
  );
  writeFileSync(libraryFile(machine), skillMd(friendly));
  if (notes) {
    writeFileSync(libraryFile(machine, "notes.md"), notesMd(localNote));
  }
  pushToSource(machine, "acme-design/skills", {
    skills: [toneGuide(formal, notesFile(upstreamNote))],
  });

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
      notes
        ? "Your edits and the update changed the same lines in 2 files."
        : "Your edits and the update changed the same lines in SKILL.md."
    )
  ).toBeVisible();
  expect(library(machine)).toBe(skillMd(friendly));
  const after = await libraryEntry(machine);
  expect(after?.pending_merge).toBe(true);
};

/** The merge dialog that Resolve on the conflict banner opens, once the toasts went. */
const resolve = async (page: Page) => {
  await quiet(page);
  await conflict(page)
    .getByRole("button", { exact: true, name: "Resolve" })
    .click();
  const dialog = page.getByRole("dialog", { name: `Resolve ${name} update` });
  await expect(dialog).toBeVisible();
  return dialog;
};

/** The merge is over: no checkout of it is left, so no index holds its unmerged files. */
const settled = async (machine: Machine) => {
  expect(onDisk(mergeFolder(machine))).toBe("nothing");
  const after = await libraryEntry(machine);
  expect(after?.pending_merge).not.toBe(true);
  expect(journal(machine)).toEqual([]);
};

test("Keep local applies the update with the edits as they were", async ({
  machine,
  page,
}) => {
  await conflicted(machine, page);
  const dialog = await resolve(page);
  const apply = dialog.getByRole("button", {
    exact: true,
    name: "Apply update",
  });
  await expect(apply).toBeDisabled();
  await expect(dialog.getByText(friendly)).toBeVisible();
  await expect(dialog.getByText(formal)).toBeVisible();
  const keepLocal = dialog.getByRole("button", {
    exact: true,
    name: "Keep local",
  });
  await keepLocal.click();
  await expect(keepLocal).toHaveAttribute("aria-pressed", "true");
  await apply.click();
  await expect(
    toasts(page).getByText(
      `Updated ${name} skill. Merged with your local edits`
    )
  ).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(conflict(page)).toHaveCount(0);
  await expect(newVersion(page)).toHaveCount(0);
  await expect(
    pane(page).getByRole("note", { name: "Edits not published" })
  ).toBeVisible();
  expect(library(machine)).toBe(skillMd(friendly));
  const after = await libraryEntry(machine);
  expect(after?.candidate).toBeUndefined();
  expect(after?.state).toBe("modified");
  await settled(machine);
  await quiet(page);
  await expectScreen(page, machine, "keep-local.png");
});

test("Keep remote drops the edits for the upstream version", async ({
  machine,
  page,
}) => {
  await conflicted(machine, page);
  const dialog = await resolve(page);
  await dialog
    .getByRole("button", { exact: true, name: "Keep remote" })
    .click();
  await dialog
    .getByRole("button", { exact: true, name: "Apply update" })
    .click();
  await expect(toasts(page).getByText(`Updated ${name} skill`)).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(conflict(page)).toHaveCount(0);
  await expect(pane(page).getByRole("note")).toHaveCount(0);
  expect(library(machine)).toBe(skillMd(formal));
  const after = await libraryEntry(machine);
  expect(after?.candidate).toBeUndefined();
  expect(after?.state).toBe("current");
  await settled(machine);
  await quiet(page);
  await expectScreen(page, machine, "keep-remote.png");
});

test("The merge dialog takes Keep local for one file and Keep remote for another", async ({
  machine,
  page,
}) => {
  await conflicted(machine, page, true);
  const dialog = await resolve(page);
  const files = dialog.getByRole("tablist", { name: "Files" });
  await expect(files.getByRole("tab")).toHaveText(["SKILL.md", "notes.md"]);
  await expect(files.getByRole("tab", { name: "SKILL.md" })).toHaveAttribute(
    "aria-selected",
    "true"
  );
  await expect(dialog.getByText("0 of 2 files resolved")).toBeVisible();
  const apply = dialog.getByRole("button", {
    exact: true,
    name: "Apply update",
  });
  await dialog.getByRole("button", { exact: true, name: "Keep local" }).click();
  await expect(files.getByRole("tab", { name: "notes.md" })).toHaveAttribute(
    "aria-selected",
    "true"
  );
  await expect(dialog.getByText(localNote)).toBeVisible();
  await expect(dialog.getByText(upstreamNote)).toBeVisible();
  await expect(dialog.getByText("1 of 2 files resolved")).toBeVisible();
  await expect(apply).toBeDisabled();
  await dialog
    .getByRole("button", { exact: true, name: "Keep remote" })
    .click();
  await expect(dialog.getByText("2 of 2 files resolved")).toBeVisible();
  await expect(files.getByRole("tab", { name: "SKILL.md" })).toContainText(
    "Local"
  );
  await expect(files.getByRole("tab", { name: "notes.md" })).toContainText(
    "Remote"
  );
  await expectScreen(page, machine, "resolve-each-file.png");
  await apply.click();
  await expect(
    toasts(page).getByText(
      `Updated ${name} skill. Merged with your local edits`
    )
  ).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(conflict(page)).toHaveCount(0);
  await expect(newVersion(page)).toHaveCount(0);
  expect(library(machine)).toBe(skillMd(friendly));
  expect(library(machine, "notes.md")).toBe(notesMd(upstreamNote));
  const after = await libraryEntry(machine);
  expect(after?.candidate).toBeUndefined();
  expect(after?.state).toBe("modified");
  await settled(machine);
  await quiet(page);
  await expectScreen(page, machine, "keep-each-side.png");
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
