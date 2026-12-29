// Edit in the Skills detail pane, for a skill of this machine, a skill of a source the user can
// write to and an edited skill of any source, opens its SKILL.md, and the path of a file there opens
// that file in the editor chosen in Settings; when the editor cannot be opened, a toast offers to
// show the file in the file manager instead, which is Finder on macOS.
import type { Page } from "@playwright/test";

import { inventory, registerShowReads } from "./fixtures/skills.ts";
import { expect, libraryPath, test } from "./harness/cli.ts";
import type { MockCli } from "./harness/cli.ts";

const toasts = (page: Page) => page.getByRole("region", { name: /^Messages/u });
const pane = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Skill details" })
    .getByRole("article", { name });
const actions = (page: Page, name: string) =>
  pane(page, name).getByLabel("Actions", { exact: true });
const fileLink = (page: Page, name: string, path = "SKILL.md") =>
  pane(page, name)
    .getByRole("region", { name: "Files" })
    .getByRole("link", { exact: true, name: path });

/** Opens a skill: a library skill by its name, any other by its row's key. */
const openSkill = async (
  cli: MockCli,
  page: Page,
  name: string,
  key = name
) => {
  cli.onServeStart({ events: [inventory] });
  registerShowReads(cli);
  await page.goto(`/#/skills/${encodeURIComponent(key)}`);
  await expect(pane(page, name)).toBeVisible();
};

// The action row of each skill that is not of this machine and has no edits.
for (const [name, key, shown] of [
  ["pdf", "pdf", ["Fork", "Remove"]],
  ["gone", "gone", ["Fork", "Remove"]],
  ["scratch", "scratch", ["Remove"]],
  ["commit-helper", "skill:h-commit", ["Fork"]],
  ["review", "review", ["Edit", "Fork", "Remove"]],
] as const) {
  test(`the action row of ${name} shows ${shown.join(" and ")}`, async ({
    cli,
    page,
  }) => {
    await openSkill(cli, page, name, key);
    await expect(actions(page, name).getByRole("button")).toHaveText([
      ...shown,
    ]);
  });
}

test("a file's path opens it in the chosen editor, and its row stays as it was", async ({
  cli,
  page,
}) => {
  const vscode = { id: "vscode", kind: "app", name: "VS Code" };
  cli.answerEditors([{ id: "vscode", name: "VS Code" }]);
  cli.savePreferences({ editor: vscode });
  await openSkill(cli, page, "review");
  await fileLink(page, "review").click();
  await expect
    .poll(() => cli.editorOpens)
    .toEqual([{ editor: vscode, path: `${libraryPath}/review/SKILL.md` }]);
  await expect(
    pane(page, "review").getByRole("button", { exact: true, name: "SKILL.md" })
  ).toHaveAttribute("aria-expanded", "true");
});

test("Edit opens SKILL.md in the chosen editor", async ({ cli, page }) => {
  await openSkill(cli, page, "review");
  await actions(page, "review")
    .getByRole("button", { exact: true, name: "Edit" })
    .click();
  await expect
    .poll(() => cli.editorOpens)
    .toEqual([
      { editor: { kind: "system" }, path: `${libraryPath}/review/SKILL.md` },
    ]);
});

test("an editor that cannot be opened says so in a toast whose Show in file manager shows the file", async ({
  cli,
  page,
}) => {
  cli.savePreferences({ editor: { command: "subl -n", kind: "custom" } });
  cli.failEditorOpens();
  await openSkill(cli, page, "release-notes");
  await fileLink(page, "release-notes").click();
  const path = `${libraryPath}/release-notes/SKILL.md`;
  await expect
    .poll(() => cli.editorOpens)
    .toEqual([{ editor: { command: "subl -n", kind: "custom" }, path }]);
  const toast = toasts(page).getByText("Couldn't open SKILL.md in subl");
  await expect(toast).toBeVisible();
  await toasts(page)
    .getByRole("button", { exact: true, name: "Show in file manager" })
    .click();
  await expect.poll(() => cli.reveals).toEqual([[path]]);
});

test("the system default that cannot open the file names the default app", async ({
  cli,
  page,
}) => {
  cli.failEditorOpens();
  await openSkill(cli, page, "draft");
  await fileLink(page, "draft").click();
  await expect(
    toasts(page).getByText("Couldn't open SKILL.md in the default app")
  ).toBeVisible();
  await expect(
    toasts(page).getByRole("button", {
      exact: true,
      name: "Show in file manager",
    })
  ).toBeVisible();
});

test("on macOS the file manager is Finder: the toast's action and the Files pane's button say so", async ({
  cli,
  page,
}) => {
  await cli.runAsMac();
  cli.failEditorOpens();
  await openSkill(cli, page, "draft");
  await expect(
    pane(page, "draft").getByRole("button", {
      exact: true,
      name: "Show SKILL.md in Finder",
    })
  ).toHaveAttribute("title", "Show in Finder");
  await fileLink(page, "draft").click();
  await toasts(page)
    .getByRole("button", { exact: true, name: "Show in Finder" })
    .click();
  await expect
    .poll(() => cli.reveals)
    .toEqual([[`${libraryPath}/draft/SKILL.md`]]);
  await expect(page.getByText("⌘K")).toBeVisible();
});
