// Search, filter and sort the skill list on big and hostile machines, against the real serve: the
// rows the list shows are the ones the test computes from `agentx scan --json` for the same
// filter, each group in the order of the sort, and j and k move through them. The search of
// Sources goes through serve's own search, which the test computes from `agentx source skills`.
import type { Locator, Page } from "@playwright/test";

import type { InventoryEvent } from "#/cli/events.gen.ts";
import { sightingsOf } from "#/screens/skills/sightings.ts";

import {
  agentx,
  expect,
  expectScreen,
  scan,
  sourcePill,
  test,
} from "../harness/serve.ts";
import type { Machine } from "../harness/serve.ts";

const list = (page: Page) => page.getByRole("navigation", { name: "Skills" });
const row = (page: Page, name: string) =>
  list(page).getByRole("button", { exact: true, name });
const filters = (page: Page) => page.getByRole("dialog", { name: "Filters" });

/** The names of the rows of one group of the list, top to bottom. */
const rowsOf = async (group: Locator): Promise<string[]> =>
  await group
    .getByRole("button")
    .evaluateAll((buttons) => buttons.map((b) => b.textContent))
    .then((names) => names.map(String));

/** The rows of the list, a group (or a plugin's subgroup) after the other, top to bottom. */
const shownRows = async (page: Page): Promise<string[][]> => {
  const groups = await list(page).getByRole("list").all();
  return await Promise.all(groups.map(rowsOf));
};

/** The rows `agentx scan --json` gives the list: the library's skills, the unmanaged ones, the plugins'. */
const scanRows = (inventory: InventoryEvent) => {
  const library = new Set(inventory.library.map((skill) => skill.name));
  const sightings = sightingsOf(inventory);
  return [
    ...inventory.library.map((skill) => ({
      agents: skill.placements.map((p) => p.configuration),
      enabled:
        skill.placements.some((p) => p.mode !== "library") ||
        skill.universal.length > 0,
      name: skill.name,
      unmanaged: false,
    })),
    // One row a name: a plugin's skill can be found at more than one path.
    ...inventory.skills
      .filter(
        (skill, i, all) =>
          !library.has(skill.name) &&
          all.findIndex((other) => other.name === skill.name) === i
      )
      .map((skill) => ({
        agents: (sightings.get(skill.physical_id) ?? []).map(
          (o) => o.configuration
        ),
        enabled: true,
        name: skill.name,
        unmanaged: skill.origin.kind !== "plugin",
      })),
  ];
};

type ScanRow = ReturnType<typeof scanRows>[number];

/** `names` in the order of the sort, as a new array. */
const sorted = (names: readonly string[], order: "asc" | "desc" = "asc") => {
  const copy = [...names];
  copy.sort((a, b) =>
    order === "asc" ? a.localeCompare(b) : b.localeCompare(a)
  );
  return copy;
};

/** Checks the list shows the names of `expected`, each group sorted as `order` says. */
const expectRows = async (
  page: Page,
  expected: ScanRow[],
  order: "asc" | "desc"
) => {
  await expect
    .poll(async () => {
      const shown = await shownRows(page);
      return sorted(shown.flat());
    })
    .toEqual(sorted(expected.map((r) => r.name)));
  for (const group of await shownRows(page)) {
    expect(group).toEqual(sorted(group, order));
  }
};

/** The installable skills of a source, as `agentx source skills <url> --json` lists them. */
const skillsOf = async (machine: Machine, url: string) => {
  const out = await agentx(machine, "source", "skills", url, "--json");
  return out
    .split("\n")
    .filter((line) => line !== "")
    .map((line): unknown => JSON.parse(line))
    .filter(
      (event): event is { name: string; description: string } =>
        typeof event === "object" &&
        event !== null &&
        Reflect.get(event, "type") === "source_skill"
    );
};

/**
 * Makes the first library skill whose name holds `needle` one no agent sees, and the second one Roo
 * Code does not hold. Every universal client sees every library skill, so they go first: a skill
 * then placed nowhere is disabled.
 */
const narrow = async (machine: Machine, needle: string) => {
  const inventory = await scan(machine);
  const universal = inventory.configurations
    .filter((c) => c.reads_library)
    .map((c) => c.id);
  await agentx(machine, "config", "remove", "--yes", ...universal);
  const [off, notInRoo] = inventory.library.filter((skill) =>
    skill.name.includes(needle)
  );
  if (off === undefined || notInRoo === undefined) {
    throw new Error(
      `the machine has fewer than two skills named like ${needle}`
    );
  }
  await agentx(
    machine,
    "skill",
    "remove",
    off.name,
    ...off.placements.flatMap((p) =>
      p.mode === "library" ? [] : ["--from", p.configuration]
    )
  );
  await agentx(machine, "skill", "remove", notInRoo.name, "--from", "roo");
};

const nameHas = (needle: string) => (r: ScanRow) =>
  r.name.toLowerCase().includes(needle.toLowerCase());

test.describe("on a machine with 40 agents and 330 skills", () => {
  test.use({ preset: "heavy" });

  test("the name filter, SHOW, STATE, AGENTS, the sort and j and k keep the rows agentx scan computes", async ({
    machine,
    page,
  }) => {
    await narrow(machine, "kotlin");
    // A window tall enough for the list to draw every row it keeps.
    await page.setViewportSize({ height: 2400, width: 1280 });
    await page.goto("/#/skills");
    const inventory = await scan(machine);
    const rows = scanRows(inventory);
    const search = page.getByRole("searchbox", {
      name: "Filter skills by name",
    });
    await search.fill("kotlin");
    const kotlin = rows.filter(nameHas("kotlin"));
    await expectRows(page, kotlin, "asc");

    await page.getByRole("button", { name: "Filter" }).click();
    const show = filters(page).getByRole("group", { name: "Show" });
    const unmanaged = kotlin.filter((r) => r.unmanaged);
    await show
      .getByRole("radio", { name: `Unmanaged ${unmanaged.length}` })
      .check();
    await expectRows(page, unmanaged, "asc");
    await show
      .getByRole("radio", { name: `All skills ${kotlin.length}` })
      .check();

    const state = filters(page).getByRole("group", { name: "State" });
    await state.getByRole("radio", { name: "Disabled" }).check();
    const disabled = kotlin.filter((r) => !r.enabled);
    expect(disabled).toHaveLength(1);
    await expectRows(page, disabled, "asc");
    await state.getByRole("radio", { name: "Enabled" }).check();
    const enabled = kotlin.filter((r) => r.enabled);
    await expectRows(page, enabled, "asc");

    // Roo Code is off, and still has the skills installed into it by name, but one.
    const agents = filters(page).getByRole("group", { name: "Agents" });
    await agents.getByRole("button", { name: /^Show \d+ more$/u }).click();
    await agents.getByRole("checkbox", { name: "Roo Code" }).check();
    await page.keyboard.press("Escape");
    const roo = enabled.filter((r) => r.agents.includes("roo"));
    expect(roo.length).toBeGreaterThan(0);
    expect(roo.length).toBeLessThan(enabled.length);
    await expectRows(page, roo, "asc");

    await page.getByRole("button", { exact: true, name: "A-Z" }).click();
    await expect(
      page.getByRole("button", { exact: true, name: "Z-A" })
    ).toBeVisible();
    await expectRows(page, roo, "desc");
    const sortedRows = await shownRows(page);
    const [first = "", second = ""] = sortedRows.flat();
    await row(page, first).click();
    await page.keyboard.press("j");
    await expect(row(page, second)).toHaveAttribute("aria-current", "true");
    await expect(page).toHaveURL(new RegExp(`#/skills/${second}$`, "u"));
    await page.keyboard.press("k");
    await expect(row(page, first)).toHaveAttribute("aria-current", "true");

    await page.getByRole("button", { name: /^Filter \d applied$/u }).click();
    await filters(page).getByRole("button", { name: "Reset filters" }).click();
    await page.keyboard.press("Escape");
    // The popover gives the focus back to Filter as it closes: the search must take it after that.
    await expect(filters(page)).toHaveCount(0);
    await expect(
      page.getByRole("button", { exact: true, name: "Filter" })
    ).toBeFocused();
    await expectRows(page, kotlin, "desc");
    await search.fill("");
    await expect(search).toHaveValue("");
    await expect
      .poll(async () => {
        const shown = await shownRows(page);
        return shown.flat().length;
      })
      .toBeGreaterThan(kotlin.length);
    await page.setViewportSize({ height: 720, width: 1280 });
    await expectScreen(page, machine, "filters-reset.png");
  });

  test("the search of Sources finds the skills of every source whose name or description holds the words", async ({
    machine,
    page,
  }) => {
    await page.setViewportSize({ height: 2400, width: 1280 });
    await page.goto("/#/sources");
    const query = "ml-";
    await page
      .getByRole("searchbox", { name: "Search all sources" })
      .fill(query);
    // The hub holds a branch a skill, which `source skills` does not list.
    const inventory = await scan(machine);
    const sources = inventory.sources.filter((source) => source.hub !== true);
    const found = await Promise.all(
      sources.map(async (source) => {
        const listed = await skillsOf(machine, source.url);
        return {
          names: sorted(
            listed
              .filter(
                (skill) =>
                  skill.name.toLowerCase().includes(query) ||
                  skill.description.toLowerCase().includes(query)
              )
              .map((skill) => skill.name)
          ),
          pill: source.url.replace("https://github.com/", ""),
        };
      })
    );
    expect(found.filter((source) => source.names.length > 0)).toHaveLength(2);
    for (const { names, pill } of found) {
      // oxlint-disable-next-line no-await-in-loop -- one source after the other
      await expect(sourcePill(page, pill)).toHaveText(`${pill}${names.length}`);
      if (names.length > 0) {
        // oxlint-disable-next-line no-await-in-loop -- one source after the other
        await sourcePill(page, pill).click();
        const headings = page
          .getByRole("region", { exact: true, name: pill })
          .getByRole("heading", { level: 3 });
        // oxlint-disable-next-line no-await-in-loop -- one source after the other
        await expect(headings).toHaveCount(names.length);
        for (const [i, name] of names.entries()) {
          // oxlint-disable-next-line no-await-in-loop -- one heading after the other
          await expect(headings.nth(i)).toHaveAccessibleName(name);
        }
      }
    }
    await page.setViewportSize({ height: 720, width: 1280 });
    await expectScreen(page, machine, "sources-search.png");
  });
});

test.describe("on a machine with hostile names", () => {
  test.use({ preset: "hostile" });

  test("the name filter matches names in any script, whatever the case", async ({
    machine,
    page,
  }) => {
    await page.setViewportSize({ height: 2400, width: 1280 });
    await page.goto("/#/skills");
    const inventory = await scan(machine);
    const rows = scanRows(inventory);
    const search = page.getByRole("searchbox", {
      name: "Filter skills by name",
    });
    for (const needle of ["日本", "PDF", "ü", "👨‍👩‍👧"]) {
      // oxlint-disable-next-line no-await-in-loop -- one filter after the other
      await search.fill(needle);
      const kept = rows.filter(nameHas(needle));
      expect(kept.length).toBeGreaterThan(0);
      // oxlint-disable-next-line no-await-in-loop -- one filter after the other
      await expectRows(page, kept, "asc");
    }
    const files = page
      .getByRole("region", { name: "Skill details" })
      .getByRole("article", { name: "family-👨‍👩‍👧" })
      .getByRole("region", { name: "Files" });
    await expect(files).toBeVisible();
    await expect(files.locator("[aria-busy=true]")).toHaveCount(0);
    await page.setViewportSize({ height: 720, width: 1280 });
    await expectScreen(page, machine, "hostile-filter.png");
  });
});
