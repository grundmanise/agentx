// A property test, for the nightly suite: after each of 30 steps a person could take, the screen
// matches scan. The steps are picked from what `agentx scan --json` says the machine holds, in an
// order a seed decides. Each step waits for what it changed to reach scan; then the screen shows
// what scan reports, the skill a step changed with its state, its kind and whether an agent sees
// it, and serve has no command left running. Each night runs a new seed; the suite of a pull
// request runs none (playwright.serve.config.ts).
//
//   seed ──▶ random()                                   one list of numbers per seed
//   listings()                                          what each source offers, once
//   30 times:
//     scan ──▶ choices()     a target per kind of step from the state; none, left out
//          ──▶ pick one      written to steps.md
//          ──▶ step.run()    acts in the app, returns what it touched: skill, chip, agent
//          ──▶ matchesScan() the screen shows what scan reports for what it touched
//
//   PROPERTY_SEED=1234 pnpm test:serve --project=chromium e2e/serve/screen-matches-scan.spec.ts
//
// replays the steps of seed 1234. A run that fails leaves steps.md, its seed and its steps, and
// failure.png, the screen it failed on, in its test results.
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { appendFile } from "node:fs/promises";
import path from "node:path";

import type { Locator, Page } from "@playwright/test";

import type { InventoryEvent, LibraryEntry } from "#/cli/events.gen.ts";

import { agentx, expect, scan, sourcePill, test } from "../harness/serve.ts";
import type { Machine } from "../harness/serve.ts";
import { children } from "../harness/slow-git.ts";

/** Opens the Agents list of the skill in `details`, which starts collapsed; an open one stays open. */
const openAgents = async (details: Locator, timeout?: number) => {
  const toggle = details.getByRole("button", { name: /^Agents \d+ of \d+$/u });
  if ((await toggle.getAttribute("aria-expanded", { timeout })) !== "true") {
    await toggle.click({ timeout });
  }
};

test.use({ preset: "typical" });

const seed = Number(process.env.PROPERTY_SEED);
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

/**
 * What a step changed, so the screen can be checked against scan for it: a skill, and the agent
 * whose chip on it the step toggled; an agent; or nothing in particular.
 */
type Subject =
  | { skill: string; chip?: string }
  | { agent: string }
  | Record<string, never>;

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

/** The library entry of `name` as scan has it now. */
const entryOf = async (machine: Machine, name: string) => {
  const { library } = await scan(machine);
  return library.find((skill) => skill.name === name);
};

/** Whether `entry` is placed in the agent `configuration`. */
const placedIn = (entry: LibraryEntry | undefined, configuration: string) =>
  entry?.placements.some((p) => p.configuration === configuration) === true;

/**
 * How a skill's row starts its description, from scan's entry: its state (Edited), else its kind,
 * a fork (Hub skill) by its missing subpath; then whether an agent sees it.
 */
const rowSays = (entry: LibraryEntry) => {
  let what = "Skill";
  if (entry.state === "modified") {
    what = "Edited";
  } else if (entry.kind === "unmanaged") {
    what = "Unmanaged";
  } else if (entry.subpath === undefined) {
    what = "Hub skill";
  }
  const seen = entry.placements.length > 0;
  return `${what} · ${seen ? "Enabled" : "Not in any agent"}`;
};

const startingWith = (text: string) =>
  new RegExp(`^${text.replaceAll(/[$()*+.?[\\\]^{|}]/gu, "\\$&")}`, "u");

const skillRow = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Skills" })
    .getByRole("button", { exact: true, name });

/** Brings the row of the skill `name` to the top of the Skills list, where it is drawn. */
const searchFor = async (page: Page, name: string) => {
  await page
    .getByRole("searchbox", { name: "Filter skills by name" })
    .fill(name);
};

/** Opens the source of `url` on the Sources screen. */
const openSource = async (page: Page, url: string) => {
  await open(page, "Sources");
  await sourcePill(page, url.slice(github.length)).click();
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
  const fromSources = inventory.library.flatMap(({ name, source, subpath }) =>
    subpath !== undefined && source !== undefined && listed.has(source)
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
  // An agent that reads Universal sees what Universal places, and has no placement of its own.
  const own = inventory.configurations.filter(
    (c) => c.placement !== "universal"
  );
  const agent = pick(own);
  const toEdit = pick(inventory.library);
  // An unmanaged skill's chips are locked until it is imported.
  const toPlace = pick(
    inventory.library.filter((skill) => skill.kind === "managed")
  );
  const placeIn = pick(own);
  const toRefresh = pick(inventory.sources.filter((s) => s.hub !== true));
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
          .getByRole("button", { name: `Remove ${toRemove.name}, ` })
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
        await searchFor(page, toFork.name);
        await skillRow(page, toFork.name).click();
        await page
          .getByRole("region", { name: "Skill details" })
          .getByRole("button", { exact: true, name: "Fork" })
          .click();
        const dialog = page.getByRole("dialog", {
          name: `Fork ${toFork.name}?`,
        });
        await dialog.getByRole("button", { exact: true, name: "Fork" }).click();
        await expect(dialog).toBeHidden();
        await expect
          .poll(
            async () => {
              const entry = await entryOf(machine, toFork.name);
              return entry !== undefined && entry.subpath === undefined;
            },
            { timeout: 30_000 }
          )
          .toBe(true);
        return { skill: toFork.name };
      },
      says: `fork ${toFork.name}`,
    },
    agent && {
      run: async () => {
        await open(page, "Agents");
        // The screen comes back with the agent it had open, which may be this one.
        const sheet = page.getByRole("dialog", { name: agent.name });
        if (!(await sheet.isVisible())) {
          await page
            .getByRole("table", { name: "Agents" })
            .getByRole("button", { exact: true, name: agent.name })
            .click();
        }
        await sheet.getByRole("tab", { name: "Skills" }).click();
        await sheet
          .getByRole("radio", {
            name: agent.placement === "copy" ? "Symlink" : "Copy",
          })
          .click();
        return { agent: agent.name };
      },
      says: `give ${agent.name} ${agent.placement === "copy" ? "symlinks" : "copies"} of new skills`,
    },
    toPlace &&
      placeIn && {
        run: async () => {
          await open(page, "Skills");
          await searchFor(page, toPlace.name);
          await skillRow(page, toPlace.name).click();
          const details = page.getByRole("region", { name: "Skill details" });
          await openAgents(details);
          await details
            .getByRole("switch", { exact: true, name: placeIn.name })
            .click();
          await expect
            .poll(
              async () => {
                const entry = await entryOf(machine, toPlace.name);
                return placedIn(entry, placeIn.id);
              },
              { timeout: 30_000 }
            )
            .toBe(!placedIn(toPlace, placeIn.id));
          return { chip: placeIn.name, skill: toPlace.name };
        },
        says: placedIn(toPlace, placeIn.id)
          ? `take ${toPlace.name} out of ${placeIn.name}`
          : `place ${toPlace.name} in ${placeIn.name}`,
      },
    toRefresh && {
      run: async () => {
        await openSource(page, toRefresh.url);
        await page
          .getByRole("region", { name: "Source details" })
          .getByRole("button", { exact: true, name: "Refresh" })
          .click();
        await expect
          .poll(
            async () => {
              const { sources } = await scan(machine);
              return sources.find((s) => s.url === toRefresh.url)?.last_fetched;
            },
            { timeout: 30_000 }
          )
          .not.toBe(toRefresh.last_fetched);
        return {};
      },
      says: `refresh ${toRefresh.url}`,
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
        await expect
          .poll(async () => {
            const entry = await entryOf(machine, toEdit.name);
            return entry?.content_hash;
          })
          .not.toBe(toEdit.content_hash);
        return { skill: toEdit.name };
      },
      says: `edit ${toEdit.name}'s SKILL.md outside the app`,
    },
    {
      run: async () => {
        await agentx(machine, "skill", "new", `step-${n}`);
        return { skill: `step-${n}` };
      },
      says: `create step-${n} with agentx outside the app`,
    },
  ];
};

/**
 * The screen shows what scan reports: the skills, the step's agent as scan has it, and the step's
 * skill, its row there or gone as scan has it, saying its state, its kind and whether an agent
 * sees it, and the chip the step toggled on or off as scan places it.
 */
const matchesScan = async (page: Page, machine: Machine, subject: Subject) => {
  await expect(async () => {
    const inventory = await scan(machine);
    if ("agent" in subject) {
      const agent = inventory.configurations.find(
        (c) => c.name === subject.agent
      );
      await expect(
        page
          .getByRole("dialog", { name: subject.agent })
          .getByRole("radio", { name: "Copy" })
      ).toBeChecked({ checked: agent?.placement === "copy", timeout: 1000 });
      return;
    }
    await open(page, "Skills");
    await expect(
      page
        .getByRole("region", { name: "Skills list" })
        .getByLabel(`${inventory.skills.length} skills`, { exact: true })
    ).toBeVisible({ timeout: 1000 });
    if ("skill" in subject) {
      const entry = inventory.library.find((s) => s.name === subject.skill);
      await searchFor(page, subject.skill);
      const row = skillRow(page, subject.skill);
      await expect(row).toHaveCount(entry === undefined ? 0 : 1, {
        timeout: 1000,
      });
      if (entry !== undefined) {
        await expect(row).toHaveAccessibleDescription(
          startingWith(rowSays(entry)),
          { timeout: 1000 }
        );
      }
      const configuration = inventory.configurations.find(
        (c) => c.name === subject.chip
      );
      if (entry !== undefined && configuration !== undefined) {
        await row.click({ timeout: 1000 });
        const details = page.getByRole("region", { name: "Skill details" });
        await openAgents(details, 1000);
        await expect(
          details.getByRole("switch", { exact: true, name: configuration.name })
        ).toBeChecked({
          checked: placedIn(entry, configuration.id),
          timeout: 1000,
        });
      }
      await page
        .getByRole("searchbox", { name: "Filter skills by name" })
        .fill("");
    }
  }).toPass({ timeout: 30_000 });
};

// The screen a run failed on, as test-failed-1.png in its results, and a step that cannot act
// fails at once rather than when the test's time is up.
test.use({ actionTimeout: 15_000, screenshot: "only-on-failure" });

test(`the screen matches scan after ${steps} random steps, seed ${seed}`, async ({
  machine,
  page,
  serve,
}, testInfo) => {
  test.setTimeout(300_000);
  const next = random(seed);
  const pick = <T>(items: T[]): T | undefined =>
    items[Math.floor(next() * items.length)];
  // The steps so far, written before each is taken, so a run that fails or times out names them.
  const taken = testInfo.outputPath("steps.md");
  mkdirSync(testInfo.outputDir, { recursive: true });
  writeFileSync(taken, `Seed ${seed}\n\n`);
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
    appendFileSync(taken, `${n}. ${step.says}\n`);
    // oxlint-disable-next-line no-await-in-loop -- one step after another
    const subject = await step.run();
    // oxlint-disable-next-line no-await-in-loop -- the screen settles before the next step
    await matchesScan(page, machine, subject);
    // oxlint-disable-next-line no-await-in-loop -- each step's commands end before the next
    await expect.poll(() => children(pid)).toEqual([]);
  }
});
