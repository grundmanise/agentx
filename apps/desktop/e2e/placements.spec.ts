// The controls of the Skills detail pane that change where a skill is: the Agents rows, the
// banners' buttons and Remove. Each runs exactly one command line, which the mocked CLI records,
// and shows pending until the command ends and serve answers the refresh that follows.
import type { Locator, Page } from "@playwright/test";

import {
  inventory,
  manyAgentsInventory,
  manyConfigurations,
} from "./fixtures/agents.ts";
import { ACME, filesOf, linked, registerShowReads } from "./fixtures/skills.ts";
import {
  configuration,
  expect,
  occurrenceAt,
  skillNode,
  test,
  universalPath,
} from "./harness/cli.ts";
import type { InlineEvent, MockCli } from "./harness/cli.ts";

const launchLines = [
  ["version", "--json"],
  ["doctor", "--json"],
];

/** Whether a command line is one the launch runs. */
const isLaunch = (line: string[]) =>
  launchLines.some((known) => known.join(" ") === line.join(" "));

/** The command lines the controls ran: everything but the launch and the pane's reads. */
const later = (cli: MockCli) =>
  cli.commands.filter(
    (l) => !(isLaunch(l) || l.slice(0, 2).join(" ") === "skill show")
  );

const toasts = (page: Page) => page.getByRole("region", { name: /^Messages/u });
/**
 * The toast on screen. A replaced toast stays in the region for its exit animation (Sonner marks
 * it not front, then removed), so this skips it.
 */
const liveToast = (page: Page) =>
  toasts(page).locator(
    '[data-sonner-toast][data-front="true"]:not([data-removed="true"])'
  );
const pane = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Skill details" })
    .getByRole("article", { name });
const chip = (article: Locator, name: string) =>
  article.getByRole("switch", { exact: true, name });
/** Opens the Agents list of the skill in `article`, which starts collapsed. */
const openAgents = async (article: Locator) => {
  await article.getByRole("button", { name: /^Agents \d+ of \d+$/u }).click();
};

/** The fixture machine with no skill another tool recorded. */
const unrecorded = { ...inventory, adoptable: [] } satisfies InlineEvent;

/** Opens a skill on the fixture machine: a library skill by its name, any other by its row's key. */
const openSkill = async (
  cli: MockCli,
  page: Page,
  name: string,
  key = name,
  machine: InlineEvent = inventory
) => {
  cli.onServeStart({ events: [machine] });
  registerShowReads(cli);
  await page.goto(`/#/skills/${encodeURIComponent(key)}`);
  await expect(page.getByRole("heading", { name: "Skills" })).toBeVisible();
  await expect(pane(page, name)).toBeVisible();
  await openAgents(pane(page, name));
};

test.describe("agent rows", () => {
  test("a direct agent, off: adds the placement, pending until the refresh, with Undo", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "pdf");
    const article = pane(page, "pdf");
    const cursor = chip(article, "Cursor");
    await expect(cursor).not.toBeChecked();
    await expect(cursor).toHaveAttribute("title", "Add to Cursor");
    const place = cli.register(["skill", "place", "pdf", "--to", "cursor"], {
      events: [
        { ok: true, summary: "placed pdf in 1 configuration", type: "result" },
      ],
      holdAfter: 0,
    });

    await cursor.click();
    await place.started;
    await expect(cursor).toHaveAttribute("aria-busy", "true");
    // The row shows what the inventory says, not what the command will do.
    await expect(cursor).not.toBeChecked();
    place.release();
    await expect(
      toasts(page).getByText("Added pdf skill to Cursor")
    ).toBeVisible();
    await expect.poll(() => cli.serveRequests.length).toBe(1);
    await expect(cursor).not.toHaveAttribute("aria-busy");
    expect(later(cli)).toEqual([
      ["skill", "place", "pdf", "--to", "cursor", "--json"],
    ]);

    cli.register(["skill", "remove", "pdf", "--from", "cursor"]);
    await toasts(page).getByRole("button", { name: "Undo" }).click();
    await expect(
      toasts(page).getByText("Removed pdf skill from Cursor")
    ).toBeVisible();
    expect(later(cli)).toEqual([
      ["skill", "place", "pdf", "--to", "cursor", "--json"],
      ["skill", "remove", "pdf", "--from", "cursor", "--json"],
    ]);
  });

  test("a direct agent, on: removes the placement, with Undo", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "pdf");
    const article = pane(page, "pdf");
    const claude = chip(article, "Claude Code");
    await expect(claude).toBeChecked();
    await expect(claude).toHaveAttribute("title", "Remove from Claude Code");
    cli.register(["skill", "remove", "pdf", "--from", "claude-code"]);
    cli.register(["skill", "place", "pdf", "--to", "claude-code"]);

    await claude.click();
    await expect(
      toasts(page).getByText("Removed pdf skill from Claude Code")
    ).toBeVisible();
    await toasts(page).getByRole("button", { name: "Undo" }).click();
    await expect(
      toasts(page).getByText("Added pdf skill to Claude Code")
    ).toBeVisible();
    expect(later(cli)).toEqual([
      ["skill", "remove", "pdf", "--from", "claude-code", "--json"],
      ["skill", "place", "pdf", "--to", "claude-code", "--json"],
    ]);
  });

  test("Universal: off takes the skill out of Universal only, and its agents with it; Undo places it back", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "pdf");
    const article = pane(page, "pdf");
    const universal = chip(article, "Universal");
    await expect(universal).toBeChecked();
    await expect(universal).toHaveAttribute("title", "Remove from Universal");
    // The agents that read Universal have no row of their own.
    await expect(chip(article, "Codex")).toHaveCount(0);
    await expect(
      article.getByRole("button", { name: "Agents 3 of 6" })
    ).toBeVisible();
    cli.register(["skill", "remove", "pdf", "--from", "universal"]);

    await universal.click();
    await expect(
      toasts(page).getByText("Removed pdf skill from Universal")
    ).toBeVisible();
    await expect.poll(() => cli.serveRequests.length).toBe(1);
    await cli.serveEmit([
      {
        ...inventory,
        library: inventory.library.map((entry) =>
          entry.name === "pdf"
            ? {
                ...entry,
                placements: entry.placements.filter(
                  (p) => p.configuration === "claude-code"
                ),
              }
            : entry
        ),
        scan_counter: 2,
        skills: inventory.skills.map((node) => ({
          ...node,
          occurrences: node.occurrences.filter(
            (o) => !o.path.startsWith(`${universalPath}/`)
          ),
        })),
      },
    ]);
    await expect(universal).not.toBeChecked();
    await expect(universal).toHaveAttribute("title", "Add to Universal");
    await expect(
      article.getByRole("button", { name: "Agents 1 of 6" })
    ).toBeVisible();

    cli.register(["skill", "place", "pdf", "--to", "universal"]);
    await toasts(page).getByRole("button", { name: "Undo" }).click();
    await expect(
      toasts(page).getByText("Added pdf skill to Universal")
    ).toBeVisible();
    expect(later(cli)).toEqual([
      ["skill", "remove", "pdf", "--from", "universal", "--json"],
      ["skill", "place", "pdf", "--to", "universal", "--json"],
    ]);
  });

  test("a removal that left a directory agentx did not place: says so, with the warning and no Undo", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "pdf");
    const warning =
      "/home/me/.claude/skills/pdf is a directory agentx did not place there and was kept; claude-code still sees it";
    cli.register(["skill", "remove", "pdf", "--from", "claude-code"], {
      events: [
        {
          ok: true,
          summary:
            "removed pdf from claude-code: 0 placements, 1 placement left in place",
          type: "result",
        },
      ],
      logs: [{ level: "warn", message: warning }],
    });

    await chip(pane(page, "pdf"), "Claude Code").click();
    const toast = toasts(page)
      .getByRole("listitem")
      .filter({ hasText: "pdf skill wasn't removed from Claude Code" });
    await expect(toast).toContainText(
      "/home/me/.claude/skills/pdf is a directory agentx didn't place. It was kept."
    );
    await expect(toast).not.toContainText("still sees it");
    await expect(toast.getByRole("button", { name: "Undo" })).toHaveCount(0);
    await expect(toast.getByRole("button", { name: "Dismiss" })).toBeVisible();
    expect(later(cli)).toEqual([
      ["skill", "remove", "pdf", "--from", "claude-code", "--json"],
    ]);
  });

  test("a skipped placement: says it wasn't added, with the warning and no Undo", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "pdf");
    const warning =
      "/home/me/.config/devin/skills/pdf is not this skill and was kept; no placement was made for devin";
    cli.register(["skill", "place", "pdf", "--to", "devin"], {
      events: [
        {
          ok: true,
          summary: "placed pdf in 0 configurations, 1 placement skipped",
          type: "result",
        },
      ],
      logs: [{ level: "warn", message: warning }],
    });

    await chip(pane(page, "pdf"), "Devin").click();
    const toast = toasts(page)
      .getByRole("listitem")
      .filter({ hasText: "pdf skill wasn't added to Devin" });
    await expect(toast).toContainText(
      "/home/me/.config/devin/skills/pdf has other files. It was kept."
    );
    await expect(toast.getByRole("button", { name: "Undo" })).toHaveCount(0);
    await expect(toast.getByRole("button", { name: "Dismiss" })).toBeVisible();
    expect(later(cli)).toEqual([
      ["skill", "place", "pdf", "--to", "devin", "--json"],
    ]);
  });

  test("locked rows toast the lock reason", async ({ cli, page }) => {
    cli.register(["skill", "show", "linked", "--configuration", "cursor"], {
      events: filesOf("linked"),
    });
    await openSkill(cli, page, "commit-helper", "skill:h-commit", {
      ...inventory,
      skills: [...inventory.skills, linked],
    });
    const plugin = pane(page, "commit-helper");
    const reason = "Comes with the acme-tools plugin. Fork to edit";
    await expect(chip(plugin, "Cursor")).toHaveAttribute("title", reason);
    await chip(plugin, "Cursor").click();
    await expect(liveToast(page).getByText(reason)).toBeVisible();
    const cursorToast = await liveToast(page).elementHandle();
    await chip(plugin, "Universal").click();
    // The Cursor toast gives way to the Universal one, with the same text.
    await expect
      .poll(async () => {
        const gone = await cursorToast.evaluate(
          (toast) => !toast.isConnected || toast.dataset.removed === "true"
        );
        return gone;
      })
      .toBe(true);
    await expect(liveToast(page).getByText(reason)).toBeVisible();

    const skills = page.getByRole("navigation", { name: "Skills" });
    await skills.getByRole("button", { exact: true, name: "scratch" }).click();
    const candidate = pane(page, "scratch");
    await openAgents(candidate);
    const adopt = "This skill is not managed by agentx. Import it to manage";
    await expect(chip(candidate, "Claude Code")).toHaveAttribute(
      "title",
      adopt
    );
    await chip(candidate, "Claude Code").click();
    await expect(toasts(page).getByText(adopt)).toBeVisible();
    // The toast offers what unlocks the rows: Adopt, for a skill another tool installed.
    cli.register(["skill", "import", "scratch"]);
    await toasts(page).getByRole("button", { name: "Import" }).click();
    await expect(
      toasts(page).getByText("Imported scratch skill")
    ).toBeVisible();

    // A skill an agent holds in its own folder is adopted by its directory's name, and selected
    // as the library skill the CLI reports.
    // The scratch toast, with the same text, leaves before the notes one opens.
    await expect(toasts(page).getByText(adopt)).toHaveCount(0);
    await skills.getByRole("button", { exact: true, name: "notes" }).click();
    await openAgents(pane(page, "notes"));
    await chip(pane(page, "notes"), "Claude Code").click();
    await expect(toasts(page).getByText(adopt)).toBeVisible();
    cli.register(["skill", "import", "notes"], {
      events: [{ name: "notes", type: "library_skill" }],
    });
    await toasts(page).getByRole("button", { name: "Import" }).click();
    await expect(toasts(page).getByText("Imported notes skill")).toBeVisible();
    await expect(page).toHaveURL(/#\/skills\/notes$/u);

    // A symlink in an agent's folder is not adopt's to take: the toast has no action.
    await skills.getByRole("button", { exact: true, name: "linked" }).click();
    await openAgents(pane(page, "linked"));
    await chip(pane(page, "linked"), "Claude Code").click();
    await expect(
      toasts(page).getByText("This skill is not managed by agentx", {
        exact: true,
      })
    ).toBeVisible();
  });

  test("an unmanaged library skill no tool recorded: the toast's Adopt takes it over", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "scratch", "scratch", unrecorded);
    await chip(pane(page, "scratch"), "Claude Code").click();
    await expect(
      toasts(page).getByText(
        "This skill is not managed by agentx. Import it to manage"
      )
    ).toBeVisible();
    cli.register(["skill", "import", "scratch"], {
      events: [{ name: "scratch", type: "library_skill" }],
    });
    await toasts(page).getByRole("button", { name: "Import" }).click();
    await expect(
      toasts(page).getByText("Imported scratch skill")
    ).toBeVisible();
    expect(later(cli)).toEqual([["skill", "import", "scratch", "--json"]]);
  });

  test("an adoption a folder whose files differ stops: says so, and Replace asks before --force", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "scratch", "scratch", unrecorded);
    await chip(pane(page, "scratch"), "Claude Code").click();
    cli.register(["skill", "import", "scratch"], {
      events: [
        {
          code: "refused",
          message:
            'scratch cannot be imported: "/home/me/.claude/skills/scratch" contains files that differ from the skill version',
          type: "error",
        },
      ],
      exitCode: 6,
    });
    await toasts(page).getByRole("button", { name: "Import" }).click();
    const toast = toasts(page)
      .getByRole("listitem")
      .filter({ hasText: "scratch skill wasn't imported" });
    await expect(toast).toContainText(
      "/home/me/.claude/skills/scratch contains files that differ from the skill version"
    );
    cli.register(["skill", "import", "scratch", "--force"], {
      events: [{ name: "scratch", type: "library_skill" }],
    });
    await toast.getByRole("button", { name: "Replace" }).click();
    const dialog = page.getByRole("alertdialog", {
      name: "Replace this folder?",
    });
    await expect(dialog).toContainText("/home/me/.claude/skills/scratch");
    await dialog.getByRole("button", { name: "Replace" }).click();
    await expect(
      toasts(page).getByText("Imported scratch skill")
    ).toBeVisible();
    expect(later(cli)).toEqual([
      ["skill", "import", "scratch", "--json"],
      ["skill", "import", "scratch", "--force", "--json"],
    ]);
  });

  test("an adoption agents with different placements stop: says so, with no Replace", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "scratch", "scratch", unrecorded);
    await chip(pane(page, "scratch"), "Claude Code").click();
    cli.register(["skill", "import", "scratch"], {
      events: [
        {
          code: "refused",
          message:
            'scratch cannot be imported: "/home/me/.claude/skills/scratch" is also read by Cursor agent which is set to copy files, while Claude Code uses symlinks',
          type: "error",
        },
      ],
      exitCode: 6,
    });
    await toasts(page).getByRole("button", { name: "Import" }).click();
    const toast = toasts(page)
      .getByRole("listitem")
      .filter({ hasText: "scratch skill wasn't imported" });
    await expect(toast).toContainText(
      "/home/me/.claude/skills/scratch is also read by Cursor agent which is set to copy files, while Claude Code uses symlinks"
    );
    await expect(toast.getByRole("button", { name: "Replace" })).toHaveCount(0);
  });

  test("a displaced row runs nothing, and its tooltip names the button that puts it back", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "release-notes");
    const cursor = chip(
      pane(page, "release-notes"),
      "Cursor, not using the library skill"
    );
    await expect(cursor).toBeChecked();
    await expect(cursor).toHaveAttribute("aria-disabled", "true");
    await cursor.hover();
    await expect(page.getByRole("tooltip")).toHaveText(
      "Cursor isn't using the library skill. Replace it with the library version to manage it"
    );
    await cursor.click({ force: true });
    expect(later(cli)).toEqual([]);
  });
});

/** The names of the logos in the collapsed Agents, in order. */
const logosInView = async (article: Locator) =>
  await article
    .getByRole("region", { name: "Agents" })
    .getByRole("img")
    .evaluateAll((imgs) => imgs.map((img) => img.getAttribute("alt")));

test.describe("many agents", () => {
  test("collapsed, the logos of the agents that see the skill, bundled logos first; open, every agent in one order", async ({
    cli,
    page,
  }) => {
    cli.onServeStart({ events: [manyAgentsInventory(["zencoder", "cursor"])] });
    registerShowReads(cli);
    await page.goto("/#/skills/pdf");
    const article = pane(page, "pdf");
    const agents = article.getByRole("region", { name: "Agents" });
    const toggle = agents.getByRole("button", { name: "Agents 8 of 30" });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(agents.getByRole("switch")).toHaveCount(0);

    // Universal's bundled logos, then the other bundled logos, then monograms, each by name.
    expect(await logosInView(article)).toEqual([
      "Codex",
      "Gemini CLI",
      "Claude Code",
      "Cursor",
      "Cline",
      "Warp",
      "Zed",
      "Zencoder",
    ]);

    await toggle.click();
    const names = async () =>
      await agents
        .getByRole("switch")
        .evaluateAll((rows) =>
          rows.map((row) => row.getAttribute("aria-label"))
        );
    await expect(agents.getByRole("switch")).toHaveCount(26);
    const open = await names();
    expect(open.slice(0, 4)).toEqual([
      "Universal",
      "AdaL",
      "Augment",
      "Claude Code",
    ]);
    expect(open.at(-1)).toBe("Zencoder");

    // The order is the same whatever is on.
    await cli.serveEmit([
      { ...manyAgentsInventory(["adal"]), scan_counter: 2 },
    ]);
    await expect(chip(article, "AdaL")).toBeChecked();
    expect(await names()).toEqual(open);
  });

  test("past 30 logos, a +n names the rest on hover", async ({ cli, page }) => {
    const extra = ["Alpha", "Bravo", "Charlie"].map((name) =>
      configuration(name.toLowerCase(), { name })
    );
    const machine = manyAgentsInventory([
      ...manyConfigurations.map((c) => c.id),
      ...extra.map((c) => c.id),
    ]);
    cli.onServeStart({
      events: [
        {
          ...machine,
          configurations: [...machine.configurations, ...extra],
        },
      ],
    });
    registerShowReads(cli);
    await page.goto("/#/skills/pdf");
    const article = pane(page, "pdf");
    await expect(
      article.getByRole("button", { name: "Agents 33 of 33" })
    ).toBeVisible();
    expect(await logosInView(article)).toHaveLength(30);
    await article.getByText("+3", { exact: true }).hover();
    await expect(
      page.getByRole("list", { name: "Agents" }).getByRole("listitem")
    ).toHaveText(["Warp", "Zed", "Zencoder"]);
  });

  test("the Remove dialog stays in the window: only its list of agents scrolls", async ({
    cli,
    page,
  }) => {
    await page.setViewportSize({ height: 600, width: 1440 });
    await openSkill(
      cli,
      page,
      "pdf",
      "pdf",
      manyAgentsInventory(manyConfigurations.map((c) => c.id))
    );
    await pane(page, "pdf").getByRole("button", { name: "Remove" }).click();
    const dialog = page.getByRole("alertdialog", {
      name: "Remove pdf from this machine?",
    });
    const list = dialog.getByRole("list", { name: "Agents that see it" });
    await expect(list.getByRole("listitem")).toHaveCount(30);
    const box = await dialog.boundingBox();
    expect(box?.y).toBeGreaterThanOrEqual(0);
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(600);
    await expect(
      dialog.getByRole("heading", { name: "Remove pdf from this machine?" })
    ).toBeInViewport();
    await expect(
      dialog.getByRole("button", { name: "Remove" })
    ).toBeInViewport();
    expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(
      true
    );
  });
});

test.describe("banners", () => {
  test("a folder named as a library skill: the banner says why it can't be imported, and Open selects that skill", async ({
    cli,
    page,
  }) => {
    const folder = "/home/me/.cursor/skills/draft";
    const ownDraft = skillNode(
      "skill:h-own-draft",
      "draft",
      { kind: "machine" },
      "",
      [occurrenceAt(folder, "h-own-draft")]
    );
    cli.register(["skill", "show", "draft", "--configuration", "cursor"], {
      events: filesOf("draft"),
    });
    await openSkill(cli, page, "draft", "skill:h-own-draft", {
      ...inventory,
      skills: [...inventory.skills, ownDraft],
    });
    const banner = pane(page, "draft").getByRole("note", {
      name: "Not managed by agentx",
    });
    await expect(banner).toContainText(
      "Your library already has a skill named draft. Rename this skill to import it"
    );
    await banner.getByRole("button", { name: "Open draft" }).click();
    await expect(page).toHaveURL(/#\/skills\/draft$/u);
  });

  test("Import of a skill its source no longer holds: says so in the app's words, with no command", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "scratch");
    const banner = pane(page, "scratch").getByRole("note", {
      name: "Added by Skills CLI",
    });
    const source = "https://github.com/vercel/skills";
    cli.register(["skill", "import", "scratch"], {
      events: [
        {
          file: "/home/me/.agents/.skill-lock.json",
          name: "scratch",
          problem: "removed",
          reason: `${source} holds no skill at skills/scratch now`,
          schema_version: 9,
          state: "refused",
          tool: "vercel",
          type: "adoption",
        },
        {
          code: "not_found",
          hint: "the source moved or removed it; leave the skill unmanaged, or install another with 'agentx skill add'",
          message: `${source} holds no skill at skills/scratch now`,
          type: "error",
        },
      ],
      exitCode: 5,
    });
    await banner.getByRole("button", { exact: true, name: "Import" }).click();
    await expect(liveToast(page)).toHaveText(
      "scratch skill wasn't imported. The source moved or removed the skill. You can keep it unmanaged or reinstall it."
    );
  });

  test("Import of a skill whose folder name agentx can't store: says so in the app's words, with no command", async ({
    cli,
    page,
  }) => {
    // The fixture's scratch, in a folder whose name has a space and a "?", which no branch can hold.
    const name = "my notes?";
    const renamed = <T extends { name: string }>(entry: T): T =>
      entry.name === "scratch" ? { ...entry, name } : entry;
    const machine = {
      ...inventory,
      adoptable: inventory.adoptable.map((a) => ({
        ...a,
        skills: a.skills.map((s) => (s === "scratch" ? name : s)),
      })),
      library: inventory.library.map(renamed),
      skills: inventory.skills.map(renamed),
    } satisfies InlineEvent;
    cli.register(["skill", "show", name], { events: filesOf(name) });
    await openSkill(cli, page, name, name, machine);
    const banner = pane(page, name).getByRole("note", {
      name: "Added by Skills CLI",
    });
    const folder = `/home/me/.agents/skills/${name}`;
    cli.register(["skill", "import", name], {
      events: [
        {
          code: "refused",
          hint: `rename ${folder}, then run 'agentx skill import <new name>'`,
          message: `${name} is not a name the store can hold as a branch`,
          type: "error",
        },
      ],
      exitCode: 6,
    });
    await banner.getByRole("button", { exact: true, name: "Import" }).click();
    await expect(liveToast(page)).toHaveText(
      `My notes? skill wasn't imported. agentx can't store a skill under this name. Rename ${folder}, then import it again.`
    );
  });

  test("Not in any agent: Add to agents places the skill in every agent", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "draft");
    // Out of Universal, a skill placed nowhere is in no agent.
    await cli.serveEmit([
      {
        ...inventory,
        library: inventory.library.map((e) => ({
          ...e,
          placements: e.placements.filter(
            (p) => p.mode !== "universal" && p.configuration !== "universal"
          ),
        })),
        scan_counter: 2,
      },
    ]);
    const banner = pane(page, "draft").getByRole("note", {
      name: "Not in any agent",
    });
    await expect(banner).toBeVisible();
    cli.register(["skill", "place", "draft"], {
      events: [
        {
          ok: true,
          summary: "placed draft in 3 configurations",
          type: "result",
        },
      ],
    });
    await banner.getByRole("button", { name: "Add to agents" }).click();
    await expect(
      toasts(page).getByText("Added draft skill to 3 agents")
    ).toBeVisible();
    expect(later(cli)).toEqual([["skill", "place", "draft", "--json"]]);
  });

  test("Replace: a refused run opens the confirm dialog, whose Replace adds --force", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "release-notes");
    const article = pane(page, "release-notes");
    const banner = article.getByRole("note", {
      name: "Cursor isn't using the library skill",
    });
    await expect(banner).toContainText(
      "To manage it, replace it with the library version."
    );
    const path = "/home/me/.cursor/skills/release-notes";
    cli.register(["skill", "place", "release-notes", "--to", "cursor"], {
      events: [
        {
          code: "refused",
          hint: "to replace it with the library's version and delete what it holds, run 'agentx skill place release-notes --to cursor --force'; to keep it, move it elsewhere first",
          message: `${path} is a directory whose content differs from the library's release-notes, so nothing was placed`,
          type: "error",
        },
      ],
      exitCode: 6,
    });

    await banner.getByRole("button", { name: "Replace" }).click();
    const dialog = page.getByRole("alertdialog", {
      name: "Replace Cursor's copy?",
    });
    await expect(dialog).toContainText(
      "Cursor's copy of release-notes is different from the library version. Replacing it will overwrite any changes to the skill."
    );
    await expect(dialog).toContainText(path);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    expect(later(cli)).toEqual([
      ["skill", "place", "release-notes", "--to", "cursor", "--json"],
    ]);
    const putBack = banner.getByRole("button", { name: "Replace" });
    await expect(putBack).toBeEnabled();

    cli.register(
      ["skill", "place", "release-notes", "--to", "cursor", "--force"],
      {
        events: [
          {
            ok: true,
            summary:
              "placed release-notes in 1 configuration; discarded what /home/me/.cursor/skills/release-notes held",
            type: "result",
          },
        ],
      }
    );
    await banner.getByRole("button", { name: "Replace" }).click();
    await dialog.getByRole("button", { name: "Replace" }).click();
    await expect(dialog).toBeHidden();
    await expect(
      toasts(page).getByText(
        "Replaced Cursor's release-notes skill with the library version"
      )
    ).toBeVisible();
    expect(later(cli)).toEqual([
      ["skill", "place", "release-notes", "--to", "cursor", "--json"],
      ["skill", "place", "release-notes", "--to", "cursor", "--json"],
      [
        "skill",
        "place",
        "release-notes",
        "--to",
        "cursor",
        "--force",
        "--json",
      ],
    ]);
  });
});

test.describe("a folder of another version in an agent", () => {
  const folder = "/home/me/.cursor/skills/pdf";
  /** The fixture machine where Cursor's folder of pdf, once its link, holds another version. */
  const edited = {
    ...inventory,
    library: inventory.library.map((entry) =>
      entry.name === "pdf" ? { ...entry, drift: ["displaced"] } : entry
    ),
    skills: [
      ...inventory.skills,
      skillNode(
        "skill:h-pdf-edited",
        "pdf",
        { kind: "machine" },
        "Read and convert PDF files",
        [occurrenceAt(folder, "h-pdf-edited")]
      ),
    ],
  } satisfies InlineEvent;

  test("its row shows displaced, and Replace asks before replacing the folder", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "pdf", "pdf", edited);
    const article = pane(page, "pdf");
    const cursor = chip(article, "Cursor, not using the library skill");
    await expect(cursor).toBeChecked();
    await expect(cursor).toHaveAttribute("aria-disabled", "true");
    cli.register(["skill", "place", "pdf", "--to", "cursor"], {
      events: [
        {
          code: "refused",
          hint: "to replace it with the library's version and delete what it holds, run 'agentx skill place pdf --to cursor --force'; to keep it, move it elsewhere first",
          message: `${folder} is a directory whose content differs from the library's pdf, so nothing was placed`,
          type: "error",
        },
      ],
      exitCode: 6,
    });

    await article
      .getByRole("note", { name: "Cursor isn't using the library skill" })
      .getByRole("button", { name: "Replace" })
      .click();
    const dialog = page.getByRole("alertdialog", {
      name: "Replace Cursor's copy?",
    });
    await expect(dialog).toContainText(folder);
    expect(later(cli)).toEqual([
      ["skill", "place", "pdf", "--to", "cursor", "--json"],
    ]);
  });

  test("an agent set to copies shows displaced and Replace too", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "pdf", "pdf", {
      ...edited,
      configurations: edited.configurations.map((c) =>
        c.id === "cursor" ? { ...c, placement: "copy" } : c
      ),
    });
    const article = pane(page, "pdf");
    await expect(
      chip(article, "Cursor, not using the library skill")
    ).toBeChecked();
    await expect(
      article
        .getByRole("note", { name: "Cursor isn't using the library skill" })
        .getByRole("button", { name: "Replace" })
    ).toBeVisible();
  });
});

test.describe("a link of the user's in an agent", () => {
  const link = "/home/me/.cursor/skills/pdf";
  const target = "/home/me/dev/pdf";
  /** The fixture machine where Cursor's folder holds a link to a version of pdf kept elsewhere. */
  const withLink = {
    ...inventory,
    skills: [
      ...inventory.skills,
      skillNode(
        "skill:h-pdf-dev",
        "pdf",
        { kind: "machine" },
        "Read and convert PDF files",
        [
          {
            ...occurrenceAt(link, "h-pdf-dev"),
            kind: "symlink",
            resolved_path: target,
          },
        ]
      ),
    ],
  } satisfies InlineEvent;

  test("its row shows displaced, and Replace replaces the link at once", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "pdf", "pdf", withLink);
    const article = pane(page, "pdf");
    await expect(
      chip(article, "Cursor, not using the library skill")
    ).toBeChecked();
    const banner = article.getByRole("note", {
      name: "Cursor isn't using the library skill",
    });
    await expect(banner).toContainText(
      "To manage it, replace it with the library version."
    );
    cli.register(["skill", "place", "pdf", "--to", "cursor", "--force"], {
      events: [
        {
          summary: `placed pdf in 1 configuration; replaced the symlink at ${link}`,
          type: "result",
        },
      ],
    });

    await banner.getByRole("button", { name: "Replace" }).click();
    await expect(
      toasts(page).getByText(
        "Replaced Cursor's pdf skill with the library version"
      )
    ).toBeVisible();
    expect(later(cli)).toEqual([
      ["skill", "place", "pdf", "--to", "cursor", "--force", "--json"],
    ]);
  });

  test("the Remove dialog says the agent keeps it", async ({ cli, page }) => {
    await openSkill(cli, page, "pdf", "pdf", withLink);
    await pane(page, "pdf").getByRole("button", { name: "Remove" }).click();
    const dialog = page.getByRole("alertdialog", {
      name: "Remove pdf from this machine?",
    });
    await expect(
      dialog
        .getByRole("list", { name: "Agents that see it" })
        .getByRole("listitem")
        .filter({ hasText: "Cursor" })
    ).toHaveCount(0);
    await expect(dialog).toContainText("Cursor");
  });
});

test.describe("Remove", () => {
  /** The fixture machine with pdf edited, in a source this machine can write to. */
  const writable = {
    ...inventory,
    library: inventory.library.map((e) =>
      e.name === "pdf" ? { ...e, state: "modified" as const } : e
    ),
    sources: inventory.sources.map((s) => ({
      ...s,
      access: "writable" as const,
    })),
  };

  test("a skill of a writable source: the dialog lists the agents, and deleting it from the source is a choice", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "pdf", "pdf", writable);
    const article = pane(page, "pdf");
    const dialog = page.getByRole("alertdialog", {
      name: "Remove pdf from this machine?",
    });

    await article.getByRole("button", { name: "Remove" }).click();
    await expect(dialog).toContainText("Removes it from:");
    await expect(
      dialog
        .getByRole("list", { name: "Agents that see it" })
        .getByRole("listitem")
    ).toHaveText(["Claude Code", "Codex", "Gemini CLI"]);
    await expect(dialog).toContainText(
      "Edits you have not published are deleted."
    );
    const remote = dialog.getByRole("checkbox", {
      name: "Also delete it from acme/skills",
    });
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();

    cli.register(["skill", "remove", "pdf", "--remote"], {
      events: [
        {
          code: "refused",
          message: `${ACME} declined main: protected branch`,
          type: "error",
        },
      ],
      exitCode: 6,
    });
    await article.getByRole("button", { name: "Remove" }).click();
    // The Remove button has no reason to give: the dialog says only what goes.
    await expect(
      dialog.getByText("Removes it from:", {
        exact: true,
      })
    ).toBeVisible();
    await remote.click();
    const deleting = page.getByRole("alertdialog", {
      name: "Delete pdf from acme/skills?",
    });
    await expect(deleting.getByRole("checkbox")).toBeChecked();
    await deleting.getByRole("button", { name: "Delete" }).click();
    await expect(
      toasts(page).getByText("acme/skills does not take direct changes.", {
        exact: true,
      })
    ).toBeVisible();

    cli.register(["skill", "remove", "pdf", "--remote"]);
    await article.getByRole("button", { name: "Remove" }).click();
    await remote.click();
    await deleting.getByRole("button", { name: "Delete" }).click();
    await expect(deleting).toBeHidden();
    const toast = toasts(page)
      .getByRole("listitem")
      .filter({ hasText: "Deleted pdf from acme/skills" });
    await expect(toast).toBeVisible();
    expect(later(cli)).toEqual([
      ["skill", "remove", "pdf", "--remote", "--json"],
      ["skill", "remove", "pdf", "--remote", "--json"],
    ]);
  });

  test("the --remote choice lasts one confirmation: a dismissed dialog opens unticked", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "pdf", "pdf", writable);
    const article = pane(page, "pdf");
    const dialog = page.getByRole("alertdialog");
    const remote = dialog.getByRole("checkbox", {
      name: "Also delete it from acme/skills",
    });
    cli.register(["skill", "remove", "pdf"]);

    await article.getByRole("button", { name: "Remove" }).click();
    await remote.click();
    await expect(remote).toBeChecked();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await article.getByRole("button", { name: "Remove" }).click();
    await expect(remote).not.toBeChecked();
    // Escape dismisses it the same way, and gives the focus back to Remove.
    await remote.click();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(article.getByRole("button", { name: "Remove" })).toBeFocused();
    await article.getByRole("button", { name: "Remove" }).click();
    await expect(remote).not.toBeChecked();
    await dialog.getByRole("button", { name: "Remove" }).click();
    await expect(toasts(page).getByText("Removed pdf skill")).toBeVisible();
    expect(later(cli)).toEqual([["skill", "remove", "pdf", "--json"]]);
  });

  test("a skill of this machine: the dialog says it is deleted, and offers no source", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "draft");
    cli.register(["skill", "remove", "draft"]);
    await pane(page, "draft").getByRole("button", { name: "Remove" }).click();
    const dialog = page.getByRole("alertdialog", {
      name: "Remove draft from this machine?",
    });
    await expect(dialog).toContainText(
      "It is only on this machine, so it is deleted."
    );
    await expect(dialog.getByRole("checkbox")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Remove" }).click();
    await expect(toasts(page).getByText("Removed draft skill")).toBeVisible();
    expect(later(cli)).toEqual([["skill", "remove", "draft", "--json"]]);
  });

  test("an unmanaged skill: the dialog names the agents that keep a link Remove leaves", async ({
    cli,
    page,
  }) => {
    const cursorLink = "/home/me/.cursor/skills/scratch";
    const machine = {
      ...inventory,
      skills: inventory.skills.map((n) =>
        n.name === "scratch"
          ? {
              ...n,
              occurrences: [
                ...n.occurrences,
                occurrenceAt(
                  cursorLink,
                  "h-scratch",
                  "symlink",
                  "/home/me/notes/scratch"
                ),
              ],
            }
          : n
      ),
    } satisfies InlineEvent;
    await openSkill(cli, page, "scratch", "scratch", machine);
    await pane(page, "scratch").getByRole("button", { name: "Remove" }).click();
    const dialog = page.getByRole("alertdialog", {
      name: "Remove scratch from this machine?",
    });
    await expect(
      dialog
        .getByRole("list", { name: "Agents that see it" })
        .getByRole("listitem")
    ).toHaveText(["Codex", "Gemini CLI"]);
    await expect(dialog).toContainText(
      "Cursor still sees it: Remove leaves links and folders under another name."
    );
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("a skill only in an agent's own folder: Remove runs skill remove with its folder's name", async ({
    cli,
    page,
  }) => {
    cli.register(["skill", "show", "notes", "--configuration", "cursor"], {
      events: filesOf("notes"),
    });
    await openSkill(cli, page, "notes", "skill:h-notes");
    cli.register(["skill", "remove", "notes"]);
    await pane(page, "notes").getByRole("button", { name: "Remove" }).click();
    const dialog = page.getByRole("alertdialog", {
      name: "Remove notes from this machine?",
    });
    await expect(
      dialog
        .getByRole("list", { name: "Agents that see it" })
        .getByRole("listitem")
    ).toHaveText(["Cursor"]);
    await dialog.getByRole("button", { name: "Remove" }).click();
    await expect(toasts(page).getByText("Removed notes skill")).toBeVisible();
    expect(later(cli)).toEqual([["skill", "remove", "notes", "--json"]]);
  });

  test("a skill agents see through a link: Remove takes the link, and the dialog says its folder stays", async ({
    cli,
    page,
  }) => {
    cli.register(["skill", "show", "linked", "--configuration", "cursor"], {
      events: filesOf("linked"),
    });
    await openSkill(cli, page, "linked", "skill:h-linked", {
      ...inventory,
      skills: [...inventory.skills, linked],
    });
    cli.register(["skill", "remove", "linked"]);
    await pane(page, "linked").getByRole("button", { name: "Remove" }).click();
    const dialog = page.getByRole("alertdialog", {
      name: "Remove linked from this machine?",
    });
    await expect(
      dialog
        .getByRole("list", { name: "Agents that see it" })
        .getByRole("listitem")
    ).toHaveText(["Cursor"]);
    await expect(dialog).toContainText(
      "The original folder stays at /home/me/work/linked"
    );
    await dialog.getByRole("button", { name: "Remove" }).click();
    await expect(toasts(page).getByText("Removed linked skill")).toBeVisible();
    expect(later(cli)).toEqual([["skill", "remove", "linked", "--json"]]);
  });

  test("a skill of a source: the dialog lists the agents that see it", async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, "pdf");
    await pane(page, "pdf").getByRole("button", { name: "Remove" }).click();
    const dialog = page.getByRole("alertdialog", {
      name: "Remove pdf from this machine?",
    });
    await expect(
      dialog
        .getByRole("list", { name: "Agents that see it" })
        .getByRole("listitem")
    ).toHaveText(["Claude Code", "Codex", "Gemini CLI"]);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });
});
