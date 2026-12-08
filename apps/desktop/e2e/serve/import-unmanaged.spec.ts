// Import the skills no tool manages, against the real serve: Import all of the Unmanaged group,
// and Import in Settings. An imported skill moves into the library and its agent's folder links
// to it, and a folder an agent holds under the name of a library skill gives way to that skill;
// the dialog lists each skill under how it ended, with the refusals the CLI really makes: a file
// agentx cannot read, a skills folder it cannot write to. The permission refusals need a user that
// permissions bind, so they run only when the tests do not run as root, as in the container.
import {
  appendFileSync,
  chmodSync,
  cpSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import type { Locator, Page } from "@playwright/test";

import {
  expect,
  expectScreen,
  journal,
  onDisk,
  pushToSource,
  scan,
  test,
} from "../harness/serve.ts";
import type { Machine } from "../harness/serve.ts";

test.use({ preset: "typical" });

const rows = (dialog: Locator, group: string) =>
  dialog
    .getByRole("region", { name: "Skills" })
    .getByRole("region", { exact: true, name: group })
    .getByRole("listitem");

/** Replaces Junie's link to pdf-forms with a copy of it that the user edited. */
const editedCopyInJunie = (machine: Machine) => {
  const copy = path.join(machine.home, ".junie", "skills", "pdf-forms");
  rmSync(copy);
  cpSync(path.join(machine.home, ".agents", "skills", "pdf-forms"), copy, {
    recursive: true,
  });
  appendFileSync(path.join(copy, "SKILL.md"), "\nKeep the original file.\n");
  return copy;
};

/** Opens the Import all dialog of the Unmanaged group, at the end of the skill list. */
const importAll = async (page: Page) => {
  // The list draws only the rows in view: a tall window draws the group.
  await page.setViewportSize({ height: 2400, width: 1280 });
  await page
    .getByRole("navigation", { name: "Skills" })
    .getByRole("region", { name: /^UNMANAGED/u })
    .getByRole("button", { name: "Import all" })
    .click();
  await page.setViewportSize({ height: 720, width: 1280 });
  return page.getByRole("dialog");
};

/** The library's skills by name and kind, as `agentx scan --json` says. */
const library = async (machine: Machine, names: string[]) => {
  const inventory = await scan(machine);
  return Object.fromEntries(
    inventory.library
      .filter((skill) => names.includes(skill.name))
      .map((skill) => [skill.name, skill.kind])
  );
};

test("Import all takes every skill, and places a library skill over the folder an agent holds under its name", async ({
  machine,
  page,
}) => {
  const copy = editedCopyInJunie(machine);
  const at = (...parts: string[]) => onDisk(path.join(machine.home, ...parts));
  await page.goto("/#/skills");
  const dialog = await importAll(page);
  await expect(dialog).toHaveAccessibleName("Import 5 skills");
  await expect(rows(dialog, "Other")).toHaveText([
    "git-bisect-helperClaude Code",
    "pdf-formsJunie",
    "tailwind-tokensGrok Build",
    "team-conventionsClaude Code",
  ]);

  await dialog.getByRole("button", { exact: true, name: "Import" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Imported 5 of 5");
  await expect(
    dialog.getByRole("button", { name: "All imported Other 4 of 4" })
  ).toBeVisible();
  expect({
    cursor: at(".cursor", "skills", "tailwind-tokens"),
    gitBisect: at(".claude", "skills", "git-bisect-helper"),
    junie: onDisk(copy),
    teamConventions: at(".claude", "skills", "team-conventions"),
  }).toEqual({
    // Grok Build reads the library, so its own folder no longer holds the skill.
    cursor: "nothing",
    gitBisect: "symlink",
    junie: "symlink",
    teamConventions: "symlink",
  });
  expect(
    await library(machine, [
      "git-bisect-helper",
      "readme-polish",
      "tailwind-tokens",
      "team-conventions",
    ])
  ).toEqual({
    "git-bisect-helper": "managed",
    "readme-polish": "managed",
    "tailwind-tokens": "managed",
    "team-conventions": "managed",
  });
  expect(journal(machine)).toEqual([]);
  await expectScreen(page, machine, "import-all.png");
});

test("Import all replaces the copy an agent holds of a skill the Skills CLI installed", async ({
  machine,
  page,
}) => {
  // Claude Code holds a copy of the version the Skills CLI installed, and the source and the
  // library have moved on since, so the copy is a skill of its own, named like the library's.
  const inLibrary = path.join(
    machine.home,
    ".agents",
    "skills",
    "readme-polish"
  );
  const claude = path.join(machine.home, ".claude", "skills", "readme-polish");
  rmSync(claude);
  cpSync(inLibrary, claude, { recursive: true });
  pushToSource(machine, "orbit-tools/skills", {
    skills: [
      {
        description:
          "Tighten a README: install steps, usage, badges and a demo",
        name: "readme-polish",
      },
    ],
  });
  cpSync(
    path.join(
      machine.remotes,
      ".work",
      "orbit-tools/skills",
      "skills",
      "readme-polish"
    ),
    inLibrary,
    { force: true, recursive: true }
  );
  await page.goto("/#/skills");
  const dialog = await importAll(page);
  await expect(dialog).toHaveAccessibleName("Import 4 skills");
  await expect(rows(dialog, "Skills CLI")).toHaveText([
    "Custom edits to these skills will be lost.",
    "readme-polishorbit-tools/skills",
  ]);
  await dialog.getByRole("button", { exact: true, name: "Import" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Imported 4 of 4");
  expect(onDisk(claude)).toBe("symlink");
  expect(await library(machine, ["readme-polish"])).toEqual({
    "readme-polish": "managed",
  });
});

test("Import in Settings takes every skill it can, from its source or as it is", async ({
  machine,
  page,
}) => {
  await page.goto("/#/settings");
  await page
    .getByRole("region", { exact: true, name: "Skills" })
    .getByRole("button", { exact: true, name: "Import" })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toHaveAccessibleName("Import 4 skills");
  await expect(rows(dialog, "Skills CLI")).toHaveText([
    "Custom edits to these skills will be lost.",
    "readme-polishorbit-tools/skills",
  ]);
  await expect(rows(dialog, "Other")).toHaveText([
    "git-bisect-helperClaude Code",
    "tailwind-tokensGrok Build",
    "team-conventionsClaude Code",
  ]);
  await dialog.getByRole("button", { exact: true, name: "Import" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Imported 4 of 4");
  const inventory = await scan(machine);
  expect(
    inventory.library.find((skill) => skill.name === "readme-polish")?.source
  ).toBe("https://github.com/orbit-tools/skills");
  expect(inventory.adoptable.flatMap((tool) => tool.skills)).toEqual([]);
  expect(
    await library(machine, [
      "git-bisect-helper",
      "readme-polish",
      "tailwind-tokens",
      "team-conventions",
    ])
  ).toEqual({
    "git-bisect-helper": "managed",
    "readme-polish": "managed",
    "tailwind-tokens": "managed",
    "team-conventions": "managed",
  });
  expect(
    onDisk(path.join(machine.home, ".claude", "skills", "readme-polish"))
  ).toBe("symlink");
  expect(journal(machine)).toEqual([]);
  await expectScreen(page, machine, "import-settings.png");
});

test("Import all says which skills it could not read or move, and imports the rest", async ({
  machine,
  page,
}) => {
  test.skip(
    process.getuid?.() === 0,
    "root reads and writes every file, so these refusals need another user"
  );
  const secret = path.join(machine.home, ".claude", "skills", "private-notes");
  mkdirSync(secret);
  writeFileSync(
    path.join(secret, "SKILL.md"),
    "---\nname: private-notes\ndescription: Notes only I may read\n---\n"
  );
  chmodSync(path.join(secret, "SKILL.md"), 0o000);
  const cursor = path.join(machine.home, ".cursor", "skills");
  chmodSync(cursor, 0o555);
  try {
    await page.goto("/#/skills");
    const dialog = await importAll(page);
    await dialog.getByRole("button", { exact: true, name: "Import" }).click();
    await expect(dialog.getByRole("status")).toHaveText("Imported 3 of 5");
    await expect(rows(dialog, "Other")).toHaveText([
      "git-bisect-helperClaude Code",
      /^private-notesClaude Code.+permission denied/u,
      /^tailwind-tokensGrok Build.+cannot write to/u,
      "team-conventionsClaude Code",
    ]);
    expect(onDisk(path.join(secret, "SKILL.md"))).toBe("file");
    expect(onDisk(path.join(cursor, "tailwind-tokens"))).toBe("folder");
    expect(
      await library(machine, ["private-notes", "tailwind-tokens"])
    ).toEqual({});
    expect(journal(machine)).toEqual([]);
    await expectScreen(page, machine, "import-refused.png");
  } finally {
    chmodSync(cursor, 0o755);
    chmodSync(path.join(secret, "SKILL.md"), 0o644);
  }
});

test("a copy in an agent that differs from the library shows displaced, and Reconnect replaces it", async ({
  machine,
  page,
}) => {
  const copy = editedCopyInJunie(machine);
  await page.goto("/#/skills/pdf-forms");
  const skill = page
    .getByRole("region", { name: "Skill details" })
    .getByRole("article", { name: "pdf-forms" });
  const agents = skill.getByRole("region", { name: "Agents" });
  await agents.getByRole("button", { name: /^Agents \d+ of \d+$/u }).click();
  await expect(
    agents.getByRole("switch", { exact: true, name: "Junie, displaced" })
  ).toBeDisabled();
  await skill
    .getByRole("note", { name: "Junie is not managed by agentx" })
    .getByRole("button", { exact: true, name: "Reconnect" })
    .click();
  const replace = page.getByRole("alertdialog", {
    name: "Replace Junie's copy?",
  });
  await expect(replace).toContainText(
    "Junie's copy of pdf-forms is different from the one in your library."
  );
  await replace.getByRole("button", { exact: true, name: "Replace" }).click();
  await expect(
    page
      .getByRole("region", { name: /^Messages/u })
      .getByText("Reconnected pdf-forms skill to Junie")
  ).toBeVisible();
  await expect(page.getByText(/agentx skill place|--force/u)).toHaveCount(0);
  expect(onDisk(copy)).toBe("symlink");
  expect(journal(machine)).toEqual([]);
});
