// The app and a browser tab on one agentx home at once (ADR 0022), each on its own real
// `agentx serve`, as each surface starts its own: a skill created in one shows in the other, both
// ways. The app's page runs under the mocked Rust shell, whose `serve_door` names the app's serve;
// the tab is a page of its own browser context, answered at /agentx-serve.json with the tab's
// serve.
import { mergeTests } from "@playwright/test";
import type { Page } from "@playwright/test";

import { test as mockedShell } from "../harness/cli.ts";
import { test as serveHarness, expect } from "../harness/serve.ts";
import { openCreateSkillDialog } from "../harness/skills-header.ts";

const test = mergeTests(serveHarness, mockedShell);

const skillRow = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Skills" })
    .getByRole("button", { exact: true, name });

/** Creates a skill with the Create skill dialog of the Skills header. */
const createSkill = async (page: Page, name: string) => {
  await openCreateSkillDialog(page);
  const dialog = page.getByRole("dialog", { name: "Create skill" });
  await dialog.getByRole("textbox", { name: "Name" }).fill(name);
  await dialog.getByRole("button", { exact: true, name: "Create" }).click();
  await expect(dialog).toBeHidden();
  await expect(skillRow(page, name)).toBeVisible();
};

test("the app and a browser tab, each on its own serve of one home, each show the other's new skill", async ({
  cli,
  machine,
  openPage,
  page: app,
  serve,
}) => {
  cli.serveAt(serve);
  const tab = await openPage(await machine.serve());
  await Promise.all([app.goto("/#/skills"), tab.goto("/#/skills")]);
  await Promise.all(
    [app, tab].map(async (p) => {
      await expect(p.getByRole("heading", { name: "Skills" })).toBeVisible();
    })
  );

  await createSkill(app, "from-the-app");
  await expect(skillRow(tab, "from-the-app")).toBeVisible();

  await createSkill(tab, "from-the-tab");
  await expect(skillRow(app, "from-the-tab")).toBeVisible();

  // Every run of the app's page went to its real serve, none to the mock.
  expect(cli.commands).toEqual([]);
});
