// Sets on the Skills screen: dragging skills onto one in the sidebar, the set a route opens, the
// picker of the detail pane, several skills at once, the menu of a set, its rename, the cross on a
// skill's pill and the sets of a new
// skill. Every change is one `agentx set` command, and shows with the inventory that follows it.
import type { Locator, Page } from "@playwright/test";

import type { SkillSet } from "#/cli/events.gen.ts";

import {
  createdEvents,
  inventoryAfter,
  NEW_SKILL,
} from "./fixtures/skill-create.ts";
import { filesOf, inventory, registerShowReads } from "./fixtures/skills.ts";
import { expect, test } from "./harness/cli.ts";
import type { MockCli } from "./harness/cli.ts";
import { paintedFrames, recordFrames } from "./harness/frames.ts";
import { openCreateSkillDialog } from "./harness/skills-header.ts";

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

/**
 * Lets `args` run, and answers the refresh that follows with the sets as `after` has them: a scan
 * after `set disable` and `set enable`, which move skills, and the sets alone after the others.
 */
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
  expect((cli.serveRequests.at(-1) ?? "").includes('"only":"sets"')).toBe(
    args[1] !== "disable" && args[1] !== "enable"
  );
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

for (const name of ["Plugins", "Client work"]) {
  test(`a drag over ${name} in the sidebar hovers nothing, also after Escape`, async ({
    cli,
    page,
  }) => {
    await openSkills(cli, page);
    const link = main(page).getByRole("link", { name });
    const hovered = main(page).locator(":is(a, button):hover");
    const dragging = page.locator("html[data-dragging]");
    await dragOver(page, row(page, "pdf"), link);
    await expect(dragging).toBeVisible();
    await expect(hovered).toHaveCount(0);

    // Escape gives the drag up, with the button still down.
    await page.keyboard.press("Escape");
    await expect(dragging).toHaveCount(0);
    const { x, y } = await centerOf(link);
    await page.mouse.move(x + 2, y);
    await expect(hovered).toHaveCount(0);
  });
}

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

test("the open set is the route: a pill keeps its skill, back returns to it, Skills leaves it from any screen", async ({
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
    .getByText("Client work", { exact: true })
    // The row's own hit area takes the click.
    .click({ force: true });
  await expect(title(page, "Skills")).toBeVisible();
  await pane(page, "notes")
    .getByRole("button", { name: "Open set Client work" })
    .click();
  await expect(title(page, "Client work")).toBeVisible();
  await expect(pane(page, "notes")).toBeVisible();

  const skills = main(page).getByRole("link", { exact: true, name: "Skills" });
  await main(page).getByRole("link", { name: "Sources" }).click();
  await skills.click();
  await expect(title(page, "Skills")).toBeVisible();
  await expect(pane(page, "notes")).toBeVisible();

  await setItem(page, "Client work").click();
  await expect(title(page, "Client work")).toBeVisible();
  await main(page).getByRole("link", { name: "Agents" }).click();
  await skills.click();
  await expect(title(page, "Skills")).toBeVisible();

  await setItem(page, "Client work").click();
  await expect(title(page, "Client work")).toBeVisible();
  await skills.click();
  await expect(title(page, "Skills")).toBeVisible();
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

test("a drag of a picked skill takes every picked one into the set", async ({
  cli,
  page,
}) => {
  await openSkills(cli, page);
  const picked = /^Selected\./u;
  await row(page, "pdf").click({ modifiers: ["ControlOrMeta"] });
  await expect(row(page, "pdf")).toHaveAccessibleDescription(picked);
  // A click alone opens the skill and clears the picks.
  await row(page, "pdf").click();
  await expect(row(page, "pdf")).not.toHaveAccessibleDescription(picked);

  await row(page, "pdf").click({ modifiers: ["ControlOrMeta"] });
  await row(page, "review").click({ modifiers: ["ControlOrMeta"] });
  await dragOver(page, row(page, "review"), setItem(page, "Client work"));
  await change(
    cli,
    ["set", "add", "--", "Client work", PDF, REVIEW],
    [{ ...clientWork, skills: [LETTERS, NOTES, PDF, REVIEW] }, writing],
    async () => {
      await page.mouse.up();
    }
  );
  await expect(toasts(page)).toContainText("Added 2 skills to Client work");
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

test("the button by an open set disables it, and the set's menu in the sidebar enables it again", async ({
  cli,
  page,
}) => {
  await openSkills(cli, page, "/#/skills?set=Client+work");
  const off = { ...clientWork, disabled: true };
  await change(
    cli,
    ["set", "disable", "--", "Client work"],
    [off, writing],
    async () => {
      await page.getByRole("button", { exact: true, name: "Disable" }).click();
    }
  );
  await expect(toasts(page)).toContainText("Disabled Client work");
  await expect(
    page.getByRole("button", { exact: true, name: "Enable" })
  ).toBeVisible();
  await expect(setItem(page, "Client work")).toHaveAccessibleDescription(
    "Disabled"
  );

  await setItem(page, "Client work").click({ button: "right" });
  await change(cli, ["set", "enable", "--", "Client work"], sets, async () => {
    await page.getByRole("menuitem", { name: "Enable set" }).click();
  });
  await expect(toasts(page)).toContainText("Enabled Client work");
  await expect(
    page.getByRole("button", { exact: true, name: "Disable" })
  ).toBeVisible();
});

test("Undo makes a deleted set that was disabled again, disabled", async ({
  cli,
  page,
}) => {
  await openSkills(cli, page);
  const off = { ...writing, disabled: true };
  scans += 1;
  await cli.serveEmit([
    { ...inventory, scan_counter: scans, sets: [clientWork, off] },
  ]);
  await setItem(page, "Writing").click({ button: "right" });
  await change(
    cli,
    ["set", "delete", "--", "Writing"],
    [clientWork],
    async () => {
      await page.getByRole("menuitem", { name: "Delete set" }).click();
    }
  );
  await expect(toasts(page)).toContainText(
    "Deleted Writing. Its skills stay disabled."
  );
  await change(
    cli,
    ["set", "create", "--color", "red", "--disabled", "--", "Writing", LETTERS],
    [clientWork, off],
    async () => {
      await toasts(page).getByRole("button", { name: "Undo" }).click();
    }
  );
  await expect(setItem(page, "Writing")).toHaveAccessibleDescription(
    "Disabled"
  );
  await expect(list(page).getByTitle("Writing, disabled")).toBeVisible();
});

test("a set is renamed by a double click on it in the sidebar", async ({
  cli,
  page,
}) => {
  await openSkills(cli, page);
  await setItem(page, "Client work").dblclick();
  const field = page.getByRole("textbox", { name: "New name for Client work" });
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("Client work");
  await page.keyboard.press("Escape");
  await expect(setItem(page, "Client work")).toBeVisible();
});

test("the dot of a set being renamed opens the colors, and the one picked is saved with the name", async ({
  cli,
  page,
}) => {
  await openSkills(cli, page);
  const field = page.getByRole("textbox", { name: "New name for Client work" });
  const dot = main(page).getByRole("button", { name: "Color" });
  const swatches = page.getByRole("menu").getByRole("menuitemradio");
  const pick = async (name: string) => {
    await dot.click();
    await page.getByRole("menuitemradio", { name }).click();
    await expect(swatches).toHaveCount(0);
    await expect(field).toBeFocused();
  };

  // Escape closes the colors first, then gives up the name and the color.
  await setItem(page, "Client work").dblclick();
  await field.fill("Clients");
  await dot.click();
  await expect(swatches).toHaveCount(10);
  await page.keyboard.press("Escape");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("Clients");
  await pick("Pink");
  await page.keyboard.press("Escape");
  await expect(setItem(page, "Client work")).toBeVisible();
  expect(setCommands(cli)).toEqual([]);

  // A color alone is saved too, by a click elsewhere with the colors still open.
  await setItem(page, "Client work").dblclick();
  await pick("Pink");
  await dot.click();
  await expect(swatches).toHaveCount(10);
  const pink = { ...clientWork, color: "pink" as const };
  await change(
    cli,
    ["set", "edit", "--color", "pink", "--", "Client work"],
    [pink, writing],
    async () => {
      await title(page, "Client work").click();
    }
  );
  await expect(setItem(page, "Client work")).toBeVisible();

  await setItem(page, "Client work").dblclick();
  await pick("Teal");
  await field.fill("Clients");
  await change(
    cli,
    [
      "set",
      "edit",
      "--name",
      "Clients",
      "--color",
      "teal",
      "--",
      "Client work",
    ],
    [{ ...clientWork, color: "teal", name: "Clients" }, writing],
    async () => {
      await page.keyboard.press("Enter");
    }
  );
  await expect(setItem(page, "Clients")).toBeVisible();
});

test("a right-click on a set in the sidebar opens its menu, and opens no set", async ({
  cli,
  page,
}) => {
  await openSkills(cli, page);
  await setItem(page, "Writing").click({ button: "right" });
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem")).toHaveText([
    "Rename",
    "Disable set",
    "Delete set",
  ]);
  await expect(menu.getByRole("menuitemradio", { name: "Red" })).toBeChecked();
  await expect(title(page, "Skills")).toBeVisible();

  await menu.getByRole("menuitem", { name: "Rename" }).click();
  await expect(menu).toBeHidden();
  await expect(
    page.getByRole("textbox", { name: "New name for Writing" })
  ).toBeFocused();
  await page.keyboard.press("Escape");

  await setItem(page, "Writing").click({ button: "right" });
  await change(
    cli,
    ["set", "delete", "--", "Writing"],
    [clientWork],
    async () => {
      await menu.getByRole("menuitem", { name: "Delete set" }).click();
    }
  );
  await expect(setItem(page, "Writing")).toHaveCount(0);
});

test("the cross on a set's pill takes the skill out of it, and moves nothing as it shows", async ({
  cli,
  page,
}) => {
  await openSkills(cli, page);
  await row(page, "pdf-letters").click();
  const setsOf = pane(page, "pdf-letters").getByRole("region", {
    name: "Sets",
  });
  const pill = setsOf.getByRole("button", { name: "Open set Writing" });
  const cross = setsOf.getByRole("button", { name: "Remove from Writing" });
  await expect(cross).toHaveCSS("opacity", "0");
  const before = await pill.boundingBox();
  await pill.hover();
  await expect(cross).toHaveCSS("opacity", "1");
  expect(await pill.boundingBox()).toEqual(before);

  await change(
    cli,
    ["set", "remove", "--", "Writing", LETTERS],
    [clientWork, { ...writing, skills: [] }],
    async () => {
      await cross.click();
    }
  );
  await expect(pill).toHaveCount(0);
  await expect(toasts(page)).toContainText("Removed pdf-letters from Writing");
  await expect(
    toasts(page).getByRole("button", { name: "Undo" })
  ).toBeVisible();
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
