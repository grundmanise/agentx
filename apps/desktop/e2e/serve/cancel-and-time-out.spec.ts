// A real run stopped part way: a source add whose fetch is slow, stopped from its pill, one that
// runs past its deadline, and one stopped just as it ends. Serve stops the command and the git it
// started, nothing of the source is left half added, and the next command finds no journal.
import { spawnSync } from "node:child_process";
import path from "node:path";

import type { Page } from "@playwright/test";

import type { Door } from "../../scripts/agentx-serve.ts";
import {
  expect,
  expectScreen,
  journal,
  scan,
  sourceRepo,
  test,
} from "../harness/serve.ts";
import type { Machine } from "../harness/serve.ts";
import { alive, slowGit } from "../harness/slow-git.ts";
import type { Held, SlowGit } from "../harness/slow-git.ts";

const isRun = (
  message: unknown
): message is { method: "run"; params: { args: string[] } } =>
  typeof message === "object" &&
  message !== null &&
  Reflect.get(message, "method") === "run";

test.use({ preset: "typical" });

const toasts = (page: Page) => page.getByRole("region", { name: /^Messages/u });
const pills = (page: Page) => page.getByRole("group", { name: "Sources" });

const addSource = async (page: Page, typed: string) => {
  await page.getByRole("button", { name: "Add source" }).click();
  const dialog = page.getByRole("dialog", { name: "Add source" });
  await dialog
    .getByRole("textbox", { name: "Git URL or owner/name" })
    .fill(typed);
  await dialog.getByRole("button", { exact: true, name: "Add" }).click();
};

/** The git the add waits in, once it waits: the n-th of the test. */
const waiting = async (git: SlowGit, n: number): Promise<Held> => {
  await expect.poll(() => git.held().length).toBe(n);
  const held = git.held().at(-1);
  if (held === undefined) {
    throw new Error("no git waited");
  }
  return held;
};

const gone = async ({ agentx: child, git }: Held) => {
  await expect.poll(() => [alive(child), alive(git)]).toEqual([false, false]);
};

const sourceUrls = async (machine: Machine) => {
  const inventory = await scan(machine);
  return inventory.sources.map((source) => source.url);
};

/** The store's remotes and the refs it keeps a source's fetch in: what a source add writes. */
const storeSources = (machine: Machine) => {
  const git = (...args: string[]) =>
    spawnSync(
      "git",
      [`--git-dir=${path.join(machine.home, ".agentx", "store.git")}`, ...args],
      { encoding: "utf-8", env: machine.env }
    )
      .stdout.split("\n")
      .filter((line) => line !== "");
  return [
    ...git("config", "--get-regexp", "^remote\\."),
    ...git(
      "for-each-ref",
      "--format=%(refname)",
      "refs/agentx/sources/",
      "refs/agentx/fetching/"
    ),
  ];
};

/**
 * Gives every `source add` run the page sends serve the deadline `ms` while the switch it returns
 * is on: the app's own deadlines are longer than a test waits.
 */
const shortDeadline = async (page: Page, door: Door, ms: number) => {
  let on = false;
  await page.routeWebSocket(`${door.url.replace(/\/$/u, "")}/**`, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((message) => {
      const sent: unknown = JSON.parse(String(message));
      if (
        on &&
        isRun(sent) &&
        sent.params.args.join(" ").startsWith("source add")
      ) {
        server.send(
          JSON.stringify({
            ...sent,
            params: { ...sent.params, deadline_ms: ms },
          })
        );
        return;
      }
      server.send(message);
    });
    server.onMessage((message) => {
      ws.send(message);
    });
  });
  return (turnOn: boolean) => {
    on = turnOn;
  };
};

test("a slow source add stops from its pill, runs past a deadline, and stops as it ends, leaving nothing half added", async ({
  machine,
  openPage,
}) => {
  const git = slowGit(machine);
  const url = sourceRepo(machine, "northwind/skills", [
    {
      description: "Fix the lint errors in the changed files",
      name: "lint-fix",
    },
  ]);
  const before = storeSources(machine);
  const door = await machine.serve();
  const page = await openPage(door);
  const deadline = await shortDeadline(page, door, 1000);
  await page.goto("/#/sources");
  await expect(
    pills(page).getByRole("button", { exact: true, name: "Hub" })
  ).toBeVisible();

  git.hold("source add", "fetch");
  await addSource(page, "northwind/skills");
  const first = await waiting(git, 1);
  await pills(page)
    .getByRole("button", { name: "Stop adding northwind/skills" })
    .click();
  await expect(toasts(page).getByText("Stopped")).toBeVisible();
  await gone(first);
  expect(storeSources(machine)).toEqual(before);
  expect(await sourceUrls(machine)).not.toContain(url);
  expect(journal(machine)).toEqual([]);

  deadline(true);
  await addSource(page, "northwind/skills");
  const second = await waiting(git, 2);
  // The CLI's own words for a stop it did not ask for; the activity log says the deadline passed.
  await expect(
    toasts(page).getByText("Interrupted.", { exact: true })
  ).toBeVisible();
  await gone(second);
  deadline(false);
  expect(storeSources(machine)).toEqual(before);
  expect(journal(machine)).toEqual([]);
  await page.keyboard.press("Control+K");
  await page
    .getByRole("dialog")
    .getByRole("option")
    .filter({ hasText: "Show activity log" })
    .click();
  const log = page.getByRole("dialog", { name: "Activity log" });
  await expect(
    log
      .getByRole("list", { name: "Activity log lines" })
      .getByRole("listitem")
      .filter({ hasText: "agentx source add northwind/skills" })
      .filter({ hasText: "timed out" })
  ).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(log).toBeHidden();

  // Stopped at its last git, after the source is fetched and kept: the add either ends whole, or
  // stops with nothing of it left.
  git.hold("source add", "ls-remote");
  await addSource(page, "northwind/skills");
  const third = await waiting(git, 3);
  await pills(page)
    .getByRole("button", { name: "Stop adding northwind/skills" })
    .click();
  git.letGo();
  await expect(toasts(page).getByText(/^(?:Stopped|Added )/u)).toBeVisible();
  await gone(third);
  expect(journal(machine)).toEqual([]);
  const urls = await sourceUrls(machine);
  if (urls.includes(url)) {
    expect(storeSources(machine)).not.toEqual(before);
  } else {
    expect(storeSources(machine)).toEqual(before);
    await addSource(page, "northwind/skills");
  }
  const added = toasts(page).getByText(`Added ${url}: 1 skill`);
  await expect(added).toBeVisible();
  await expect(
    pills(page).getByRole("button", { exact: true, name: "northwind/skills" })
  ).toBeVisible();
  expect(journal(machine)).toEqual([]);
  // The screen as it stays, once the toast has gone.
  await expect(added).toBeHidden({ timeout: 10_000 });
  await expectScreen(page, machine, "added-after-stops.png");
});
