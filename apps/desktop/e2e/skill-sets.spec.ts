// Sets on the Skills screen: dragging skills onto one in the sidebar, the set a route opens, the
// picker of the detail pane, several skills at once, the menu of an open set and the sets of a new
// skill. Every change is one `agentx set` command, and shows with the inventory that follows it.
import type { Locator, Page } from "@playwright/test";

import type { SkillSet } from "#/cli/events.gen.ts";

import {
  ADD_LINK,
  addedEvents,
  createdEvents,
  inventoryAfter,
  inventoryAfterAdd,
  NEW_SKILL,
  sourceSkillEvents,
} from "./fixtures/skill-create.ts";
import { filesOf, inventory, registerShowReads } from "./fixtures/skills.ts";
import { expect, test } from "./harness/cli.ts";
import type { MockCli } from "./harness/cli.ts";
import { paintedFrames, recordFrames } from "./harness/frames.ts";
import {
  openCreateSkillDialog,
  skillsHeader,
} from "./harness/skills-header.ts";

const PDF = "skill:h-pdf";
const LETTERS = "skill:h-letters";
const REVIEW = "skill:h-review";
const NOTES = "skill:h-notes";

const clientWork: SkillSet = {
  color: "blue",
  name: "Client work",
  skills: [LETTERS, NOTES],
};
const writing: SkillSet = { color: "red", name: "Writing", skills: [LETTERS] };
const sets = [clientWork, writing];

const list = (page: Page) => page.getByRole("navigation", { name: "Skills" });
const row = (page: Page, name: string) =>
  list(page).getByRole("button", { exact: true, name });
const main = (page: Page) => page.getByRole("navigation", { name: "Main" });
const setItem = (page: Page, name: string) =>
  main(page).getByRole("list", { name: "Sets" }).getByRole("link", { name });
const title = (page: Page, name: string) =>
  page.getByRole("heading", { exact: true, level: 1, name }).first();
const pane = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Skill details" })
    .getByRole("article", { name });
const toasts = (page: Page) => page.getByRole("region", { name: /^Messages/u });

/** The `agentx set` command lines that ran. */
const setCommands = (cli: MockCli) =>
  cli.commands
    .filter((line) => line[0] === "set")
    .map((line) => line.filter((arg) => arg !== "--json"));

const openSkills = async (cli: MockCli, page: Page, route = "/#/skills") => {
  cli.onServeStart({ events: [{ ...inventory, sets }] });
  registerShowReads(cli);
  cli.answersRefreshes = false;
  await page.goto(route);
  await expect(row(page, "pdf-letters")).toBeVisible();
};

let scans = 1;

/** Lets `args` run, and answers the scan that follows with the sets as `after` has them. */
const change = async (
  cli: MockCli,
  args: string[],
  after: SkillSet[],
  act: () => Promise<void>
) => {
  const name = args[args.indexOf("--") + 1] ?? "";
  const changed = after.find((s) => s.name === name);
  cli.register(args, {
    events: [
      {
        color: changed?.color ?? "blue",
        name,
        skills: (changed?.skills ?? []).map((id) => ({ id, name: id })),
        type: "set",
      },
    ],
  });
  const before = cli.serveRequests.length;
  await act();
  await expect.poll(() => cli.serveRequests.length).toBeGreaterThan(before);
  scans += 1;
  await cli.serveEmit([
    { ...inventory, scan_counter: scans, sets: after },
    { request_id: cli.requestIds.at(-1) ?? "", type: "refresh_complete" },
  ]);
};

const centerOf = async (target: Locator) => {
  const box = await target.boundingBox();
  if (box === null) {
    throw new Error("the element is not shown");
  }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

/** Presses `from` and moves the pointer over `to`, with the button still down. */
const dragOver = async (page: Page, from: Locator, to: Locator) => {
  const start = await centerOf(from);
  const end = await centerOf(to);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 5 });
};

test("a skill dragged onto a set is added with the inventory that follows, and Undo takes it out", async ({
  cli,
  page,
}) => {
  await openSkills(cli, page);
  await row(page, "review").click();
  await expect(pane(page, "review")).toBeVisible();

  // Escape gives the drag up, and letting go of the button then selects nothing.
  await dragOver(page, row(page, "pdf"), setItem(page, "Client work"));
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(pane(page, "review")).toBeVisible();

  await dragOver(page, row(page, "pdf"), setItem(page, "Client work"));
  const added = [{ ...clientWork, skills: [LETTERS, NOTES, PDF] }, writing];
  await change(
    cli,
    ["set", "add", "--", "Client work", PDF],
    added,
    async () => {
      await page.mouse.up();
    }
  );
  await expect(toasts(page)).toContainText("Added pdf to Client work");
  await expect(setItem(page, "Client work")).toContainText("3");
  await expect(pane(page, "review")).toBeVisible();

  await change(
    cli,
    ["set", "remove", "--", "Client work", PDF],
    sets,
    async () => {
      await toasts(page).getByRole("button", { name: "Undo" }).click();
    }
  );
  await expect(toasts(page)).toContainText("Removed pdf from Client work");
  expect(setCommands(cli)).toHaveLength(2);
});

test("a source's header dropped on New set names a set of its skills and opens it", async ({
  cli,
  page,
}) => {
  await openSkills(cli, page);
  await dragOver(
    page,
    list(page).getByRole("button", { name: /^acme\/skills/u }),
    main(page).getByRole("button", { name: "New set" })
  );
  await page.mouse.up();
  await page.keyboard.type(" Reading ");
  await change(
    cli,
    ["set", "create", "--", "Reading", PDF, REVIEW],
    [
      clientWork,
      { color: "teal", name: "Reading", skills: [PDF, REVIEW] },
      writing,
    ],
    async () => {
      await page.keyboard.press("Enter");
    }
  );
  await expect(title(page, "Reading")).toBeVisible();
  await expect(setItem(page, "Reading")).toHaveAttribute(
    "aria-current",
    "page"
  );
  await expect(pane(page, "pdf")).toBeVisible();
});

test("a name left by a click elsewhere makes the set and stays where the click went", async ({
  cli,
  page,
}) => {
  await openSkills(cli, page);
  await main(page).getByRole("button", { name: "New set" }).click();
  await page.keyboard.type("Reading");
  await change(
    cli,
    ["set", "create", "--", "Reading"],
    [clientWork, { color: "teal", name: "Reading", skills: [] }, writing],
    async () => {
      await row(page, "review").click();
    }
  );
  await expect(setItem(page, "Reading")).toBeVisible();
  await expect(title(page, "Skills")).toBeVisible();
  await expect(pane(page, "review")).toBeVisible();
});

test("the open set is the route: a tag keeps its skill, back and other screens return to it, Skills leaves it", async ({
  cli,
  page,
}) => {
  await openSkills(cli, page);
  await setItem(page, "Client work").click();
  await expect(title(page, "Client work")).toBeVisible();
  await expect(page.getByLabel("2 skills")).toBeVisible();
  await page.goBack();
  await expect(row(page, "pdf")).toBeVisible();

  await row(page, "notes").scrollIntoViewIfNeeded();
  await list(page)
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { exact: true, name: "notes" }) })
    .getByRole("button", { name: "Open set Client work" })
    .click();
  await expect(title(page, "Client work")).toBeVisible();
  await expect(pane(page, "notes")).toBeVisible();

  await main(page).getByRole("link", { name: "Agents" }).click();
  const skills = main(page).getByRole("link", { exact: true, name: "Skills" });
  await skills.click();
  await expect(title(page, "Client work")).toBeVisible();
  await expect(pane(page, "notes")).toBeVisible();
  await skills.click();
  await expect(title(page, "Skills")).toBeVisible();
  await expect(pane(page, "notes")).toBeVisible();
});

test("the detail pane's picker makes a set of a new name with the skill in it", async ({
  cli,
  page,
}) => {
  await openSkills(cli, page, "/#/skills/pdf");
  await pane(page, "pdf").getByRole("button", { name: "Add to set" }).click();
  await page.getByRole("textbox", { name: "Find or create a set" }).fill("Tax");
  await change(
    cli,
    ["set", "create", "--", "Tax", PDF],
    [clientWork, { color: "teal", name: "Tax", skills: [PDF] }, writing],
    async () => {
      // A second Enter, before the set shows, makes nothing more.
      await page.keyboard.press("Enter");
      await page.keyboard.press("Enter");
    }
  );
  await expect(page.getByRole("checkbox", { name: "Tax" })).toBeChecked();
  expect(setCommands(cli)).toHaveLength(1);
  await page.keyboard.press("Escape");
  await expect(
    pane(page, "pdf").getByRole("button", { name: "Open set Tax" })
  ).toBeVisible();
});

test("the picked skills go into a set together, and out of the open one", async ({
  cli,
  page,
}) => {
  await openSkills(cli, page);
  const bar = page.getByRole("toolbar", { name: "Selected skills" });
  await row(page, "pdf").click({ modifiers: ["ControlOrMeta"] });
  await expect(bar).toContainText("1 selected");
  // A click alone opens the skill and clears the picks.
  await row(page, "pdf").click();
  await expect(bar).toBeHidden();
  await row(page, "pdf").click({ modifiers: ["ControlOrMeta"] });
  await row(page, "review").click({ modifiers: ["ControlOrMeta"] });
  await expect(row(page, "review")).toHaveAccessibleDescription(/^Selected\./u);
  await expect(bar).toContainText("2 selected");
  await bar.getByRole("button", { name: "Add to set" }).click();
  const added = [
    { ...clientWork, skills: [LETTERS, NOTES, PDF, REVIEW] },
    writing,
  ];
  await change(
    cli,
    ["set", "add", "--", "Client work", PDF, REVIEW],
    added,
    async () => {
      await page.getByRole("checkbox", { name: "Client work" }).click();
    }
  );
  await expect(toasts(page)).toContainText("Added 2 skills to Client work");
  await page.keyboard.press("Escape");
  await expect(bar).toBeHidden();

  await setItem(page, "Client work").click();
  await row(page, "pdf").click({ modifiers: ["ControlOrMeta"] });
  await row(page, "review").click({ modifiers: ["ControlOrMeta"] });
  await change(
    cli,
    ["set", "remove", "--", "Client work", PDF, REVIEW],
    sets,
    async () => {
      await bar.getByRole("button", { name: "Remove from set" }).click();
    }
  );
  await expect(row(page, "pdf")).toBeHidden();
  await expect(bar).toBeHidden();
});

test("the menu renames the open set, which stays open, and Undo makes a deleted one again", async ({
  cli,
  page,
}) => {
  await openSkills(cli, page, "/#/skills/notes?set=Client+work");
  const menu = page.getByRole("button", { name: "Set options" });
  await menu.click();
  // The arrows move in the menu alone.
  await page.keyboard.press("ArrowUp");
  await expect(pane(page, "notes")).toBeVisible();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await page.getByRole("textbox", { name: /^New name for/u }).fill("Clients");
  const renamed = { ...clientWork, name: "Clients" };
  cli.register(["set", "edit", "--name", "Clients", "--", "Client work"], {
    events: [{ color: "blue", name: "Clients", skills: [], type: "set" }],
  });
  await recordFrames(page, ["h1"]);
  await page.keyboard.press("Enter");
  await expect.poll(() => cli.serveRequests.length).toBeGreaterThan(0);
  scans += 1;
  await cli.serveEmit([
    { ...inventory, scan_counter: scans, sets: [renamed, writing] },
    { request_id: cli.requestIds.at(-1) ?? "", type: "refresh_complete" },
  ]);
  await expect(title(page, "Clients")).toBeVisible();
  // Every skill never shows between the two names.
  expect(await paintedFrames(page)).toEqual(["Client work", "Clients"]);

  await menu.click();
  await change(cli, ["set", "delete", "--", "Clients"], [writing], async () => {
    await page.getByRole("menuitem", { name: "Delete set" }).click();
  });
  await expect(title(page, "Skills")).toBeVisible();
  await expect(toasts(page)).toContainText("Deleted Clients. Its skills stay.");
  await change(
    cli,
    ["set", "create", "--color", "blue", "--", "Clients", LETTERS, NOTES],
    [renamed, writing],
    async () => {
      await toasts(page).getByRole("button", { name: "Undo" }).click();
    }
  );
  await expect(title(page, "Clients")).toBeVisible();
});

test("a new skill goes into the sets picked for it, in one update", async ({
  cli,
  page,
}) => {
  await openSkills(cli, page);
  await openCreateSkillDialog(page);
  const dialog = page.getByRole("dialog", { name: "Create skill" });
  await dialog.getByRole("textbox", { name: "Name" }).fill(NEW_SKILL);
  await dialog.getByRole("button", { name: "Writing" }).click();
  cli.register(["skill", "new", NEW_SKILL], { events: createdEvents });
  cli.register(["skill", "show", NEW_SKILL], { events: filesOf(NEW_SKILL) });
  cli.register(["set", "add", "--", "Writing", NEW_SKILL], {
    events: [{ color: "red", name: "Writing", skills: [], type: "set" }],
  });
  await dialog.getByRole("button", { exact: true, name: "Create" }).click();
  await expect.poll(() => cli.serveRequests.length).toBe(1);
  scans += 1;
  await cli.serveEmit([
    {
      ...inventoryAfter,
      scan_counter: scans,
      sets: [clientWork, { ...writing, skills: [LETTERS, "skill:h-standup"] }],
    },
    { request_id: cli.requestIds.at(-1) ?? "", type: "refresh_complete" },
  ]);
  await expect(dialog).toBeHidden();
  await expect(
    pane(page, NEW_SKILL).getByRole("button", { name: "Open set Writing" })
  ).toBeVisible();
});

test("Add in an open set puts the skills checked into it", async ({
  cli,
  page,
}) => {
  await openSkills(cli, page, "/#/skills/notes?set=Client+work");
  await skillsHeader(page).getByRole("button", { name: "Add" }).click();
  await page.getByRole("menuitem", { name: "Skills on this machine" }).click();
  const dialog = page.getByRole("dialog", { name: "Add to Client work" });
  const skill = (name: string) =>
    dialog.getByRole("checkbox", { name: new RegExp(`^${name}`, "u") });
  // The skills it holds already are not offered.
  await expect(skill("review")).toBeVisible();
  await expect(skill("notes")).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Add" })).toBeDisabled();

  await skill("review").click();
  const search = dialog.getByRole("searchbox", { name: "Search skills" });
  await search.fill("convert PDF");
  await expect(dialog.getByRole("checkbox")).toHaveCount(1);
  await skill("pdf").click();
  const added = [
    { ...clientWork, skills: [LETTERS, NOTES, PDF, REVIEW] },
    writing,
  ];
  await change(
    cli,
    ["set", "add", "--", "Client work", PDF, REVIEW],
    added,
    async () => {
      await dialog.getByRole("button", { name: "Add 2" }).click();
    }
  );
  await expect(dialog).toBeHidden();
  await expect(toasts(page)).toContainText("Added 2 skills to Client work");
  await expect(row(page, "review")).toBeVisible();
});

test("skills installed from a link in an open set go into it, in one update", async ({
  cli,
  page,
}) => {
  await openSkills(cli, page, "/#/skills/notes?set=Client+work");
  await skillsHeader(page).getByRole("button", { name: "Add" }).click();
  await page.getByRole("menuitem", { name: "Skills from a link" }).click();
  await expect(page.getByRole("dialog")).toContainText("add to Client work");
  cli.register(["source", "skills", ADD_LINK], { events: sourceSkillEvents });
  await page.getByRole("textbox", { name: "Link to skills" }).fill(ADD_LINK);
  await page.keyboard.press("Enter");
  await page.getByText("docx", { exact: true }).click();
  await page.getByText("xlsx", { exact: true }).click();
  await page.getByRole("button", { name: "Next" }).click();
  cli.register(["skill", "add", ADD_LINK, "--name", "docx", "--name", "xlsx"], {
    events: addedEvents,
  });
  cli.register(["set", "add", "--", "Client work", "docx", "xlsx"], {
    events: [{ color: "blue", name: "Client work", skills: [], type: "set" }],
  });
  cli.register(["skill", "show", "docx"], { events: filesOf("docx") });
  await page.getByRole("button", { name: "Install 2" }).click();
  await expect.poll(() => cli.serveRequests.length).toBe(1);
  await expect(page.getByRole("dialog")).toBeVisible();
  const ids = inventoryAfterAdd.skills.flatMap((s) =>
    ["docx", "xlsx"].includes(s.name) ? [s.logical_id] : []
  );
  await cli.serveEmit([
    {
      ...inventoryAfterAdd,
      sets: [{ ...clientWork, skills: [LETTERS, NOTES, ...ids] }, writing],
    },
    { request_id: cli.requestIds.at(-1) ?? "", type: "refresh_complete" },
  ]);
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(title(page, "Client work")).toBeVisible();
  await expect(pane(page, "docx")).toBeVisible();
  expect(setCommands(cli)).toHaveLength(1);
});
