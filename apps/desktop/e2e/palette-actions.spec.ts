// The palette's Actions and Skills beside Go to: which actions show when, the command line each
// one runs as the mocked CLI recorded it, Rescan's one refresh request to serve, and the
// skills with their origin.
import type { Page } from "@playwright/test";

import { launch } from "./fixtures/palette-publish.ts";
import { expect, test } from "./harness/cli.ts";
import type { MockCli } from "./harness/cli.ts";

const palette = (page: Page) => page.getByRole("dialog");
const group = (page: Page, name: string) =>
  palette(page).getByRole("group", { name });
const option = (page: Page, name: string) =>
  palette(page).getByRole("option").filter({ hasText: name });
const toasts = (page: Page) => page.getByRole("region", { name: /^Messages/u });

/** Opens the app on the fixture machine, then the palette. */
const openPalette = async (page: Page) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Skills" })).toBeVisible();
  await page.keyboard.press("Control+K");
  await expect(palette(page)).toBeVisible();
};

/** Whether the mocked CLI ran `args` (without --json). */
const ran = (cli: MockCli, args: string[]) =>
  cli.commands.some((l) => l.join(" ") === [...args, "--json"].join(" "));

/** The refresh requests sent to serve so far. */
const refreshes = (cli: MockCli) =>
  cli.serveRequests.filter((line) => {
    const request: unknown = JSON.parse(line);
    return (
      typeof request === "object" &&
      request !== null &&
      "type" in request &&
      request.type === "refresh"
    );
  });

test("the groups read Actions, Go to, Skills", async ({ cli, page }) => {
  launch(cli);
  await openPalette(page);
  const groups = palette(page).getByRole("group");
  await expect(groups).toHaveCount(3);
  await expect(groups.nth(0)).toHaveAccessibleName("Actions");
  await expect(groups.nth(1)).toHaveAccessibleName("Go to");
  await expect(groups.nth(2)).toHaveAccessibleName("Skills");
});

test.describe("Actions", () => {
  test("with skills to publish: Publish all, with its count", async ({
    cli,
    page,
  }) => {
    launch(cli);
    await openPalette(page);
    await expect(group(page, "Actions").getByRole("option")).toHaveText([
      /^Publish all/u,
      "Add skill",
      "Create skill",
      "Check skills for updates",
      "Rescan this machine",
      "Show activity log",
    ]);
    await expect(option(page, "Publish all")).toContainText("3 skills");
  });

  test("with nothing to publish: no Publish all", async ({ cli, page }) => {
    launch(cli, "synced", { update: false });
    await openPalette(page);
    await expect(group(page, "Actions").getByRole("option")).toHaveText([
      "Add skill",
      "Create skill",
      "Check skills for updates",
      "Rescan this machine",
      "Show activity log",
    ]);
  });

  test("with no source to publish to: no Publish all", async ({
    cli,
    page,
  }) => {
    launch(cli, "read-only");
    await openPalette(page);
    // Once the skills show, the inventory is in.
    await expect(
      group(page, "Skills").getByRole("option").first()
    ).toBeVisible();
    await expect(option(page, "Publish all")).toHaveCount(0);
  });

  test("Check skills for updates runs skill check-updates", async ({
    cli,
    page,
  }) => {
    launch(cli);
    cli.register(["skill", "check-updates"], { events: [] });
    await openPalette(page);
    await option(page, "Check skills for updates").click();
    await expect(toasts(page)).toContainText("All skills are up to date");
    expect(ran(cli, ["skill", "check-updates"])).toBe(true);
  });
});

test.describe("Rescan this machine", () => {
  test("sends serve one refresh request and says Rescanned when it is answered", async ({
    cli,
    page,
  }) => {
    launch(cli);
    await openPalette(page);
    const before = refreshes(cli).length;
    await option(page, "Rescan this machine").click();
    await expect.poll(() => refreshes(cli).length).toBe(before + 1);
    await expect(toasts(page)).toContainText("Rescanned");
  });

  test("a scan that failed shows its error", async ({ cli, page }) => {
    cli.answersRefreshes = false;
    launch(cli);
    await openPalette(page);
    await option(page, "Rescan this machine").click();
    await expect.poll(() => refreshes(cli).length).toBeGreaterThan(0);
    const id = cli.requestIds.at(-1) ?? "";
    await cli.serveEmit([
      {
        error: "cannot read /home/me/.agents/skills: permission denied",
        ok: false,
        request_id: id,
        type: "refresh_complete",
      },
    ]);
    await expect(toasts(page)).toContainText(
      "Cannot read /home/me/.agents/skills: permission denied."
    );
  });
});

test.describe("Skills", () => {
  test("with nothing typed, the first four skills with their origin", async ({
    cli,
    page,
  }) => {
    launch(cli);
    await openPalette(page);
    const rows = group(page, "Skills").getByRole("option");
    await expect(rows).toHaveText([
      "draftThis machine",
      "reviewacme/skills",
      "changelogme/own-skills",
      "notesme/own-skills",
    ]);
  });

  test("a query filters them, and Enter selects the skill in Skills", async ({
    cli,
    page,
  }) => {
    launch(cli);
    await openPalette(page);
    await page.keyboard.type("rev");
    await expect(palette(page).getByRole("option")).toHaveText([
      "reviewacme/skills",
    ]);
    await page.keyboard.press("Enter");
    await expect(palette(page)).toBeHidden();
    await expect(page).toHaveURL(/#\/skills\/review$/u);
    await expect(
      page
        .getByRole("region", { name: "Skill details" })
        .getByRole("article", { name: "review" })
    ).toBeVisible();
  });
});
