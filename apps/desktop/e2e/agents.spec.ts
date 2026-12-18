// The Agents page: every configuration the scan detected, with its counts from the inventory's
// edges, the Enabled switch, which runs `config enable|disable <id>`, the Placement control, which
// runs `config placement <id> symlink|copy` and offers Convert, and Remove in the menu of a card
// and of each column of the Universal card, which confirms and runs `config remove <id> --yes`.
import type { Locator, Page } from "@playwright/test";

import {
  inventory,
  manyAgentsInventory,
  manyConfigurations,
} from "./fixtures/agents.ts";
import { registerShowReads } from "./fixtures/skills.ts";
import {
  expect,
  test,
  universalConfiguration,
  universalPath,
} from "./harness/cli.ts";
import type { MockCli } from "./harness/cli.ts";

const launchLines = [
  ["version", "--json"],
  ["doctor", "--json"],
];

const isLaunch = (line: string[]) =>
  launchLines.some((known) => known.join(" ") === line.join(" "));

/** The command lines the page ran. */
const later = (cli: MockCli) => cli.commands.filter((l) => !isLaunch(l));

const toasts = (page: Page) => page.getByRole("region", { name: /^Messages/u });
const card = (page: Page, name: string) =>
  page.getByRole("article", { exact: true, name });

const openAgents = async (cli: MockCli, page: Page) => {
  cli.onServeStart({ events: [inventory] });
  await page.goto("/#/agents");
  await expect(page.getByRole("heading", { name: "Agents" })).toBeVisible();
  await expect(card(page, "Claude Code")).toBeVisible();
};

test("lists the Universal card first, then the direct agents, with their counts", async ({
  cli,
  page,
}) => {
  await openAgents(cli, page);
  await expect(
    page.getByRole("region", { name: "Direct agents" }).getByRole("article")
  ).toHaveCount(4);
  await expect(card(page, "Claude Code")).toMatchAriaSnapshot(`
    - article "Claude Code":
      - switch "Enabled" [checked]
      - heading "Claude Code" [level=2]
      - link "/home/me/.claude-code"
      - paragraph:
        - link "5 skills":
          - /url: "#/skills"
        - text: ·
        - link "1 server":
          - /url: "#/servers"
        - text: ·
        - link "1 plugin":
          - /url: "#/plugins"
      - radiogroup "Placement":
        - radio "Symlink" [checked]
        - radio "Copy"
  `);
  await expect(card(page, "Cursor")).toContainText(
    "3 skills · 1 server · 0 plugins"
  );
  await expect(card(page, "GitHub Copilot")).toContainText(
    "0 skills · 0 servers · 0 plugins"
  );
  await expect(card(page, "Devin").getByRole("switch")).not.toBeChecked();
  await expect(card(page, "Devin").getByRole("switch")).toHaveAttribute(
    "title",
    "Disabled · skipped by default"
  );
  await expect(card(page, "Claude Code").getByRole("switch")).toHaveAttribute(
    "title",
    "Enabled · new skills go here by default"
  );

  const universal = card(page, "Universal");
  await expect(
    universal.getByRole("region", { exact: true, name: "Universal" })
  ).toMatchAriaSnapshot(`
    - region "Universal":
      - switch "Enabled" [checked]
      - button "More actions for Universal"
      - heading "Universal" [level=2]
      - link "${universalPath}"
      - text: A skills folder other agents read
      - paragraph:
        - link "7 skills":
          - /url: "#/skills"
      - radiogroup "Placement":
        - radio "Symlink" [checked]
        - radio "Copy"
  `);
  // Universal's own column, then one per agent that reads its folder, with no switch or placement.
  await expect(universal.getByRole("region")).toHaveCount(3);
  await expect(
    universal.getByRole("region", { name: "Codex" }).getByRole("switch")
  ).toHaveCount(0);
  await expect(
    universal.getByRole("region", { name: "Codex" }).getByRole("radiogroup")
  ).toHaveCount(0);
  await expect(universal.getByRole("region", { name: "Codex" })).toContainText(
    "7 skills · 1 server"
  );
  await expect(
    universal.getByRole("region", { name: "Gemini CLI" })
  ).toContainText("7 skills · 0 servers");
  // The Universal card comes first, above the grid of direct agents.
  const universalBox = await universal.boundingBox();
  const gridBox = await page
    .getByRole("region", { name: "Direct agents" })
    .boundingBox();
  expect(universalBox?.y).toBeLessThan(gridBox?.y ?? 0);
});

test("the Universal card wraps many agents into rows and stacks three logos", async ({
  cli,
  page,
}) => {
  const configurations = [
    ...manyConfigurations
      .filter((c) => c.id !== "universal")
      .slice(0, 24)
      .map((c, i) => ({
        ...c,
        placement: i >= 4 ? ("universal" as const) : ("symlink" as const),
        reads_universal: i >= 4,
      })),
    universalConfiguration(),
  ];
  cli.onServeStart({ events: [{ ...manyAgentsInventory(), configurations }] });
  await page.goto("/#/agents");
  const universal = card(page, "Universal");
  // Universal's own column, then the 20 agents that read its folder.
  await expect(universal.getByRole("region")).toHaveCount(21);
  await expect(universal.getByText("+17", { exact: true })).toBeVisible();
  // Universal's switch and menu stay inside its own column.
  const lead = await universal.getByRole("region").first().boundingBox();
  const menu = await universal
    .getByRole("region")
    .first()
    .getByRole("button")
    .last()
    .boundingBox();
  expect((menu?.x ?? 0) + (menu?.width ?? 0)).toBeLessThanOrEqual(
    (lead?.x ?? 0) + (lead?.width ?? 0)
  );
  // The columns wrap into rows, and every column stays inside the card.
  const box = await universal.boundingBox();
  const first = await universal.getByRole("region").first().boundingBox();
  const last = await universal.getByRole("region").last().boundingBox();
  expect((last?.x ?? 0) + (last?.width ?? 0)).toBeLessThanOrEqual(
    (box?.x ?? 0) + (box?.width ?? 0)
  );
  expect(last?.y).toBeGreaterThan(first?.y ?? 0);
});

test("turning an agent on runs config enable, with no action on the toast", async ({
  cli,
  page,
}) => {
  await openAgents(cli, page);
  const toggle = card(page, "Devin").getByRole("switch", {
    name: "Enabled",
  });
  const enable = cli.register(["config", "enable", "devin"], {
    events: [{ type: "settings" }],
    holdAfter: 0,
  });

  await toggle.click();
  await enable.started;
  await expect(toggle).toHaveAttribute("aria-busy", "true");
  await expect(toggle).toBeDisabled();
  // The switch shows the inventory's state until the next inventory arrives.
  await expect(toggle).not.toBeChecked();
  enable.release();
  const toast = toasts(page)
    .getByRole("listitem")
    .filter({ hasText: "Devin enabled" });
  await expect(toast).toBeVisible();
  await expect(toast.getByRole("button")).toHaveCount(0);
  await expect.poll(() => cli.serveRequests.length).toBe(1);
  await cli.serveEmit([
    {
      ...inventory,
      configurations: inventory.configurations.map((c) =>
        c.id === "devin" ? { ...c, enabled: true } : c
      ),
      scan_counter: 2,
    },
  ]);
  await expect(toggle).toBeChecked();
  await expect(toggle).not.toHaveAttribute("aria-busy");

  expect(later(cli)).toEqual([["config", "enable", "devin", "--json"]]);
});

test("choosing Copy on a card runs config placement, the control follows the next inventory, and Convert converts the skills already there", async ({
  cli,
  page,
}) => {
  await openAgents(cli, page);
  const control = card(page, "Cursor").getByRole("radiogroup", {
    name: "Placement",
  });
  const copy = control.getByRole("radio", { name: "Copy" });
  const placement = cli.register(["config", "placement", "cursor", "copy"], {
    events: [{ type: "settings" }],
    holdAfter: 0,
  });

  await copy.click();
  await placement.started;
  await expect(control).toHaveAttribute("aria-busy", "true");
  await expect(copy).toBeDisabled();
  // The control shows the inventory's placement until the next inventory arrives.
  await expect(control.getByRole("radio", { name: "Symlink" })).toBeChecked();
  placement.release();
  await expect(
    toasts(page).getByText("Cursor now gets copies of new skills")
  ).toBeVisible();
  await expect.poll(() => cli.serveRequests.length).toBe(1);
  await cli.serveEmit([
    {
      ...inventory,
      configurations: inventory.configurations.map((c) =>
        c.id === "cursor" ? { ...c, placement: "copy" } : c
      ),
      scan_counter: 2,
    },
  ]);
  await expect(copy).toBeChecked();
  await expect(control).not.toHaveAttribute("aria-busy");

  // The toast offers to convert the symlinks Cursor already holds.
  cli.register(["config", "placement", "cursor", "copy", "--convert"], {
    events: [
      { type: "settings" },
      {
        ok: true,
        summary: "cursor now places copies, 2 skills converted, 1 skipped",
        type: "result",
      },
    ],
  });
  await toasts(page).getByRole("button", { name: "Convert existing" }).click();
  await expect.poll(() => cli.serveRequests.length).toBe(2);
  await cli.serveEmit([{ ...inventory, scan_counter: 3 }]);
  await expect(
    toasts(page).getByText(
      "Converted 2 skills in Cursor to copies. Kept 1 edited copy"
    )
  ).toBeVisible();
  expect(later(cli)).toEqual([
    ["config", "placement", "cursor", "copy", "--json"],
    ["config", "placement", "cursor", "copy", "--convert", "--json"],
  ]);
});

/** The inventory with `configurations`, as the scan after the last refresh gives it. */
const answered = (
  cli: MockCli,
  configurations: typeof inventory.configurations
) => [
  { ...inventory, configurations, scan_counter: cli.requestIds.length + 1 },
];

/** The inventory once the configuration `id` is gone. */
const without = (cli: MockCli, id: string) =>
  answered(
    cli,
    inventory.configurations.filter((c) => c.id !== id)
  );

/** What `config remove <id> --yes` answers once it has deleted the configuration's directory. */
const removed = (id: string) => {
  const c = inventory.configurations.find((known) => known.id === id);
  return {
    events: [
      {
        id,
        name: c?.name ?? "",
        path: c?.path ?? "",
        type: "config_removal" as const,
      },
      { type: "settings" as const },
    ],
  };
};

/** Opens the menu of the configuration `name` in `within` and selects Remove. */
const selectRemove = async (page: Page, within: Locator, name: string) => {
  await within
    .getByRole("button", { name: `More actions for ${name}` })
    .click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
};

test("Universal's switch and placement run config disable and config placement for Universal", async ({
  cli,
  page,
}) => {
  await openAgents(cli, page);
  const lead = card(page, "Universal").getByRole("region", {
    exact: true,
    name: "Universal",
  });
  cli.register(["config", "disable", "universal"], {
    events: [{ type: "settings" }],
  });
  await lead.getByRole("switch", { name: "Enabled" }).click();
  await expect(
    toasts(page).getByText(
      "Universal disabled. New skills won't go there by default."
    )
  ).toBeVisible();
  await expect.poll(() => cli.serveRequests.length).toBe(1);
  await cli.serveEmit(
    answered(
      cli,
      inventory.configurations.map((c) =>
        c.id === "universal" ? { ...c, enabled: false } : c
      )
    )
  );
  await expect(lead.getByRole("switch", { name: "Enabled" })).not.toBeChecked();

  cli.register(["config", "placement", "universal", "copy"], {
    events: [{ type: "settings" }],
  });
  await lead.getByRole("radio", { name: "Copy" }).click();
  await expect(
    toasts(page).getByText("Universal now gets copies of new skills")
  ).toBeVisible();

  // A click on Universal's column selects it, as a click on a card does.
  await lead.click({ position: { x: 100, y: 10 } });
  await expect(
    lead.getByRole("button", { name: "Select Universal" })
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("toolbar", { name: "Selected agents" })
  ).toContainText("1 selected");
  expect(later(cli)).toEqual([
    ["config", "disable", "universal", "--json"],
    ["config", "placement", "universal", "copy", "--json"],
  ]);
});

test("Remove on a card confirms with the directory and runs config remove", async ({
  cli,
  page,
}) => {
  await openAgents(cli, page);
  cli.register(
    ["config", "remove", "github-copilot", "--yes"],
    removed("github-copilot")
  );
  await selectRemove(page, card(page, "GitHub Copilot"), "GitHub Copilot");
  await expect(page.getByRole("alertdialog")).toMatchAriaSnapshot(`
    - alertdialog "Remove GitHub Copilot?":
      - heading "Remove GitHub Copilot?" [level=2]
      - paragraph: Its configuration directory is deleted from this machine, with everything in it.
      - paragraph: /home/me/.github-copilot
      - button "Cancel"
      - button "Remove"
  `);

  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Remove" })
    .click();
  await expect(toasts(page).getByText("Removed GitHub Copilot")).toBeVisible();
  expect(later(cli)).toEqual([
    ["config", "remove", "github-copilot", "--yes", "--json"],
  ]);
  await expect.poll(() => cli.serveRequests.length).toBe(1);
  await cli.serveEmit(without(cli, "github-copilot"));
  await expect(card(page, "GitHub Copilot")).toHaveCount(0);
});

test("Remove on a column of the Universal card removes that agent", async ({
  cli,
  page,
}) => {
  await openAgents(cli, page);
  cli.register(["config", "remove", "codex", "--yes"], removed("codex"));
  const column = card(page, "Universal").getByRole("region", { name: "Codex" });
  await selectRemove(page, column, "Codex");
  const dialog = page.getByRole("alertdialog", { name: "Remove Codex?" });
  await expect(dialog).toContainText("/home/me/.codex");
  await dialog.getByRole("button", { name: "Remove" }).click();
  await expect(toasts(page).getByText("Removed Codex")).toBeVisible();
  expect(later(cli)).toEqual([
    ["config", "remove", "codex", "--yes", "--json"],
  ]);
});

test("Cancel in the Remove dialog runs nothing", async ({ cli, page }) => {
  await openAgents(cli, page);
  await selectRemove(page, card(page, "Devin"), "Devin");
  const dialog = page.getByRole("alertdialog", { name: "Remove Devin?" });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  expect(later(cli)).toEqual([]);
});

test("a removal that fails shows the CLI's error, with a hint in the app's words", async ({
  cli,
  page,
}) => {
  await openAgents(cli, page);
  cli.register(["config", "remove", "github-copilot", "--yes"], {
    events: [
      {
        code: "refused",
        hint: "run the command again",
        message:
          "a ref moved before the mutation changed anything, so nothing was changed",
        type: "error",
      },
    ],
    exitCode: 6,
  });
  await selectRemove(page, card(page, "GitHub Copilot"), "GitHub Copilot");
  await page
    .getByRole("alertdialog", { name: "Remove GitHub Copilot?" })
    .getByRole("button", { name: "Remove" })
    .click();
  await expect(toasts(page).getByRole("listitem")).toContainText(
    "A ref moved before the mutation changed anything, so nothing was changed. Remove it again."
  );
});

/** A click on the card, or the Universal column, `within`, clear of its controls and text. */
const select = async (within: Locator) => {
  await within.click({ position: { x: 100, y: 10 } });
};

test("a click on cards selects them, and the bar enables, disables or removes them in one command", async ({
  cli,
  page,
}) => {
  await openAgents(cli, page);
  const bar = page.getByRole("toolbar", { name: "Selected agents" });
  const universal = card(page, "Universal");

  await select(card(page, "Devin"));
  await select(card(page, "Cursor"));
  await expect(
    card(page, "Cursor").getByRole("button", { name: "Select Cursor" })
  ).toHaveAttribute("aria-pressed", "true");
  await expect(bar).toContainText("2 selected");
  cli.register(["config", "enable", "devin"], {
    events: [{ type: "settings" }],
  });
  await bar.getByRole("button", { name: "Enable" }).click();
  await expect(toasts(page).getByText("Devin enabled")).toBeVisible();
  await expect(bar).toBeHidden();
  await expect.poll(() => cli.serveRequests.length).toBe(1);
  await cli.serveEmit(
    answered(
      cli,
      inventory.configurations.map((c) =>
        c.id === "devin" ? { ...c, enabled: true } : c
      )
    )
  );

  await select(card(page, "Cursor"));
  await select(universal.getByRole("region", { name: "Codex" }));
  cli.register(["config", "disable", "cursor"], {
    events: [{ type: "settings" }],
  });
  await bar.getByRole("button", { name: "Disable" }).click();
  await expect(
    toasts(page).getByText(
      "Cursor disabled. New skills won't go there by default."
    )
  ).toBeVisible();
  await expect.poll(() => cli.serveRequests.length).toBe(2);
  await cli.serveEmit(answered(cli, inventory.configurations));

  await select(card(page, "GitHub Copilot"));
  await select(universal.getByRole("region", { name: "Codex" }));
  await bar.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("alertdialog")).toMatchAriaSnapshot(`
    - alertdialog "Remove 2 agents?":
      - heading "Remove 2 agents?" [level=2]
      - paragraph: Their configuration directories are deleted from this machine, with everything in them.
      - list:
        - listitem: /home/me/.codex
        - listitem: /home/me/.github-copilot
      - button "Cancel"
      - button "Remove"
  `);
  cli.register(["config", "remove", "codex", "github-copilot", "--yes"], {
    events: [
      ...removed("codex").events.filter((e) => e.type === "config_removal"),
      ...removed("github-copilot").events,
    ],
  });
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Remove" })
    .click();
  await expect(
    toasts(page).getByText("Removed Codex and GitHub Copilot")
  ).toBeVisible();
  expect(later(cli)).toEqual([
    ["config", "enable", "devin", "--json"],
    ["config", "disable", "cursor", "--json"],
    ["config", "remove", "codex", "github-copilot", "--yes", "--json"],
  ]);
});

test("an agent's path shows it in Finder without selecting it, and a column's divider is outside its selection", async ({
  cli,
  page,
}) => {
  await openAgents(cli, page);
  const cursor = card(page, "Cursor");
  await cursor.getByRole("link", { name: "/home/me/.cursor" }).click();
  await expect.poll(() => cli.reveals).toEqual([["/home/me/.cursor"]]);
  await expect(
    cursor.getByRole("button", { name: "Select Cursor" })
  ).toHaveAttribute("aria-pressed", "false");

  const codex = card(page, "Universal").getByRole("region", { name: "Codex" });
  const toggle = codex.getByRole("button", { name: "Select Codex" });
  const box = await codex.boundingBox();
  if (box === null) {
    throw new Error("not visible");
  }
  await page.mouse.click(box.x, box.y + box.height / 2);
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await page.mouse.click(box.x + box.width - 4, box.y + box.height / 2);
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
});

test("a count opens its screen filtered to that agent, without selecting the card", async ({
  cli,
  page,
}) => {
  // The Skills screen selects its first skill and reads it.
  registerShowReads(cli);
  await openAgents(cli, page);
  const sidebar = page.getByRole("navigation", { name: "Main" });
  const agentsChip = page
    .getByRole("button", { name: "Clear agents" })
    .locator("..");
  const claude = card(page, "Claude Code");

  await claude.getByRole("link", { name: "5 skills" }).click();
  await expect(page).toHaveURL(/#\/skills$/u);
  await expect(agentsChip).toContainText("Claude Code");

  await sidebar.getByRole("link", { name: "Agents" }).click();
  await expect(
    claude.getByRole("button", { name: "Select Claude Code" })
  ).toHaveAttribute("aria-pressed", "false");
  await claude.getByRole("link", { name: "1 server" }).click();
  await expect(page).toHaveURL(/#\/servers$/u);
  await expect(agentsChip).toContainText("Claude Code");
  const servers = page.getByRole("table", { name: "MCP servers" });
  await expect(servers.getByRole("row")).toHaveCount(2);
  await expect(servers.getByRole("row", { name: "filesystem" })).toBeVisible();

  await sidebar.getByRole("link", { name: "Agents" }).click();
  await claude.getByRole("link", { name: "1 plugin" }).click();
  await expect(page).toHaveURL(/#\/plugins$/u);
  await expect(agentsChip).toContainText("Claude Code");

  // A count of 0 opens nothing.
  await sidebar.getByRole("link", { name: "Agents" }).click();
  await expect(
    card(page, "Cursor").getByRole("link", { name: "0 plugins" })
  ).toHaveCount(0);

  // A Universal column: its skills are the library's, its servers its own.
  const codex = card(page, "Universal").getByRole("region", { name: "Codex" });
  await codex.getByRole("link", { name: "7 skills" }).click();
  await expect(page).toHaveURL(/#\/skills$/u);
  await expect(agentsChip).toContainText("Universal");

  await sidebar.getByRole("link", { name: "Agents" }).click();
  await codex.getByRole("link", { name: "1 server" }).click();
  await expect(page).toHaveURL(/#\/servers$/u);
  await expect(agentsChip).toContainText("Codex");
  await expect(servers.getByRole("row")).toHaveCount(2);
  await expect(servers.getByRole("row", { name: "github" })).toBeVisible();
});

test("an agent whose skills folder links to Universal's: a column of the Universal card, with no placement of its own", async ({
  cli,
  page,
}) => {
  cli.onServeStart({
    events: [
      {
        ...inventory,
        configurations: inventory.configurations.map((c) =>
          c.id === "claude-code" ? { ...c, placement: "universal" as const } : c
        ),
      },
    ],
  });
  await page.goto("/#/agents");
  await expect(
    page
      .getByRole("article", { exact: true, name: "Universal" })
      .getByRole("region", { exact: true, name: "Claude Code" })
  ).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Direct agents" })
      .getByRole("article", { exact: true, name: "Claude Code" })
  ).toHaveCount(0);
});
