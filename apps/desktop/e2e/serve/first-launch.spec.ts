// The first launch on a machine with agents, sources, skills and MCP servers: the launch checks
// pass on the real CLI, and every screen shows what `agentx scan --json` reports.
import type { Locator, Page } from "@playwright/test";

import { expect, expectScreen, scan, test } from "../harness/serve.ts";

test.use({ preset: "typical" });

const open = async (page: Page, screen: string) => {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { exact: true, name: screen })
    .click();
  await expect(
    page.getByRole("heading", { exact: true, level: 1, name: screen })
  ).toBeVisible();
};

const allVisible = async (locators: Locator[]) => {
  await Promise.all(
    locators.map(async (locator) => {
      await expect(locator).toBeVisible();
    })
  );
};

test("every screen shows the machine as agentx scan reports it", async ({
  machine,
  page,
}) => {
  await page.goto("/#/skills");
  // The launch checks for updates; the count shows once that check ends.
  const updates = page
    .getByRole("navigation", { name: "Main" })
    .getByRole("button", { name: /^\d+ updates?$/u });
  await expect(updates).toBeVisible();
  const inventory = await scan(machine);
  await expect(updates).toHaveText(
    `${inventory.library.filter((skill) => skill.candidate !== undefined).length} updates`
  );

  // Every skill has its row, once each plugin's group is open and the window is tall enough for
  // the list to draw them all.
  const skills = page.getByRole("navigation", { name: "Skills" });
  await page.setViewportSize({ height: 2400, width: 1280 });
  for (const plugin of inventory.plugins) {
    // oxlint-disable-next-line no-await-in-loop -- each click redraws the list
    await skills
      .getByRole("button", { expanded: false, name: plugin.name })
      .click();
  }
  await expect(
    page
      .getByRole("region", { name: "Skills list" })
      .getByText(String(inventory.skills.length), { exact: true })
  ).toBeVisible();
  await expect(skills.getByRole("listitem")).toHaveCount(
    inventory.skills.length
  );
  await allVisible(
    inventory.skills.map((skill) =>
      skills.getByRole("button", { exact: true, name: skill.name })
    )
  );

  await open(page, "Sources");
  const pills = page.getByRole("group", { name: "Sources" });
  await expect(pills.getByRole("button")).toHaveCount(inventory.sources.length);
  await Promise.all(
    inventory.sources.map(async (source) => {
      const name =
        source.hub === true
          ? "Hub"
          : source.url.replace("https://github.com/", "");
      await expect(
        pills.getByRole("button", {
          exact: true,
          name: `${name} ${source.skills}`,
        })
      ).toBeVisible();
    })
  );

  await open(page, "Agents");
  const agents = page.getByRole("table", { name: "Agents" });
  // Each agent, and the header row.
  await expect(agents.getByRole("row")).toHaveCount(
    inventory.configurations.length + 1
  );
  await allVisible(
    inventory.configurations.map((agent) =>
      agents.getByRole("row", { exact: true, name: agent.name })
    )
  );

  await open(page, "MCP servers");
  const servers = page.getByRole("table", { name: "MCP servers" });
  // Each server, and the header row.
  await expect(servers.getByRole("row")).toHaveCount(
    inventory.mcp_servers.length + 1
  );
  await allVisible(
    inventory.mcp_servers.map((server) =>
      servers.getByRole("row", { exact: true, name: server.name })
    )
  );

  await open(page, "Plugins");
  const plugins = page.getByRole("region", { name: "Plugins list" });
  await expect(plugins.getByRole("listitem")).toHaveCount(
    inventory.plugins
      .flatMap((plugin) => plugin.occurrences)
      .flatMap((at) =>
        inventory.configurations.filter((c) => c.plugin_dirs.includes(at.path))
      ).length
  );
  await allVisible(
    inventory.plugins.map((plugin) =>
      plugins.getByRole("button", { exact: true, name: plugin.name })
    )
  );

  await open(page, "Settings");
  await expect(
    page.getByRole("textbox", { name: "Machine label" })
  ).toHaveValue(inventory.machine.label);
  await expect(page.getByText(inventory.machine.id)).toBeVisible();
  const hub = inventory.sources.find((source) => source.hub === true);
  expect(hub).toBeDefined();
  await expect(page.getByRole("region", { name: "Hub" })).toContainText(
    String(hub?.url)
  );

  await page.goto("/#/skills");
  await page.setViewportSize({ height: 720, width: 1280 });
  await expectScreen(page, machine, "skills.png");
});
