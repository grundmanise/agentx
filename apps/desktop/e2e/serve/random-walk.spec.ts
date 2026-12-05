// A random walk through the app, for the nightly suite: 30 steps a person could take, picked from
// what `agentx scan --json` says the machine holds, in an order a seed decides. After each step the
// screen shows what scan reports, and serve has no command left running. Each night runs a new
// seed; the suite of a pull request runs none (playwright.serve.config.ts).
//
//   WALK_SEED=1234 pnpm test:serve --project=chromium e2e/serve/random-walk.spec.ts
//
// replays the walk of seed 1234. A walk that fails leaves walk.md, its seed and its steps, and
// failure.png, the screen it failed on, in its test results.
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { appendFile } from "node:fs/promises";
import path from "node:path";

import type { Page } from "@playwright/test";

import type { InventoryEvent } from "#/cli/events.gen.ts";

import { agentx, expect, scan, test } from "../harness/serve.ts";
import type { Machine } from "../harness/serve.ts";
import { children } from "../harness/slow-git.ts";

test.use({ preset: "typical" });

const seed = Number(process.env.WALK_SEED);
const steps = 30;

/** The modulus of the Park and Miller generator, a prime. */
const modulus = 2_147_483_647;

/** A generator of numbers in [0, 1) that the seed decides: Park and Miller's. */
const random = (from: number) => {
  let state = (Math.abs(Math.trunc(from)) % (modulus - 1)) + 1;
  return () => {
    state = (state * 48_271) % modulus;
    return (state - 1) / (modulus - 1);
  };
};

const github = "https://github.com/";

/** What a step changed, so the screen can be checked against scan for it. */
type Subject = { skill: string } | { agent: string } | Record<string, never>;

interface Step {
  /** What the step does, in a person's words. */
  says: string;
  run: () => Promise<Subject>;
}

const toasts = (page: Page) => page.getByRole("region", { name: /^Messages/u });

const open = async (page: Page, screen: string) => {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { exact: true, name: screen })
    // The update pill of Skills sits over its right half.
    .click({ position: { x: 16, y: 8 } });
  await expect(
    page.getByRole("heading", { exact: true, level: 1, name: screen })
  ).toBeVisible();
};

/** The names of the skills each source, the hub aside, lists, by URL. */
const listings = async (machine: Machine, inventory: InventoryEvent) => {
  const listed = new Map<string, string[]>();
  for (const source of inventory.sources.filter((s) => s.hub !== true)) {
    // oxlint-disable-next-line no-await-in-loop -- one command at a time holds the home lock
    const out = await agentx(machine, "source", "skills", source.url, "--json");
    listed.set(
      source.url,
      out
        .split("\n")
        .filter((line) => line !== "")
        .map((line): unknown => JSON.parse(line))
        .filter(
          (event): event is { type: "source_skill"; name: string } =>
            typeof event === "object" &&
            event !== null &&
            Reflect.get(event, "type") === "source_skill"
        )
        .map((event) => event.name)
    );
  }
  return listed;
};

/** Opens the source of `url` on the Sources screen. */
const openSource = async (page: Page, url: string) => {
  await open(page, "Sources");
  await page
    .getByRole("group", { name: "Sources" })
    .getByRole("button", { exact: true, name: url.slice(github.length) })
    .click();
};

/** The steps that can be taken now, each with what it acts on. */
const choices = (
  page: Page,
  machine: Machine,
  inventory: InventoryEvent,
  listed: Map<string, string[]>,
  pick: <T>(items: T[]) => T | undefined,
  n: number
): (Step | undefined)[] => {
  const names = new Set(inventory.library.map((skill) => skill.name));
  const fromSources = inventory.library.flatMap(({ fork_id, name, source }) =>
    fork_id === undefined && source !== undefined && listed.has(source)
      ? [{ name, source }]
      : []
  );
  const toInstall = pick(
    [...listed].flatMap(([url, skills]) =>
      skills.filter((name) => !names.has(name)).map((name) => ({ name, url }))
    )
  );
  const toRemove = pick(fromSources);
  const toFork = pick(fromSources);
  // A universal agent reads the library, and has no switch of its own.
  const agent = pick(inventory.configurations.filter((c) => !c.reads_library));
  const toEdit = pick(inventory.library);
  return [
    toInstall && {
      run: async () => {
        await openSource(page, toInstall.url);
        await page
          .getByRole("button", {
            exact: true,
            name: `Select ${toInstall.name}`,
          })
          .click();
        await page
          .getByRole("toolbar", { name: "Selected skills" })
          .getByRole("button", { exact: true, name: "Add 1" })
          .click();
        await expect(toasts(page).getByText("Added 1 skill")).toBeVisible();
        return { skill: toInstall.name };
      },
      says: `install ${toInstall.name} from ${toInstall.url}`,
    },
    toRemove && {
      run: async () => {
        await openSource(page, toRemove.source);
        await page
          .getByRole("button", { exact: true, name: `Remove ${toRemove.name}` })
          .click();
        await page
          .getByRole("alertdialog", {
            name: `Remove ${toRemove.name} from this machine?`,
          })
          .getByRole("button", { exact: true, name: "Remove" })
          .click();
        await expect(
          toasts(page).getByText(`Removed ${toRemove.name} skill`)
        ).toBeVisible();
        return { skill: toRemove.name };
      },
      says: `remove ${toRemove.name}`,
    },
    toFork && {
      run: async () => {
        await open(page, "Skills");
        // Only the rows near the list's top are drawn: the search brings it there.
        const search = page.getByRole("searchbox", {
          name: "Filter skills by name",
        });
        await search.fill(toFork.name);
        await page
          .getByRole("navigation", { name: "Skills" })
          .getByRole("button", { exact: true, name: toFork.name })
          .click();
        await page
          .getByRole("region", { name: "Skill details" })
          .getByRole("button", { exact: true, name: "Fork" })
          .click();
        const dialog = page.getByRole("dialog", {
          name: `Fork ${toFork.name}?`,
        });
        await dialog.getByRole("button", { exact: true, name: "Fork" }).click();
        await expect(dialog).toBeHidden();
        await search.fill("");
        return { skill: toFork.name };
      },
      says: `fork ${toFork.name}`,
    },
    agent && {
      run: async () => {
        await open(page, "Agents");
        await page
          .getByRole("article", { exact: true, name: agent.name })
          .getByRole("switch", { name: "Enabled" })
          .click();
        return { agent: agent.name };
      },
      says: `turn ${agent.name} ${agent.enabled ? "off" : "on"}`,
    },
    {
      run: async () => {
        await page.keyboard.press("Control+K");
        await page
          .getByRole("dialog")
          .getByRole("option")
          .filter({ hasText: "Rescan this machine" })
          .click();
        return {};
      },
      says: "rescan this machine from the palette",
    },
    toEdit && {
      run: async () => {
        await appendFile(
          path.join(inventory.machine.library, toEdit.name, "SKILL.md"),
          `\nEdited outside the app in step ${n}.\n`
        );
        return { skill: toEdit.name };
      },
      says: `edit ${toEdit.name}'s SKILL.md outside the app`,
    },
    {
      run: async () => {
        await agentx(machine, "skill", "new", `walk-${n}`);
        return { skill: `walk-${n}` };
      },
      says: `create walk-${n} with agentx outside the app`,
    },
  ];
};

/** The screen shows what scan reports: the skills, and the step's skill or agent as scan has it. */
const matchesScan = async (page: Page, machine: Machine, subject: Subject) => {
  await expect(async () => {
    const inventory = await scan(machine);
    if ("agent" in subject) {
      const agent = inventory.configurations.find(
        (c) => c.name === subject.agent
      );
      await expect(
        page
          .getByRole("article", { exact: true, name: subject.agent })
          .getByRole("switch", { name: "Enabled" })
      ).toBeChecked({ checked: agent?.enabled === true, timeout: 1000 });
      return;
    }
    await open(page, "Skills");
    await expect(
      page
        .getByRole("region", { name: "Skills list" })
        .getByLabel(`${inventory.skills.length} skills`, { exact: true })
    ).toBeVisible({ timeout: 1000 });
    if ("skill" in subject) {
      const search = page.getByRole("searchbox", {
        name: "Filter skills by name",
      });
      await search.fill(subject.skill);
      await expect(
        page
          .getByRole("navigation", { name: "Skills" })
          .getByRole("button", { exact: true, name: subject.skill })
      ).toHaveCount(
        inventory.library.some((skill) => skill.name === subject.skill) ? 1 : 0,
        { timeout: 1000 }
      );
      await search.fill("");
    }
  }).toPass({ timeout: 30_000 });
};

// The screen a walk failed on, as test-failed-1.png in its results, and a step that cannot act
// fails at once rather than when the walk's time is up.
test.use({ actionTimeout: 15_000, screenshot: "only-on-failure" });

test(`a random walk of ${steps} steps, seed ${seed}`, async ({
  machine,
  page,
  serve,
}, testInfo) => {
  test.setTimeout(300_000);
  const next = random(seed);
  const pick = <T>(items: T[]): T | undefined =>
    items[Math.floor(next() * items.length)];
  // The steps so far, written before each is taken, so a walk that fails or times out names them.
  const walk = testInfo.outputPath("walk.md");
  mkdirSync(testInfo.outputDir, { recursive: true });
  writeFileSync(walk, `Seed ${seed}\n\n`);
  const pid = machine.pidOf(serve);
  await page.goto("/#/skills");
  await expect(
    page.getByRole("navigation", { name: "Main" }).getByRole("button", {
      name: /^\d+ updates?$/u,
    })
  ).toBeVisible();
  const listed = await listings(machine, await scan(machine));
  for (let n = 1; n <= steps; n += 1) {
    // oxlint-disable-next-line no-await-in-loop -- each step starts from what the last one left
    const inventory = await scan(machine);
    const step = pick(
      choices(page, machine, inventory, listed, pick, n).filter(
        (choice) => choice !== undefined
      )
    );
    if (step === undefined) {
      throw new Error("no step can be taken");
    }
    appendFileSync(walk, `${n}. ${step.says}\n`);
    // oxlint-disable-next-line no-await-in-loop -- one step after another
    const subject = await step.run();
    // oxlint-disable-next-line no-await-in-loop -- the screen settles before the next step
    await matchesScan(page, machine, subject);
    // oxlint-disable-next-line no-await-in-loop -- each step's commands end before the next
    await expect.poll(() => children(pid)).toEqual([]);
  }
});
