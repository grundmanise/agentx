// Rename, for a skill of this machine or of a writable source, in the action row: renames the skill
// and selects it under its new name; with a name another skill has, it keeps the dialog open with the CLI's words.
import type { Page } from "@playwright/test";

import { commitHelperForked, commitHelperRenamed } from "./fixtures/fork.ts";
import { inventory, showReads } from "./fixtures/publish.ts";
import { filesOf, MINE } from "./fixtures/skills.ts";
import { expect, test } from "./harness/cli.ts";
import type { MockCli } from "./harness/cli.ts";

/** The command lines the Rename controls ran. */
const renames = (cli: MockCli) =>
  cli.commands.filter((l) => l.slice(0, 2).join(" ") === "skill rename");

const pane = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Skill details" })
    .getByRole("article", { name });
const renameDialog = (page: Page, name: string) =>
  page.getByRole("dialog", { name: `Rename ${name}?` });

/** Opens a skill of the machine where your commit-helper sits beside the acme-tools plugin's. */
const openSkill = async (
  cli: MockCli,
  page: Page,
  name: string,
  key = name
) => {
  cli.onServeStart({ events: [commitHelperForked] });
  for (const n of ["commit-helper", "my-commit-helper", "release-notes"]) {
    cli.register(["skill", "show", n], { events: filesOf(n) });
  }
  cli.register(["skill", "show", "acme-tools:commit-helper"], {
    events: filesOf("commit-helper"),
  });
  await page.goto(`/#/skills/${encodeURIComponent(key)}`);
  await expect(pane(page, name)).toBeVisible();
};

test("Rename renames your skill and selects it under its new name", async ({
  cli,
  page,
}) => {
  await openSkill(cli, page, "commit-helper");
  await pane(page, "commit-helper")
    .getByLabel("Actions", { exact: true })
    .getByRole("button", { name: "Rename" })
    .click();
  const dialog = renameDialog(page, "commit-helper");
  const field = dialog.getByRole("textbox", { name: "Name" });
  await expect(field).toHaveValue("commit-helper");
  await expect(field).toBeFocused();
  const submit = dialog.getByRole("button", { name: "Rename" });
  await expect(submit).toBeDisabled();
  cli.register(["skill", "rename", "commit-helper", "my-commit-helper"], {
    events: [{ name: "my-commit-helper", type: "library_skill" }],
  });

  // The name is selected, so typing replaces it, and a space becomes a hyphen.
  await field.pressSequentially("my commit helper");
  await expect(field).toHaveValue("my-commit-helper");
  await submit.click();
  await expect(dialog).toHaveCount(0);
  await expect(
    page
      .getByRole("region", { name: /^Messages/u })
      .getByText("Renamed commit-helper skill to my-commit-helper", {
        exact: true,
      })
  ).toBeVisible();
  await expect(page).toHaveURL(/#\/skills\/my-commit-helper$/u);
  await cli.serveEmit([commitHelperRenamed]);
  await expect(pane(page, "my-commit-helper")).toBeVisible();
  expect(renames(cli)).toEqual([
    ["skill", "rename", "commit-helper", "my-commit-helper", "--json"],
  ]);
});

test("Rename with a name another skill has: the dialog stays open with the CLI's words", async ({
  cli,
  page,
}) => {
  await openSkill(cli, page, "commit-helper");
  await pane(page, "commit-helper")
    .getByLabel("Actions", { exact: true })
    .getByRole("button", { name: "Rename" })
    .click();
  const dialog = renameDialog(page, "commit-helper");
  cli.register(["skill", "rename", "commit-helper", "release-notes"], {
    events: [
      {
        code: "refused",
        hint: "choose another name with 'agentx skill rename commit-helper <new>'",
        message:
          "the store already holds release-notes as a skill of this machine",
        type: "error",
      },
    ],
    exitCode: 6,
  });

  const field = dialog.getByRole("textbox", { name: "Name" });
  await field.fill("release-notes");
  await dialog.getByRole("button", { name: "Rename" }).click();
  const alert = dialog.getByRole("alert");
  await expect(alert).toHaveText(
    "The store already holds release-notes as a skill of this machine. Choose another name."
  );
  await field.fill("changelog");
  await expect(alert).toHaveCount(0);
  expect(renames(cli)).toEqual([
    ["skill", "rename", "commit-helper", "release-notes", "--json"],
  ]);
});

test("a skill of a writable source: the dialog says it is renamed there too, or that the source takes no direct changes", async ({
  cli,
  page,
}) => {
  cli.onServeStart({ events: [inventory] });
  for (const read of showReads) {
    cli.register(["skill", "show", ...read.args], { events: read.events });
  }
  await page.goto("/#/skills/changelog");
  await pane(page, "changelog")
    .getByLabel("Actions", { exact: true })
    .getByRole("button", { name: "Rename" })
    .click();
  const dialog = renameDialog(page, "changelog");
  await expect(dialog).toContainText(
    "It is renamed in me/own-skills too, and your agents will see it under the new name."
  );
  cli.register(["skill", "rename", "changelog", "release-log"], {
    events: [
      {
        code: "refused",
        message: `${MINE} declined main: protected branch`,
        type: "error",
      },
    ],
    exitCode: 6,
  });
  await dialog.getByRole("textbox", { name: "Name" }).fill("release-log");
  await dialog.getByRole("button", { name: "Rename" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(
    "me/own-skills does not take direct changes."
  );
  cli.register(["skill", "rename", "changelog", "release-log"], {
    events: [{ name: "release-log", type: "library_skill" }],
  });
  await dialog.getByRole("button", { name: "Rename" }).click();
  await expect(dialog).toHaveCount(0);
  expect(renames(cli)).toEqual([
    ["skill", "rename", "changelog", "release-log", "--json"],
    ["skill", "rename", "changelog", "release-log", "--json"],
  ]);
});
