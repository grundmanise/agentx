// Several skills at once in the Skills list: picking them with the keys and the pointer as the
// system's own lists do, and a right-click that removes them all after one question.
import type { Locator, Page } from "@playwright/test";

import { inventory, registerShowReads } from "./fixtures/skills.ts";
import type { MockCli } from "./harness/cli.ts";
import { expect, test } from "./harness/cli.ts";

const list = (page: Page) => page.getByRole("navigation", { name: "Skills" });
const row = (page: Page, name: string) =>
  list(page).getByRole("button", { exact: true, name });
const pane = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Skill details" })
    .getByRole("article", { name });
const toasts = (page: Page) => page.getByRole("region", { name: /^Messages/u });

/** The names of the rows that say they are selected, top to bottom. */
const selected = async (page: Page) =>
  await list(page)
    .getByRole("listitem")
    .evaluateAll((items) =>
      items.flatMap((item) => {
        const button = item.querySelector("[data-slot=row-button]");
        const described = document.querySelector(
          `[id="${button?.getAttribute("aria-describedby") ?? ""}"]`
        );
        return described?.textContent.startsWith("Selected.") === true
          ? [button?.textContent]
          : [];
      })
    );

const openSkills = async (cli: MockCli, page: Page) => {
  cli.onServeStart({ events: [inventory] });
  registerShowReads(cli);
  await page.goto("/#/skills");
  await expect(row(page, "pdf-letters")).toBeVisible();
};

const centerOf = async (target: Locator) => {
  const box = await target.boundingBox();
  if (box === null) {
    throw new Error("the element is not shown");
  }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

/** The rows as the list shows them. */
const shown = async (page: Page) =>
  await list(page).locator("[data-slot=row-button]").allTextContents();

/** Answers the scan after a removal with the machine without the skills called `gone`. */
const answerScan = async (cli: MockCli, gone: string[], scan: number) => {
  await cli.serveEmit([
    {
      ...inventory,
      library: inventory.library.filter((e) => !gone.includes(e.name)),
      scan_counter: scan,
      skills: inventory.skills.filter((n) => !gone.includes(n.name)),
    },
    {
      ok: true,
      request_id: cli.requestIds.at(-1) ?? "",
      scan_counter: scan,
      type: "refresh_complete",
    },
  ]);
};

test("Shift picks a range, the system's key adds to it, and a click alone opens a skill", async ({
  cli,
  page,
}) => {
  await openSkills(cli, page);
  const names = await shown(page);
  const at = (i: number) => row(page, names[i] ?? "");
  await at(1).click();
  await at(3).click({ modifiers: ["Shift"] });
  await expect
    .poll(async () => await selected(page))
    .toEqual(names.slice(1, 4));
  await at(0).click({ modifiers: ["Shift"] });
  await expect
    .poll(async () => await selected(page))
    .toEqual(names.slice(0, 2));
  await at(3).click({ modifiers: ["ControlOrMeta"] });
  await expect
    .poll(async () => await selected(page))
    .toEqual([names[0], names[1], names[3]]);
  await expect(pane(page, names[1] ?? "")).toBeVisible();

  await at(2).click();
  await expect(pane(page, names[2] ?? "")).toBeVisible();
  expect(await selected(page)).toEqual([]);
  // The skill the user opened counts as picked with the next one.
  await at(4).click({ modifiers: ["ControlOrMeta"] });
  await expect
    .poll(async () => await selected(page))
    .toEqual([names[2], names[4]]);
});

test("the pointer picks the rows it goes over with the system's key held", async ({
  cli,
  page,
}) => {
  await openSkills(cli, page);
  const names = await shown(page);
  const from = await centerOf(row(page, names[1] ?? ""));
  const to = await centerOf(row(page, names[4] ?? ""));
  const back = await centerOf(row(page, names[3] ?? ""));
  await page.keyboard.down("ControlOrMeta");
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await expect
    .poll(async () => await selected(page))
    .toEqual(names.slice(1, 5));
  await page.mouse.move(back.x, back.y, { steps: 2 });
  await page.mouse.up();
  await page.keyboard.up("ControlOrMeta");
  await expect
    .poll(async () => await selected(page))
    .toEqual(names.slice(1, 4));
});

test("a right-click on a picked skill removes every picked one after one question", async ({
  cli,
  page,
}) => {
  await openSkills(cli, page);
  cli.answersRefreshes = false;
  cli.register(["skill", "remove", "pdf"]);
  cli.register(["skill", "remove", "review"], {
    events: [
      { code: "refused", message: "the folder is read-only", type: "error" },
    ],
    exitCode: 6,
  });
  cli.register(["skill", "remove", "pdf-letters"]);
  await row(page, "pdf").click();
  await expect(pane(page, "pdf")).toBeVisible();
  await row(page, "review").click({ modifiers: ["ControlOrMeta"] });
  await row(page, "pdf-letters").click({ modifiers: ["ControlOrMeta"] });
  await row(page, "review").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Remove 3 skills" }).click();
  const dialog = page.getByRole("alertdialog", {
    name: "Remove 3 skills from this machine?",
  });
  await expect(
    dialog.getByRole("list", { name: "Skills to remove" })
  ).toContainText("pdf-letters");
  const sent = cli.serveRequests.length;
  await dialog.getByRole("button", { name: "Remove" }).click();
  await expect.poll(() => cli.serveRequests.length).toBeGreaterThan(sent);
  await answerScan(cli, ["pdf", "pdf-letters"], 2);

  await expect(toasts(page)).toContainText("Removed 2 of 3 skills");
  await expect(toasts(page)).toContainText("review: the folder is read-only");
  await expect(row(page, "pdf")).toHaveCount(0);
  await expect(row(page, "pdf-letters")).toHaveCount(0);
  await expect(pane(page, "review")).toBeVisible();
});

test("a right-click on another skill is for that one alone, and gives the picks back", async ({
  cli,
  page,
}) => {
  await openSkills(cli, page);
  await row(page, "pdf").click();
  await row(page, "review").click({ modifiers: ["ControlOrMeta"] });
  await expect
    .poll(async () => await selected(page))
    .toEqual(["pdf", "review"]);
  await row(page, "pdf-letters").click({ button: "right" });
  await expect.poll(async () => await selected(page)).toEqual(["pdf-letters"]);
  await page.keyboard.press("Escape");
  await expect
    .poll(async () => await selected(page))
    .toEqual(["pdf", "review"]);

  await row(page, "pdf-letters").click({ button: "right" });
  await page.getByRole("menuitem", { exact: true, name: "Remove" }).click();
  await expect(
    page.getByRole("alertdialog", {
      name: "Remove pdf-letters from this machine?",
    })
  ).toBeVisible();
});
