// A big machine: 2,000 skills from 50 sources, and 40 agents. Every list holds the rows `agentx
// scan --json` reports, the selected skill stays selected while the list scrolls, search finds a
// skill near the end, and an install lands on disk and in the list. Each test builds the machine
// of its own, so the three run side by side. Speed is not checked here.
import { mkdirSync } from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

import type { Door } from "../../scripts/agentx-serve.ts";
import {
  agentx,
  expect,
  expectScreen,
  journal,
  onDisk,
  scan,
  sourcePill,
  sourceRepo,
  test,
  toastGone,
} from "../harness/serve.ts";
import type { Machine, Skill } from "../harness/serve.ts";
import { agentIds, agents } from "../presets/agents.ts";

const sources = 50;
const perSource = 40;

const topics = [
  "api",
  "css",
  "csv",
  "docker",
  "git",
  "go",
  "graphql",
  "html",
  "json",
  "kotlin",
];
const tasks = [
  "convert",
  "debug",
  "document",
  "explain",
  "format",
  "lint",
  "migrate",
  "review",
];

/** The n-th skill of the machine, such as css-debug-0011. */
const skill = (n: number): Skill => {
  const topic = topics[n % topics.length] ?? "";
  const task = tasks[Math.floor(n / topics.length) % tasks.length] ?? "";
  return {
    description: `${task[0]?.toUpperCase()}${task.slice(1)} ${topic}, case ${n}`,
    name: `${topic}-${task}-${String(n).padStart(4, "0")}`,
  };
};

/** The last skill of the last source, which nothing installed. */
const extra = skill(sources * perSource);

const open = async (page: Page, screen: string) => {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { exact: true, name: screen })
    .click({ position: { x: 16, y: 8 } });
  await expect(
    page.getByRole("heading", { exact: true, level: 1, name: screen })
  ).toBeVisible();
};

/** Builds the big machine, and checks that `agentx scan --json` reports all of it. */
const build = async (machine: Machine) => {
  for (const id of agentIds) {
    mkdirSync(path.join(machine.home, agents[id].config), { recursive: true });
  }
  // 2,000 skills placed in one agent are enough; the others are disabled.
  await agentx(
    machine,
    "config",
    "disable",
    ...agentIds.filter((id) => id !== "claude-code")
  );
  for (let i = 0; i < sources; i += 1) {
    const skills = Array.from({ length: perSource }, (_, j) =>
      skill(i * perSource + j)
    );
    const last = i === sources - 1;
    const url = sourceRepo(
      machine,
      `team-${String(i + 1).padStart(2, "0")}/skills`,
      last ? [...skills, extra] : skills
    );
    // oxlint-disable-next-line no-await-in-loop -- one command at a time holds the home lock
    await agentx(
      machine,
      "skill",
      "add",
      url,
      ...(last ? skills.flatMap(({ name }) => ["--name", name]) : ["--all"])
    );
  }
  const inventory = await scan(machine);
  expect([
    inventory.skills.length,
    inventory.sources.length,
    inventory.configurations.length,
  ]).toEqual([2000, 50, 40]);
  return inventory;
};

/** The Skills screen of `machine`, once its list holds every skill. */
const skillsScreen = async (
  machine: Machine,
  openPage: (door: Door) => Promise<Page>
) => {
  const page = await openPage(await machine.serve());
  await page.goto("/#/skills");
  await expect(
    page.getByRole("region", { name: "Skills list" }).getByLabel("2000 skills")
  ).toBeVisible({ timeout: 60_000 });
  return page;
};

const list = (page: Page) => page.getByRole("navigation", { name: "Skills" });
const row = (page: Page, name: string) =>
  list(page).getByRole("button", { exact: true, name });
const detail = (page: Page) =>
  page.getByRole("region", { name: "Skill details" });
const search = (page: Page) =>
  page.getByRole("searchbox", { name: "Filter skills by name" });

test.describe.configure({ timeout: 300_000 });

test("2,000 skills from 50 sources and 40 agents: every list holds them, and search finds one near the end", async ({
  machine,
  openPage,
}) => {
  const inventory = await build(machine);
  const page = await skillsScreen(machine, openPage);

  // Search finds a skill of the first source, one of the middle and the last of the last, each
  // alone, with its description.
  for (const n of [0, 1013, sources * perSource - 1]) {
    const { description, name } = skill(n);
    // oxlint-disable-next-line no-await-in-loop -- one search after another
    await search(page).fill(name);
    // oxlint-disable-next-line no-await-in-loop -- one search after another
    await expect(list(page).getByRole("listitem")).toHaveCount(1);
    // oxlint-disable-next-line no-await-in-loop -- one search after another
    await expect(row(page, name)).toHaveAccessibleDescription(
      new RegExp(`${description}$`, "u")
    );
  }
  const last = skill(sources * perSource - 1).name;
  await row(page, last).click();
  await expect(detail(page).getByRole("heading", { name: last })).toBeVisible();
  await search(page).fill("");

  await open(page, "Sources");
  const pills = page.getByRole("group", { name: "Sources" });
  await expect(pills.getByRole("button")).toHaveCount(sources);
  for (const { url } of inventory.sources) {
    // oxlint-disable-next-line no-await-in-loop -- one pill after another
    await expect(
      sourcePill(page, url.slice("https://github.com/".length))
    ).toHaveCount(1);
  }
  await open(page, "Agents");
  await expect(
    page.getByRole("button", { name: /^More actions for /u })
  ).toHaveCount(40);
  for (const { name } of inventory.configurations) {
    // oxlint-disable-next-line no-await-in-loop -- one agent after another
    await expect(
      page.getByRole("button", {
        exact: true,
        name: `More actions for ${name}`,
      })
    ).toHaveCount(1);
  }
});

test("the selected skill of 2,000 stays selected while the list scrolls to its end and back", async ({
  machine,
  openPage,
}) => {
  await build(machine);
  const page = await skillsScreen(machine, openPage);

  const first = skill(0).name;
  await row(page, first).click();
  await expect(row(page, first)).toHaveAttribute("aria-current", "true");
  await expect(
    detail(page).getByRole("heading", { name: first })
  ).toBeVisible();
  await list(page).hover();
  const scrollTop = async () =>
    await list(page).evaluate((nav) => nav.scrollTop);
  // A wheel turn, up to where the list comes to rest: WebKit scrolls smoothly, over frames.
  const turn = async (deltaY: number) => {
    const before = await scrollTop();
    await page.mouse.wheel(0, deltaY);
    let last = before;
    await expect
      .poll(async () => {
        const now = await scrollTop();
        const rested = now !== before && now === last;
        last = now;
        return rested;
      })
      .toBe(true);
    return last;
  };
  for (let i = 0; i < 40; i += 1) {
    // oxlint-disable-next-line no-await-in-loop -- one wheel turn after another
    await turn(2000);
  }
  await expect(row(page, first)).not.toBeInViewport();
  let top = await scrollTop();
  while (top > 0) {
    // oxlint-disable-next-line no-await-in-loop -- one wheel turn after another
    top = await turn(-2000);
  }
  await expect(row(page, first)).toBeInViewport();
  await expect(row(page, first)).toHaveAttribute("aria-current", "true");
  await expect(
    detail(page).getByRole("heading", { name: first })
  ).toBeVisible();
});

test("a skill added on a machine with 2,000 skills lands on disk and in the list", async ({
  machine,
  openPage,
}) => {
  await build(machine);
  const page = await skillsScreen(machine, openPage);
  // Serve's update check at start fetches all 50 sources under the home lock, which an add needs.
  await expect
    .poll(
      async () => {
        const inventory = await scan(machine);
        return inventory.updates_checked;
      },
      { timeout: 120_000 }
    )
    .toBeDefined();

  await open(page, "Sources");
  await sourcePill(page, "team-50/skills").click();
  await page
    .getByRole("button", { exact: true, name: `Select ${extra.name}` })
    .click();
  await page
    .getByRole("toolbar", { name: "Selected skills" })
    .getByRole("button", { exact: true, name: "Add 1" })
    .click();
  const added = page
    .getByRole("region", { name: /^Messages/u })
    .getByText("Added 1 skill");
  await expect(added).toBeVisible({ timeout: 60_000 });
  expect(onDisk(path.join(machine.home, ".agents", "skills", extra.name))).toBe(
    "folder"
  );
  expect(onDisk(path.join(machine.home, ".claude", "skills", extra.name))).toBe(
    "symlink"
  );
  const after = await scan(machine);
  expect(after.skills).toHaveLength(2001);
  expect(journal(machine)).toEqual([]);
  // The screen as it stays, once the toast has gone.
  await toastGone(added);
  await open(page, "Skills");
  await expect(
    page.getByRole("region", { name: "Skills list" }).getByLabel("2001 skills")
  ).toBeVisible();
  await search(page).fill(extra.name);
  await expect(list(page).getByRole("listitem")).toHaveCount(1);
  await expect(row(page, extra.name)).toHaveAccessibleDescription(
    new RegExp(`${extra.description}$`, "u")
  );
  await row(page, extra.name).click();
  await expect(
    detail(page).getByRole("heading", { name: extra.name })
  ).toBeVisible();
  await expect(
    detail(page).getByText(`# ${extra.name}`, { exact: true })
  ).toBeVisible();
  await expectScreen(page, machine, "installed.png");
});
