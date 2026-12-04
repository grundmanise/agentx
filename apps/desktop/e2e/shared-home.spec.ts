// The app and a browser tab on one agentx home at once (ADR 0022), each on its own real
// `agentx serve`, as each surface starts its own: a skill created in one shows in the other, both
// ways. The app's page runs under the mocked Rust shell, whose `serve_door` names the app's serve;
// the tab is a page of its own browser context, answered at /agentx-serve.json with the tab's
// serve, as `pnpm dev:serve` answers. Both serves run the CLI that `pnpm dev:serve` runs, in a
// HOME made for the test and removed after it, so they never reach the agentx home or the agents'
// folders of the machine the test runs on.
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { Page } from "@playwright/test";

import { cliPath, startServe } from "../scripts/agentx-serve.ts";
import type { Door } from "../scripts/agentx-serve.ts";
import { expect, test as harness } from "./harness/cli.ts";
import { openCreateSkillDialog } from "./harness/skills-header.ts";

/** Two serves on one home: the app's and the tab's. */
interface Home {
  app: Door;
  tab: Door;
}

const test = harness.extend<{ home: Home; tab: Page }, { agentx: string }>({
  // Building the CLI can take a while on a machine with an empty Go cache.
  agentx: [
    // oxlint-disable-next-line no-empty-pattern -- Playwright requires the destructuring.
    async ({}, provide) => {
      await provide(cliPath());
    },
    { scope: "worker", timeout: 180_000 },
  ],
  home: async ({ agentx }, provide) => {
    const root = await mkdtemp(path.join(tmpdir(), "agentx-e2e-"));
    const home = path.join(root, "home");
    await mkdir(home);
    // Only what serve needs: no variable of this machine's that names another home, an agent's
    // folder, a token or git configuration reaches it.
    const env = {
      DO_NOT_TRACK: "1",
      GIT_CONFIG_NOSYSTEM: "1",
      HOME: home,
      PATH: process.env.PATH,
      XDG_CONFIG_HOME: path.join(home, ".config"),
      XDG_STATE_HOME: path.join(home, ".local", "state"),
    };
    const appServe = startServe(agentx, env);
    const tabServe = startServe(agentx, env);
    try {
      const [app, tab] = await Promise.all([appServe.door, tabServe.door]);
      if (app === null || tab === null) {
        throw new Error("agentx serve ended before it listened");
      }
      await provide({ app, tab });
    } finally {
      appServe.end();
      tabServe.end();
      await Promise.allSettled([appServe.exited, tabServe.exited]);
      await rm(root, { force: true, recursive: true });
    }
  },
  // The frontend in a browser tab of its own, whose page server names the tab's serve.
  tab: async ({ browser, home }, provide) => {
    const { baseURL, locale, timezoneId, viewport } = test.info().project.use;
    const context = await browser.newContext({
      baseURL,
      locale,
      timezoneId,
      viewport,
    });
    await context.route("/agentx-serve.json", async (route) => {
      await route.fulfill({ json: home.tab });
    });
    await provide(await context.newPage());
    await context.close();
  },
});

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
  home,
  page: app,
  tab,
}) => {
  cli.serveAt(home.app);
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
