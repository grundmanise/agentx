// The Skills list on a machine with hundreds of skills: only the rows near the part of the list
// that shows are in the document, the selected row comes into view, and each plugin's skills sit
// in a subgroup that starts collapsed.
import type { Page } from "@playwright/test";

import {
  inventory,
  listedPluginSkill,
  PLUGIN_SKILL_COUNT,
  SKILL_COUNT,
  showReads,
  SKILLS_PER_PLUGIN,
  unmanagedSkillName,
} from "./fixtures/many-skills.ts";
import { ACME, registerShowReads } from "./fixtures/skills.ts";
import type { MockCli } from "./harness/cli.ts";
import { expect, test } from "./harness/cli.ts";

declare global {
  interface Window {
    /** The selected row and the list's scroll offset at each frame a test records. */
    seen?: [string, number][];
  }
}

const list = (page: Page) => page.getByRole("navigation", { name: "Skills" });
const row = (page: Page, name: string) =>
  list(page).getByRole("button", { exact: true, name });
const pane = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Skill details" })
    .getByRole("article", { name });

/** Opens the Skills screen on the machine with hundreds of skills, at the skill `name`. */
const openAt = async (cli: MockCli, page: Page, name: string) => {
  cli.onServeStart({ events: [inventory] });
  registerShowReads(cli, showReads);
  // The route names a skill far down the list, as when another screen opens it.
  await page.goto(`/#/skills/${encodeURIComponent(`skill:h-${name}`)}`);
  await expect(page.getByLabel(`${SKILL_COUNT} skills`)).toBeVisible();
};

test("a list of hundreds of skills holds only the rows near what shows, and brings the selected row into view", async ({
  cli,
  page,
}) => {
  const start = listedPluginSkill(300);
  await openAt(cli, page, start.name);
  const opened = row(page, start.name);
  await expect(opened).toHaveAttribute("aria-current", "true");
  await expect(opened).toBeInViewport({ ratio: 1 });
  // The group and each plugin's subgroup say how many rows they have, and each row its place
  // among its plugin's.
  await expect(
    list(page).getByRole("region", { name: `Plugins (${PLUGIN_SKILL_COUNT})` })
  ).toBeVisible();
  await expect(
    list(page)
      .getByRole("region", {
        name: `${start.plugin} (${SKILLS_PER_PLUGIN})`,
      })
      .getByRole("listitem")
      .filter({
        has: page.getByRole("button", { exact: true, name: start.name }),
      })
  ).toHaveAttribute("aria-posinset", String(start.posinset));
  const drawn = await list(page).getByRole("listitem").count();
  expect(drawn).toBeLessThan(50);

  // Every plugin's subgroup opened, from the toggle beside the sort toggle.
  await list(page).evaluate((nav) => {
    nav.scrollTop = 0;
  });
  await page.getByRole("button", { name: "Collapse all" }).click();
  await page.getByRole("button", { name: "Expand all" }).click();

  // The keys move the selection past the rows that were drawn and from one plugin to the next,
  // one key after the other, and the list follows.
  for (let i = 301; i <= 320; i += 1) {
    // oxlint-disable-next-line no-await-in-loop
    await page.keyboard.press("j");
    // oxlint-disable-next-line no-await-in-loop
    await expect(row(page, listedPluginSkill(i).name)).toHaveAttribute(
      "aria-current",
      "true"
    );
  }
  const last = listedPluginSkill(320).name;
  await expect(row(page, last)).toBeInViewport({ ratio: 1 });
  await expect(pane(page, last)).toBeVisible();
  expect(await list(page).getByRole("listitem").count()).toBeLessThan(50);
});

test("the list is as the user left it after another screen: its selection and where it is scrolled", async ({
  cli,
  page,
}) => {
  const start = listedPluginSkill(300);
  await openAt(cli, page, start.name);
  await expect(row(page, start.name)).toBeInViewport({ ratio: 1 });
  // Scrolled away from the selected row.
  await list(page).evaluate((nav) => {
    nav.scrollTop = 1000;
  });
  await expect(row(page, start.name)).not.toBeInViewport();
  // Rows drawn as it scrolls are measured, and the list may move by a few pixels as they are.
  await page.waitForTimeout(200);
  const scrolled = await list(page).evaluate((nav) => nav.scrollTop);

  const main = page.getByRole("navigation", { name: "Main" });
  await main.getByRole("link", { name: "Agents" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Agents" })
  ).toBeVisible();
  await main.getByRole("link", { name: "Skills" }).click();

  await expect(page).toHaveURL(
    `/#/skills/${encodeURIComponent(`skill:h-${start.name}`)}`
  );
  await expect(row(page, start.name)).toHaveAttribute("aria-current", "true");
  await expect(pane(page, start.name)).toBeVisible();
  expect(await list(page).evaluate((nav) => nav.scrollTop)).toBe(scrolled);
});

test("a click on a row leaves the list where it is, also right after it scrolled", async ({
  cli,
  page,
}) => {
  await openAt(cli, page, unmanagedSkillName(20));
  const below = row(page, unmanagedSkillName(24));
  await expect(below).toBeAttached();
  await expect(below).not.toBeInViewport();
  await page.waitForTimeout(200);
  // The click comes before the list's scroll event, as it does on a busy page.
  const scrolled = await below.evaluate((button: HTMLElement) => {
    button.scrollIntoView({ block: "center" });
    const top = button.closest("nav")?.scrollTop;
    button.click();
    return top;
  });
  await expect(below).toHaveAttribute("aria-current", "true");
  await expect(pane(page, unmanagedSkillName(24))).toBeVisible();
  expect(await list(page).evaluate((nav) => nav.scrollTop)).toBe(scrolled);
});

test("the selected skill comes into view when it goes to another group, such as the source it is published to", async ({
  cli,
  page,
}) => {
  cli.onServeStart({ events: [inventory] });
  registerShowReads(cli, showReads);
  await page.goto("/#/skills/release-notes");
  const published = row(page, "release-notes");
  await expect(published).toBeInViewport({ ratio: 1 });
  await list(page).evaluate((nav) => {
    nav.scrollTop = nav.scrollHeight;
  });
  await expect(published).not.toBeInViewport();
  await cli.serveEmit([
    {
      ...inventory,
      library: inventory.library.map((entry) =>
        entry.name === "release-notes"
          ? { ...entry, source: ACME, subpath: "release-notes" }
          : entry
      ),
      scan_counter: 2,
    },
  ]);
  await expect(published).toBeInViewport({ ratio: 1 });
});

/**
 * Removes the selected skill `name` from its pane, does `meanwhile` while the command waits for
 * its scan, then plays scan number `scan`, without it and the skills `gone` before.
 */
const remove = async (
  cli: MockCli,
  page: Page,
  name: string,
  scan: number,
  gone: string[] = [],
  meanwhile: () => Promise<void> = async () => {}
) => {
  cli.register(["skill", "remove", name]);
  cli.answersRefreshes = false;
  const sent = cli.serveRequests.length;
  await pane(page, name).getByRole("button", { name: "Remove" }).click();
  await page
    .getByRole("alertdialog", { name: `Remove ${name} from this machine?` })
    .getByRole("button", { name: "Remove" })
    .click();
  await expect.poll(() => cli.serveRequests.length).toBeGreaterThan(sent);
  await meanwhile();
  await cli.serveEmit([
    {
      ...inventory,
      scan_counter: scan,
      skills: inventory.skills.filter(
        (n) => n.name !== name && !gone.includes(n.name)
      ),
    },
    {
      ok: true,
      request_id: cli.requestIds.at(-1) ?? "",
      scan_counter: scan,
      type: "refresh_complete",
    },
  ]);
  await expect(row(page, name)).toHaveCount(0);
};

test("Remove selects the skill after the removed one, or the one before the last, and the list stays where it is", async ({
  cli,
  page,
}) => {
  const removed = unmanagedSkillName(20);
  await openAt(cli, page, removed);
  await expect(row(page, removed)).toBeInViewport({ ratio: 1 });
  // The removed row sits in the middle of the list's view, not at its edge.
  await page.waitForTimeout(200);
  await list(page).evaluate((nav) => {
    nav.scrollTop += 150;
  });
  await expect(row(page, removed)).toBeInViewport({ ratio: 1 });
  await page.waitForTimeout(200);
  const scrolled = await list(page).evaluate((nav) => nav.scrollTop);

  // Every frame from here on: the selected row and where the list is scrolled.
  await list(page).evaluate((nav) => {
    const seen: [string, number][] = [];
    window.seen = seen;
    const record = () => {
      seen.push([
        nav.querySelector('[aria-current="true"]')?.textContent ?? "",
        nav.scrollTop,
      ]);
      requestAnimationFrame(record);
    };
    record();
  });
  await remove(cli, page, removed, 2);
  const next = unmanagedSkillName(21);
  await expect(row(page, next)).toHaveAttribute("aria-current", "true");
  await expect(pane(page, next)).toBeVisible();
  const frames = await page.evaluate(() => window.seen ?? []);
  expect(new Set(frames.map(([selected]) => selected))).toEqual(
    new Set([removed, next])
  );
  expect(new Set(frames.map(([, top]) => top))).toEqual(new Set([scrolled]));

  // The last skill of the list has none after it: the one before it takes the selection.
  const last = unmanagedSkillName(51);
  await list(page).evaluate((nav) => {
    nav.scrollTop = nav.scrollHeight;
  });
  await row(page, last).click();
  await expect(pane(page, last)).toBeVisible();
  await page.waitForTimeout(200);
  const bottom = await list(page).evaluate((nav) => nav.scrollTop);
  await remove(cli, page, last, 3, [removed]);
  const before = unmanagedSkillName(50);
  await expect(row(page, before)).toHaveAttribute("aria-current", "true");
  await expect(pane(page, before)).toBeVisible();
  expect(await list(page).evaluate((nav) => nav.scrollTop)).toBeLessThanOrEqual(
    bottom
  );
});

test("a Remove that fails keeps the skill selected", async ({ cli, page }) => {
  const kept = unmanagedSkillName(20);
  await openAt(cli, page, kept);
  cli.register(["skill", "remove", kept], {
    events: [
      { code: "refused", message: "the folder is read-only", type: "error" },
    ],
    exitCode: 6,
  });
  await pane(page, kept).getByRole("button", { name: "Remove" }).click();
  await page
    .getByRole("alertdialog", { name: `Remove ${kept} from this machine?` })
    .getByRole("button", { name: "Remove" })
    .click();
  await expect(
    page
      .getByRole("region", { name: /^Messages/u })
      .getByText("the folder is read-only")
  ).toBeVisible();
  await expect(row(page, kept)).toHaveAttribute("aria-current", "true");
  await expect(pane(page, kept)).toBeVisible();
});

test("a skill or screen the user opens while Remove runs stays", async ({
  cli,
  page,
}) => {
  const removed = unmanagedSkillName(20);
  await openAt(cli, page, removed);
  await remove(cli, page, removed, 2, [], async () => {
    await row(page, unmanagedSkillName(19)).click();
  });
  await expect(row(page, unmanagedSkillName(19))).toHaveAttribute(
    "aria-current",
    "true"
  );
  await expect(pane(page, unmanagedSkillName(19))).toBeVisible();

  const other = unmanagedSkillName(21);
  await row(page, other).click();
  await remove(cli, page, other, 3, [removed], async () => {
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Agents" })
      .click();
  });
  await expect(
    page.getByRole("heading", { level: 1, name: "Agents" })
  ).toBeVisible();
  await expect(page).toHaveURL(/#\/agents/u);
});

test("a subgroup the user collapsed stays collapsed after another screen, the selected skill's too", async ({
  cli,
  page,
}) => {
  const first = listedPluginSkill(0);
  await openAt(cli, page, first.name);
  const toggle = list(page).getByRole("button", {
    exact: true,
    name: `${first.plugin} ${SKILLS_PER_PLUGIN} acme-marketplace`,
  });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");

  const main = page.getByRole("navigation", { name: "Main" });
  await main.getByRole("link", { name: "Agents" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Agents" })
  ).toBeVisible();
  await main.getByRole("link", { name: "Skills" }).click();

  await expect(pane(page, first.name)).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});

test("plugins' subgroups start collapsed, but the opened skill's; one toggle collapses and expands every section", async ({
  cli,
  page,
}) => {
  // The first generated plugin's first skill, so its header is drawn beside it.
  const first = listedPluginSkill(0);
  await openAt(cli, page, first.name);
  const plugin = list(page).getByRole("region", {
    name: `${first.plugin} (${SKILLS_PER_PLUGIN})`,
  });
  // Each plugin's header names its marketplace at its right end.
  const toggle = (name: string, count = SKILLS_PER_PLUGIN) =>
    list(page).getByRole("button", {
      exact: true,
      name: `${name} ${count} acme-marketplace`,
    });
  const plugins = list(page).getByRole("button", {
    exact: true,
    name: `Plugins ${PLUGIN_SKILL_COUNT}`,
  });
  await expect(toggle(first.plugin)).toHaveAttribute("aria-expanded", "true");
  await expect(toggle("acme-tools", 1)).toHaveAttribute(
    "aria-expanded",
    "false"
  );
  // No group's header holds a control of its own to open or close its subgroups.
  await expect(
    list(page).getByRole("button", { name: /^(?:Collapse|Expand) all$/u })
  ).toHaveCount(0);

  // While any group is open, the toggle reads Collapse all: it collapses every group to its
  // header, and the detail pane keeps the selected skill.
  await page.getByRole("button", { name: "Collapse all" }).click();
  await expect(plugins).toHaveAttribute("aria-expanded", "false");
  await expect(list(page).getByRole("listitem")).toHaveCount(0);
  await expect(toggle(first.plugin)).toHaveCount(0);
  await expect(pane(page, first.name)).toBeVisible();

  // With all collapsed it reads Expand all: it opens every group and every plugin's subgroup.
  await page.getByRole("button", { name: "Expand all" }).click();
  await expect(plugins).toHaveAttribute("aria-expanded", "true");
  await expect(toggle("acme-tools", 1)).toHaveAttribute(
    "aria-expanded",
    "true"
  );
  await expect(toggle(first.plugin)).toHaveAttribute("aria-expanded", "true");
  await expect(plugin.getByRole("listitem")).not.toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Collapse all" })
  ).toBeVisible();

  // A collapsed subgroup's rows are skipped by the keys.
  await toggle(first.plugin).click();
  await expect(toggle(first.plugin)).toHaveAttribute("aria-expanded", "false");
  const next = listedPluginSkill(SKILLS_PER_PLUGIN).name;
  await page.keyboard.press("j");
  await expect(row(page, next)).toHaveAttribute("aria-current", "true");
  await toggle(first.plugin).click();
  await expect(row(page, first.name)).toBeVisible();
});

test("while the list scrolls, the header of its group and of its plugin stay pinned at the top", async ({
  cli,
  page,
}) => {
  const start = listedPluginSkill(300);
  await openAt(cli, page, start.name);
  const listBox = await list(page).boundingBox();
  const top = listBox?.y ?? 0;
  const group = list(page).getByText("Plugins", { exact: true });
  const header = (plugin: string) =>
    list(page).getByRole("button", {
      exact: true,
      name: `${plugin} ${SKILLS_PER_PLUGIN} acme-marketplace`,
    });
  /** How far below the top of the list an element is, in px. */
  const below = async (element: ReturnType<typeof header>) => {
    const box = await element.boundingBox();
    return (box?.y ?? 0) - top;
  };
  // Far into Plugins, its header sits at the top of the list and the plugin's header under it.
  expect(await below(group)).toBeGreaterThanOrEqual(0);
  expect(await below(group)).toBeLessThan(20);
  expect(await below(header(start.plugin))).toBeGreaterThan(20);
  expect(await below(header(start.plugin))).toBeLessThan(40);
  // The selected row comes into view at the top, right below them.
  const opened = await row(page, start.name)
    .locator("xpath=ancestor::li[1]/div[1]")
    .boundingBox();
  const pinned = await header(start.plugin).boundingBox();
  const under = (pinned?.y ?? 0) + (pinned?.height ?? 0);
  expect(opened?.y ?? 0).toBeGreaterThanOrEqual(under - 1);
  expect(opened?.y ?? 0).toBeLessThan(under + 8);

  // Moved to the last skill of its plugin, then into the next plugin, opened from its header,
  // and scrolled into it, the next plugin's header takes the pinned place.
  const firstOfNext = Math.ceil(301 / SKILLS_PER_PLUGIN) * SKILLS_PER_PLUGIN;
  const next = listedPluginSkill(firstOfNext).plugin;
  for (let i = 300; i < firstOfNext - 1; i += 1) {
    // oxlint-disable-next-line no-await-in-loop
    await page.keyboard.press("j");
  }
  await expect(
    row(page, listedPluginSkill(firstOfNext - 1).name)
  ).toHaveAttribute("aria-current", "true");
  await header(next).click();
  await page.keyboard.press("j");
  await expect(row(page, listedPluginSkill(firstOfNext).name)).toHaveAttribute(
    "aria-current",
    "true"
  );
  // Scrolled past its header, by more than the header's distance from the top.
  const distance = await below(header(next));
  await list(page).evaluate((nav, by) => {
    nav.scrollBy(0, by);
  }, distance + 100);
  await expect.poll(async () => (await below(header(next))) < 40).toBe(true);
  expect(await below(group)).toBeGreaterThanOrEqual(0);
  expect(await below(group)).toBeLessThan(20);
  expect(await below(header(next))).toBeGreaterThan(20);

  // A click on the pinned plugin's header collapses it, and the plugin stays at the top.
  await header(next).click();
  await expect(header(next)).toHaveAttribute("aria-expanded", "false");
  await expect(header(next)).toBeInViewport();
  expect(await below(header(next))).toBeLessThan(40);
});

test("a group's pinned header draws over the rows that scroll under it", async ({
  cli,
  page,
}) => {
  await openAt(cli, page, unmanagedSkillName(25));
  const caption = list(page).getByText("Unmanaged", { exact: true });
  const logo = list(page)
    .getByRole("listitem")
    .filter({
      has: page.getByRole("button", {
        exact: true,
        name: unmanagedSkillName(21),
      }),
    })
    .locator("img, svg")
    .first();
  // Scrolled so the row's agent logo sits behind the group's pinned header.
  const from = await logo.boundingBox();
  const to = await caption.boundingBox();
  await list(page).evaluate(
    (nav, by) => {
      nav.scrollBy(0, by);
    },
    (from?.y ?? 0) +
      (from?.height ?? 0) / 2 -
      (to?.y ?? 0) -
      (to?.height ?? 0) / 2
  );
  // What shows at the logo's place is the header, not the logo.
  await expect
    .poll(async () => {
      const box = await logo.boundingBox();
      return await page.evaluate(
        ([x, y]) =>
          document.elementFromPoint(x, y)?.closest("[data-rail]") !== null,
        [
          (box?.x ?? 0) + (box?.width ?? 0) / 2,
          (box?.y ?? 0) + (box?.height ?? 0) / 2,
        ]
      );
    })
    .toBe(true);
});
