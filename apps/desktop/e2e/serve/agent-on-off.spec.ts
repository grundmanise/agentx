// Turn an agent on and off on the Agents screen, against the real serve: the switch, the
// placement and its conversion, Remove, and the same for several agents at once. Each step lands
// in the agent's skills folder and in `agentx scan --json`, and shows with no reload.
import { cpSync, readdirSync } from "node:fs";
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
const card = (page: Page, name: string) =>
  page.getByRole("article", { exact: true, name });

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
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { exact: true, name: "Sources" })
    .click();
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

test("an agent turned off loses its skills, turned on gets them back and copies, then goes", async ({
  machine,
  page,
}) => {
  const folder = path.join(machine.home, ".gemini", "config", "skills");
  const before = await placedIn(machine, "antigravity");
  await agentx(machine, "config", "disable", "antigravity");
  expect(await placedIn(machine, "antigravity")).toEqual({});
  await page.goto("/#/agents");
  const antigravity = card(page, "Antigravity");
  const enabled = antigravity.getByRole("switch", { name: "Enabled" });
  await expect(enabled).not.toBeChecked();

  await enabled.click();
  await expect(toasts(page).getByText("Antigravity enabled")).toBeVisible();
  await expect(enabled).toBeChecked();
  const turnedOn = await configuration(machine, "antigravity");
  expect(turnedOn?.enabled).toBe(true);
  expect(await placedIn(machine, "antigravity")).toEqual(before);

  const placement = antigravity.getByRole("radiogroup", { name: "Placement" });
  await placement.getByRole("radio", { name: "Copy" }).click();
  await expect(
    toasts(page).getByText("Antigravity now gets copies of new skills")
  ).toBeVisible();
  await expect(placement.getByRole("radio", { name: "Copy" })).toBeChecked();
  const copying = await configuration(machine, "antigravity");
  expect(copying?.placement).toBe("copy");
  // The skills already there stay links until the toast converts them.
  expect(new Set(Object.values(skillsFolder(folder)))).toEqual(
    new Set(["symlink"])
  );
  await toasts(page).getByRole("button", { name: "Convert existing" }).click();
  const count = Object.keys(before).length;
  await expect(
    toasts(page).getByText(`Converted ${count} skills in Antigravity to copies`)
  ).toBeVisible();
  expect(skillsFolder(folder)).toEqual(
    Object.fromEntries(Object.keys(before).map((name) => [name, "folder"]))
  );
  expect(await placedIn(machine, "antigravity")).toEqual(
    Object.fromEntries(Object.keys(before).map((name) => [name, "copy"]))
  );

  // A skill installed while it is on goes to it, as a copy.
  await install(page, "acme-labs/agent-skills", "sql-review");
  expect(onDisk(path.join(folder, "sql-review"))).toBe("folder");
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { exact: true, name: "Agents" })
    .click();

  await enabled.click();
  await expect(
    toasts(page).getByText(
      "Antigravity disabled. Its skills are out until you enable it."
    )
  ).toBeVisible();
  await expect(enabled).not.toBeChecked();
  const turnedOff = await configuration(machine, "antigravity");
  expect(turnedOff?.enabled).toBe(false);
  expect(skillsFolder(folder)).toEqual({});

  // A skill installed while the agent is off goes to every enabled agent, not to it.
  await install(page, "paperplane-dev/skills", "docker-compose-helper");
  expect(onDisk(path.join(folder, "docker-compose-helper"))).toBe("nothing");
  expect(
    onDisk(
      path.join(machine.home, ".claude", "skills", "docker-compose-helper")
    )
  ).toBe("symlink");
  expect(await placedIn(machine, "antigravity")).not.toHaveProperty(
    "docker-compose-helper"
  );

  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { exact: true, name: "Agents" })
    .click();
  await antigravity
    .getByRole("button", { name: "More actions for Antigravity" })
    .click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await page
    .getByRole("alertdialog", { name: "Remove Antigravity?" })
    .getByRole("button", { name: "Remove" })
    .click();
  const removed = toasts(page).getByText("Removed Antigravity");
  await expect(removed).toBeVisible();
  await expect(antigravity).toHaveCount(0);
  expect(onDisk(path.join(machine.home, ".gemini", "antigravity"))).toBe(
    "nothing"
  );
  expect(await configuration(machine, "antigravity")).toBeUndefined();
  expect(journal(machine)).toEqual([]);
  await toastGone(removed);
  await expectScreen(page, machine, "agent-removed.png");
});

test("several agents selected at once turn off, on, and go together", async ({
  machine,
  page,
}) => {
  await page.goto("/#/agents");
  const bar = page.getByRole("toolbar", { name: "Selected agents" });
  const universal = card(page, "Universal");
  // A click on a card, or on a column of the Universal card, away from its links, selects it.
  const select = async (name: string) => {
    await page
      .getByRole("main")
      .getByRole(name === "Codex" ? "region" : "article", {
        exact: true,
        name,
      })
      .click({ position: { x: 100, y: 10 } });
  };
  const enabled = async () => {
    const inventory = await scan(machine);
    return Object.fromEntries(
      inventory.configurations
        .filter((c) => ["claude-code", "junie"].includes(c.id))
        .map((c) => [c.id, c.enabled])
    );
  };

  const claude = await placedIn(machine, "claude-code");
  await select("Claude Code");
  await select("Junie");
  await expect(bar).toContainText("2 selected");
  await bar.getByRole("button", { exact: true, name: "Disable" }).click();
  await expect(
    toasts(page).getByText(
      "Claude Code and Junie disabled. Their skills are out until you enable them."
    )
  ).toBeVisible();
  await expect(bar).toBeHidden();
  await Promise.all(
    ["Claude Code", "Junie"].map(async (name) => {
      await expect(
        card(page, name).getByRole("switch", { name: "Enabled" })
      ).not.toBeChecked();
    })
  );
  expect(await enabled()).toEqual({ "claude-code": false, junie: false });

  await select("Claude Code");
  await select("Junie");
  await bar.getByRole("button", { exact: true, name: "Enable" }).click();
  await expect(
    toasts(page).getByText("Claude Code and Junie enabled")
  ).toBeVisible();
  await Promise.all(
    ["Claude Code", "Junie"].map(async (name) => {
      await expect(
        card(page, name).getByRole("switch", { name: "Enabled" })
      ).toBeChecked();
    })
  );
  expect(await enabled()).toEqual({ "claude-code": true, junie: true });
  expect(await placedIn(machine, "claude-code")).toEqual(claude);

  await select("Codex");
  await select("Junie");
  await bar.getByRole("button", { exact: true, name: "Remove" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Remove 2 agents?" });
  await expect(dialog.getByRole("listitem")).toHaveText([
    path.join(machine.home, ".codex"),
    path.join(machine.home, ".junie"),
  ]);
  await dialog.getByRole("button", { exact: true, name: "Remove" }).click();
  const removed = toasts(page).getByText("Removed Codex and Junie");
  await expect(removed).toBeVisible();
  await expect(universal.getByRole("region", { name: "Codex" })).toHaveCount(0);
  await expect(card(page, "Junie")).toHaveCount(0);
  expect(onDisk(path.join(machine.home, ".codex"))).toBe("nothing");
  expect(onDisk(path.join(machine.home, ".junie"))).toBe("nothing");
  const inventory = await scan(machine);
  const left = inventory.configurations.map((c) => c.id);
  expect(left).not.toContain("codex");
  expect(left).not.toContain("junie");
  expect(journal(machine)).toEqual([]);
  await toastGone(removed);
  // A click scrolls the list as far as its card needs, which differs from run to run.
  await page
    .getByRole("heading", { exact: true, level: 1, name: "Agents" })
    .evaluate((title) => {
      title.parentElement?.scrollTo(0, 0);
    });
  await expectScreen(page, machine, "agents-removed.png");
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
