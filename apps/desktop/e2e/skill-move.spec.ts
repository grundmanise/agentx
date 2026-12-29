// Moving a skill of a writable source to another one: which skills offer it in the menu at the end
// of the action row, the Move dialog with the sources it can go to, and a refusal in the dialog.
import type { Page } from "@playwright/test";

import { ACME_ID, inventory, MINE_ID, showReads } from "./fixtures/publish.ts";
import { ACME, MINE } from "./fixtures/skills.ts";
import { expect, test } from "./harness/cli.ts";
import type { MockCli } from "./harness/cli.ts";

const actions = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Skill details" })
    .getByRole("article", { name })
    .getByLabel("Actions", { exact: true });
const menu = (page: Page, name: string) =>
  actions(page, name).getByRole("button", { name: "More actions" });

const openSkill = async (cli: MockCli, page: Page, name: string) => {
  cli.onServeStart({ events: [inventory] });
  for (const read of showReads) {
    cli.register(["skill", "show", ...read.args], { events: read.events });
  }
  await page.goto(`/#/skills/${name}`);
  await expect(actions(page, name)).toBeVisible();
};

/** Opens the Move dialog of `name` from its menu. */
const openMove = async (page: Page, name: string) => {
  await menu(page, name).click();
  await page.getByRole("menuitem", { name: "Move to another source" }).click();
  const dialog = page.getByRole("dialog", { name: `Move ${name}?` });
  await expect(dialog).toBeVisible();
  return dialog;
};

/** The command lines the Move dialog ran. */
const moves = (cli: MockCli) =>
  cli.commands.filter((l) => l.slice(0, 2).join(" ") === "skill move");

test("Move takes a skill to the other writable source", async ({
  cli,
  page,
}) => {
  await openSkill(cli, page, "changelog");
  // The menu, an icon alone, ends the action row of a skill of a writable source.
  await expect(actions(page, "changelog").getByRole("button")).toHaveText([
    "Edit",
    "Fork",
    "Rename",
    "Remove",
    "",
  ]);
  const dialog = await openMove(page, "changelog");
  await expect(dialog).toContainText(
    "It leaves me/own-skills, and people who installed it from there keep their copy without updates."
  );
  // The one source it can go to is picked: its own and the read-only one are left out.
  await expect(dialog.getByRole("radio")).toHaveCount(1);
  await expect(
    dialog.getByRole("radio", { name: "acme/skills" })
  ).toBeChecked();
  cli.register(["skill", "move", "changelog", "--to", ACME_ID], {
    events: [
      { name: "changelog", outcome: "pushed", source: ACME, type: "publish" },
      { name: "changelog", source: ACME, type: "library_skill" },
    ],
  });
  await dialog.getByRole("button", { name: "Move" }).click();
  await expect(
    page
      .getByRole("region", { name: /^Messages/u })
      .getByText("Moved changelog skill to acme/skills")
  ).toBeVisible();
  await expect(dialog).toHaveCount(0);
  expect(moves(cli)).toEqual([
    ["skill", "move", "changelog", "--to", ACME_ID, "--json"],
  ]);

  // The page reads the skill again, as its history is now the new source's.
  const reads = () =>
    cli.commands.filter((l) => l.join(" ") === "skill show changelog --json")
      .length;
  const before = reads();
  await cli.serveEmit([
    {
      ...inventory,
      library: inventory.library.map((entry) =>
        entry.name === "changelog" ? { ...entry, source: ACME } : entry
      ),
      scan_counter: 2,
    },
  ]);
  await expect.poll(reads).toBe(before + 1);
});

test("a source that holds the name: the dialog stays open with the CLI's words", async ({
  cli,
  page,
}) => {
  await openSkill(cli, page, "review");
  const dialog = await openMove(page, "review");
  cli.register(["skill", "move", "review", "--to", MINE_ID], {
    events: [
      {
        code: "refused",
        message:
          "git@github.com:me/own-skills.git already holds a skill called review",
        type: "error",
      },
    ],
    exitCode: 6,
  });
  await dialog.getByRole("button", { name: "Move" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(
    "git@github.com:me/own-skills.git already holds a skill called review."
  );
});

test("a source that takes no direct changes: the dialog says so, and what a move that stopped halfway left", async ({
  cli,
  page,
}) => {
  await openSkill(cli, page, "changelog");
  const dialog = await openMove(page, "changelog");
  const refuse = (message: string) =>
    cli.register(["skill", "move", "changelog", "--to", ACME_ID], {
      events: [{ code: "refused", message, type: "error" }],
      exitCode: 6,
    });
  const reason =
    "declined main: pre-receive hook declined: error: GH006: Protected branch update failed for refs/heads/main.; error: Changes must be made through a pull request.";
  refuse(`${ACME} ${reason}`);
  await dialog.getByRole("button", { name: "Move" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(
    "acme/skills does not take direct changes."
  );
  refuse(
    `changelog is a skill of ${ACME} now, but ${MINE} still holds it too: ${MINE} ${reason}`
  );
  await dialog.getByRole("button", { name: "Move" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(
    `changelog is a skill of ${ACME} now, but ${MINE} still holds it too: me/own-skills does not take direct changes.`
  );
});

test("a skill of this machine and one of a read-only source offer no move", async ({
  cli,
  page,
}) => {
  await openSkill(cli, page, "draft");
  await expect(actions(page, "draft").getByRole("button")).toHaveText([
    "Edit",
    "Rename",
    "Remove",
  ]);
  await page.goto("/#/skills/lint");
  await expect(actions(page, "lint").getByRole("button")).toHaveText([
    "Edit",
    "Fork",
    "Remove",
  ]);
});
