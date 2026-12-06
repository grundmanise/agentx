// A big machine: 2,000 skills from 50 sources, and 40 agents. Every list holds the rows `agentx
// scan --json` reports, the selected skill stays selected while the list scrolls, search finds a
// skill near the end, and an install lands on disk and in the list. Speed is not checked here.
import { mkdirSync } from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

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
import type { Skill } from "../harness/serve.ts";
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

test("2,000 skills from 50 sources and 40 agents: the lists, scrolling, search and an install", async ({
  machine,
  openPage,
}) => {
  test.setTimeout(300_000);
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

  const page = await openPage(await machine.serve());
  await page.goto("/#/skills");
  const list = page.getByRole("navigation", { name: "Skills" });
  await expect(
    page.getByRole("region", { name: "Skills list" }).getByLabel("2000 skills")
  ).toBeVisible({ timeout: 60_000 });

  // The first row stays selected while the list scrolls to its end and back.
  const first = skill(0).name;
  const row = (name: string) => list.getByRole("button", { exact: true, name });
  await row(first).click();
  await expect(row(first)).toHaveAttribute("aria-current", "true");
  const detail = page.getByRole("region", { name: "Skill details" });
  await expect(detail.getByRole("heading", { name: first })).toBeVisible();
  await list.hover();
  const scrollTop = async () => await list.evaluate((nav) => nav.scrollTop);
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
  const atEnd = async () =>
    await list.evaluate(
      (nav) => nav.scrollTop >= nav.scrollHeight - nav.clientHeight - 1
    );
  // oxlint-disable-next-line no-await-in-loop -- one wheel turn after another
  while (!(await atEnd())) {
    // oxlint-disable-next-line no-await-in-loop -- one wheel turn after another
    await turn(20_000);
  }
  await expect(row(first)).not.toBeInViewport();
  let top = await scrollTop();
  while (top > 0) {
    // oxlint-disable-next-line no-await-in-loop -- one wheel turn after another
    top = await turn(-20_000);
  }
  await expect(row(first)).toBeInViewport();
  await expect(row(first)).toHaveAttribute("aria-current", "true");
  await expect(detail.getByRole("heading", { name: first })).toBeVisible();

  // Search finds a skill of the first source, one of the middle and the last of the last, each
  // alone, with its description.
  const search = page.getByRole("searchbox", { name: "Filter skills by name" });
  for (const n of [0, 1013, sources * perSource - 1]) {
    const { description, name } = skill(n);
    // oxlint-disable-next-line no-await-in-loop -- one search after another
    await search.fill(name);
    // oxlint-disable-next-line no-await-in-loop -- one search after another
    await expect(list.getByRole("listitem")).toHaveCount(1);
    // oxlint-disable-next-line no-await-in-loop -- one search after another
    await expect(row(name)).toHaveAccessibleDescription(
      new RegExp(`${description}$`, "u")
    );
  }
  const last = skill(sources * perSource - 1).name;
  await row(last).click();
  await expect(detail.getByRole("heading", { name: last })).toBeVisible();
  await search.fill("");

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

  // Serve's update check at start takes the home lock to save what it found, and an add that
  // meets a held lock stops with exit 7.
  await expect
    .poll(
      async () => {
        const checked = await scan(machine);
        return checked.updates_checked;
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
  await search.fill(extra.name);
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(row(extra.name)).toHaveAccessibleDescription(
    new RegExp(`${extra.description}$`, "u")
  );
  await row(extra.name).click();
  await expect(detail.getByRole("heading", { name: extra.name })).toBeVisible();
  await expect(
    detail.getByText(`# ${extra.name}`, { exact: true })
  ).toBeVisible();
  await expectScreen(page, machine, "installed.png");
});
