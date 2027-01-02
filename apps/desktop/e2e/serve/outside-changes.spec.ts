// Changes made outside the app reach the screen with no reload, through the real serve's watcher:
// an edit to a library file, a skill folder added to an agent's folder, an agentx command run in a
// shell, also in the middle of a drag, a whole skills folder renamed, and a link pointed elsewhere.
// Each is checked against `agentx scan --json`; the Edits not published banner appears with the edit
// and goes once it is undone.
import {
  appendFileSync,
  cpSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { setTimeout } from "node:timers/promises";

import type { Page } from "@playwright/test";

import {
  agentx,
  expect,
  expectScreen,
  journal,
  launchPassed,
  scan,
  test,
} from "../harness/serve.ts";
import type { Machine } from "../harness/serve.ts";

test.use({ preset: "typical" });

const list = (page: Page) => page.getByRole("navigation", { name: "Skills" });
const row = (page: Page, name: string) =>
  list(page).getByRole("button", { exact: true, name });
const pane = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Skill details" })
    .getByRole("article", { name });

/** Shows only the skills whose name matches `name`, with the list's own search. */
const search = async (page: Page, name: string) => {
  await page
    .getByRole("region", { name: "Skills list" })
    .getByRole("searchbox")
    .fill(name);
};

/** Whether `agentx scan --json` finds the skill called `name` in Claude Code's folder. */
const inClaude = async (machine: Machine, name: string) => {
  const inventory = await scan(machine);
  return inventory.library
    .find((skill) => skill.name === name)
    ?.placements.some((p) => p.configuration === "claude-code");
};

test("edits, new folders, shell commands and a moved link show with no reload", async ({
  machine,
  page,
}) => {
  const skillMd = path.join(
    machine.home,
    ".agentx",
    "skills",
    "meeting-notes",
    "SKILL.md"
  );
  const original = readFileSync(skillMd, "utf-8");
  await page.goto("/#/skills/meeting-notes");
  const notes = pane(page, "meeting-notes");
  const agents = notes.getByRole("region", { name: "Agents" });
  await agents.getByRole("button", { name: /^Agents \d+ of \d+$/u }).click();
  const claude = agents.getByRole("switch", {
    exact: true,
    name: "Claude Code",
  });
  await expect(claude).toBeChecked();
  const edited = notes.getByRole("note", { name: "Edits not published" });

  writeFileSync(skillMd, `${original}\n## Follow-up\n\nSend the notes.\n`);
  await expect(edited).toBeVisible();
  await expect(
    notes.getByRole("region", { name: "Content of SKILL.md" })
  ).toContainText("Send the notes.");
  writeFileSync(skillMd, original);
  await expect(edited).toHaveCount(0);

  const folder = path.join(machine.home, ".claude", "skills", "ticket-triage");
  mkdirSync(folder);
  writeFileSync(
    path.join(folder, "SKILL.md"),
    "---\nname: ticket-triage\ndescription: Sort new tickets by area and urgency\n---\n"
  );
  await search(page, "ticket");
  await expect(row(page, "ticket-triage")).toBeVisible();
  const inventory = await scan(machine);
  expect(inventory.skills.some((skill) => skill.name === "ticket-triage")).toBe(
    true
  );

  await search(page, "api-docs");
  await expect(row(page, "api-docs")).toBeVisible();
  await agentx(machine, "skill", "remove", "api-docs");
  await expect(row(page, "api-docs")).toHaveCount(0);
  await search(page, "");

  const skills = path.join(machine.home, ".claude", "skills");
  // A link in Claude Code's folder pointed at the user's own version is not the library's skill: the
  // agent shows displaced, with the banner that puts it back.
  const link = path.join(skills, "meeting-notes");
  const own = path.join(machine.home, "notes", "meeting-notes");
  cpSync(path.dirname(skillMd), own, { recursive: true });
  appendFileSync(path.join(own, "SKILL.md"), "\nMy own step.\n");
  rmSync(link);
  symlinkSync(own, link);
  const unmanaged = notes.getByRole("note", {
    name: "Claude Code isn't using the library skill",
  });
  await expect(unmanaged).toBeVisible();
  await expect(
    agents.getByRole("switch", {
      name: "Claude Code, not using the library skill",
    })
  ).toBeChecked();
  expect(await inClaude(machine, "meeting-notes")).toBe(false);
  rmSync(link);
  symlinkSync(path.dirname(skillMd), link);
  await expect(unmanaged).toHaveCount(0);
  await expect(claude).toBeChecked();
  expect(await inClaude(machine, "meeting-notes")).toBe(true);
  expect(journal(machine)).toEqual([]);
  await expectScreen(page, machine, "outside-changes.png");
});

test("a skills folder renamed away and back shows its skills again with no reload", async ({
  machine,
  page,
}) => {
  await page.goto("/#/skills/meeting-notes");
  const agents = pane(page, "meeting-notes").getByRole("region", {
    name: "Agents",
  });
  await agents.getByRole("button", { name: /^Agents \d+ of \d+$/u }).click();
  const claude = agents.getByRole("switch", {
    exact: true,
    name: "Claude Code",
  });
  await expect(claude).toBeChecked();

  const skills = path.join(machine.home, ".claude", "skills");
  renameSync(skills, `${skills}-moved`);
  await expect(claude).not.toBeChecked();
  expect(await inClaude(machine, "meeting-notes")).toBe(false);
  renameSync(`${skills}-moved`, skills);
  expect(await inClaude(machine, "meeting-notes")).toBe(true);
  await expect(claude).toBeChecked();
  expect(journal(machine)).toEqual([]);
});

for (const [what, keys] of [
  ["a skill is dragged", []],
  ["a sweep picks skills", ["ControlOrMeta"]],
] as const) {
  test(`a set made while ${what} moves the sidebar and leaves nothing in it hovered`, async ({
    machine,
    page,
  }) => {
    await page.goto("/#/skills");
    await launchPassed(page);
    const main = page.getByRole("navigation", { name: "Main" });
    const hovered = main.locator(":is(a, button):hover");

    await row(page, "meeting-notes").hover();
    await Promise.all(
      keys.map(async (key) => {
        await page.keyboard.down(key);
      })
    );
    await page.mouse.down();
    await main.getByRole("link", { name: "MCPs" }).hover();
    await main.getByRole("link", { name: "Agents" }).hover();
    await agentx(machine, "set", "create", "--", "Reading");
    await expect(main.getByRole("link", { name: "Reading" })).toBeVisible();
    // WebKit looks again at what is under a still pointer 200 ms after a layout.
    await setTimeout(400);
    await expect(hovered).toHaveCount(0);

    await page.mouse.move(700, 20);
    await page.mouse.up();
    await expect(hovered).toHaveCount(0);
  });
}
