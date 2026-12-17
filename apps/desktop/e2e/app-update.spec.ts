// The app's own updates: the check after the startup checks pass, the title bar's Update to,
// Installing with the download's percent, Restart to update, the App card in Settings with the
// version, when the app last checked, Check for updates, Check for new updates, Release notes,
// the update track and the Automatic update checks switch, the `agentx` command's Install and
// Remove, and the macOS app menu's Settings… and Check for Updates…. The Rust side's updater is
// the mocked CLI's.
import type { Locator, Page } from "@playwright/test";

import { launch } from "./fixtures/palette-publish.ts";
import { settled } from "./harness/animations.ts";
import { expect, test } from "./harness/cli.ts";

const updateButton = (page: Page) =>
  page.getByRole("banner").getByRole("button", {
    name: /^Update to|^Installing|^Restart to update/u,
  });
const latest = "Update to latest version";
const offers = async (page: Page, version: string) => {
  await expect(updateButton(page)).toHaveAccessibleName(latest);
  await updateButton(page).hover();
  await expect(page.getByRole("tooltip")).toHaveText(
    `Install agentx ${version}`
  );
};
const toasts = (page: Page) => page.getByRole("region", { name: /^Messages/u });
const section = (page: Page) =>
  page.getByRole("region", { exact: true, name: "App" });
const trackSegment = (page: Page, name: "Stable" | "Nightly") =>
  section(page)
    .getByRole("radiogroup", { name: "Update track" })
    .getByRole("radio", { name });
const checkSwitch = (page: Page) =>
  section(page).getByRole("switch", { name: "Automatic update checks" });

test("an update the check finds installs from the title bar, then restarts the app", async ({
  cli,
  page,
}) => {
  launch(cli, "synced");
  cli.offerAppUpdate("0.4.0");
  cli.holdAppUpdateInstall();
  await page.goto("/#/skills");

  await offers(page, "0.4.0");
  await updateButton(page).click();
  await expect(updateButton(page)).toHaveAccessibleName("Installing 0%");
  await expect(updateButton(page)).toHaveAttribute("aria-busy", "true");

  await cli.appUpdateProgress(42, 100);
  await expect(updateButton(page)).toHaveAccessibleName("Installing 42%");

  cli.endAppUpdateInstall();
  await expect(updateButton(page)).toHaveAccessibleName("Restart to update");
  await updateButton(page).click();
  await expect.poll(() => cli.restarts).toBe(1);
});

test("the pill keeps its width while the percent counts, and its rim stays drawn as it resizes", async ({
  cli,
  page,
}) => {
  launch(cli, "synced");
  cli.offerAppUpdate("0.4.0");
  cli.holdAppUpdateInstall();
  await page.goto("/#/skills");

  await updateButton(page).click();
  await expect(updateButton(page)).toHaveAccessibleName("Installing 0%");
  await settled(updateButton(page));
  const waiting = await updateButton(page).boundingBox();
  await cli.appUpdateProgress(5, 100);
  await expect(updateButton(page)).toHaveAccessibleName("Installing 5%");
  const canvas = updateButton(page).locator("canvas[data-progress]");
  await expect
    .poll(async () => Number(await canvas.getAttribute("data-progress")))
    .toBeGreaterThan(0.1);
  // Counts the rim's lit pixels each time the pill resizes, before the pill is painted.
  await canvas.evaluate((element: HTMLCanvasElement) => {
    const gl = element.getContext("webgl");
    const counts: number[] = [];
    element.dataset.lit = "";
    const pill = element.parentElement;
    if (gl === null || pill === null) {
      return;
    }
    new ResizeObserver(() => {
      const pixels = new Uint8Array(element.width * element.height * 4);
      gl.readPixels(
        0,
        0,
        element.width,
        element.height,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        pixels
      );
      let lit = 0;
      for (let i = 3; i < pixels.length; i += 4) {
        lit += pixels[i] === 0 ? 0 : 1;
      }
      counts.push(lit);
      element.dataset.lit = counts.join(" ");
    }).observe(pill);
  });
  await expect(canvas).toHaveAttribute("data-lit", /^[1-9]\d*$/u);
  const before = await updateButton(page).boundingBox();
  expect(before?.width).toBe(waiting?.width);

  await cli.appUpdateProgress(100, 100);
  await expect(updateButton(page)).toHaveAccessibleName("Installing 100%");
  const after = await updateButton(page).boundingBox();
  expect(after?.width).toBe(before?.width);
  await expect(canvas).toHaveAttribute("data-lit", /^[1-9]\d*$/u);

  cli.endAppUpdateInstall();
  await expect(updateButton(page)).toHaveAccessibleName("Restart to update");
  // The first count is the observer's own first call; the rest, each frame of the ease to the new
  // label's width.
  await expect(canvas).toHaveAttribute("data-lit", /^[1-9]\d*(?: [1-9]\d*)+$/u);
});

test("in the narrowest window the command field stays centred and the update pill narrows beside it", async ({
  cli,
  page,
}) => {
  await page.setViewportSize({ height: 720, width: 1100 });
  launch(cli, "edited", { incoming: true });
  cli.offerAppUpdate("0.1.0-nightly.20261201.120");
  await page.goto("/#/skills");

  const banner = page.getByRole("banner");
  const field = banner.getByRole("button", { name: /^Search skills/u });
  const sync = banner.getByRole("button", {
    name: /to publish · 1 incoming$/u,
  });
  await expect(updateButton(page)).toHaveAccessibleName(latest);
  await expect(sync).toBeVisible();
  const fieldBox = await field.boundingBox();
  const pillBox = await updateButton(page).boundingBox();
  const syncBox = await sync.boundingBox();
  expect(fieldBox?.width).toBe(460);
  expect((fieldBox?.x ?? 0) + (fieldBox?.width ?? 0) / 2).toBe(550);
  expect((fieldBox?.x ?? 0) + (fieldBox?.width ?? 0)).toBeLessThan(
    pillBox?.x ?? 0
  );
  expect((pillBox?.x ?? 0) + (pillBox?.width ?? 0)).toBeLessThan(
    syncBox?.x ?? 0
  );
  const label = updateButton(page).getByText(latest, { exact: true });
  expect(
    await label.evaluate((element) => element.scrollWidth > element.clientWidth)
  ).toBe(true);
});

test("a failed install says so and offers the update again", async ({
  cli,
  page,
}) => {
  launch(cli, "synced");
  cli.offerAppUpdate("0.4.0");
  cli.holdAppUpdateInstall();
  await page.goto("/#/skills");

  await updateButton(page).click();
  cli.endAppUpdateInstall({ failed: true });
  await expect(toasts(page)).toContainText("Couldn't install agentx 0.4.0");
  await expect(updateButton(page)).toHaveAccessibleName(latest);
  expect(cli.restarts).toBe(0);
});

test("a newer update found during an install installs nothing and offers the newer one", async ({
  cli,
  page,
}) => {
  launch(cli, "synced");
  cli.offerAppUpdate("0.4.0");
  cli.holdAppUpdateInstall();
  await page.goto("/#/skills");

  await updateButton(page).click();
  cli.offerAppUpdate("0.5.0");
  cli.endAppUpdateInstall();
  await expect(toasts(page)).toContainText(
    "Update failed. agentx 0.5.0 is available"
  );
  await offers(page, "0.5.0");

  await toasts(page).getByRole("button", { name: "Update" }).click();
  await expect(updateButton(page)).toHaveAccessibleName("Restart to update");
});

test("with no update, the title bar shows nothing for it", async ({
  cli,
  page,
}) => {
  launch(cli, "synced");
  await page.goto("/#/skills");

  await expect.poll(() => cli.appUpdateChecks).toBe(1);
  await expect(updateButton(page)).toHaveCount(0);
});

test("Automatic update checks off: the app does not check, and Check for updates still does", async ({
  cli,
  page,
}) => {
  launch(cli, "synced");
  cli.savePreferences({ check_updates: false, editor: { kind: "system" } });
  await page.goto("/#/settings");

  await expect(checkSwitch(page)).not.toBeChecked();
  expect(cli.appUpdateChecks).toBe(0);

  await section(page)
    .getByRole("button", { name: "Check for updates" })
    .click();
  await expect(toasts(page)).toContainText("You're running the latest version");
  expect(cli.appUpdateChecks).toBe(1);

  cli.offerAppUpdate("0.4.0");
  await section(page)
    .getByRole("button", { name: "Check for updates" })
    .click();
  await expect(updateButton(page)).toHaveAccessibleName(latest);
});

test("the switch saves Automatic update checks and keeps the editor", async ({
  cli,
  page,
}) => {
  launch(cli, "synced");
  cli.savePreferences({
    check_updates: true,
    editor: { command: "code --wait", kind: "custom" },
  });
  await page.goto("/#/settings");

  await expect(checkSwitch(page)).toBeChecked();
  await checkSwitch(page).click();
  await expect(checkSwitch(page)).not.toBeChecked();
  await expect
    .poll(() => cli.savedPreferences)
    .toEqual({
      check_updates: false,
      editor: { command: "code --wait", kind: "custom" },
      open_after_create: false,
    });
});

test("the app menu's Check for Updates… checks at once and says when there is none", async ({
  cli,
  page,
}) => {
  launch(cli, "synced");
  await page.goto("/#/skills");
  await expect.poll(() => cli.appUpdateChecks).toBe(1);

  await cli.clickAppMenu("check-updates");
  await expect(toasts(page)).toContainText("You're running the latest version");
  expect(cli.appUpdateChecks).toBe(2);
});

test("the app menu's Settings… and ⌘, open Settings", async ({ cli, page }) => {
  launch(cli, "synced");
  await page.goto("/#/skills");
  await expect(page.getByRole("heading", { name: "Skills" })).toBeVisible();

  await cli.clickAppMenu("settings");
  await expect(page).toHaveURL(/#\/settings$/u);

  await page.goto("/#/skills");
  await expect(page.getByRole("heading", { name: "Skills" })).toBeVisible();
  await page.keyboard.press("ControlOrMeta+Comma");
  await expect(page).toHaveURL(/#\/settings$/u);
});

test("App shows the version and when the app last checked; Release notes and All releases open on GitHub", async ({
  cli,
  page,
}) => {
  launch(cli, "synced");
  await page.goto("/#/settings");

  await expect(section(page)).toContainText("agentx 0.3.0");
  await expect(section(page)).toContainText(/Last checked .+ at \d\d:\d\d/u);

  await section(page).getByRole("button", { name: "Release notes" }).click();
  await section(page).getByRole("button", { name: "All releases" }).click();
  await expect
    .poll(() => cli.openedUrls)
    .toEqual([
      "https://github.com/grundmanise/agentx/releases/tag/v0.3.0",
      "https://github.com/grundmanise/agentx/releases",
    ]);
});

test("with Automatic update checks off, App says it has not checked yet", async ({
  cli,
  page,
}) => {
  launch(cli, "synced");
  cli.savePreferences({ check_updates: false, editor: { kind: "system" } });
  await page.goto("/#/settings");

  await expect(section(page)).toContainText("Not checked yet");
});

test("a build that is no release has no Release notes", async ({
  cli,
  page,
}) => {
  launch(cli, "synced");
  cli.appVersion = "0.0.0";
  await page.goto("/#/settings");

  await expect(section(page)).toContainText("agentx 0.0.0");
  await expect(
    section(page).getByRole("button", { name: "Release notes" })
  ).toHaveCount(0);
});

test("an update a check finds opens its release from What's new and installs from App, its progress on the title bar's rim", async ({
  cli,
  page,
}) => {
  launch(cli, "synced");
  cli.offerAppUpdate("0.4.0");
  cli.holdAppUpdateInstall();
  await page.goto("/#/settings");

  await expect(section(page)).toContainText("agentx 0.4.0 is available");
  await section(page).getByRole("button", { name: "What's new" }).click();
  await expect
    .poll(() => cli.openedUrls)
    .toEqual(["https://github.com/grundmanise/agentx/releases/tag/v0.4.0"]);
  await section(page)
    .getByRole("button", { exact: true, name: "Update" })
    .click();
  await expect(
    section(page).getByRole("button", { name: "Installing 0%" })
  ).toHaveAttribute("aria-busy", "true");
  await cli.appUpdateProgress(42, 100);
  await expect(
    section(page).getByRole("button", { name: "Installing 42%" })
  ).toBeVisible();
  await expect(updateButton(page)).toHaveAccessibleName("Installing 42%");
  await expect(section(page)).toContainText("agentx 0.4.0 is available");
  await expect(updateButton(page).locator("canvas[data-progress]")).toHaveCount(
    1
  );

  cli.endAppUpdateInstall();
  await section(page)
    .getByRole("button", { name: "Restart to update" })
    .click();
  await expect.poll(() => cli.restarts).toBe(1);
});

test("Check for new updates beside Update swaps in a newer update without installing it", async ({
  cli,
  page,
}) => {
  launch(cli, "synced");
  await page.goto("/#/settings");

  const again = section(page).getByRole("button", {
    name: "Check for new updates",
  });
  await expect(
    section(page).getByRole("button", { name: "Check for updates" })
  ).toBeVisible();
  await expect(again).toHaveCount(0);

  cli.offerAppUpdate("0.4.0");
  await section(page)
    .getByRole("button", { name: "Check for updates" })
    .click();
  await expect(section(page)).toContainText("agentx 0.4.0 is available");
  await again.hover();
  await expect(page.getByRole("tooltip")).toHaveText("Check for new updates");

  cli.offerAppUpdate("0.5.0");
  await again.click();
  await expect(section(page)).toContainText("agentx 0.5.0 is available");
  await offers(page, "0.5.0");
  await expect(
    section(page).getByRole("button", { exact: true, name: "Update" })
  ).toBeVisible();

  await again.click();
  await expect(toasts(page)).toContainText(
    "agentx 0.5.0 is still the latest version"
  );
  await expect(section(page)).toContainText("agentx 0.5.0 is available");

  cli.holdAppUpdateInstall();
  await section(page)
    .getByRole("button", { exact: true, name: "Update" })
    .click();
  await expect(
    section(page).getByRole("button", { name: "Installing 0%" })
  ).toBeVisible();
  await expect(again).toHaveCount(0);
  cli.endAppUpdateInstall();
  await expect(updateButton(page)).toHaveAccessibleName("Restart to update");
});

/** Records each animation `button` runs when its label changes, for `easesOf`. */
const recordEases = async (button: Locator) => {
  await button.evaluate((el) => {
    const seen = new Set<Animation>();
    const eases: { background: string[]; width: number[] }[] = [];
    new MutationObserver(() => {
      for (const animation of el.getAnimations()) {
        if (
          !seen.has(animation) &&
          animation.effect instanceof KeyframeEffect
        ) {
          seen.add(animation);
          const frames = animation.effect.getKeyframes();
          eases.push({
            background: frames.map((frame) => String(frame.backgroundColor)),
            width: frames.map((frame) =>
              Math.round(Number(String(frame.width).replace("px", "")))
            ),
          });
          el.dataset.eases = JSON.stringify(eases);
        }
      }
    }).observe(el, { characterData: true, childList: true, subtree: true });
  });
};

/** The animations `recordEases` recorded, by their keyframes' width and background. */
const easesOf = async (button: Locator): Promise<unknown> =>
  await button.evaluate((el) => {
    const eases: unknown = JSON.parse(el.dataset.eases ?? "[]");
    return eases;
  });

const lookOf = async (button: Locator) =>
  await button.evaluate((el) => ({
    background: getComputedStyle(el).backgroundColor,
    width: Math.round(el.getBoundingClientRect().width),
  }));

test("the App button eases its width and colours from one phase to the next", async ({
  cli,
  page,
}) => {
  launch(cli, "synced");
  cli.offerAppUpdate("0.4.0");
  cli.holdAppUpdateInstall();
  await page.goto("/#/settings");
  const update = section(page).getByRole("button", {
    exact: true,
    name: "Update",
  });
  await expect(update).toBeVisible();
  await settled(update);
  const from = await lookOf(update);
  await recordEases(update);

  await update.click();
  const installing = section(page).getByRole("button", {
    name: "Installing 0%",
  });
  await expect(installing).toBeVisible();
  await settled(installing);
  const to = await lookOf(installing);
  expect(from.width).not.toBe(to.width);
  expect(await easesOf(installing)).toEqual([
    {
      background: [from.background, to.background],
      width: [from.width, to.width],
    },
  ]);
});

test("the App button keeps its width from 0% to 100%", async ({
  cli,
  page,
}) => {
  launch(cli, "synced");
  cli.offerAppUpdate("0.4.0");
  cli.holdAppUpdateInstall();
  await page.goto("/#/settings");
  await section(page)
    .getByRole("button", { exact: true, name: "Update" })
    .click();
  const installing = section(page).getByRole("button", {
    name: /^Installing/u,
  });
  await expect(installing).toHaveAccessibleName("Installing 0%");
  await settled(installing);
  const zero = await lookOf(installing);
  await recordEases(installing);

  await cli.appUpdateProgress(42, 100);
  await expect(installing).toHaveAccessibleName("Installing 42%");
  expect(await lookOf(installing)).toEqual(zero);
  await cli.appUpdateProgress(100, 100);
  await expect(installing).toHaveAccessibleName("Installing 100%");
  expect(await lookOf(installing)).toEqual(zero);
  expect(await easesOf(installing)).toEqual([]);
});

test("the title bar pill eases its width from one phase to the next", async ({
  cli,
  page,
}) => {
  launch(cli, "synced");
  cli.offerAppUpdate("0.4.0");
  cli.holdAppUpdateInstall();
  await page.goto("/#/skills");
  await expect(updateButton(page)).toHaveAccessibleName(latest);
  await settled(updateButton(page));
  const from = await lookOf(updateButton(page));
  await recordEases(updateButton(page));

  await updateButton(page).click();
  await expect(updateButton(page)).toHaveAccessibleName("Installing 0%");
  await settled(updateButton(page));
  const to = await lookOf(updateButton(page));
  expect(from.width).not.toBe(to.width);
  expect(await easesOf(updateButton(page))).toEqual([
    {
      background: [from.background, to.background],
      width: [from.width, to.width],
    },
  ]);
});

test("with reduced motion, the App button changes phase at once", async ({
  cli,
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  launch(cli, "synced");
  cli.offerAppUpdate("0.4.0");
  cli.holdAppUpdateInstall();
  await page.goto("/#/settings");
  const update = section(page).getByRole("button", {
    exact: true,
    name: "Update",
  });
  await expect(update).toBeVisible();
  await recordEases(update);

  await update.click();
  const installing = section(page).getByRole("button", {
    name: "Installing 0%",
  });
  await expect(installing).toBeVisible();
  expect(await easesOf(installing)).toEqual([]);
});

test("a release follows the stable track until Nightly is chosen, which checks again", async ({
  cli,
  page,
}) => {
  launch(cli, "synced");
  await page.goto("/#/settings");

  await expect(trackSegment(page, "Stable")).toBeChecked();
  await expect.poll(() => cli.appUpdateTracks).toEqual(["stable"]);

  cli.offerAppUpdate("0.4.0-nightly.20261126.7");
  await trackSegment(page, "Nightly").click();
  await expect(trackSegment(page, "Nightly")).toBeChecked();
  await expect
    .poll(() => cli.savedPreferences)
    .toMatchObject({ update_track: "nightly" });
  await expect.poll(() => cli.appUpdateTracks).toEqual(["stable", "nightly"]);
  await offers(page, "0.4.0-nightly.20261126.7");
  await expect(section(page)).toContainText(
    "agentx 0.4.0-nightly.20261126.7 is available"
  );

  cli.offerAppUpdate(null);
  await trackSegment(page, "Stable").click();
  await expect
    .poll(() => cli.appUpdateTracks)
    .toEqual(["stable", "nightly", "stable"]);
  await expect(updateButton(page)).toHaveCount(0);
  await expect(
    section(page).getByRole("button", { name: "Check for updates" })
  ).toBeVisible();
});

test("a nightly build follows the nightly track unless the preference says otherwise", async ({
  cli,
  page,
}) => {
  launch(cli, "synced");
  cli.appVersion = "0.3.0-nightly.20261125.100";
  await page.goto("/#/settings");

  await expect(trackSegment(page, "Nightly")).toBeChecked();
  await expect.poll(() => cli.appUpdateTracks).toEqual(["nightly"]);
});

test("Install links the agentx command and Remove takes it away", async ({
  cli,
  page,
}) => {
  launch(cli, "synced");
  cli.answerCliCommand({ first: null, linked: false, supported: true });
  await page.goto("/#/settings");

  await expect(section(page)).toContainText(
    "Use agentx CLI from your terminal."
  );
  await section(page).getByRole("button", { name: "Install" }).click();
  await expect(section(page)).toContainText(
    "Installed at ~/.local/bin/agentx."
  );
  await section(page).getByRole("button", { name: "Remove" }).click();
  await expect(section(page)).toContainText(
    "Use agentx CLI from your terminal."
  );
  expect(cli.cliCommandRuns).toEqual([
    "cli_command_install",
    "cli_command_remove",
  ]);

  cli.endCliCommandRuns("failed");
  await section(page).getByRole("button", { name: "Install" }).click();
  await expect(toasts(page)).toContainText(
    "Couldn't install the agentx command"
  );
});

test("the agentx command row says when Homebrew or another agentx comes first, and is left out where the app can't install it", async ({
  cli,
  page,
}) => {
  launch(cli, "synced");
  cli.answerCliCommand({
    first: { ours: true, path: "/opt/homebrew/bin/agentx" },
    linked: false,
    supported: true,
  });
  await page.goto("/#/settings");
  await expect(section(page)).toContainText(
    "Installed at /opt/homebrew/bin/agentx."
  );
  await expect(
    section(page).getByRole("button", { name: "Install" })
  ).toHaveCount(0);

  cli.answerCliCommand({
    first: { ours: false, path: "~/.local/bin/agentx" },
    linked: false,
    supported: true,
  });
  await page.getByRole("link", { name: "Skills" }).click();
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(section(page)).toContainText(
    "Another agentx is already at ~/.local/bin/agentx. Remove it to use the CLI bundled with this app."
  );
  await expect(
    section(page).getByRole("button", { name: "Install" })
  ).toHaveCount(0);
  const differs = "The CLI on this machine differs from the app's";
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await section(page).getByRole("button", { name: differs }).hover();
  await expect(page.getByRole("tooltip")).toHaveText(differs);

  cli.answerCliCommand({ first: null, linked: false, supported: false });
  await page.getByRole("link", { name: "Skills" }).click();
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(section(page)).toContainText("Automatic update checks");
  await expect(section(page)).not.toContainText("Terminal command");
});
