// The app and a browser tab on one agentx home at once (ADR 0022), each on its own real
// `agentx serve`, as each surface starts its own: a skill created, installed, removed or placed in
// one shows in the other; a mutation in one goes on beside a long run of the other, or is refused
// with exit 7 while a command holds the home lock; closing one stops only its own runs. The app's page runs under the mocked Rust shell, whose `serve_door` names the app's serve;
// the tab is a page of its own browser context, answered at /agentx-serve.json with the tab's
// serve.
import { spawn, spawnSync } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { once } from "node:events";
import { appendFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { mergeTests } from "@playwright/test";
import type { Page } from "@playwright/test";

import type { Door } from "../../scripts/agentx-serve.ts";
import { test as mockedShell } from "../harness/cli.ts";
import {
  test as serveHarness,
  expect,
  expectScreen,
  journal,
  launchChecked,
  launchPassed,
  scan,
  sourceRepo,
  toastGone,
  updatesCheckedAt,
} from "../harness/serve.ts";
import type { Machine } from "../harness/serve.ts";
import { openCreateSkillDialog } from "../harness/skills-header.ts";

const test = mergeTests(serveHarness, mockedShell);

const toasts = (page: Page) => page.getByRole("region", { name: /^Messages/u });

const skillRow = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Skills" })
    .getByRole("button", { exact: true, name });

const pane = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Skill details" })
    .getByRole("article", { name });

const chip = (page: Page, skill: string, agent: string) =>
  pane(page, skill)
    .getByRole("region", { name: "Agents" })
    .getByRole("switch", { exact: true, name: agent });

/** Adds the source `slug` with the Add source dialog of Sources. */
const addSourceIn = async (page: Page, slug: string) => {
  await page.getByRole("button", { name: "Add source" }).click();
  const dialog = page.getByRole("dialog", { name: "Add source" });
  await dialog
    .getByRole("textbox", { name: "Git URL or owner/name" })
    .fill(slug);
  await dialog.getByRole("button", { exact: true, name: "Add" }).click();
};

/**
 * A source with one skill at github.com/<slug> whose every git read waits until the test opens its
 * gate: git reaches it through a transport that runs a shell, which waits for the gate file, then
 * serves the bare repo. `waiting` says whether a git read of it is waiting now.
 */
const gatedSource = (machine: Machine, slug: string) => {
  sourceRepo(machine, slug, [
    {
      description: `The one skill of ${slug}`,
      name: `${slug.split("/")[1]}-skill`,
    },
  ]);
  const gate = path.join(machine.remotes, `${slug}.gate`);
  const bare = path.join(machine.remotes, `${slug}.git`);
  // In an ext:: URL, "% " is a space inside one argument and %S the git service to run.
  // The wait ends with the test's machine too, so a test that fails before it opens the gate leaves
  // no git behind.
  const command = `until [ -e ${gate} ] || [ ! -d ${machine.remotes} ]; do sleep 0.05; done; exec %S ${bare}`;
  appendFileSync(
    path.join(machine.home, ".gitconfig"),
    [
      '[protocol "ext"]',
      "\tallow = always",
      `[url "ext::sh -c ${command.replaceAll(" ", "% ")}"]`,
      `\tinsteadOf = https://github.com/${slug}`,
      "",
    ].join("\n")
  );
  return {
    open: () => {
      writeFileSync(gate, "");
    },
    waiting: () =>
      spawnSync("ps", ["-A", "-o", "args="], { encoding: "utf-8" })
        .stdout.split("\n")
        .some((line) => line.includes(gate)),
  };
};

/**
 * Whether an agentx command run with `args` runs now. A run that was stopped takes the home lock
 * to clean up before it ends.
 */
const running = (args: string) =>
  spawnSync("ps", ["-A", "-o", "args="], { encoding: "utf-8" })
    .stdout.split("\n")
    .some((line) => line.endsWith(` ${args} --json`));

/**
 * Holds agentx's home lock from a shell, as a long command would, until the process is killed:
 * flock runs the shell in its own process, which holds the lock, so killing it releases the lock.
 */
const holdLock = async (machine: Machine): Promise<ChildProcess> => {
  const shell = spawn(
    "flock",
    [
      "--no-fork",
      path.join(machine.home, ".agentx", "lock"),
      "-c",
      "echo held; exec sleep 600",
    ],
    { stdio: ["ignore", "pipe", "inherit"] }
  );
  await once(shell.stdout, "data");
  return shell;
};

/**
 * Resolves once the serve at `door` answers a run of the page with exit code 7, the home locked: what the CLI did,
 * whatever the page shows of it. Set it up before the page loads, so that it sees the page's socket.
 */
const runRefused = async (page: Page, door: Door) => {
  const socket = await page.waitForEvent("websocket", {
    predicate: (opened) => opened.url().startsWith(door.url),
    timeout: 0,
  });
  await socket.waitForEvent("framereceived", {
    predicate: ({ payload }) => String(payload).includes('"exit_code":7'),
    timeout: 0,
  });
};

/**
 * Opens the app at `appRoute`, then a tab on a serve of its own at `tabRoute`, and returns the tab
 * once each serve's work at start has ended, see launchChecked: that work takes the home lock, so a
 * run of either page meanwhile can stop with exit 7.
 */
const openBoth = async (
  app: Page,
  appRoute: string,
  machine: Machine,
  openPage: (door: Door) => Promise<Page>,
  tabRoute: string
) => {
  await app.goto(appRoute);
  await launchPassed(app);
  await launchChecked(machine);
  const appChecked = updatesCheckedAt(machine);
  const tab = await openPage(await machine.serve());
  await tab.goto(tabRoute);
  await launchPassed(tab);
  await launchChecked(machine, { after: appChecked });
  return tab;
};

const junieSwitch = (page: Page) =>
  page
    .getByRole("article", { exact: true, name: "Junie" })
    .getByRole("switch", { name: "Enabled" });

/** Creates a skill with the Create skill dialog of the Skills header. */
const createSkill = async (page: Page, name: string) => {
  await openCreateSkillDialog(page);
  const dialog = page.getByRole("dialog", { name: "Create skill" });
  await dialog.getByRole("textbox", { name: "Name" }).fill(name);
  await dialog.getByRole("button", { exact: true, name: "Create" }).click();
  await expect(dialog).toBeHidden();
  await expect(skillRow(page, name)).toBeVisible();
};

test("the app and a browser tab, each on its own serve of one home, each show the other's new skill", async ({
  cli,
  machine,
  openPage,
  page: app,
  serve,
}) => {
  cli.serveAt(serve);
  const tab = await openPage(await machine.serve());
  await Promise.all([app.goto("/#/skills"), tab.goto("/#/skills")]);
  await Promise.all(
    [app, tab].map(async (p) => {
      await expect(p.getByRole("heading", { name: "Skills" })).toBeVisible();
    })
  );

  await createSkill(app, "from-the-app");
  await expect(skillRow(tab, "from-the-app")).toBeVisible();

  await createSkill(tab, "from-the-tab");
  await expect(skillRow(app, "from-the-tab")).toBeVisible();

  // Every run of the app's page went to its real serve, none to the mock.
  expect(cli.commands).toEqual([]);
});

test.describe("on a typical machine", () => {
  test.use({ preset: "typical" });

  test("a skill installed in the app, removed in the tab and placed from both shows on each with no reload", async ({
    cli,
    machine,
    openPage,
    page: app,
    serve,
  }) => {
    cli.serveAt(serve);
    const tab = await openBoth(
      app,
      "/#/sources",
      machine,
      openPage,
      "/#/skills"
    );

    await app
      .getByRole("group", { name: "Sources" })
      .getByRole("button", { name: "paperplane-dev/skills" })
      .click();
    await app
      .getByRole("button", {
        exact: true,
        name: "Select docker-compose-helper",
      })
      .click();
    await app
      .getByRole("toolbar", { name: "Selected skills" })
      .getByRole("button", { exact: true, name: "Add 1" })
      .click();
    await expect(toasts(app).getByText("Added 1 skill")).toBeVisible();
    await tab
      .getByRole("region", { name: "Skills list" })
      .getByRole("searchbox")
      .fill("docker");
    await skillRow(tab, "docker-compose-helper").click();

    await pane(tab, "docker-compose-helper")
      .getByRole("button", { exact: true, name: "Remove" })
      .click();
    await tab
      .getByRole("alertdialog", {
        name: "Remove docker-compose-helper from this machine?",
      })
      .getByRole("button", { exact: true, name: "Remove" })
      .click();
    await expect(
      toasts(tab).getByText("Removed docker-compose-helper skill")
    ).toBeVisible();
    await expect(
      app.getByRole("button", {
        exact: true,
        name: "Select docker-compose-helper",
      })
    ).toBeVisible();

    await Promise.all([
      app.goto("/#/skills/api-docs"),
      tab.goto("/#/skills/api-docs"),
    ]);
    await Promise.all(
      [app, tab].map(async (p) => {
        await pane(p, "api-docs")
          .getByRole("region", { name: "Agents" })
          .getByRole("button", { name: /^Agents \d+ of \d+$/u })
          .click();
      })
    );
    await chip(app, "api-docs", "Junie").click();
    await expect(
      toasts(app).getByText("Added api-docs skill to Junie")
    ).toBeVisible();
    await chip(tab, "api-docs", "Antigravity").click();
    const added = toasts(tab).getByText("Added api-docs skill to Antigravity");
    await expect(added).toBeVisible();
    await Promise.all(
      [app, tab].flatMap((p) =>
        ["Junie", "Antigravity"].map(async (agent) => {
          await expect(chip(p, "api-docs", agent)).toBeChecked();
        })
      )
    );
    const inventory = await scan(machine);
    const placed = inventory.library
      .find((skill) => skill.name === "api-docs")
      ?.placements.map((p) => p.configuration);
    expect(placed).toContain("junie");
    expect(placed).toContain("antigravity");
    expect(
      inventory.library.some((skill) => skill.name === "docker-compose-helper")
    ).toBe(false);
    expect(cli.commands).toEqual([]);
    expect(journal(machine)).toEqual([]);
    await toastGone(added);
    await expectScreen(tab, machine, "placed-from-both.png");
  });

  test("a mutation in the tab goes on beside a long run of the app", async ({
    cli,
    machine,
    openPage,
    page: app,
    serve,
  }) => {
    cli.serveAt(serve);
    const slow = gatedSource(machine, "slowpoke/skills");
    const tab = await openBoth(
      app,
      "/#/sources",
      machine,
      openPage,
      "/#/agents"
    );
    await addSourceIn(app, "slowpoke/skills");
    await expect.poll(() => slow.waiting()).toBe(true);

    const junie = tab
      .getByRole("article", { exact: true, name: "Junie" })
      .getByRole("switch", { name: "Enabled" });
    await junie.click();
    const disabled = toasts(tab).getByText(
      "Junie disabled. New skills won't go there by default."
    );
    await expect(disabled).toBeVisible();
    await expect(junie).not.toBeChecked();
    expect(slow.waiting()).toBe(true);

    slow.open();
    await expect(
      toasts(app).getByText("Added https://github.com/slowpoke/skills: 1 skill")
    ).toBeVisible();
    await app
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { exact: true, name: "Agents" })
      .click();
    await expect(
      app
        .getByRole("article", { exact: true, name: "Junie" })
        .getByRole("switch", { name: "Enabled" })
    ).not.toBeChecked();
    await tab
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { exact: true, name: "Sources" })
      .click();
    await expect(
      tab
        .getByRole("group", { name: "Sources" })
        .getByRole("button", { name: "slowpoke/skills" })
    ).toBeVisible();
    const inventory = await scan(machine);
    expect(inventory.sources.map((source) => source.url)).toContain(
      "https://github.com/slowpoke/skills"
    );
    expect(
      inventory.configurations.find((c) => c.id === "junie")?.enabled
    ).toBe(false);
    expect(cli.commands).toEqual([]);
    expect(journal(machine)).toEqual([]);
    await toastGone(disabled);
    await expectScreen(tab, machine, "long-run-beside.png");
  });

  test("a mutation refused while a command holds the home lock says so at once", async ({
    cli,
    machine,
    page,
    serve,
  }) => {
    cli.serveAt(serve);
    const refused = runRefused(page, serve);
    await page.goto("/#/agents");
    const shell = await holdLock(machine);
    try {
      await junieSwitch(page).click();
      await refused;
      await expect(
        toasts(page).getByText("Another agentx command is running")
      ).toBeVisible();
    } finally {
      shell.kill();
    }
  });

  test("a mutation refused while a command held the home lock says so once it ends, and Retry runs it", async ({
    cli,
    machine,
    page,
    serve,
  }) => {
    cli.serveAt(serve);
    const refused = runRefused(page, serve);
    await page.goto("/#/agents");
    const junie = junieSwitch(page);
    await expect(junie).toBeChecked();
    const shell = await holdLock(machine);
    await junie.click();
    await refused;
    shell.kill();
    await once(shell, "exit");
    const locked = toasts(page).getByText("Another agentx command is running");
    await expect(locked).toBeVisible();
    await toasts(page).getByRole("button", { name: "Retry" }).click();
    // Toasts stay while the pointer is over them, as it is after Retry.
    await page.mouse.move(0, 0);
    const disabled = toasts(page).getByText(
      "Junie disabled. New skills won't go there by default."
    );
    await expect(disabled).toBeVisible();
    await expect(junie).not.toBeChecked();
    const inventory = await scan(machine);
    expect(
      inventory.configurations.find((c) => c.id === "junie")?.enabled
    ).toBe(false);
    expect(cli.commands).toEqual([]);
    expect(journal(machine)).toEqual([]);
    await toastGone(disabled);
    await expectScreen(page, machine, "locked-retry.png");
  });

  test("closing the tab stops the tab's run and leaves the app's to finish", async ({
    cli,
    machine,
    openPage,
    page: app,
    serve,
  }) => {
    cli.serveAt(serve);
    const first = gatedSource(machine, "slowpoke/first");
    const second = gatedSource(machine, "slowpoke/second");
    const tab = await openBoth(
      app,
      "/#/sources",
      machine,
      openPage,
      "/#/sources"
    );
    await addSourceIn(app, "slowpoke/first");
    await addSourceIn(tab, "slowpoke/second");
    await expect.poll(() => first.waiting()).toBe(true);
    await expect.poll(() => second.waiting()).toBe(true);

    await tab.context().close();
    await expect.poll(() => running("source add slowpoke/second")).toBe(false);
    await expect.poll(() => second.waiting()).toBe(false);
    expect(first.waiting()).toBe(true);
    first.open();
    second.open();
    const added = toasts(app).getByText(
      "Added https://github.com/slowpoke/first: 1 skill"
    );
    await expect(added).toBeVisible();
    const inventory = await scan(machine);
    const urls = inventory.sources.map((source) => source.url);
    expect(urls).toContain("https://github.com/slowpoke/first");
    expect(urls).not.toContain("https://github.com/slowpoke/second");
    expect(cli.commands).toEqual([]);
    expect(journal(machine)).toEqual([]);
    await toastGone(added);
    await expectScreen(app, machine, "tab-closed.png");
  });
});
