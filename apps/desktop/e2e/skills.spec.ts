import type { Locator, Page } from "@playwright/test";

import { inventory as statesInventory, OLD } from "./fixtures/adoption.ts";
import { manyAgentsInventory, manyConfigurations } from "./fixtures/agents.ts";
import {
  filesOf,
  inventory,
  registerShowReads,
  ACME,
} from "./fixtures/skills.ts";
import { settled } from "./harness/animations.ts";
import {
  configuration,
  expect,
  firstInventory,
  occurrenceAt,
  skillNode,
  test,
} from "./harness/cli.ts";
import type { InlineEvent, MockCli } from "./harness/cli.ts";

declare global {
  interface Window {
    bannerTitles?: string[];
  }
}

const launchLines = [
  ["version", "--json"],
  ["doctor", "--json"],
];

const list = (page: Page) => page.getByRole("navigation", { name: "Skills" });
const group = (page: Page, name: string) =>
  list(page).getByRole("region", { name });
const row = (page: Page, name: string) =>
  list(page).getByRole("button", { exact: true, name });
/** What a row shows around its name: its pill, its icon, agent clients and description. */
const rowItem = (page: Page, name: string) =>
  row(page, name).locator("xpath=ancestor::li[1]");
/** The rows' names, in order: the buttons of the group's list, not a control in its header. */
const rowNames = async (where: Locator) =>
  await where
    .getByRole("list")
    .getByRole("button")
    .evaluateAll((buttons) => buttons.map((b) => b.textContent));
/** The accessible names of `where`'s elements: an aria-label, an image's alt, or a label's text. */
const names = async (where: Locator) =>
  await where.evaluateAll((elements) =>
    elements.map(
      (el) =>
        el.getAttribute("aria-label") ??
        el.getAttribute("alt") ??
        el.closest("label")?.textContent ??
        ""
    )
  );
const detail = (page: Page) =>
  page.getByRole("region", { name: "Skill details" });
const pane = (page: Page, name: string) =>
  detail(page).getByRole("article", { name });
const toasts = (page: Page) => page.getByRole("region", { name: /^Messages/u });
const filters = (page: Page) => page.getByRole("dialog", { name: "Filters" });
/** The alert triangles in `where`: a row's triangle carries its banner's title as its label and tooltip. */
const alertTriangles = (where: Locator) => where.locator("[aria-label][title]");

/** Whether a command line is one the launch runs. */
const isLaunch = (line: string[]) =>
  launchLines.some((known) => known.join(" ") === line.join(" "));

/** The command lines the screen itself ran. */
const later = (cli: MockCli) => cli.commands.filter((l) => !isLaunch(l));

/** The node of a skill Codex installed itself at `path`: in its built-in skills folder, or in `plugin`. */
const builtIn = (name: string, path: string, plugin?: string) =>
  skillNode(
    `skill:h-${name}`,
    name,
    plugin === undefined
      ? { configuration: "codex", kind: "agent" }
      : { kind: "plugin", plugin: `plugin:${plugin}` },
    `The ${name} skill`,
    [occurrenceAt(path, `h-${name}`)]
  );

/** Opens the Skills screen on the fixture machine and waits for its rows. */
const openSkills = async (
  cli: MockCli,
  page: Page,
  path = "/#/skills",
  machine: InlineEvent = inventory
) => {
  cli.onServeStart({ events: [machine] });
  registerShowReads(cli);
  await page.goto(path);
  await expect(page.getByRole("heading", { name: "Skills" })).toBeVisible();
  await expect(row(page, "pdf")).toBeVisible();
};

/**
 * Opens every plugin's subgroup, which start collapsed: the toggle beside the sort toggle reads
 * Collapse all while any group is open, then Expand all.
 */
const expandPlugins = async (page: Page) => {
  await page.getByRole("button", { name: "Collapse all" }).click();
  await page.getByRole("button", { name: "Expand all" }).click();
};

test.describe("the list", () => {
  test("groups every skill by where it comes from, in order and with counts", async ({
    cli,
    page,
  }) => {
    await openSkills(cli, page);
    await expect(page.getByLabel("9 skills")).toHaveText("9");
    expect(await names(list(page).getByRole("region"))).toEqual([
      "This machine (3)",
      "acme/skills (2)",
      "zeta/tools (1)",
      "Plugins (1)",
      "acme-tools (1)",
      "Unmanaged (2)",
    ]);
    // A source's group shows the source's full URL when its label is pointed at.
    await group(page, "acme/skills (2)")
      .getByText("acme/skills", { exact: true })
      .hover();
    await expect(page.getByRole("tooltip")).toHaveText(ACME);
    expect(await rowNames(group(page, "This machine (3)"))).toEqual([
      "draft",
      "pdf-letters",
      "release-notes",
    ]);
    // The fork made under a new name is listed once.
    expect(await rowNames(group(page, "acme/skills (2)"))).toEqual([
      "pdf",
      "review",
    ]);
    // Selecting the fork highlights exactly one row.
    await row(page, "pdf-letters").click();
    await expect(list(page).locator("[aria-current=true]")).toHaveCount(1);
    await expect(row(page, "pdf-letters")).toHaveAttribute(
      "aria-current",
      "true"
    );
    expect(await rowNames(group(page, "Unmanaged (2)"))).toEqual([
      "notes",
      "scratch",
    ]);
  });

  test("the Default source's group carries the Default mark, and no other", async ({
    cli,
    page,
  }) => {
    await openSkills(cli, page, "/#/skills", {
      ...inventory,
      sources: [{ default: true, id: "1111111111111111", url: ACME }],
    });
    await expect(
      list(page).getByRole("button", { name: /Default/u })
    ).toHaveText([/^acme\/skillsDefault2$/u]);
  });

  test("every group collapses from its header, the keys skip it, and a skill opened in it opens it", async ({
    cli,
    page,
  }) => {
    await openSkills(cli, page);
    const header = (name: string) =>
      list(page).getByRole("button", { exact: true, name });
    for (const name of [
      "This machine 3",
      "acme/skills 2",
      "zeta/tools 1",
      "Plugins 1",
      "Unmanaged 2",
    ]) {
      // oxlint-disable-next-line no-await-in-loop
      await expect(header(name)).toHaveAttribute("aria-expanded", "true");
    }
    // A collapsed source keeps its header and count; the keys skip its rows.
    await header("acme/skills 2").click();
    await expect(header("acme/skills 2")).toHaveAttribute(
      "aria-expanded",
      "false"
    );
    await expect(
      group(page, "acme/skills (2)").getByRole("listitem")
    ).toHaveCount(0);
    await row(page, "release-notes").click();
    await page.keyboard.press("j");
    await expect(row(page, "gone")).toHaveAttribute("aria-current", "true");
    // A skill opened in a collapsed group, as from another screen, opens its group.
    await page.evaluate(() => {
      window.location.hash = "#/skills/review";
    });
    await expect(header("acme/skills 2")).toHaveAttribute(
      "aria-expanded",
      "true"
    );
    await expect(row(page, "review")).toHaveAttribute("aria-current", "true");
    // The Plugins group's header holds no control of its own, open or collapsed.
    await expect(
      list(page).getByRole("button", { name: /^(?:Collapse|Expand) all$/u })
    ).toHaveCount(0);
    await header("Plugins 1").click();
    await expect(
      list(page).getByRole("button", { name: /^(?:Collapse|Expand) all$/u })
    ).toHaveCount(0);
    await header("Plugins 1").click();
    // The Unmanaged group collapses too, and keeps its Import all.
    await header("Unmanaged 2").click();
    await expect(
      group(page, "Unmanaged (2)").getByRole("listitem")
    ).toHaveCount(0);
    await expect(
      list(page).getByRole("button", { name: "Import all" })
    ).toBeVisible();
  });

  test("each row shows its name, one icon when something is wrong, agent clients and description", async ({
    cli,
    page,
  }) => {
    await openSkills(cli, page);
    await expandPlugins(page);
    const pdf = row(page, "pdf");
    // The row's button shows its name alone, which names it.
    await expect(pdf).toHaveText("pdf");
    await expect(rowItem(page, "pdf")).toContainText(
      "Read and convert PDF files"
    );
    await expect(pdf).toHaveAccessibleDescription(/^Skill · Enabled\./u);
    expect(await names(rowItem(page, "pdf").getByRole("img"))).toEqual([
      "Claude Code",
      "Codex",
      "Gemini CLI",
    ]);

    const draft = row(page, "draft");
    await expect(draft).toHaveAccessibleDescription(
      "This machine · Enabled. Turn a design doc into a task list"
    );
    expect(await names(rowItem(page, "draft").getByRole("img"))).toEqual([
      "Codex",
      "Gemini CLI",
    ]);

    // A skill whose banner warns: an alert triangle after its name carries the banner's title,
    // and the row's description says it.
    const gone = row(page, "gone");
    const goneAlert = alertTriangles(rowItem(page, "gone"));
    await expect(goneAlert).toBeVisible();
    await expect(goneAlert).toHaveAttribute(
      "aria-label",
      "No longer in zeta/tools"
    );
    await expect(goneAlert).toHaveAttribute("title", "No longer in zeta/tools");
    await expect(gone).toHaveAccessibleDescription(
      "Skill · Enabled. No longer in zeta/tools. Lint SQL migrations before they run"
    );
    await expect(row(page, "review")).toHaveAccessibleDescription(
      /^Edited · Enabled\./u
    );
    // A pencil marks the edited skills, one of a source as much as a skill of this machine, and no other.
    await expect(
      rowItem(page, "review").getByTitle("Edited locally")
    ).toBeVisible();
    await expect(
      rowItem(page, "release-notes").getByTitle("Edited locally")
    ).toBeVisible();
    await expect(
      rowItem(page, "draft").getByTitle("Edited locally")
    ).toHaveCount(0);
    const releaseNotes = row(page, "release-notes");
    const releaseNotesItem = rowItem(page, "release-notes");
    await expect(alertTriangles(releaseNotesItem)).toHaveAttribute(
      "title",
      "Cursor isn't using the library skill"
    );
    await expect(
      releaseNotesItem.getByLabel("Cursor isn't using the library skill", {
        exact: true,
      })
    ).toBeVisible();
    await expect(releaseNotesItem.getByRole("img")).toHaveCount(4);
    await expect(releaseNotes).toHaveAccessibleDescription(
      /^Edited · Enabled\. Cursor isn't using the library skill\./u
    );
    await expect(row(page, "commit-helper")).toHaveAccessibleDescription(
      /^Plugin skill · Enabled\./u
    );
    expect(await names(rowItem(page, "notes").getByRole("img"))).toEqual([
      "Cursor",
    ]);
  });

  test("an agent whose skills folder links to Universal's: the row shows it, and the Agents list with the agents that read Universal", async ({
    cli,
    page,
  }) => {
    await openSkills(cli, page, "/#/skills/pdf", {
      ...inventory,
      configurations: inventory.configurations.map((c) =>
        c.id === "claude-code" ? { ...c, placement: "universal" as const } : c
      ),
      library: inventory.library.map((e) => ({
        ...e,
        placements: e.placements.map((p) =>
          p.configuration === "claude-code"
            ? { ...p, kind: "universal" as const, mode: "universal" as const }
            : p
        ),
      })),
    });
    expect(await names(rowItem(page, "pdf").getByRole("img"))).toEqual([
      "Claude Code",
      "Codex",
      "Gemini CLI",
    ]);
    const agents = page.getByRole("region", { name: "Skill details" });
    await agents.getByRole("button", { name: /^Agents \d+ of \d+$/u }).click();
    await expect(
      agents.getByRole("switch", { exact: true, name: "Claude Code" })
    ).toHaveCount(0);
    await expect(
      agents.getByRole("switch", { exact: true, name: "Universal" })
    ).toBeChecked();
  });

  test("shows a monogram for an agent client with no bundled logo", async ({
    cli,
    page,
  }) => {
    cli.onServeStart({
      events: [
        {
          ...firstInventory(),
          configurations: [
            configuration("claude-code", { name: "Claude Code" }),
            configuration("zed", { name: "Zed" }),
          ],
          library: [
            {
              content_hash: "h",
              kind: "unmanaged",
              name: "scratch",
              placements: [
                {
                  configuration: "zed",
                  kind: "symlink",
                  mode: "symlink",
                  path: "/home/me/.zed/skills/scratch",
                },
              ],
            },
          ],
        },
      ],
    });
    cli.register(["skill", "show", "scratch"], { events: filesOf("scratch") });
    await page.goto("/#/skills");
    await expect(row(page, "scratch")).toBeVisible();
    const logos = rowItem(page, "scratch").getByRole("img");
    expect(await names(logos)).toEqual(["Zed"]);
    await expect(logos.first()).toHaveAttribute("src", /^data:image\/svg/u);
    // A logo names its client in the Tooltip, which opens at once.
    await logos.first().hover();
    await expect(page.getByRole("tooltip")).toHaveText("Zed", { timeout: 300 });
    expect(
      await names(page.getByRole("region", { name: "Agents" }).getByRole("img"))
    ).toEqual(["Zed"]);
  });
});

test("a row with more agents than it draws names each logo in a tooltip and lists the rest, a logo beside each name, on the count", async ({
  cli,
  page,
}) => {
  const ids = manyConfigurations.slice(0, 12).map((c) => c.id);
  await openSkills(cli, page, "/#/skills", manyAgentsInventory(ids));
  const item = rowItem(page, "pdf");
  const logos = item.getByRole("img");
  const drawn = await names(logos);
  await logos.first().hover();
  await expect(page.getByRole("tooltip")).toHaveText(drawn[0] ?? "");
  const count = item.getByText(/^\+\d+$/u);
  await count.hover();
  const listed = page.getByRole("list", { name: "Agents" });
  await expect(listed).toBeVisible();
  const rest = await listed.getByRole("listitem").allTextContents();
  await expect(count).toHaveText(`+${rest.length}`);
  expect(rest).not.toEqual(expect.arrayContaining([drawn[0]]));
});

test("a logo pointed at from below keeps its name in a tooltip after it rises off the pointer", async ({
  cli,
  page,
}) => {
  const ids = manyConfigurations.slice(0, 12).map((c) => c.id);
  await openSkills(cli, page, "/#/skills", manyAgentsInventory(ids));
  const logo = rowItem(page, "pdf").getByRole("img").first();
  const [name = ""] = await names(rowItem(page, "pdf").getByRole("img"));
  const rest = await logo.boundingBox();
  if (rest === null) {
    throw new Error("the logo is not drawn");
  }
  const x = rest.x + rest.width / 2;
  const y = rest.y + rest.height - 1;
  await page.mouse.move(x, y);
  await expect(page.getByRole("tooltip")).toHaveText(name);
  await expect
    .poll(async () => {
      const raised = await logo.boundingBox();
      return raised?.y;
    })
    .toBeLessThan(rest.y - 3);
  await page.mouse.move(x + 1, y);
  await expect(page.getByRole("tooltip")).toHaveText(name);
});

test.describe("filters", () => {
  test("a machine with no skills says so, not that none match", async ({
    cli,
    page,
  }) => {
    cli.onServeStart({ events: [{ ...inventory, library: [], skills: [] }] });
    await page.goto("/#/skills");
    await expect(
      list(page).getByText("No skills yet", { exact: true })
    ).toBeVisible();
  });

  test("the name filter matches a substring, whatever the case, and stays while another screen shows", async ({
    cli,
    page,
  }) => {
    await openSkills(cli, page);
    const search = page.getByRole("searchbox", {
      name: "Filter skills by name",
    });
    await search.fill("PDF");
    expect(await rowNames(list(page))).toEqual(["pdf-letters", "pdf"]);
    await page.getByRole("button", { name: "Filter" }).click();
    await filters(page)
      .getByRole("group", { name: "Show" })
      .getByRole("button", { name: "This machine 1" })
      .click();
    await page.keyboard.press("Escape");
    expect(await rowNames(list(page))).toEqual(["pdf-letters"]);

    await page.getByRole("link", { name: "Settings" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Settings" })
    ).toBeVisible();
    await page.getByRole("link", { name: "Skills" }).click();
    await expect(search).toHaveValue("PDF");
    expect(await rowNames(list(page))).toEqual(["pdf-letters"]);
    await page.getByRole("searchbox").fill("zzz");
    await expect(list(page).getByText("No skills match")).toBeVisible();
  });

  test("the skills the agents installed themselves list under Built in, last, and Show's Built in keeps only them", async ({
    cli,
    page,
  }) => {
    const visualize =
      "/home/me/.codex/plugins/cache/openai-bundled/visualize/1.0.0";
    const machine = {
      ...inventory,
      configurations: inventory.configurations.map((c) =>
        c.id === "codex"
          ? {
              ...c,
              plugin_dirs: [...c.plugin_dirs, visualize],
              skill_dirs: [...c.skill_dirs, "/home/me/.codex/skills/.system"],
            }
          : c
      ),
      plugins: [
        ...inventory.plugins,
        {
          built_in: true,
          logical_id: "plugin:visualize",
          marketplace: "openai-bundled",
          name: "visualize",
          occurrences: [
            {
              hooks: [],
              id: `occurrence:${visualize}`,
              path: visualize,
              version: "1.0.0",
            },
          ],
          physical_id: "plugin:visualize",
        },
      ],
      skills: [
        ...inventory.skills,
        builtIn(
          "skill-creator",
          "/home/me/.codex/skills/.system/skill-creator"
        ),
        builtIn("visualize", `${visualize}/skills/visualize`, "visualize"),
      ],
    } satisfies InlineEvent;
    await openSkills(cli, page, "/#/skills", machine);
    await expect(page.getByLabel("11 skills")).toBeVisible();
    await page.getByRole("button", { name: "Collapse all" }).click();
    expect(await names(list(page).getByRole("region"))).toEqual([
      "This machine (3)",
      "acme/skills (2)",
      "zeta/tools (1)",
      "Plugins (1)",
      "Unmanaged (2)",
      "Built in (2)",
    ]);

    cli.register(
      ["skill", "show", "skill-creator", "--configuration", "codex"],
      {
        events: filesOf("skill-creator"),
      }
    );
    await page.getByRole("button", { name: "Filter" }).click();
    await filters(page)
      .getByRole("group", { name: "Show" })
      .getByRole("button", { name: "Built in 2" })
      .click();
    expect(await names(list(page).getByRole("region"))).toEqual([
      "Built in (2)",
    ]);
    expect(await rowNames(group(page, "Built in (2)"))).toEqual([
      "skill-creator",
      "visualize",
    ]);
  });

  test("SHOW keeps any of the groups and the skills with an update, and All skills or Reset filters clears it", async ({
    cli,
    page,
  }) => {
    // Tall enough to draw every row.
    await page.setViewportSize({ height: 900, width: 1280 });
    await openSkills(cli, page);
    await page.getByRole("button", { name: "Filter" }).click();
    const show = filters(page).getByRole("group", { name: "Show" });
    await expect(show).toMatchAriaSnapshot(`
      - group "Show":
        - button "All skills 9" [pressed]
        - button "This machine 3"
        - button "Plugins 1"
        - button "Unmanaged 2"
        - button "Built in 0"
        - button "Updates 1"
    `);
    const own = show.getByRole("button", { name: "This machine 3" });
    await own.click();
    expect(await rowNames(list(page))).toEqual([
      "draft",
      "pdf-letters",
      "release-notes",
    ]);
    await show.getByRole("button", { name: "Plugins 1" }).click();
    expect(await names(list(page).getByRole("region"))).toEqual([
      "This machine (3)",
      "Plugins (1)",
      "acme-tools (1)",
    ]);
    await own.click();
    expect(await names(list(page).getByRole("region"))).toEqual([
      "Plugins (1)",
      "acme-tools (1)",
    ]);
    const all = show.getByRole("button", { name: "All skills 9" });
    await all.click();
    await expect(all).toHaveAttribute("aria-pressed", "true");
    expect(await rowNames(list(page))).toHaveLength(9);
    await show.getByRole("button", { name: "Unmanaged 2" }).click();
    await show.getByRole("button", { name: "Updates 1" }).click();
    expect(await rowNames(list(page))).toEqual(["review", "notes", "scratch"]);
    await expect(
      page.getByRole("button", { name: "Filter 1 applied" })
    ).toBeVisible();

    await filters(page).getByRole("button", { name: "Reset filters" }).click();
    await expect(page.getByLabel("9 skills")).toBeVisible();
    expect(await rowNames(list(page))).toHaveLength(9);
    await page.keyboard.press("Escape");
    await expect(filters(page)).toBeHidden();
  });

  test("Agents keeps the skills any chosen agent client sees, echoed in a chip", async ({
    cli,
    page,
  }) => {
    // Tall enough to draw every row.
    await page.setViewportSize({ height: 900, width: 1280 });
    await openSkills(cli, page);
    await expandPlugins(page);
    await page.getByRole("button", { name: "Filter" }).click();
    const agents = filters(page).getByRole("group", { name: "Agents" });
    await expect(agents).toMatchAriaSnapshot(`
      - group "Agents":
        - checkbox "Universal Codex, Gemini CLI"
        - checkbox "Claude Code"
        - checkbox "Cursor"
    `);
    await agents.getByRole("checkbox", { name: "Cursor" }).check();
    expect(await rowNames(list(page))).toEqual([
      "release-notes",
      "review",
      "notes",
    ]);
    const chip = page
      .getByRole("button", { name: "Clear agents" })
      .locator("..");
    await expect(chip).toContainText("Cursor");
    expect(await names(chip.getByRole("img"))).toEqual(["Cursor"]);

    await agents.getByRole("checkbox", { name: "Claude Code" }).check();
    await expect(
      page.getByRole("group", { name: "2 selected" })
    ).toBeAttached();
    expect(await rowNames(list(page))).toEqual([
      "pdf-letters",
      "release-notes",
      "pdf",
      "review",
      "gone",
      "commit-helper",
      "notes",
    ]);

    await agents.getByRole("checkbox", { name: /^Universal/u }).check();
    expect(await rowNames(list(page))).toHaveLength(9);

    // Several agents: a tag for each, shown on hover or focus; a tag takes its agent off.
    await page.keyboard.press("Escape");
    const tags = page.getByRole("group", { name: "3 selected" });
    await expect(tags).toMatchAriaSnapshot(`
      - group "3 selected":
        - button "Remove Universal"
        - button "Remove Cursor"
        - button "Remove Claude Code"
    `);
    const cursor = tags.getByRole("button", { name: "Remove Cursor" });
    await cursor.focus();
    await expect(tags).toHaveCSS("opacity", "1");
    await cursor.click();
    const left = page.getByRole("group", { name: "2 selected" });
    await left.getByRole("button", { name: "Remove Claude Code" }).focus();
    await left.getByRole("button", { name: "Remove Claude Code" }).click();
    await expect(left).toHaveCount(0);

    // One agent left: the chip names it, with a cross that clears it.
    await expect(chip).toContainText("Universal");
    await page.getByRole("button", { name: "Clear agents" }).click();
    await expect(chip).toHaveCount(0);
    await expect(
      page.getByRole("button", { exact: true, name: "Filter" })
    ).toBeVisible();
  });

  test("Agents on a machine with many agents: a short list, the rest on request, inside the window", async ({
    cli,
    page,
  }) => {
    await page.setViewportSize({ height: 640, width: 1280 });
    await openSkills(cli, page, "/#/skills", {
      ...inventory,
      configurations: manyConfigurations,
    });
    await page.getByRole("button", { name: "Filter" }).click();
    const agents = filters(page).getByRole("group", { name: "Agents" });
    // Universal, then the rest by name.
    await expect(agents).toMatchAriaSnapshot(`
      - group "Agents":
        - checkbox /^Universal Cline, Codex/
        - checkbox "AdaL"
        - checkbox "Augment"
        - checkbox "Claude Code"
        - checkbox "CodeBuddy"
        - checkbox "Command Code"
        - button "Show 20 more"
    `);
    // Universal draws a few logos and a count, which opens the list of every client it stands for.
    await agents.getByText("+2", { exact: true }).hover();
    await expect(page.getByRole("list", { name: "Agents" })).toBeVisible();
    await page.mouse.move(0, 0);

    await agents.getByRole("button", { name: "Show 20 more" }).click();
    await expect(agents.getByRole("checkbox")).toHaveCount(26);
    // The popover scrolls inside the window: its last agent and Reset filters can be reached.
    await agents.getByRole("checkbox", { name: "Zencoder" }).check();
    const reset = filters(page).getByRole("button", { name: "Reset filters" });
    await reset.scrollIntoViewIfNeeded();
    await expect(reset).toBeInViewport({ ratio: 1 });
    await expect(filters(page)).toBeInViewport({ ratio: 1 });

    // A checked agent stays in view when the rest is hidden, in its place by name.
    await agents.getByRole("button", { name: "Show fewer" }).click();
    await expect(agents.getByRole("checkbox")).toHaveCount(7);
    await expect(
      agents.getByRole("checkbox", { name: "Zencoder" })
    ).toBeChecked();
    await page.keyboard.press("Escape");
    // Gone once it has faded out, so its Reset filters is no Filter button.
    await expect(filters(page)).toBeHidden();
    await page.getByRole("button", { name: "Filter" }).click();
    expect(await names(agents.getByRole("checkbox").last())).toEqual([
      "Zencoder",
    ]);
  });

  test("the sort toggle flips between A-Z and Z-A, by name alone", async ({
    cli,
    page,
  }) => {
    // Out of Universal, draft is placed nowhere: disabled.
    await openSkills(cli, page, "/#/skills", {
      ...inventory,
      library: inventory.library.map((e) => ({
        ...e,
        placements: e.placements.filter(
          (p) => p.mode !== "universal" && p.configuration !== "universal"
        ),
      })),
    });
    const personal = group(page, "This machine (3)");
    // A-Z at first: by name alone, whatever the state.
    const toggle = page.getByRole("button", { name: /^(?:A-Z|Z-A)$/u });
    await expect(toggle).toHaveAccessibleName("A-Z");
    await expect(toggle).toHaveAccessibleDescription("Sort: A to Z");
    expect(await rowNames(personal)).toEqual([
      "draft",
      "pdf-letters",
      "release-notes",
    ]);
    // Z-A.
    await toggle.click();
    await expect(toggle).toHaveAccessibleName("Z-A");
    await expect(toggle).toHaveAccessibleDescription("Sort: Z to A");
    expect(await rowNames(personal)).toEqual([
      "release-notes",
      "pdf-letters",
      "draft",
    ]);
    // The groups keep their order.
    await expect(list(page).getByRole("region").first()).toHaveAccessibleName(
      "This machine (3)"
    );
    // A-Z again.
    await toggle.click();
    await expect(toggle).toHaveAccessibleName("A-Z");
    expect(await rowNames(personal)).toEqual([
      "draft",
      "pdf-letters",
      "release-notes",
    ]);
  });
});

test.describe("keyboard", () => {
  test("j, k and the arrows move the selection in group order", async ({
    cli,
    page,
  }) => {
    await openSkills(cli, page);
    await expect(row(page, "draft")).toHaveAttribute("aria-current", "true");
    await page.keyboard.press("j");
    await expect(row(page, "pdf-letters")).toHaveAttribute(
      "aria-current",
      "true"
    );
    await expect(page).toHaveURL(/#\/skills\/pdf-letters$/u);
    await page.keyboard.press("j");
    await expect(row(page, "release-notes")).toHaveAttribute(
      "aria-current",
      "true"
    );
    await page.keyboard.press("ArrowDown");
    // From the last of This machine into the first source.
    await expect(row(page, "pdf")).toHaveAttribute("aria-current", "true");
    await expect(pane(page, "pdf")).toBeVisible();
    await page.keyboard.press("k");
    await expect(row(page, "release-notes")).toHaveAttribute(
      "aria-current",
      "true"
    );
    await page.keyboard.press("ArrowUp");
    await expect(row(page, "pdf-letters")).toHaveAttribute(
      "aria-current",
      "true"
    );
    // Typing in the search field is not moving the selection.
    await page.getByRole("searchbox").pressSequentially("kj");
    await expect(list(page).getByText("No skills match")).toBeVisible();
    await expect(pane(page, "pdf-letters")).toBeVisible();
  });
});

test.describe("the detail pane", () => {
  test("a skill of a source: its details, with the fork pill opening the fork", async ({
    cli,
    page,
  }) => {
    await openSkills(cli, page, "/#/skills/pdf");
    const article = pane(page, "pdf");
    await expect(article).toMatchAriaSnapshot(`
      - article "pdf":
        - heading "pdf" [level=1]
        - link "acme/skills"
        - button "Forked as pdf-letters"
        - paragraph: Read and convert PDF files
        - region "Agents":
          - heading "Agents 3 of 4" [level=2]
          - img "Codex"
          - img "Gemini CLI"
          - img "Claude Code"
        - region "Files":
          - heading "Files" [level=2]
        - region "Details":
          - heading "Details" [level=2]
          - term: Source
          - definition:
            - link "https://github.com/acme/skills/pdf"
          - term: Last updated
          - definition: /Oct 2(, 2026)?/
          - term:
            - text: Version
            - button "About Version"
          - definition: h-pdf
          - term: State
          - definition: current
        - region "History":
          - heading "History" [level=2]
          - list "History":
            - listitem: /Updated\\s+Oct 2(, 2026)?\\s+· h-pdf/
            - listitem: /Added\\s+Sep 14(, 2026)?\\s+· h-pdf-f/
    `);
    // Version explains itself on hover.
    await article.getByRole("button", { name: "About Version" }).hover();
    await expect(page.getByRole("tooltip")).toHaveText(
      "The id of the version installed from the source. The same version has the same id on every machine."
    );
    // The origin opens its source's page, as Source in Details does.
    await article
      .getByRole("link", { exact: true, name: "acme/skills" })
      .click();
    expect(cli.openedUrls).toEqual(["https://github.com/acme/skills"]);
    // The fork pill opens the fork.
    await article
      .getByRole("button", { name: "Forked as pdf-letters" })
      .click();
    await expect(pane(page, "pdf-letters")).toBeVisible();
    await expect(page).toHaveURL(/#\/skills\/pdf-letters$/u);
    await expect(list(page).locator("[aria-current=true]")).toHaveCount(1);
  });

  test("a skill of this machine: its history, with Show all opening the sheet", async ({
    cli,
    page,
  }) => {
    await openSkills(cli, page, "/#/skills/pdf-letters");
    const article = pane(page, "pdf-letters");
    await expect(article.getByRole("list", { name: "History" })).toBeVisible();
    expect(later(cli)).toEqual([["skill", "show", "pdf-letters", "--json"]]);
    await expect(article).toMatchAriaSnapshot(`
      - article "pdf-letters":
        - heading "pdf-letters" [level=1]
        - link "from acme/skills"
        - paragraph: Read PDFs and write letters from them
        - region "Agents":
          - heading "Agents 3 of 4" [level=2]
          - img "Codex"
          - img "Gemini CLI"
          - img "Claude Code"
        - region "Files":
          - heading "Files" [level=2]
        - region "Details":
          - heading "Details" [level=2]
          - term: Forked from
          - definition:
            - link "https://github.com/acme/skills/pdf"
          - term:
            - text: Folder
            - button "About Folder"
          - definition:
            - link "/home/me/Code/skills/pdf-letters"
        - region "History":
          - heading "History" [level=2]
          - list "History":
            - listitem: /Tighten the examples\\s+Oct 2(, 2026)?\\s+· 1 file/
            - listitem: /pdf-letters:\\sedit SKILL\\.md and add examples\\.md \\(studio-mac\\)\\s+Oct 2(, 2026)?\\s+· this (machine|Mac) · 2 files/
            - listitem: /pdf-letters:\\sedit SKILL\\.md\\s+Oct 1(, 2026)?\\s+· 7c41e09b · 1 file/
            - listitem:
              - button "Show all 4"
    `);

    // A URL opens in the browser, the skill's files show in the file manager.
    const details = article.getByRole("region", { name: "Details" });
    const forkedFrom = details.getByRole("link", {
      name: "https://github.com/acme/skills/pdf",
    });
    // A value is selectable: a drag across a link selects its text and opens nothing. The link
    // may wrap, so the drag runs from its first line's start to its last line's end.
    await forkedFrom.scrollIntoViewIfNeeded();
    const linkBox = await forkedFrom.boundingBox();
    if (linkBox === null) {
      throw new Error("the link has no box");
    }
    await page.mouse.move(linkBox.x + 1, linkBox.y + 4);
    await page.mouse.down();
    await page.mouse.move(
      linkBox.x + linkBox.width - 1,
      linkBox.y + linkBox.height - 4,
      { steps: 5 }
    );
    await page.mouse.up();
    expect(
      await page.evaluate(() => window.getSelection()?.toString() ?? "")
    ).toContain("acme/skills/pdf");
    expect(cli.openedUrls).toEqual([]);
    // It opens the skill's folder in the repository it was forked from.
    await forkedFrom.click();
    expect(cli.openedUrls).toEqual([
      "https://github.com/acme/skills/tree/HEAD/pdf",
    ]);
    await details
      .getByRole("link", {
        name: "/home/me/Code/skills/pdf-letters",
      })
      .click();
    const folder = {
      editor: { kind: "system" },
      path: "/home/me/Code/skills/pdf-letters",
    };
    await expect.poll(() => cli.editorOpens).toEqual([folder]);
    // A folder that is gone says so.
    cli.failEditorOpens();
    await details
      .getByRole("link", {
        name: "/home/me/Code/skills/pdf-letters",
      })
      .click();
    await expect(
      toasts(page).getByText("Couldn't open pdf-letters in the default app")
    ).toBeVisible();

    await article.getByRole("button", { name: "Show all 4" }).click();
    const sheet = page.getByRole("dialog", { name: "History" });
    await expect(sheet).toContainText("pdf-letters");
    const entries = sheet
      .getByRole("list", { name: "All history" })
      .getByRole("listitem");
    // The upstream version agentx stored is left out: the fork's creation comes last.
    await expect(entries).toHaveCount(4);
    await expect(entries.last()).toContainText("Fork pdf-letters from");
    await settled(sheet);
    // Dragged to its narrowest, a long subject wraps inside the sheet; the sheet never scrolls
    // sideways.
    const handle = sheet.getByRole("separator", { name: "Resize" });
    const grip = await handle.boundingBox();
    const y = (grip?.y ?? 0) + (grip?.height ?? 0) / 2;
    await page.mouse.move(grip?.x ?? 0, y);
    await page.mouse.down();
    await page.mouse.move(page.viewportSize()?.width ?? 0, y, { steps: 5 });
    await page.mouse.up();
    const narrowest = await sheet.boundingBox();
    expect(Math.round(narrowest?.width ?? 0)).toBe(420);
    const long = sheet.getByRole("button", {
      name: "pdf-letters: edit SKILL.md and add examples.md (studio-mac)",
    });
    const line = await long.evaluate((el) => el.getBoundingClientRect().height);
    expect(line).toBeGreaterThan(20);
    const sideways = async () =>
      await sheet.getByRole("list", { name: "All history" }).evaluate((el) => {
        const box = el.parentElement;
        return box === null ? -1 : box.scrollWidth - box.clientWidth;
      });
    expect(await sideways()).toBe(0);
    // An entry expands to the files its commit changed, and collapses again.
    const files = sheet.getByRole("list", {
      name: "Files of pdf-letters: edit SKILL.md and add examples.md (studio-mac)",
    });
    await expect(long).toHaveAttribute("aria-expanded", "false");
    await long.click();
    await expect(long).toHaveAttribute("aria-expanded", "true");
    await expect(files.getByRole("listitem")).toHaveText([
      "modifiedSKILL.md",
      "addedexamples.md",
    ]);
    expect(await sideways()).toBe(0);
    await long.click();
    await expect(long).toHaveAttribute("aria-expanded", "false");
    await expect(files).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    // The skill was read once: selecting it again does not read it again.
    await row(page, "pdf").click();
    const reads = [
      ["skill", "show", "pdf-letters", "--json"],
      ["skill", "show", "pdf", "--json"],
    ];
    await expect.poll(() => later(cli)).toEqual(reads);
    await row(page, "pdf-letters").click();
    await expect(article.getByRole("list", { name: "History" })).toBeVisible();
    expect(later(cli)).toEqual(reads);

    // The skill changes and it cannot be read: the pane says so.
    cli.register(["skill", "show", "pdf-letters"], { exitCode: 1 });
    await cli.serveEmit([
      {
        ...inventory,
        library: inventory.library.map((e) =>
          e.name === "pdf-letters" ? { ...e, state: "modified" } : e
        ),
        scan_counter: 2,
      },
    ]);
    await expect(
      article.getByText("The history could not be read")
    ).toBeVisible();
    expect(later(cli)).toEqual([
      ["skill", "show", "pdf-letters", "--json"],
      ["skill", "show", "pdf", "--json"],
      ["skill", "show", "pdf-letters", "--json"],
    ]);
  });

  test("a plugin's skill and an unmanaged one", async ({ cli, page }) => {
    await openSkills(cli, page, "/#/skills/skill%3Ah-commit");
    await expect(pane(page, "commit-helper")).toMatchAriaSnapshot(`
      - article "commit-helper":
        - heading "commit-helper" [level=1]
        - text: acme-tools plugin
        - paragraph: Write commit messages the way the team does
        - region "Agents":
          - heading "Agents 1 of 4" [level=2]
          - img "Claude Code"
        - region "Files":
          - heading "Files" [level=2]
        - region "Details":
          - heading "Details" [level=2]
          - term: Plugin
          - definition: acme-tools 1.4.0
          - term: Marketplace
          - definition: acme-marketplace
          - term: Agent
          - definition: Claude Code
    `);

    await row(page, "scratch").click();
    await expect(pane(page, "scratch")).toMatchAriaSnapshot(`
      - article "scratch":
        - heading "scratch" [level=1]
        - note "Added by Skills CLI"
        - paragraph: Summarise a long thread into notes
        - region "Agents":
          - heading "Agents 2 of 4" [level=2]
          - img "Codex"
          - img "Gemini CLI"
        - region "Files":
          - heading "Files" [level=2]
        - region "Details":
          - heading "Details" [level=2]
          - term: Found at
          - definition:
            - link "/home/me/.agents/skills/scratch"
          - term: Installed by
          - definition: Skills CLI · https://github.com/vercel/skills
    `);
  });

  test("a skill in more than one place: Found at counts the places, lists their paths on hover, and each path opens in the editor", async ({
    cli,
    page,
  }) => {
    const library = "/home/me/.agents/skills/notes";
    await openSkills(cli, page, "/#/skills", {
      ...inventory,
      skills: inventory.skills.map((node) =>
        node.name === "notes"
          ? {
              ...node,
              occurrences: [
                ...node.occurrences,
                occurrenceAt("/home/me/.claude-code/skills/notes", "h-notes"),
                occurrenceAt(library, "h-notes"),
              ],
            }
          : node
      ),
    });
    cli.register(["skill", "show", "notes", "--configuration", "claude-code"], {
      events: filesOf("notes"),
    });
    await row(page, "notes").click();
    const details = pane(page, "notes").getByRole("region", {
      name: "Details",
    });
    await expect(details.getByRole("term")).toHaveText(["Found at"]);
    await details.getByText("3 locations").hover();
    const paths = page
      .getByRole("list", { name: "Locations" })
      .getByRole("button");
    await expect(paths).toHaveText([
      library,
      "/home/me/.claude-code/skills/notes",
      "/home/me/.cursor/skills/notes",
    ]);
    await paths.filter({ hasText: library }).click();
    await expect
      .poll(() => cli.editorOpens)
      .toEqual([{ editor: { kind: "system" }, path: library }]);
  });

  test("an upstream-removed skill shows the banner, and a displaced placement its row", async ({
    cli,
    page,
  }) => {
    await openSkills(cli, page, "/#/skills/gone");
    const article = pane(page, "gone");
    const banner = article.getByRole("note", {
      name: "No longer in zeta/tools",
    });
    await expect(banner).toContainText(
      "The source no longer has this skill. It may have a new name or source."
    );

    await row(page, "release-notes").click();
    await pane(page, "release-notes")
      .getByRole("button", { name: /^Agents \d+ of \d+$/u })
      .click();
    const cursor = pane(page, "release-notes").getByRole("switch", {
      exact: true,
      name: "Cursor, not using the library skill",
    });
    await expect(cursor).toBeChecked();
    await expect(cursor.locator("svg")).toBeVisible();
    await expect(
      pane(page, "release-notes").getByRole("note", {
        name: "Cursor isn't using the library skill",
      })
    ).toContainText("To manage it, replace it with the library version.");
  });

  test("the header holds the name, the origin, the action row, the banner and the description; the banner is the status", async ({
    cli,
    page,
  }) => {
    cli.onServeStart({ events: [inventory] });
    for (const name of ["gone", "draft", "scratch"]) {
      cli.register(["skill", "show", name], { events: filesOf(name) });
    }
    await page.goto("/#/skills/gone");
    const titleRow = pane(page, "gone").locator("header");
    await expect(
      pane(page, "gone").getByRole("note", { name: "No longer in zeta/tools" })
    ).toBeVisible();
    await expect(alertTriangles(rowItem(page, "gone"))).toHaveAttribute(
      "title",
      "No longer in zeta/tools"
    );
    // The header: name, origin, the action row (Fork, Remove), its sets, the banner, then the description.
    await expect(titleRow).toHaveText(
      /^gonezeta\/toolsForkRemoveAdd to setNo longer in zeta\/tools.*Lint SQL migrations before they run$/u
    );

    // The adoption banner says where the skill came from.
    await row(page, "scratch").click();
    await expect(
      pane(page, "scratch").getByRole("note", { name: "Added by Skills CLI" })
    ).toBeVisible();

    // A skill of this machine says so in the pane alone.
    await row(page, "draft").click();
    await expect(
      pane(page, "draft").getByRole("note", { name: "Only on this machine" })
    ).toBeVisible();
    await expect(rowItem(page, "draft")).not.toContainText(
      "Only on this machine"
    );
  });

  test("control characters in a name and a description show as escapes, the details heading keeping the name as its accessible name", async ({
    cli,
    page,
  }) => {
    const name = "ring\u0007bell";
    await openSkills(cli, page, "/#/skills", {
      ...inventory,
      skills: inventory.skills.map((node) =>
        node.name === "notes"
          ? {
              ...node,
              name,
              occurrences: node.occurrences.map((p) => ({
                ...p,
                path: `/home/me/.cursor/skills/${name}`,
                resolved_path: `/home/me/.cursor/skills/${name}`,
              })),
              versions: node.versions.map((v) => ({
                ...v,
                description:
                  "Text with \u001B[31mred\u001B[0m, a tab\there and a bell\u0007.",
              })),
            }
          : node
      ),
    });
    cli.register(["skill", "show", name, "--configuration", "cursor"], {
      events: filesOf(name),
    });
    await expect(rowItem(page, "ring\\u0007bell")).toContainText(
      "ring\\u0007bellText with \\u001B[31mred\\u001B[0m, a tab here and a bell\\u0007."
    );
    await row(page, "ring\\u0007bell").click();
    const header = pane(page, name).locator("header");
    await expect(
      header.getByRole("heading", { exact: true, level: 1, name })
    ).toHaveText("ring\\u0007bell");
    await expect(header.getByRole("paragraph")).toHaveText(
      "Text with \\u001B[31mred\\u001B[0m, a tab here and a bell\\u0007."
    );
  });

  test("a description longer than three lines ends its third line with See more, which shows it whole", async ({
    cli,
    page,
  }) => {
    const long = Array.from(
      { length: 12 },
      (_, i) => `Sentence ${i + 1} of a long \`description\`.`
    ).join(" ");
    await openSkills(cli, page, "/#/skills", {
      ...inventory,
      skills: inventory.skills.map((node) =>
        node.name === "notes"
          ? {
              ...node,
              versions: node.versions.map((v) => ({ ...v, description: long })),
            }
          : node
      ),
    });
    cli.register(["skill", "show", "notes", "--configuration", "cursor"], {
      events: filesOf("notes"),
    });
    cli.register(["skill", "show", "gone"], { events: filesOf("gone") });
    await row(page, "notes").click();
    const description = pane(page, "notes")
      .locator("header")
      .getByRole("paragraph");
    const more = description.getByRole("button", { name: "See more" });
    await expect(more).toBeVisible();
    const box = await description.boundingBox();
    const button = await more.boundingBox();
    const lineHeight = await description.evaluate((el) =>
      Number(getComputedStyle(el).lineHeight.replace("px", ""))
    );
    expect(box?.height).toBeCloseTo(lineHeight * 3, 0);
    // See more ends the third line.
    expect(
      (box?.y ?? 0) +
        (box?.height ?? 0) -
        ((button?.y ?? 0) + (button?.height ?? 0))
    ).toBeLessThan(lineHeight / 2);
    // The text is cut to the character, so no gap is left before the ellipsis.
    expect(
      (box?.x ?? 0) +
        (box?.width ?? 0) -
        ((button?.x ?? 0) + (button?.width ?? 0))
    ).toBeLessThan(lineHeight);
    await expect(description).toContainText(/\S…\sSee more$/u);

    await more.click();
    await expect(more).toBeHidden();
    await expect(description).toHaveText(long.replaceAll("`", ""));
    const whole = await description.boundingBox();
    expect(whole?.height).toBeGreaterThan(lineHeight * 3);

    // A description that fits has no See more.
    await row(page, "gone").click();
    await expect(
      pane(page, "gone").locator("header").getByRole("paragraph")
    ).toHaveText("Lint SQL migrations before they run");
    await expect(
      pane(page, "gone").getByRole("button", { name: "See more" })
    ).toHaveCount(0);
  });

  test("a pending merge comes first: its banner in place of any other", async ({
    cli,
    page,
  }) => {
    cli.onServeStart({
      events: [
        {
          ...inventory,
          library: inventory.library.map((entry) =>
            entry.name === "gone" ? { ...entry, pending_merge: true } : entry
          ),
        },
      ],
    });
    cli.register(["skill", "show", "gone"], { events: filesOf("gone") });
    await page.goto("/#/skills/gone");
    await expect(pane(page, "gone").getByRole("note")).toHaveCount(1);
    await expect(
      pane(page, "gone").getByRole("note", { name: "Update has conflicts" })
    ).toBeVisible();
    await expect(alertTriangles(rowItem(page, "gone"))).toHaveAttribute(
      "title",
      "Update has conflicts"
    );
  });
});

/** The command lines the controls ran: everything but the launch and the pane's reads. */
const ran = (cli: MockCli) =>
  later(cli).filter((l) => l.slice(0, 2).join(" ") !== "skill show");

/** Opens the Skills screen with `key` selected, on the machine with a skill to adopt, one whose source was removed and one the CLI refuses to adopt. */
const openStates = async (cli: MockCli, page: Page, key: string) => {
  cli.onServeStart({ events: [statesInventory] });
  for (const name of ["scratch", "lint", "gone"]) {
    cli.register(["skill", "show", name], { events: filesOf(name) });
  }
  cli.register(["skill", "show", "notes", "--configuration", "cursor"], {
    events: filesOf("notes"),
  });
  await page.goto(`/#/skills/${key}`);
  await expect(page.getByRole("heading", { name: "Skills" })).toBeVisible();
  await expect(pane(page, key)).toBeVisible();
};

test.describe("settling a skill", () => {
  test("the three banners after the displaced one each run their command", async ({
    cli,
    page,
  }) => {
    // Each title the pane's banner shows, as the page draws them from the launch on.
    await page.addInitScript(() => {
      const seen: string[] = [];
      window.bannerTitles = seen;
      new MutationObserver(() => {
        const title = document
          .querySelector('article [role="note"]')
          ?.getAttribute("aria-label");
        if (title !== null && title !== undefined && seen.at(-1) !== title) {
          seen.push(title);
        }
      }).observe(document, {
        attributes: true,
        childList: true,
        subtree: true,
      });
    });
    await openStates(cli, page, "scratch");
    // A banner that warns puts a triangle on its row.
    await expect(alertTriangles(rowItem(page, "lint"))).toHaveAttribute(
      "title",
      "old/skills was removed"
    );
    cli.register(["skill", "import", "scratch"]);
    const adoptBanner = pane(page, "scratch").getByRole("note", {
      name: "Added by Skills CLI",
    });
    await expect(adoptBanner).toContainText("Import to manage it from agentx");
    // The first title names the tool, which comes with the inventory.
    expect(await page.evaluate(() => window.bannerTitles)).toEqual([
      "Added by Skills CLI",
    ]);
    await adoptBanner.getByRole("button", { name: "Import" }).click();
    await expect(
      toasts(page).getByText("Imported scratch skill")
    ).toBeVisible();

    // A skill no tool recorded, here one Cursor holds in its own folder.
    await row(page, "notes").click();
    cli.register(["skill", "import", "notes"]);
    const unmanagedBanner = pane(page, "notes").getByRole("note", {
      name: "Not managed by agentx",
    });
    await expect(unmanagedBanner).toContainText(
      "Import to manage it from agentx"
    );
    await unmanagedBanner.getByRole("button", { name: "Import" }).click();
    await expect(toasts(page).getByText("Imported notes skill")).toBeVisible();

    await row(page, "lint").click();
    cli.register(["source", "add", OLD]);
    const sourceBanner = pane(page, "lint").getByRole("note", {
      name: "old/skills was removed",
    });
    await expect(sourceBanner).toContainText(
      "Add old/skills source to check for updates."
    );
    await sourceBanner.getByRole("button", { name: "Add source" }).click();
    await expect(
      toasts(page).getByText("Added old/skills source")
    ).toBeVisible();

    expect(ran(cli)).toEqual([
      ["skill", "import", "scratch", "--json"],
      ["skill", "import", "notes", "--json"],
      ["source", "add", OLD, "--json"],
    ]);
  });
});

test.describe("a skill of this machine whose folder is missing", () => {
  const WAS = "/home/me/Code/skills/letters";
  const MOVED_TO = "/home/me/Documents/letters";
  const missing = {
    content_hash: "",
    folder_missing: true,
    kind: "managed" as const,
    name: "letters",
    placements: [],
    skill_folder: WAS,
    universal: [],
  };
  const relinked = {
    ...missing,
    content_hash: "h-letters-2",
    folder_missing: undefined,
    skill_folder: MOVED_TO,
    state: "current" as const,
  };
  const machine = {
    ...inventory,
    library: [...inventory.library, missing],
  } satisfies InlineEvent;

  test("shows Folder missing on its row and pane, and Relink… points it at the folder picked", async ({
    cli,
    page,
  }) => {
    await openSkills(cli, page, "/#/skills/letters", machine);
    await expect(alertTriangles(rowItem(page, "letters"))).toHaveAccessibleName(
      "Folder missing"
    );
    const article = pane(page, "letters");
    const banner = article.getByRole("note", { name: "Folder missing" });
    await expect(banner).toContainText(
      "Relink it, or pick an empty folder to restore its files."
    );
    // Where the folder was, as text: there is nothing to show in the file manager.
    const details = article.getByRole("region", { name: "Details" });
    await expect(details.getByRole("definition").first()).toHaveText(WAS);
    await expect(details.getByRole("link", { name: WAS })).toHaveCount(0);

    cli.answerOpenDialog(MOVED_TO);
    cli.register(["skill", "relink", "letters", MOVED_TO], {
      events: [
        { ...relinked, type: "library_skill" },
        {
          ok: true,
          summary: `linked letters to ${MOVED_TO}`,
          type: "result",
        },
      ],
    });
    await banner.getByRole("button", { name: "Relink…" }).click();
    await expect(
      toasts(page).getByText(`Relinked letters skill to ${MOVED_TO}`)
    ).toBeVisible();
    expect(cli.openDialogs).toEqual([
      {
        defaultPath: "/home/me/Code/skills",
        directory: true,
        multiple: false,
        title: "Relink letters",
      },
    ]);
    expect(later(cli)).toContainEqual([
      "skill",
      "relink",
      "letters",
      MOVED_TO,
      "--json",
    ]);
    cli.register(["skill", "show", "letters"], { events: filesOf("letters") });
    await cli.serveEmit([
      {
        ...inventory,
        library: [...inventory.library, relinked],
        scan_counter: 2,
      },
    ]);
    await expect(rowItem(page, "letters")).not.toContainText("Folder missing");
    await expect(details.getByRole("link", { name: MOVED_TO })).toBeVisible();
  });

  test("a folder the CLI refuses: an error toast says why, and the skill stays as it was", async ({
    cli,
    page,
  }) => {
    await openSkills(cli, page, "/#/skills/letters", machine);
    const other = "/home/me/Code/skills/pdf";
    cli.answerOpenDialog(other);
    cli.register(["skill", "relink", "letters", other], {
      events: [
        {
          code: "refused",
          message: `SKILL.md in ${other} is named pdf, not letters`,
          type: "error",
        },
      ],
      exitCode: 6,
    });
    const banner = pane(page, "letters").getByRole("note", {
      name: "Folder missing",
    });
    await banner.getByRole("button", { name: "Relink…" }).click();
    await expect(
      toasts(page).getByText(`SKILL.md in ${other} is named pdf, not letters.`)
    ).toBeVisible();
    await expect(banner).toBeVisible();
  });
});
