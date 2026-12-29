// The Agents screen and a skill's Agents chips, against the real serve: an agent's placement and
// its conversion, Remove, an option and a text written to the agent's files, a folder the agent
// holds by hand, and Universal's row. Each step lands in the agent's skills folder and in `agentx scan --json`, and
// shows with no reload.
import { cpSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

import { sightingsOf } from "#/screens/skills/sightings.ts";

import {
  agentx,
  expect,
  expectScreen,
  journal,
  onDisk,
  scan,
  test,
  toastGone,
} from "../harness/serve.ts";
import type { Machine } from "../harness/serve.ts";

test.use({ preset: "typical" });

const toasts = (page: Page) => page.getByRole("region", { name: /^Messages/u });
const row = (page: Page, name: string) =>
  page
    .getByRole("table", { name: "Agents" })
    .getByRole("row", { exact: true, name });

/**
 * Stops the page's clock, so the toast showing stays for the screenshot, with what the CLI said
 * under it in the app's words.
 */
const holdToasts = async (page: Page) => {
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 100));
};

/** The agent's configuration, as `agentx scan --json` reports it, when it has one. */
const configuration = async (machine: Machine, id: string) => {
  const inventory = await scan(machine);
  return inventory.configurations.find((c) => c.id === id);
};

/** What each entry of an agent's skills folder is, by name. */
const skillsFolder = (folder: string) =>
  Object.fromEntries(
    readdirSync(folder).map((name) => [name, onDisk(path.join(folder, name))])
  );

/** The skills the library places in the agent, by name, as `agentx scan --json` says. */
const placedIn = async (machine: Machine, id: string) => {
  const inventory = await scan(machine);
  return Object.fromEntries(
    inventory.library.flatMap((skill) =>
      skill.placements
        .filter((p) => p.configuration === id)
        .map((p) => [skill.name, p.mode])
    )
  );
};

/** Installs `name` from the source `slug` with the Add skills bar of Sources, to its chosen agents. */
const install = async (page: Page, slug: string, name: string) => {
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav
    .getByRole("link", { exact: true, name: "Skills" })
    // Its update pill sits over its right half.
    .click({ position: { x: 16, y: 8 } });
  await nav.getByRole("link", { exact: true, name: "Sources" }).click();
  await page
    .getByRole("group", { name: "Sources" })
    .getByRole("button", { name: slug })
    .click();
  await page
    .getByRole("button", { exact: true, name: `Select ${name}` })
    .click();
  await page
    .getByRole("toolbar", { name: "Selected skills" })
    .getByRole("button", { exact: true, name: "Add 1" })
    .click();
  const added = toasts(page).getByText("Added 1 skill");
  await expect(added).toBeVisible();
  await toastGone(added);
};

test("an agent gets copies, converts the skills it holds and a new one, then goes", async ({
  machine,
  page,
}) => {
  const folder = path.join(machine.home, ".gemini", "config", "skills");
  const before = await placedIn(machine, "antigravity");
  expect(new Set(Object.values(skillsFolder(folder)))).toEqual(
    new Set(["symlink"])
  );
  await page.goto("/#/agents/antigravity");
  const antigravity = page.getByRole("dialog", { name: "Antigravity" });

  const placement = antigravity.getByRole("radiogroup", {
    name: "Installed as",
  });
  await placement.getByRole("radio", { name: "Copy" }).click();
  const count = Object.keys(before).length;
  await expect(
    toasts(page).getByText(`Converted ${count} skills in Antigravity to copies`)
  ).toBeVisible();
  await expect(placement.getByRole("radio", { name: "Copy" })).toBeChecked();
  const copying = await configuration(machine, "antigravity");
  expect(copying?.placement).toBe("copy");
  expect(skillsFolder(folder)).toEqual(
    Object.fromEntries(Object.keys(before).map((name) => [name, "folder"]))
  );
  expect(await placedIn(machine, "antigravity")).toEqual(
    Object.fromEntries(Object.keys(before).map((name) => [name, "copy"]))
  );

  // A skill installed now goes to it as a copy, and to Claude Code as a link.
  await install(page, "acme-labs/agent-skills", "sql-review");
  expect(onDisk(path.join(folder, "sql-review"))).toBe("folder");
  expect(
    onDisk(path.join(machine.home, ".claude", "skills", "sql-review"))
  ).toBe("symlink");

  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { exact: true, name: "Agents" })
    .click();
  // The screen comes back as it was left, with the agent open.
  await antigravity.getByRole("button", { name: "Remove Antigravity" }).click();
  await page
    .getByRole("alertdialog", { name: "Remove Antigravity?" })
    .getByRole("button", { name: "Remove" })
    .click();
  const removed = toasts(page).getByText("Removed Antigravity");
  await expect(removed).toBeVisible();
  await expect(antigravity).toHaveCount(0);
  await expect(row(page, "Antigravity")).toHaveCount(0);
  expect(onDisk(path.join(machine.home, ".gemini", "antigravity"))).toBe(
    "nothing"
  );
  expect(await configuration(machine, "antigravity")).toBeUndefined();
  expect(journal(machine)).toEqual([]);
  await toastGone(removed);
  await expectScreen(page, machine, "agent-removed.png");
});

test("an option is written to the agent's own file, Undo takes it back, and new instructions show as they are written", async ({
  machine,
  page,
}) => {
  const settings = path.join(machine.home, ".claude", "settings.json");
  const instructions = path.join(machine.home, ".claude", "CLAUDE.md");
  const before = readFileSync(settings, "utf-8");
  await page.goto("/#/agents/claude-code");
  const claude = page.getByRole("dialog", { name: "Claude Code" });
  const undo = toasts(page).getByRole("button", { name: "Undo" });

  await claude.getByRole("tab", { name: "Config" }).click();
  await claude.getByRole("textbox", { name: "Search options" }).fill("model");
  const model = claude.getByRole("textbox", { exact: true, name: "model" });
  await model.fill("opus");
  await model.press("Enter");
  await expect(
    toasts(page).getByText("Saved to ~/.claude/settings.json")
  ).toBeVisible();
  await expect(model).toHaveValue("opus");
  expect(JSON.parse(readFileSync(settings, "utf-8"))).toEqual({
    ...JSON.parse(before),
    model: "opus",
  });
  await undo.click();
  await expect(model).toHaveValue("");
  expect(readFileSync(settings, "utf-8")).toBe(before);

  await claude.getByRole("textbox", { name: "Search options" }).fill("");
  const form = claude.getByRole("form", { name: "New option" });
  const add = claude.getByRole("button", { name: "Add option" });
  await add.click();
  await form.getByRole("textbox", { name: "Option" }).fill("--my.group");
  await form.getByRole("button", { name: /^Type of the value/u }).click();
  await page.getByRole("menuitem", { name: "Group" }).click();
  await form.getByRole("button", { name: "Add" }).click();
  await expect(
    claude.getByRole("button", { exact: true, name: "--my.group" })
  ).toHaveAttribute("aria-expanded", "true");
  await add.first().click();
  await form.getByRole("textbox", { name: "Option" }).fill("a.b");
  await form.getByRole("textbox", { name: "Value" }).fill("x");
  await form.getByRole("button", { name: "Add" }).click();
  await expect(
    claude.getByRole("textbox", { name: "--my.group \u203A a.b" })
  ).toHaveValue("x");
  expect(JSON.parse(readFileSync(settings, "utf-8"))).toEqual({
    ...JSON.parse(before),
    "--my.group": { "a.b": "x" },
  });

  await claude.getByRole("tab", { name: "Instructions" }).click();
  await claude.getByRole("button", { name: "Create file" }).click();
  await expect(
    claude.getByRole("link", { name: "~/.claude/CLAUDE.md" })
  ).toBeVisible();
  expect(readFileSync(instructions, "utf-8")).toBe("");
  writeFileSync(instructions, "# Rules\n\nWrite short answers.\n");
  await expect(claude.getByLabel("Content of CLAUDE.md")).toContainText(
    "# Rules"
  );
  await expect(row(page, "Claude Code")).toContainText("CLAUDE.md");

  await claude.getByRole("tab", { name: "History" }).click();
  await expect(claude.getByRole("tabpanel").getByRole("listitem")).toHaveCount(
    6
  );
  expect(journal(machine)).toEqual([]);
});

test("a skill folder the agent holds by hand stays when the skill is turned off there", async ({
  machine,
  page,
}) => {
  // Junie takes copies, so a folder agentx did not copy there is the agent's own.
  await agentx(machine, "config", "placement", "junie", "copy");
  const own = path.join(machine.home, ".junie", "skills", "api-docs");
  cpSync(path.join(machine.home, ".agentx", "skills", "api-docs"), own, {
    recursive: true,
  });
  await page.goto("/#/skills");
  await page
    .getByRole("navigation", { name: "Skills" })
    .getByRole("button", { exact: true, name: "api-docs" })
    .click();
  const agents = page
    .getByRole("region", { name: "Skill details" })
    .getByRole("article", { name: "api-docs" })
    .getByRole("region", { name: "Agents" });
  await agents.getByRole("button", { name: /^Agents \d+ of \d+$/u }).click();
  const junie = agents.getByRole("switch", { exact: true, name: "Junie" });
  await expect(junie).toBeChecked();

  await junie.click();
  const toast = toasts(page)
    .getByRole("listitem")
    .filter({ hasText: "api-docs skill wasn't removed from Junie" });
  await expect(toast).toContainText(
    `${own} is a directory agentx didn't place. It was kept.`
  );
  await holdToasts(page);
  await expect(junie).toBeChecked();
  expect(onDisk(own)).toBe("folder");
  const inventory = await scan(machine);
  const sightings = sightingsOf(inventory);
  expect(
    inventory.skills.some(
      (skill) =>
        skill.name === "api-docs" &&
        (sightings.get(skill.physical_id) ?? []).some(
          (o) => o.configuration === "junie"
        )
    )
  ).toBe(true);
  expect(journal(machine)).toEqual([]);
  await expectScreen(page, machine, "kept-folder.png");
});

test("a skill's Universal row takes it out of Universal and puts it back, and it stays in the library", async ({
  machine,
  page,
}) => {
  const shared = path.join(machine.home, ".agents", "skills", "test-plan");
  const library = path.join(machine.home, ".agentx", "skills", "test-plan");
  expect([onDisk(shared), onDisk(library)]).toEqual(["symlink", "folder"]);
  await page.goto("/#/skills/test-plan");
  const agents = page
    .getByRole("region", { name: "Skill details" })
    .getByRole("article", { name: "test-plan" })
    .getByRole("region", { name: "Agents" });
  await agents.getByRole("button", { name: /^Agents \d+ of \d+$/u }).click();
  const universal = agents.getByRole("switch", {
    exact: true,
    name: "Universal",
  });
  await expect(universal).toBeChecked();

  await universal.click();
  await expect(
    toasts(page).getByText("Removed test-plan skill from Universal")
  ).toBeVisible();
  await expect(universal).not.toBeChecked();
  expect([onDisk(shared), onDisk(library)]).toEqual(["nothing", "folder"]);
  expect(await placedIn(machine, "universal")).not.toHaveProperty("test-plan");
  expect(await placedIn(machine, "codex")).not.toHaveProperty("test-plan");

  await universal.click();
  await expect(
    toasts(page).getByText("Added test-plan skill to Universal")
  ).toBeVisible();
  await expect(universal).toBeChecked();
  expect([onDisk(shared), onDisk(library)]).toEqual(["symlink", "folder"]);
  expect(await placedIn(machine, "codex")).toEqual(
    expect.objectContaining({ "test-plan": "universal" })
  );
  expect(journal(machine)).toEqual([]);
});
