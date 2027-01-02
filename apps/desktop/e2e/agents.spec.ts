// The Agents page: the table of every configuration the scan detected, with its counts from the
// inventory's edges and what its own files hold, and the agent beside it, where its options and
// instructions are edited through `agent set`, `unset`, `write` and `universal`, its placement
// changed (`config placement`) and the agent removed (`config remove <id> --yes`).
import type { Page } from "@playwright/test";

import type { AgentFileChange } from "#/cli/events.gen.ts";

import {
  claudeAgent,
  claudeWith,
  claudeWithMore,
  claudeWrote,
  codexAgent,
  cursorAgent,
  cursorWithRule,
  geminiAgent,
  group,
  inventory,
  universalAgent,
  unknownAgent,
  withFiles,
} from "./fixtures/agents.ts";
import { registerShowReads } from "./fixtures/skills.ts";
import { entrancesOnReturn, settled } from "./harness/animations.ts";
import { expect, test } from "./harness/cli.ts";
import type { MockCli } from "./harness/cli.ts";

/** The command lines the page ran, but the launch's and its reads. */
const later = (cli: MockCli) =>
  cli.commands.filter(
    ([first, second]) =>
      first !== "version" &&
      first !== "doctor" &&
      !(first === "agent" && second === "show")
  );

const toasts = (page: Page) => page.getByRole("region", { name: /^Messages/u });
const table = (page: Page) => page.getByRole("table", { name: "Agents" });
const row = (page: Page, name: string) =>
  table(page).getByRole("row", { exact: true, name });
const sheet = (page: Page) => page.getByRole("dialog");
const title = (page: Page, name: string) =>
  sheet(page).getByRole("heading", { level: 2, name });

const openAgents = async (
  cli: MockCli,
  page: Page,
  route = "/#/agents",
  claude = claudeAgent
) => {
  cli.onServeStart({ events: [withFiles] });
  for (const event of [
    universalAgent,
    claude,
    cursorAgent,
    codexAgent,
    unknownAgent,
  ]) {
    cli.register(["agent", "show", event.id], { events: [event] });
  }
  await page.goto(route);
  await expect(row(page, "Claude Code")).toBeVisible();
};

const showTab = async (page: Page, name: string) => {
  await sheet(page).getByRole("tab", { name }).click();
};

/** The button of a group of options, which opens and closes it. */
const groupButton = (page: Page, name: string) =>
  sheet(page).getByRole("button", { exact: true, name });

const openGroup = async (page: Page, name: string) => {
  await groupButton(page, name).click();
  await expect(groupButton(page, name)).toHaveAttribute(
    "aria-expanded",
    "true"
  );
};

const openClaude = async (cli: MockCli, page: Page, claude = claudeAgent) => {
  await openAgents(cli, page, "/#/agents/claude-code", claude);
  await showTab(page, "Config");
  await expect(
    sheet(page).getByRole("textbox", { exact: true, name: "model" })
  ).toHaveValue("opus");
};

test("lists every agent, the most used first, with its counts and what its files hold", async ({
  cli,
  page,
}) => {
  await openAgents(cli, page);
  const rows = table(page).getByRole("row");
  await expect(rows).toHaveCount(8);
  await expect(rows.nth(1)).toHaveAccessibleName("Codex");
  await expect(rows.nth(2)).toHaveAccessibleName("Universal");
  await expect(rows.nth(3)).toHaveAccessibleName("Claude Code");
  await expect(rows.nth(2).getByRole("cell")).toHaveText([
    "Universal~/.agents/skills",
    "7",
    "–",
    "–",
    "AGENTS.md",
    /ago$/u,
    "",
  ]);
  await expect(row(page, "Claude Code")).toContainText(
    /511CLAUDE\.md \+1Outside/u
  );
  // A client agentx knows no files of, one whose instructions are in the user's account, and one
  // whose configuration file does not parse.
  await expect(row(page, "Devin")).toContainText("––");
  await expect(row(page, "Cursor")).toContainText("310–No changes yet");
  await expect(row(page, "Codex")).toContainText("UniversalNo changes yet");
});

test("a count opens its screen filtered to that agent", async ({
  cli,
  page,
}) => {
  // The Skills screen selects its first skill and reads it.
  registerShowReads(cli);
  await openAgents(cli, page);
  const agents = page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Agents" });
  const chip = page.getByRole("button", { name: "Clear agents" }).locator("..");

  await row(page, "Claude Code").getByTitle("1 MCP").click();
  await expect(page).toHaveURL(/#\/servers$/u);
  await expect(chip).toContainText("Claude Code");

  // An agent that reads Universal's folder: its skills are Universal's.
  await agents.click();
  await row(page, "Codex").getByTitle("7 skills").click();
  await expect(page).toHaveURL(/#\/skills$/u);
  await expect(chip).toContainText("Universal");

  await agents.click();
  await expect(row(page, "Cursor").getByRole("link")).toHaveCount(2);
});

test("the keyboard opens an agent, goes to the next and closes it, and a field keeps its keys", async ({
  cli,
  page,
}) => {
  await openAgents(cli, page);
  await page.getByRole("button", { exact: true, name: "Claude Code" }).focus();
  await page.keyboard.press("Enter");
  await expect(title(page, "Claude Code")).toBeVisible();
  await expect(sheet(page)).toBeFocused();
  await expect(
    row(page, "Claude Code").getByRole("button").first()
  ).toHaveAttribute("aria-current", "true");

  await page.keyboard.press("ArrowUp");
  await expect(title(page, "Universal")).toBeVisible();
  await page.keyboard.press("ArrowUp");
  await expect(title(page, "Codex")).toBeVisible();
  await expect(
    sheet(page).getByRole("button", { name: "Previous agent" })
  ).toBeDisabled();
  await page.goBack();
  await expect(title(page, "Universal")).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(title(page, "Claude Code")).toBeVisible();

  await showTab(page, "Config");
  const model = sheet(page).getByRole("textbox", {
    exact: true,
    name: "model",
  });
  await model.fill("son");
  await model.press("ArrowDown");
  await model.press("Escape");
  await expect(model).toHaveValue("opus");
  await model.press("Escape");
  await expect(title(page, "Claude Code")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await expect(
    page.getByRole("button", { exact: true, name: "Claude Code" })
  ).toBeFocused();
  expect(later(cli)).toEqual([]);
});

test("a click on a row switches the agent and keeps the tab, and one beside the table closes it", async ({
  cli,
  page,
}) => {
  await openAgents(cli, page);
  await row(page, "Claude Code")
    .getByRole("button", { name: /^History of/u })
    .click();
  const history = sheet(page).getByRole("tab", { name: "History" });
  await expect(history).toHaveAttribute("aria-selected", "true");
  await row(page, "Codex").click({ position: { x: 100, y: 10 } });
  await expect(title(page, "Codex")).toBeVisible();
  await expect(history).toHaveAttribute("aria-selected", "true");

  await page.getByRole("heading", { exact: true, name: "Agents" }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#\/agents$/u);
});

test("a value is saved as it is typed in, shows once, and Undo puts the old one back", async ({
  cli,
  page,
}) => {
  await openClaude(cli, page);
  const model = sheet(page).getByRole("textbox", {
    exact: true,
    name: "model",
  });
  const set = ["agent", "set", "claude-code", "--", "model"];
  cli.register(set, { events: [claudeWith(["model"], "sonnet")] });
  cli.register(["agent", "show", "claude-code"], {
    events: [claudeWith(["model"], "sonnet")],
  });
  await model.fill("sonnet");
  await model.press("Enter");
  await expect(
    toasts(page).getByText("Saved to ~/.claude-code/settings.json")
  ).toBeVisible();
  await expect(model).toHaveValue("sonnet");

  cli.register(set, { events: [claudeAgent] });
  cli.register(["agent", "show", "claude-code"], { events: [claudeAgent] });
  await toasts(page).getByRole("button", { name: "Undo" }).click();
  await expect(model).toHaveValue("opus");
  expect(cli.stdins).toEqual([
    { args: set, text: '"sonnet"' },
    { args: set, text: '"opus"' },
  ]);

  // Out of the file it goes, and back in.
  cli.register(
    ["agent", "unset", "claude-code", "--in=sandbox", "--", "enabled"],
    {
      events: [claudeWith(["sandbox", "enabled"])],
    }
  );
  const sandbox = sheet(page)
    .getByRole("listitem")
    .filter({ hasText: "enabled" });
  await openGroup(page, "sandbox");
  await sandbox.hover();
  await sandbox.getByRole("button", { name: /^More actions/u }).click();
  await page.getByRole("menuitem", { name: "Reset to default" }).click();
  await expect(sandbox).toHaveCount(0);
});

test("a credential shows as it is, and as dots once Settings hides them", async ({
  cli,
  page,
}) => {
  const change = {
    at: "2026-01-02T03:04:05Z",
    by: "you",
    file: "~/.claude-code/settings.json",
    id: 9,
    new: "made-up",
    old: "made-up-before",
    option: ["env", "DOCS_TOKEN"],
    secret: true,
  } satisfies AgentFileChange;
  await openClaude(cli, page);
  cli.register(["agent", "show", "claude-code"], {
    events: [
      {
        ...claudeAgent,
        history: { ...claudeAgent.history, changes: [change] },
      },
    ],
  });
  const secret = sheet(page).getByLabel("env › DOCS_TOKEN", { exact: true });
  await openGroup(page, "env");
  await expect(secret).toHaveValue("made-up");
  await expect(secret).toHaveCSS("-webkit-text-security", "none");

  await page.goto("/#/settings");
  await page.getByRole("switch", { name: "Hide sensitive values" }).click();
  await page.goto("/#/agents/claude-code");
  await expect(secret).toHaveCSS("-webkit-text-security", "disc");
  await secret.focus();
  await expect(secret).toHaveCSS("-webkit-text-security", "disc");
  await sheet(page)
    .getByRole("button", { name: "Show env › DOCS_TOKEN" })
    .click();
  await expect(secret).toHaveCSS("-webkit-text-security", "none");
  await sheet(page)
    .getByRole("button", { name: "Hide env › DOCS_TOKEN" })
    .click();
  await expect(secret).toHaveCSS("-webkit-text-security", "disc");

  await sheet(page).getByRole("tab", { name: "History" }).click();
  const covered = sheet(page).getByText(/^made-up/u);
  await expect(covered).toHaveText(["made-up-before", "made-up"]);
  await expect(covered.first()).toHaveCSS("-webkit-text-security", "disc");
  await expect(covered.last()).toHaveCSS("-webkit-text-security", "disc");
  await covered.last().hover();
  await sheet(page)
    .getByRole("button", { name: "Show env › DOCS_TOKEN" })
    .click();
  await expect(covered.first()).toHaveCSS("-webkit-text-security", "none");
  await expect(covered.last()).toHaveCSS("-webkit-text-security", "none");
  await expect(sheet(page).getByRole("button", { name: "Undo" })).toBeVisible();
});

test("an option added by hand goes to the file as it was typed, as a text or a number", async ({
  cli,
  page,
}) => {
  await openClaude(cli, page);
  await sheet(page).getByRole("button", { name: "Add option" }).click();
  const form = sheet(page).getByRole("form", { name: "New option" });
  const name = form.getByRole("textbox", { name: "Option" });
  const value = form.getByRole("textbox", { name: "Value" });
  const add = form.getByRole("button", { name: "Add" });
  const chooseNumber = async () => {
    await form.getByRole("button", { name: "Type of the value: Text" }).click();
    await page.getByRole("menuitem", { name: "Number" }).click();
  };
  await expect(name).toBeFocused();
  await name.fill("model");
  await add.click();
  await expect(form.getByRole("alert")).toHaveText("model is there already.");

  await name.fill("my.limit");
  await value.fill("1.0x");
  await chooseNumber();
  await add.click();
  await expect(form.getByRole("alert")).toHaveText("This is not a number.");

  // Another agent and back: what was typed is still there.
  await row(page, "Codex").click({ position: { x: 100, y: 10 } });
  await expect(title(page, "Codex")).toBeVisible();
  await row(page, "Claude Code").click({ position: { x: 100, y: 10 } });
  await expect(name).toHaveValue("my.limit");

  const set = ["agent", "set", "claude-code", "--", "my.limit"];
  cli.register(set, { events: [claudeAgent] });
  await value.fill("1.0");
  await value.press("Enter");
  await expect(form).toHaveCount(0);

  await sheet(page).getByRole("button", { name: "Add option" }).click();
  await name.fill("my.limit");
  await value.fill("1.0 ");
  await value.press("Enter");
  await expect(form).toHaveCount(0);
  expect(cli.stdins).toEqual([
    { args: set, text: "1.0" },
    { args: set, text: '"1.0 "' },
  ]);
});

test("a list that changed while it was edited is not overwritten", async ({
  cli,
  page,
}) => {
  await openClaude(cli, page);
  await openGroup(page, "permissions");
  await sheet(page)
    .getByRole("button", { name: "permissions › allow: 1 entry" })
    .click();
  const list = sheet(page).getByRole("textbox", {
    name: "permissions › allow",
  });
  await list.fill("Read\nEdit");
  const theirs = claudeWith(["permissions", "allow"], ["Read", "Write"]);
  cli.register(["agent", "unset", "claude-code", "--", "model"], {
    events: [theirs],
  });
  cli.register(["agent", "show", "claude-code"], { events: [theirs] });
  const model = sheet(page).getByRole("textbox", {
    exact: true,
    name: "model",
  });
  await model.fill("");
  await model.press("Enter");
  await expect(sheet(page).getByRole("note")).toContainText(
    "permissions › allow changed since you started"
  );
  await expect(list).toHaveValue("Read\nEdit");
  await expect(
    sheet(page).getByRole("button", { name: "Save" })
  ).toBeDisabled();
  await sheet(page).getByRole("button", { name: "Load the new text" }).click();
  await expect(list).toHaveValue("Read\nWrite");
});

test("a refused value stays in its field, with why", async ({ cli, page }) => {
  await openClaude(cli, page);
  cli.register(
    ["agent", "set", "claude-code", "--in=permissions", "--", "allow"],
    {
      events: [
        {
          code: "refused",
          message:
            "~/.claude-code/settings.json cannot be edited: it is read-only",
          type: "error",
        },
      ],
      exitCode: 6,
    }
  );
  await openGroup(page, "permissions");
  await sheet(page)
    .getByRole("button", { name: "permissions › allow: 1 entry" })
    .click();
  const list = sheet(page).getByRole("textbox", {
    name: "permissions › allow",
  });
  await expect(list).toBeFocused();
  await list.fill("Read\nBash(git status)");

  // Another agent and back: the text is still there.
  await row(page, "Codex").click({ position: { x: 100, y: 10 } });
  await expect(title(page, "Codex")).toBeVisible();
  await row(page, "Claude Code").click({ position: { x: 100, y: 10 } });
  await expect(list).toHaveValue("Read\nBash(git status)");

  await sheet(page).getByRole("button", { name: "Save" }).click();
  await expect(sheet(page).getByRole("alert")).toContainText("it is read-only");
  await expect(list).toHaveValue("Read\nBash(git status)");
  expect(cli.stdins.map((s) => s.text)).toEqual([
    '["Read","Bash(git status)"]',
  ]);
});

test("options are in groups that open and close, and the search opens them", async ({
  cli,
  page,
}) => {
  await openClaude(cli, page);
  const names = sheet(page).getByRole("tabpanel").getByRole("listitem");
  await expect(names).toHaveText([
    /^env/u,
    /^model/u,
    /^permissions/u,
    /^sandbox/u,
  ]);
  await openGroup(page, "sandbox");
  await expect(names).toHaveCount(6);
  await expect(names.nth(4)).toContainText("enabled");
  await expect(names.nth(5)).toContainText("Add option");
  await groupButton(page, "sandbox").click();
  await expect(names).toHaveCount(4);
  await sheet(page).getByRole("radio", { name: "All 5" }).click();
  await expect(names).toHaveCount(5);
  const search = sheet(page).getByRole("textbox", { name: "Search options" });
  await search.fill("session starts");
  await expect(names).toHaveText([/^model/u]);
  await search.fill("allow");
  await expect(names).toHaveText([/^permissions/u, /^allow/u]);
});

test("a table starts sorted, a click on a column sorts by it, and the arrow keys follow the agents' order", async ({
  cli,
  page,
}) => {
  await openClaude(cli, page);
  const rows = sheet(page).getByRole("tabpanel").getByRole("listitem");
  const column = (name: RegExp) =>
    sheet(page).getByRole("tabpanel").getByRole("button", { name });
  await expect(column(/^Option/u)).toHaveAccessibleName("Option sorted up");
  await expect(rows).toHaveText([
    /^env/u,
    /^model/u,
    /^permissions/u,
    /^sandbox/u,
  ]);
  await column(/^Option/u).click();
  await expect(rows).toHaveText([
    /^sandbox/u,
    /^permissions/u,
    /^model/u,
    /^env/u,
  ]);
  await column(/^Last change/u).click();
  await expect(rows).toHaveText([
    /^permissions/u,
    /^model/u,
    /^env/u,
    /^sandbox/u,
  ]);

  await showTab(page, "History");
  await expect(rows).toContainText(["CLAUDE.md", "permissions", "model"]);
  await column(/^When/u).click();
  await expect(rows).toContainText(["model", "permissions", "CLAUDE.md"]);

  // The agents behind the open one sort too.
  const agents = page.getByRole("table", { name: "Agents" });
  await agents.getByRole("button", { exact: true, name: "Agent" }).click();
  await agents.getByRole("button", { name: "Agent sorted up" }).click();
  await expect(title(page, "Claude Code")).toBeVisible();
  const names = agents.locator("tbody").getByRole("row");
  await expect(names.nth(0)).toContainText("Universal");
  await page.keyboard.press("ArrowUp");
  await expect(title(page, "Codex")).toBeVisible();
  await page.keyboard.press("Escape");
  // An agent with no changes yet counts as the oldest, and a dash comes last both ways.
  await agents.getByRole("button", { name: /^Last change/u }).click();
  await expect(names.nth(0)).toContainText("Claude Code");
  await expect(names.nth(2)).toContainText("No changes yet");
  await expect(names.nth(-1)).toContainText("Devin");
  await agents.getByRole("button", { name: /^Last change/u }).click();
  await expect(names.nth(0)).toContainText("No changes yet");
  await expect(names.nth(3)).toContainText("Claude Code");
  await expect(names.nth(-1)).toContainText("Devin");
});

test("a group is added, and an option in it, by the names as they were typed", async ({
  cli,
  page,
}) => {
  await openClaude(cli, page);
  const made = group("my.group");
  const add = ["agent", "set", "claude-code", "--", "my.group"];
  cli.register(add, { events: [claudeWithMore(made)] });
  cli.register(["agent", "show", "claude-code"], {
    events: [claudeWithMore(made)],
  });
  const form = sheet(page).getByRole("form", { name: "New option" });
  const name = form.getByRole("textbox", { name: "Option" });
  await sheet(page).getByRole("button", { name: "Add option" }).click();
  await name.fill("my.group");
  await form.getByRole("button", { name: "Type of the value: Text" }).click();
  await page.getByRole("menuitem", { name: "Group" }).click();
  await expect(form.getByRole("textbox", { name: "Value" })).toHaveCount(0);
  await form.getByRole("button", { name: "Add" }).click();

  // It shows open, with a row that adds to it.
  await expect(groupButton(page, "my.group")).toHaveAttribute(
    "aria-expanded",
    "true"
  );
  const inside = ["agent", "set", "claude-code", "--in=my.group", "--", " a.b"];
  cli.register(inside, { events: [claudeWithMore(made)] });
  await sheet(page).getByRole("button", { name: "Add option" }).first().click();
  await name.fill(" a.b");
  await form.getByRole("textbox", { name: "Value" }).fill("x");
  await name.press("Enter");
  await expect(form).toHaveCount(0);
  expect(cli.stdins).toEqual([
    { args: add, text: "{}" },
    { args: inside, text: '"x"' },
  ]);
});

test("what goes against the schema has a triangle and is saved all the same", async ({
  cli,
  page,
}) => {
  const odd = claudeWithMore(
    {
      listed: true,
      path: ["sandbox", "retries"],
      set: true,
      type: "integer",
      value: "many",
      warning: "takes a whole number",
    },
    {
      listed: false,
      path: ["modle"],
      set: true,
      type: "any",
      value: "opus",
      warning: "is not in the schema",
    }
  );
  await openClaude(cli, page, odd);
  const rows = sheet(page).getByRole("tabpanel").getByRole("listitem");
  const modle = rows.filter({ hasText: "modle" });
  await expect(modle).toContainText("is not in the schema");
  await expect(rows.filter({ hasText: "sandbox" })).toContainText(
    "not in the schema"
  );
  await openGroup(page, "sandbox");
  await expect(rows.filter({ hasText: "retries" })).toContainText(
    "takes a whole number"
  );
  const set = ["agent", "set", "claude-code", "--in=sandbox", "--", "retries"];
  cli.register(set, { events: [odd] });
  const retries = sheet(page).getByRole("textbox", {
    name: "sandbox › retries",
  });
  await retries.fill("a few");
  await retries.press("Enter");
  await expect(toasts(page).getByText("Saved to")).toBeVisible();
  expect(cli.stdins).toEqual([{ args: set, text: '"a few"' }]);
});

test("Create file makes the file, empty, and opens it in the editor", async ({
  cli,
  page,
}) => {
  const path = "/home/me/.claude-code/CLAUDE.md";
  const written = claudeWrote("", "hash-empty");
  await openClaude(cli, page, {
    ...written,
    instructions: written.instructions.map((file) =>
      file.path === path ? { ...file, exists: false, hash: "absent" } : file
    ),
  });
  await showTab(page, "Instructions");
  const write = ["agent", "write", "claude-code", path, "--base", "absent"];
  const writing = cli.register(write, { events: [written], holdAfter: 0 });
  const create = sheet(page).getByRole("button", { name: "Create file" });
  await create.click();
  await writing.started;
  await expect(create).toBeDisabled();
  await expect(create).toHaveAttribute("aria-busy", "true");
  writing.release();
  await expect
    .poll(() => cli.editorOpens)
    .toEqual([{ agent: "claude-code", editor: { kind: "system" }, path }]);
  expect(cli.stdins).toEqual([{ args: write, text: "" }]);
});

test("Universal lists the agents that read its instructions, and a switch changes one", async ({
  cli,
  page,
}) => {
  await openAgents(cli, page, "/#/agents/universal");
  await showTab(page, "Instructions");
  await expect(sheet(page).getByLabel("Content of AGENTS.md")).toContainText(
    "**metric**"
  );
  cli.register(["agent", "universal", "codex", "off"], {
    events: [
      {
        ...codexAgent,
        universal: codexAgent.universal && {
          ...codexAgent.universal,
          reads: false,
        },
      },
    ],
  });
  cli.register(["agent", "show", "universal"], {
    events: [
      {
        ...universalAgent,
        readers: universalAgent.readers.map((r) => ({
          ...r,
          universal: { ...r.universal, reads: false },
        })),
      },
    ],
  });
  const codex = sheet(page).getByRole("switch", { name: "Codex" });
  await expect(codex).toBeChecked();
  await codex.click();
  await expect(
    toasts(page).getByText("Codex no longer reads the universal instructions")
  ).toBeVisible();
  await expect(codex).not.toBeChecked();
});

test("a switch that would replace an agent's file asks first", async ({
  cli,
  page,
}) => {
  await openAgents(cli, page, "/#/agents/universal");
  await showTab(page, "Instructions");
  await expect(
    sheet(page).getByText("Already reads ~/.gemini/GEMINI.md")
  ).toBeVisible();
  const gemini = sheet(page).getByRole("switch", { name: "Gemini CLI" });
  const confirm = page.getByRole("alertdialog", {
    name: "Replace GEMINI.md?",
  });
  await gemini.click();
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(confirm).toBeHidden();
  await expect(gemini).not.toBeChecked();

  const reading = {
    ...geminiAgent,
    universal: geminiAgent.universal && {
      ...geminiAgent.universal,
      reads: true,
      replaces: false,
    },
  };
  cli.register(["agent", "universal", "gemini-cli", "on", "--replace"], {
    events: [reading],
  });
  await gemini.click();
  await confirm.getByRole("button", { name: "Replace" }).click();
  await expect(
    toasts(page).getByText("Gemini CLI now reads the universal instructions")
  ).toBeVisible();
  await expect(toasts(page).getByRole("button", { name: "Undo" })).toBeHidden();
  expect(later(cli)).toEqual([
    ["agent", "universal", "gemini-cli", "on", "--replace", "--json"],
  ]);
});

test("Universal has a prompt to copy into any other agent", async ({
  cli,
  context,
  page,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openAgents(cli, page, "/#/agents/universal");
  await showTab(page, "Instructions");
  await sheet(page).getByRole("button", { name: "Copy prompt" }).click();
  await expect(sheet(page).getByText("Copied")).toBeAttached();
  expect(
    await page.evaluate(async () => await navigator.clipboard.readText())
  ).toContain("~/.agents/AGENTS.md");
});

test("a configuration file that does not parse says where, and opens in the editor", async ({
  cli,
  page,
}) => {
  await openAgents(cli, page, "/#/agents/codex");
  await showTab(page, "Config");
  await expect(sheet(page).getByRole("note")).toContainText(
    "Line 2, column 1 is not valid TOML."
  );
  await sheet(page).getByRole("button", { name: "Open in editor" }).click();
  await expect
    .poll(() => cli.editorOpens)
    .toEqual([
      {
        agent: "codex",
        editor: { kind: "system" },
        path: "/home/me/.codex/config.toml",
      },
    ]);
});

test("the path of a file of the agent opens it in the editor", async ({
  cli,
  page,
}) => {
  await openClaude(cli, page);
  const path = (name: string) =>
    sheet(page).getByRole("link", { name: `~/.claude-code/${name}` });

  await showTab(page, "Config");
  await path("settings.json").click();
  await showTab(page, "Instructions");
  await path("CLAUDE.md").click();

  await expect
    .poll(() => cli.editorOpens)
    .toEqual(
      ["settings.json", "CLAUDE.md"].map((name) => ({
        agent: "claude-code",
        editor: { kind: "system" },
        path: `/home/me/.claude-code/${name}`,
      }))
    );
});

test("History says who changed an option, by filter, with the lines of a file and Undo", async ({
  cli,
  page,
}) => {
  await openClaude(cli, page);
  await sheet(page).getByRole("tab", { name: "History" }).click();
  const changes = sheet(page).getByRole("listitem");
  await expect(changes).toHaveCount(3);
  await expect(changes.first()).toContainText("CLAUDE.md+1−1");
  // The row stays where it is as its lines open under it.
  const change = changes.first().getByRole("button", { name: "CLAUDE.md" });
  await settled(sheet(page));
  const closed = await change.boundingBox();
  await change.click();
  await expect(
    sheet(page).getByRole("region", { name: "Changes of CLAUDE.md" })
  ).toContainText("very");
  expect(await change.boundingBox()).toEqual(closed);

  await sheet(page).getByRole("button", { name: "Filter Who" }).click();
  await page.getByRole("checkbox", { name: "You" }).click();
  await page.keyboard.press("Escape");
  await expect(changes).toHaveCount(1);
  await expect(changes).toContainText("Outside agentx");
  await expect(changes.getByTitle("− Edit")).toBeVisible();
  cli.register(
    ["agent", "set", "claude-code", "--in=permissions", "--", "allow"],
    {
      events: [claudeWith(["permissions", "allow"], ["Read", "Edit"])],
    }
  );
  await changes.hover();
  await changes.getByRole("button", { name: "Undo" }).click();
  await expect(toasts(page).getByText("Saved to")).toBeVisible();
  expect(cli.stdins.map((s) => s.text)).toEqual(['["Read","Edit"]']);

  // The change is no longer the last word, so its row goes back to what it brought.
  await changes.hover();
  await expect(changes.getByRole("button", { name: "Restore" })).toBeVisible();
});

test("choosing Copy converts the skills already there, and the control follows the next inventory", async ({
  cli,
  page,
}) => {
  await openAgents(cli, page, "/#/agents/cursor");
  const control = sheet(page).getByRole("radiogroup", { name: "Installed as" });
  const copy = control.getByRole("radio", { name: "Copy" });
  const placement = cli.register(
    ["config", "placement", "cursor", "copy", "--convert"],
    {
      events: [
        { type: "settings" },
        {
          ok: true,
          summary: "cursor now places copies, 2 skills converted, 1 skipped",
          type: "result",
        },
      ],
      holdAfter: 0,
    }
  );

  await copy.click();
  await placement.started;
  await expect(control).toHaveAttribute("aria-busy", "true");
  await expect(copy).toBeDisabled();
  // The control shows the inventory's placement until the next inventory arrives.
  await expect(control.getByRole("radio", { name: "Symlink" })).toBeChecked();
  placement.release();
  await expect(
    toasts(page).getByText(
      "Converted 2 skills in Cursor to copies. Kept 1 edited copy"
    )
  ).toBeVisible();
  await cli.serveEmit([
    {
      ...withFiles,
      configurations: withFiles.configurations.map((c) =>
        c.id === "cursor" ? { ...c, placement: "copy" } : c
      ),
      scan_counter: 2,
    },
  ]);
  await expect(copy).toBeChecked();
  await expect(control).not.toHaveAttribute("aria-busy");

  // An agent that reads Universal's folder has no placement of its own.
  await row(page, "Codex").click({ position: { x: 100, y: 10 } });
  await expect(title(page, "Codex")).toBeVisible();
  await expect(control).toHaveCount(0);
});

test("a tab with nothing to show says so, and Universal has only the tabs that apply to it", async ({
  cli,
  page,
}) => {
  await openAgents(cli, page, "/#/agents/devin");
  await showTab(page, "Config");
  const unknown = sheet(page).getByText(
    "agentx does not know where Devin keeps its options"
  );
  await expect(unknown).toBeVisible();

  await row(page, "Universal").click({ position: { x: 100, y: 10 } });
  await expect(sheet(page).getByRole("tab")).toHaveText([
    "Skills7",
    "Instructions",
    "History",
  ]);
  await expect(
    sheet(page).getByRole("table", { name: "Skills" })
  ).toBeVisible();

  // The tab comes back with an agent that has it.
  await row(page, "Devin").click({ position: { x: 100, y: 10 } });
  await expect(unknown).toBeVisible();
});

test("an agent that keeps options in its app says so, under those of its file", async ({
  cli,
  page,
}) => {
  await openAgents(cli, page, "/#/agents/cursor");
  await showTab(page, "Config");
  const inApp = sheet(page).getByText(
    "Other options are set and kept in the Cursor app"
  );
  await expect(inApp).toBeVisible();

  await row(page, "Claude Code").click({ position: { x: 100, y: 10 } });
  await expect(sheet(page).getByLabel("Search options")).toBeVisible();
  await expect(inApp).toHaveCount(0);
});

test("an agent that keeps instructions in the user's account says so, beside its files", async ({
  cli,
  page,
}) => {
  await openAgents(cli, page, "/#/agents/cursor");
  await showTab(page, "Instructions");
  const account = sheet(page).getByText(
    "Your User Rules are in your Cursor account"
  );
  await expect(account).toBeVisible();

  cli.register(["agent", "show", "cursor"], { events: [cursorWithRule] });
  await cli.serveEmit([
    {
      ...withFiles,
      configurations: withFiles.configurations.map((c) =>
        c.id === "cursor" && c.files
          ? {
              ...c,
              files: {
                ...c.files,
                instructions: cursorWithRule.instructions.map((f) => f.path),
              },
            }
          : c
      ),
      scan_counter: 2,
    },
  ]);
  await expect(sheet(page).getByText("Be brief.")).toBeVisible();
  await expect(account).toBeVisible();
});

test("Remove confirms with the directory, runs config remove and closes the agent", async ({
  cli,
  page,
}) => {
  await openAgents(cli, page, "/#/agents/cursor");
  await expect(title(page, "Cursor")).toBeVisible();
  const args = ["config", "remove", "cursor", "--yes"];
  await expect(
    row(page, "Universal").getByRole("button", { name: /^Remove/u })
  ).toHaveCount(0);
  await sheet(page).getByRole("button", { name: "Remove Cursor" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Remove Cursor?" });
  await expect(dialog).toContainText("/home/me/.cursor");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(title(page, "Cursor")).toBeVisible();
  expect(later(cli)).toEqual([]);

  cli.register(args, {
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
  await sheet(page).getByRole("button", { name: "Remove Cursor" }).click();
  await dialog.getByRole("button", { name: "Remove" }).click();
  await expect(toasts(page).getByRole("listitem")).toContainText(
    "A ref moved before the mutation changed anything, so nothing was changed. Remove it again."
  );

  cli.register(args, {
    events: [
      {
        id: "cursor",
        name: "Cursor",
        path: "/home/me/.cursor",
        type: "config_removal",
      },
      { type: "settings" },
    ],
  });
  await sheet(page).getByRole("button", { name: "Remove Cursor" }).click();
  await dialog.getByRole("button", { name: "Remove" }).click();
  await expect(toasts(page).getByText("Removed Cursor")).toBeVisible();
  await expect(sheet(page)).toHaveCount(0);
  await cli.serveEmit([
    {
      ...inventory,
      configurations: inventory.configurations.filter((c) => c.id !== "cursor"),
      scan_counter: 9,
    },
  ]);
  await expect(row(page, "Cursor")).toHaveCount(0);
});

test("another screen hides the open agent, and coming back shows it in its place, with no slide", async ({
  cli,
  page,
}) => {
  registerShowReads(cli);
  await openAgents(cli, page);
  await page.getByRole("button", { exact: true, name: "Claude Code" }).click();
  await expect(title(page, "Claude Code")).toBeVisible();
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "MCPs" })
    .click();
  await expect(page).toHaveURL(/#\/servers$/u);
  await expect(sheet(page)).toHaveCount(0);
  expect(await entrancesOnReturn(page, "[role=dialog]")).toEqual([]);
  await expect(title(page, "Claude Code")).toBeVisible();

  // Back again closes the agent: a click on it is no click on the page, which would close it too.
  await page.getByRole("button", { exact: true, name: "Back" }).click();
  await expect(sheet(page)).toHaveCount(0);
  await page.getByRole("button", { exact: true, name: "Forward" }).click();
  await expect(title(page, "Claude Code")).toBeVisible();
});

test("the agent's skills, servers and plugins are listed, and each row opens its own page", async ({
  cli,
  page,
}) => {
  registerShowReads(cli);
  await openAgents(cli, page);
  const tab = (name: string) => sheet(page).getByRole("tab", { name });
  const rowsOf = (name: string) =>
    sheet(page).getByRole("table", { name }).getByRole("row");
  const openRow = async (of: string, name: string) => {
    await page.goto("/#/agents/claude-code");
    await tab(of).click();
    await rowsOf(of)
      .filter({ hasText: name })
      .click({ position: { x: 300, y: 10 } });
    await expect(sheet(page)).toHaveCount(0);
  };

  // The MCPs screen is filtered to an agent without the server that is opened.
  await row(page, "Cursor").getByTitle("1 MCP").click();
  const servers = page.getByRole("table", { name: "MCPs" });
  await expect(servers.getByRole("row")).toHaveCount(2);
  await openRow("MCPs", "filesystem");
  await expect(
    servers.getByRole("row", { exact: true, name: "filesystem" })
  ).toBeInViewport();

  await openRow("Skills", "pdf-letters");
  await expect(
    page.getByRole("heading", { level: 1, name: "pdf-letters" })
  ).toBeVisible();

  await openRow("Plugins", "acme-tools");
  await expect(
    page.getByRole("heading", { level: 1, name: "acme-tools" })
  ).toBeVisible();

  await page.goto("/#/agents/claude-code");
  await tab("Skills").click();
  await expect(rowsOf("Skills")).toHaveText([
    "Skillsorted upDescriptionFrom",
    /^commit-helper.*acme-tools plugin$/u,
    /^gone.*zeta\/tools$/u,
    /^pdf.*acme\/skills$/u,
    /^pdf-letters.*This machine$/u,
    /^release-notes.*This machine$/u,
  ]);
});
