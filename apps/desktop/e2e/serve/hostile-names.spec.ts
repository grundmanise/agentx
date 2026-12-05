// Names that break layouts, on every list, detail pane and dialog: long names, emoji, right-to-left
// text, HTML, control characters, and the NFC and NFD forms of one name. Each name stays inside
// its pane, and the screenshots show no overflow or overlap.
import type { Locator, Page } from "@playwright/test";

import { smallestWindow } from "../harness/gallery.ts";
import { expect, expectScreen, scan, test } from "../harness/serve.ts";
import type { Machine } from "../harness/serve.ts";
import { unmanagedSkills } from "../presets/kit.ts";

test.use({ preset: "hostile" });

const longName = `a-really-long-skill-name-${"that-keeps-going-".repeat(8)}end`;
const controlName = "ring\u0007bell";
const nfc = "café-notes";
const nfd = "café-notes";
const longSource =
  "a-very-long-organisation-name-for-testing/an-even-longer-repository-name-holding-skills";

/** Unmanaged skills in Claude Code's folder, whose names no source checked. */
const seed = (machine: Machine) => {
  unmanagedSkills({ ...machine, made: [] }, "claude-code", [
    {
      description:
        "Text with \u001B[31mred\u001B[0m, a tab\there and a bell\u0007.",
      name: controlName,
    },
    { description: "The NFC form of the name", name: nfc },
    { description: "The NFD form of the name", name: nfd },
  ]);
};

/** Fails the test, and goes on, when inner reaches past the left or right edge of outer. */
const inside = async (inner: Locator, outer: Locator) => {
  const [a, b] = await Promise.all([inner.boundingBox(), outer.boundingBox()]);
  expect(a, "inner box").not.toBeNull();
  expect(b, "outer box").not.toBeNull();
  if (a === null || b === null) {
    return;
  }
  expect.soft(a.x, "left edge").toBeGreaterThanOrEqual(b.x - 1);
  expect
    .soft(a.x + a.width, "right edge")
    .toBeLessThanOrEqual(b.x + b.width + 1);
};

const skillList = (page: Page) =>
  page.getByRole("navigation", { name: "Skills" });
const skillPane = (page: Page) =>
  page.getByRole("region", { name: "Skill details" });

/** Selects a skill as a person finds it: by typing part of its name in the filter. */
const select = async (page: Page, typed: string, name: string) => {
  await page
    .getByRole("searchbox", { name: "Filter skills by name" })
    .fill(typed);
  const row = skillList(page)
    .getByRole("button", { exact: true, name })
    .first();
  await row.click();
  await inside(row, page.getByRole("region", { name: "Skills list" }));
  const heading = skillPane(page).getByRole("heading", {
    exact: true,
    level: 1,
    name,
  });
  await expect(heading).toBeVisible();
  await inside(heading, skillPane(page));
};

test("long, emoji, right-to-left and HTML names stay inside the skills, agents, servers and plugins, and their dialogs", async ({
  machine,
  page,
}) => {
  test.slow(true, "every screen and three dialogs, each photographed");
  seed(machine);
  await page.setViewportSize(smallestWindow);
  await page.goto("/#/skills");
  const nav = page.getByRole("navigation", { name: "Main" });

  for (const [typed, name, shot] of [
    ["a-really", longName, "long-name"],
    ["مساعد", "مساعد-الكتابة", "right-to-left"],
    ["family", "family-👨‍👩‍👧", "emoji"],
    ["<img", "<img src=x onerror=alert(1)>", "html"],
  ] as const) {
    // oxlint-disable-next-line no-await-in-loop -- one skill at a time
    await select(page, typed, name);
    // oxlint-disable-next-line no-await-in-loop -- one skill at a time
    await expectScreen(page, machine, `skill-${shot}.png`);
  }

  await select(page, "a-really", longName);
  await skillPane(page)
    .getByRole("button", { exact: true, name: "Fork" })
    .click();
  const fork = page.getByRole("dialog", { name: `Fork ${longName}?` });
  await inside(fork.getByRole("heading", { name: `Fork ${longName}?` }), fork);
  await expectScreen(page, machine, "fork-dialog.png");
  await fork.getByRole("button", { exact: true, name: "Cancel" }).click();

  await skillPane(page)
    .getByRole("button", { exact: true, name: "Remove" })
    .click();
  const remove = page.getByRole("alertdialog", {
    name: `Remove ${longName} from this machine?`,
  });
  await inside(remove.getByRole("heading"), remove);
  await expectScreen(page, machine, "remove-dialog.png");
  await remove.getByRole("button", { exact: true, name: "Cancel" }).click();

  await page.getByRole("searchbox", { name: "Filter skills by name" }).fill("");
  const list = page.getByRole("region", { name: "Skills list" });
  await list.getByRole("button", { exact: true, name: "Collapse all" }).click();
  await list.getByRole("button", { exact: true, name: "Import all" }).click();
  const importing = page.getByRole("dialog", { name: /^Import \d+ skills?$/u });
  await expect(importing).toBeVisible();
  await expectScreen(page, machine, "import-dialog.png");
  await page.keyboard.press("Escape");

  await nav.getByRole("link", { exact: true, name: "Agents" }).click();
  await expect(
    page.getByRole("heading", { exact: true, level: 1, name: "Agents" })
  ).toBeVisible();
  await expectScreen(page, machine, "agents.png");

  await nav.getByRole("link", { exact: true, name: "MCP servers" }).click();
  const servers = page.getByRole("table", { name: "MCP servers" });
  const inventory = await scan(machine);
  for (const server of inventory.mcp_servers) {
    // oxlint-disable-next-line no-await-in-loop -- one server at a time
    await inside(
      servers.getByRole("row", { exact: true, name: server.name }),
      servers
    );
  }
  await expectScreen(page, machine, "mcp-servers.png");

  await nav.getByRole("link", { exact: true, name: "Plugins" }).click();
  const plugin = page
    .getByRole("region", { name: "Plugin details" })
    .getByRole("article", { name: "δοκιμή-plugin" });
  await expect(plugin).toBeVisible();
  await inside(
    plugin.getByRole("button", { exact: true, name: longName }),
    plugin
  );
  await expectScreen(page, machine, "plugins.png");
});

test("a long source name stays inside the Sources screen", async ({
  machine,
  page,
}) => {
  test.fail(
    true,
    "at the smallest window a long source's URL widens Source details past the screen"
  );
  await page.setViewportSize(smallestWindow);
  await page.goto("/#/sources");
  const pills = page.getByRole("group", { name: "Sources" });
  const details = page.getByRole("region", {
    exact: true,
    name: "Source details",
  });
  for (const source of ["intl-team/skills", longSource]) {
    const pill = pills.getByRole("button", { exact: true, name: source });
    // oxlint-disable-next-line no-await-in-loop -- one source at a time
    await pill.click();
    // oxlint-disable-next-line no-await-in-loop -- one source at a time
    await inside(pill, page.getByRole("main"));
    // oxlint-disable-next-line no-await-in-loop -- one source at a time
    await expect(
      details.getByRole("heading", { exact: true, name: source })
    ).toBeVisible();
    // oxlint-disable-next-line no-await-in-loop -- one source at a time
    await inside(details, page.getByRole("main"));
  }
  await expectScreen(page, machine, "sources.png");
});

test("NFC and NFD forms of one name show as one skill or two, as scan lists them", async ({
  machine,
  page,
}) => {
  seed(machine);
  await page.goto("/#/skills");
  await page
    .getByRole("searchbox", { name: "Filter skills by name" })
    .fill("caf");
  const inventory = await scan(machine);
  const scanned = inventory.skills.filter(
    (skill) => skill.name.normalize("NFC") === nfc
  ).length;
  await expect(skillList(page).getByRole("listitem")).toHaveCount(scanned);
  await expectScreen(page, machine, "nfc-and-nfd.png");
});

test("control characters in a name and a description show as escapes", async ({
  machine,
  page,
}) => {
  test.fail(
    true,
    "the page shows a name's and a description's control characters raw, not as escapes"
  );
  seed(machine);
  await page.goto("/#/skills");
  await select(page, "ring", controlName);
  const skill = skillPane(page).getByRole("article");
  expect
    .soft(await skill.getByRole("heading", { level: 1 }).textContent())
    .not.toMatch(/\p{Cc}/u);
  expect
    .soft(await skill.getByRole("paragraph").first().textContent())
    .not.toMatch(/\p{Cc}/u);
  await expectScreen(page, machine, "control-characters.png");
});
