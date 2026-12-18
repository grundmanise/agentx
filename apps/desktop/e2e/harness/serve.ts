// The serve suite's harness: the frontend in a browser against a real `agentx serve`, real git and
// a home made for the test (ADR 0022). Each test gets its own HOME, built from the machine preset
// it names (e2e/presets; empty when it names none), with the bare repos of its sources and hub
// beside it, and its own serve on that home. `page` asks /agentx-serve.json for that serve's door,
// as a page of `pnpm dev:serve` does. A test checks the screen against `agentx scan --json` and the
// files on disk, and ends with a screenshot.
//
//   import { expect, expectScreen, scan, test } from "../harness/serve.ts";
//   test.use({ preset: "typical" });
//   test("…", async ({ machine, page }) => {
//     await page.goto("/#/skills");
//     …
//     const inventory = await scan(machine);
//     …
//     await expectScreen(page, machine, "skills.png");
//   });
//
// Serve, and every agentx the harness runs, gets a minimal environment: no variable of this
// machine's that names another home, an agent's folder, a token or git configuration reaches it.
// ~/.gitconfig rewrites GitHub URLs to the bare repos, and the proxy is a closed port, so a fetch
// nothing redirected fails at once instead of reaching the network. A console error on a page
// fails the test.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { lstatSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout } from "node:timers/promises";

import { test as base, expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import type { InventoryEvent } from "#/cli/events.gen.ts";

import { cliPath, startServe } from "../../scripts/agentx-serve.ts";
import type { Door, Serve } from "../../scripts/agentx-serve.ts";
import { buildPreset } from "../presets/index.ts";
import type { PresetName } from "../presets/index.ts";
import {
  commit,
  laterDate,
  machineEnv,
  sourceRepo as presetSourceRepo,
  skillTree,
} from "../presets/kit.ts";
import type { Skill } from "../presets/kit.ts";
import { recordServe, writeRecording } from "./recorder.ts";

export type { Skill } from "../presets/kit.ts";

/** The test's machine: its HOME, its bare repos and the agentx and environment it runs. */
export interface Machine {
  home: string;
  /** The bare repos that stand in for GitHub. */
  remotes: string;
  cli: string;
  env: NodeJS.ProcessEnv;
  /** Starts another serve on this home, which ends with the test, and returns its door. */
  serve: () => Promise<Door>;
  /** The process id of the serve behind a door serve() returned. */
  pidOf: (door: Door) => number;
}

/** Exit code 7: another command holds the home lock, such as one the page's serve runs. */
const locked = 7;
/** How often, 100 ms apart, a command runs again while the home is locked: 3 s in all. */
const lockedTries = 30;

/** How agentx ended: its exit code, null when a signal ended it, and its output. */
interface Ran {
  status: number | null;
  stdout: string;
  stderr: string;
}

/**
 * Runs agentx without blocking the worker, so that the page's requests the test answers, such as
 * /agentx-serve.json, are answered while it runs.
 */
const ran = async (machine: Machine, args: string[]): Promise<Ran> => {
  const child = spawn(machine.cli, args, {
    env: machine.env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf-8").on("data", (chunk: string) => {
    stdout += chunk;
  });
  child.stderr.setEncoding("utf-8").on("data", (chunk: string) => {
    stderr += chunk;
  });
  await once(child, "close");
  return { status: child.exitCode, stderr, stdout };
};

const attempt = async (
  machine: Machine,
  args: string[],
  triesLeft: number
): Promise<string> => {
  const { status, stdout, stderr } = await ran(machine, args);
  if (status === locked && triesLeft > 0) {
    await setTimeout(100);
    return await attempt(machine, args, triesLeft - 1);
  }
  if (status !== 0) {
    const still = status === locked ? ", the home locked for 3 s" : "";
    throw new Error(
      `agentx ${args.join(" ")} exited ${status}${still}\n${stdout}${stderr}`
    );
  }
  return stdout;
};

/**
 * Runs agentx on the machine and returns its standard output. Like a person, it runs the command
 * again while another holds the home lock, for a few seconds; it throws when agentx fails.
 */
export const agentx = async (
  machine: Machine,
  ...args: string[]
): Promise<string> => await attempt(machine, args, lockedTries);

const isEvent = (event: unknown, type: string): boolean =>
  typeof event === "object" &&
  event !== null &&
  Reflect.get(event, "type") === type;

const isInventory = (event: unknown): event is InventoryEvent =>
  isEvent(event, "inventory");

/** The event a message of the door carries, as an `event` notification of serve's holds it. */
const eventOf = (message: unknown): unknown => {
  const params: unknown =
    typeof message === "object" && message !== null
      ? Reflect.get(message, "params")
      : undefined;
  return typeof params === "object" && params !== null
    ? Reflect.get(params, "event")
    : undefined;
};

/** The machine's inventory, as `agentx scan --json` reports it now. */
export const scan = async (machine: Machine): Promise<InventoryEvent> => {
  const out = await agentx(machine, "scan", "--json");
  const inventory = out
    .split("\n")
    .filter((line) => line !== "")
    .map((line): unknown => JSON.parse(line))
    .find(isInventory);
  if (inventory === undefined) {
    throw new Error("agentx scan --json reported no inventory");
  }
  return inventory;
};

/** The inventory a page had from its serve when that serve's work at start ended, once it did. */
interface Startup {
  inventory?: InventoryEvent;
  ended: EventTarget;
}

const startupOf = new WeakMap<Page, Startup>();

/**
 * Waits for the page's serve to say that its work at start has ended, with `startup_done`, and
 * returns the inventory the page had then: the update check, which takes the home lock to save what
 * it found, then the maintenance of the store, which takes it for its last step. A command that
 * writes meanwhile can stop with exit 7, and the updates the check finds show only once it ends. A
 * machine with many sources takes longer than `timeout` allows by default.
 */
export const startupDone = async (
  page: Page,
  { timeout = 30_000 }: { timeout?: number } = {}
): Promise<InventoryEvent> => {
  const startup = startupOf.get(page);
  if (startup === undefined) {
    throw new Error("the page is not on a serve of the harness");
  }
  if (startup.inventory === undefined) {
    await once(startup.ended, "ended", {
      signal: AbortSignal.timeout(timeout),
    });
  }
  if (startup.inventory === undefined) {
    throw new Error("serve said startup_done before any inventory");
  }
  return startup.inventory;
};

/**
 * Makes a bare repo that stands in for github.com/<slug>, holding skills in one commit, and returns
 * its GitHub URL.
 */
export const sourceRepo = (
  machine: Machine,
  slug: string,
  skills: Skill[]
): string => presetSourceRepo({ ...machine, made: [] }, slug, skills).url;

/**
 * Commits a later version to the bare repo sourceRepo made for github.com/<slug>: `skills` written
 * over what it holds, and the folders of the skills `removed` names deleted.
 */
export const pushToSource = (
  machine: Machine,
  slug: string,
  change: { skills?: Skill[]; removed?: string[] },
  message = "Update skills"
): void => {
  const work = path.join(machine.remotes, ".work", slug);
  for (const name of change.removed ?? []) {
    rmSync(path.join(work, "skills", name), { recursive: true });
  }
  commit(
    {
      bare: path.join(machine.remotes, `${slug}.git`),
      home: machine.home,
      url: "",
      work,
    },
    skillTree(change.skills ?? []),
    message,
    laterDate
  );
};

/** The mutations agentx journaled and has not finished: none once every command ended. */
export const journal = (machine: Machine): string[] =>
  readdirSync(path.join(machine.home, ".agentx", "mutations"));

/** What is at a path on disk: a symlink, a folder, a file, or nothing. */
export const onDisk = (
  at: string
): "symlink" | "folder" | "file" | "nothing" => {
  try {
    const stat = lstatSync(at);
    if (stat.isSymbolicLink()) {
      return "symlink";
    }
    return stat.isDirectory() ? "folder" : "file";
  } catch {
    return "nothing";
  }
};

/** Waits for the launch checks to pass: until they do, the window takes no keys. */
export const launchPassed = async (page: Page) => {
  await expect(page.locator("main")).toHaveAttribute("aria-busy", "false");
};

/** A source's pill on the Sources screen, by its label: its name is the label, then its count. */
export const sourcePill = (page: Page, label: string) =>
  page.getByRole("group", { name: "Sources" }).getByRole("button", {
    name: new RegExp(
      `^${label.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`)}(?: \\d+)?$`,
      "u"
    ),
  });

/** The longest a toast that goes by itself stays, in ms: one with an action. */
const toastStays = 5000;

/**
 * Moves the page's clock on a tenth of a second at a time until `toast` goes, so that the page's
 * other timers fire as they would while a person waits for it.
 */
export const toastGone = async (toast: Locator) => {
  for (let moved = 0; moved < toastStays; moved += 100) {
    // oxlint-disable-next-line no-await-in-loop -- the clock moves one step at a time
    if (await toast.isHidden()) {
      return;
    }
    // oxlint-disable-next-line no-await-in-loop -- the clock moves one step at a time
    await toast.page().clock.fastForward(100);
  }
  await expect(toast).toBeHidden();
};

/**
 * Compares the page with its screenshot, as each scenario ends, with the pointer out of the way and
 * what changes from run to run written the same on every run, so that it takes the same room: the
 * test's HOME in a path as ~, the test's folder that holds it and the bare repos as /tmp/agentx-e2e,
 * a date as Oct 1, a time ago as just now, a time of day as 12:00:00, a command's duration as
 * 10 ms, serve's port as 1431, git's version as 2.x, the machine's id as zeros and a store's size as
 * 64 KiB.
 */
export const expectScreen = async (
  page: Page,
  machine: Machine,
  name: string
): Promise<void> => {
  await page.mouse.move(0, 0);
  await page.evaluate(
    ([home, root]) => {
      const date =
        /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}(?:, \d{4})?\b/gu;
      const ago = /\b(?:just now|\d+ (?:minute|hour|day)s? ago)\b/gu;
      const clock = /\b\d{2}:\d{2}:\d{2}\b/gu;
      const duration = /\b\d+(?:\.\d+)? (?:ms|s)\b/gu;
      const port = /\b127\.0\.0\.1:\d+/gu;
      const git = /\bgit \d+\.\d+\.\d+\b/gu;
      const id = /\b[\da-f]{32}\b/gu;
      const size = /\b\d+(?:\.\d+)? (?:B|KiB|MiB|GiB)\b/gu;
      const texts = document.createTreeWalker(
        document.body,
        NodeFilter.SHOW_TEXT
      );
      for (
        let node = texts.nextNode();
        node !== null;
        node = texts.nextNode()
      ) {
        const text = node.nodeValue ?? "";
        const steady = text
          .replaceAll(home, "~")
          .replaceAll(root, "/tmp/agentx-e2e")
          .replaceAll(date, "Oct 1")
          .replaceAll(ago, "just now")
          .replaceAll(clock, "12:00:00")
          .replaceAll(duration, "10 ms")
          .replaceAll(port, "127.0.0.1:1431")
          .replaceAll(git, "git 2.x")
          .replaceAll(id, "0".repeat(32))
          .replaceAll(size, "64 KiB");
        if (steady !== text) {
          node.nodeValue = steady;
        }
      }
    },
    [machine.home, path.dirname(machine.home)]
  );
  await expect(page).toHaveScreenshot(name);
};

/**
 * Answers the page's /agentx-serve.json with door, keeps what startupDone waits for, and collects
 * the page's console errors. A browser asks for /favicon.ico, which the app has none of.
 */
const wire = async (page: Page, door: Door): Promise<string[]> => {
  const errors: string[] = [];
  const startup: Startup = { ended: new EventTarget() };
  startupOf.set(page, startup);
  let last: InventoryEvent | undefined;
  page.on("websocket", (socket) => {
    socket.on("framereceived", ({ payload }) => {
      if (typeof payload !== "string") {
        return;
      }
      const event = eventOf(JSON.parse(payload));
      if (isInventory(event)) {
        last = event;
      } else if (isEvent(event, "startup_done") && last !== undefined) {
        startup.inventory ??= last;
        startup.ended.dispatchEvent(new Event("ended"));
      }
    });
  });
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text());
    }
  });
  page.on("pageerror", (error) => {
    errors.push(error.message);
  });
  await page.route("/agentx-serve.json", async (route) => {
    await route.fulfill({ json: door });
  });
  await page.route("/favicon.ico", async (route) => {
    await route.fulfill({ status: 204 });
  });
  await page.clock.install();
  return errors;
};

/** Ends a serve, and kills it when it has not ended a few seconds later. */
const stopServe = async (serve: Serve): Promise<void> => {
  serve.end();
  const ended = await Promise.race([
    serve.exited.then(() => true),
    setTimeout(3000, false),
  ]);
  if (!ended) {
    serve.kill();
    await serve.exited;
  }
};

/** The pages openPage opened on each door, which close before that door's serve ends. */
const pagesOn = new WeakMap<Door, Page[]>();

/**
 * A machine on `home`, built from `preset`, whose GitHub URLs reach the bare repos in `remotes`,
 * and what ends it with the test: the pages opened on its serves close, as a person quits the app,
 * then its serves end.
 */
const newMachine = (
  cli: string,
  preset: PresetName,
  home: string,
  remotes: string
): { machine: Machine; stop: () => Promise<void> } => {
  mkdirSync(home);
  const env = machineEnv(home);
  buildPreset(preset, { cli, home, remotes }, env);
  const serves: Serve[] = [];
  const doors: Door[] = [];
  const pids = new Map<string, number>();
  return {
    machine: {
      cli,
      env,
      home,
      pidOf: (door) => {
        const pid = pids.get(door.url);
        if (pid === undefined) {
          throw new Error(`no serve of this machine listens at ${door.url}`);
        }
        return pid;
      },
      remotes,
      serve: async () => {
        const serve = startServe(cli, env);
        serves.push(serve);
        const door = await serve.door;
        if (door === null) {
          throw new Error("agentx serve ended before it listened");
        }
        if (serve.pid !== undefined) {
          pids.set(door.url, serve.pid);
        }
        doors.push(door);
        return door;
      },
    },
    stop: async () => {
      await Promise.all(
        doors
          .flatMap((door) => pagesOn.get(door) ?? [])
          .map(async (page) => {
            await page.context().close();
          })
      );
      await Promise.allSettled(serves.map(stopServe));
    },
  };
};

export const test = base.extend<
  {
    preset: PresetName;
    /**
     * The fixture e2e/fixtures/recorded/<recordAs>.ts that a run with RECORD_FIXTURES set writes
     * from what serve sent the test's page; "" records nothing.
     */
    recordAs: string;
    machine: Machine;
    serve: Door;
    openPage: (door: Door) => Promise<Page>;
    secondMachine: Machine;
  },
  { agentxPath: string }
>({
  // Building the CLI can take a while on a machine with an empty Go cache.
  agentxPath: [
    // oxlint-disable-next-line no-empty-pattern -- Playwright requires the destructuring.
    async ({}, provide) => {
      await provide(cliPath());
    },
    { scope: "worker", timeout: 180_000 },
  ],
  machine: async ({ agentxPath, preset }, provide) => {
    const root = await mkdtemp(path.join(tmpdir(), "agentx-e2e-"));
    try {
      const remotes = path.join(root, "remotes");
      mkdirSync(remotes);
      const { machine, stop } = newMachine(
        agentxPath,
        preset,
        path.join(root, "home"),
        remotes
      );
      try {
        await provide(machine);
      } finally {
        await stop();
      }
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  },
  // A page in a browser context of its own, as a second browser window is.
  openPage: async ({ browser }, provide, testInfo) => {
    const { baseURL, locale, timezoneId, viewport } = testInfo.project.use;
    const opened: { page: Page; errors: string[] }[] = [];
    await provide(async (door) => {
      const context = await browser.newContext({
        baseURL,
        locale,
        timezoneId,
        viewport,
      });
      const page = await context.newPage();
      opened.push({ errors: await wire(page, door), page });
      pagesOn.set(door, [...(pagesOn.get(door) ?? []), page]);
      return page;
    });
    for (const { errors } of opened) {
      expect(errors, "console errors").toEqual([]);
    }
    await Promise.all(
      opened.map(async ({ page }) => {
        await page.context().close();
      })
    );
  },
  page: async ({ machine, page, recordAs, serve }, provide, testInfo) => {
    const errors = await wire(page, serve);
    const recording =
      recordAs !== "" &&
      (process.env.RECORD_FIXTURES ?? "") !== "" &&
      testInfo.project.name === "chromium"
        ? recordServe(page)
        : undefined;
    await provide(page);
    expect(errors, "console errors").toEqual([]);
    if (recording !== undefined) {
      writeRecording(testInfo, recordAs, recording(), machine);
    }
  },
  preset: ["empty", { option: true }],
  recordAs: ["", { option: true }],
  // Another machine of the same person: a HOME of its own beside the test's, from the empty preset,
  // whose GitHub URLs reach the same bare repos, with serves of its own.
  secondMachine: async ({ agentxPath, machine }, provide) => {
    const { machine: second, stop } = newMachine(
      agentxPath,
      "empty",
      path.join(path.dirname(machine.home), "second-home"),
      machine.remotes
    );
    try {
      await provide(second);
    } finally {
      await stop();
    }
  },
  serve: async ({ machine }, provide) => {
    await provide(await machine.serve());
  },
});

export { expect } from "@playwright/test";
