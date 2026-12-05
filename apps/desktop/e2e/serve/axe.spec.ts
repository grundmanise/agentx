// axe on every state of the screen gallery, which finds nothing serious or critical under a light
// and a dark system appearance and with reduced motion; and each state once at 200% zoom, where
// axe finds nothing either and every control stays inside the window.
import { AxeBuilder } from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";

import {
  animationsEnded,
  gallery,
  launched,
  smallestWindow,
  states,
} from "../harness/gallery.ts";
import type { State } from "../harness/gallery.ts";
import { expect, test } from "../harness/serve.ts";
import type { Machine } from "../harness/serve.ts";
import type { PresetName } from "../presets/index.ts";

/**
 * The rules of the serious and critical findings on the page, with the elements they found, once
 * its fades end: a half faded text fails contrast.
 */
const findings = async (page: Page): Promise<string[]> => {
  await animationsEnded(page);
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations
    .filter(({ impact }) => impact === "serious" || impact === "critical")
    .map(
      ({ id, nodes }) =>
        `${id}: ${nodes.map(({ target }) => target.join(" ")).join(", ")}`
    );
};

/** The controls of what a state shows that reach past the left or right edge of the window. */
const pastTheWindow = async (shown: Locator): Promise<string[]> =>
  await shown.evaluate((root) =>
    [
      ...root.querySelectorAll(
        "a[href], button, input, textarea, [role=checkbox], [role=switch]"
      ),
    ]
      .filter((control) => {
        const box = control.getBoundingClientRect();
        return (
          control.checkVisibility() &&
          box.width > 0 &&
          (box.left < 0 || box.right > window.innerWidth)
        );
      })
      .map(
        (control) =>
          control.getAttribute("aria-label") ??
          control.textContent?.trim() ??
          control.tagName
      )
  );

// The app's bugs these checks find, by axe rule.
/** A button whose name leaves out its text: Sort's "A-Z", a source pill's count, a row's text. */
const nameMismatch = "axe label-content-name-mismatch";
/** The plugin's version, and a line number on an added line, under 4.5:1. */
const contrast = "axe color-contrast";
/** A sheet's Resize handle, a focusable separator with no aria-valuenow. */
const resizeHandle = "axe aria-required-attr";
/** A list or file pane that scrolls but takes no focus. */
const scrollable = "axe scrollable-region-focusable";
/** At 200% zoom the screen keeps its desktop layout and cuts controls off at the right. */
const cutOff = "controls past the window at 200% zoom";

/**
 * The checks that find a bug of the app, by the state's preset and name (with " at 200% zoom"
 * for the zoom check).
 */
const known: Partial<Record<PresetName, Record<string, string>>> = {
  empty: { plugins: nameMismatch, skills: nameMismatch },
  heavy: { plugins: nameMismatch, skills: nameMismatch, sources: nameMismatch },
  typical: {
    "activity-log": resizeHandle,
    "activity-log at 200% zoom": `${resizeHandle}, ${scrollable}`,
    "agents at 200% zoom": cutOff,
    "mcp-servers at 200% zoom": cutOff,
    plugins: `${nameMismatch}, ${contrast}`,
    "plugins at 200% zoom": `${nameMismatch}, ${cutOff}`,
    "run-checks at 200% zoom": scrollable,
    skills: nameMismatch,
    "skills at 200% zoom": `${nameMismatch}, ${scrollable}, ${cutOff}`,
    sources: nameMismatch,
    "sources at 200% zoom": `${nameMismatch}, ${cutOff}`,
    "whats-new": `${nameMismatch}, ${contrast}, ${resizeHandle}`,
    "whats-new at 200% zoom": `${nameMismatch}, ${contrast}, ${resizeHandle}`,
  },
};

const open = async (
  page: Page,
  machine: Machine,
  state: State,
  preset: PresetName
) => {
  await page.goto(`/#/${state.route}`);
  await launched(page, machine);
  return await state.open(page, preset);
};

for (const preset of gallery) {
  test.describe(preset, () => {
    test.use({ preset });
    test.slow(preset === "heavy", "a heavy machine shows 300 skills");
    for (const state of states.filter((s) => s.presets.includes(preset))) {
      test(state.name, async ({ machine, page }, testInfo) => {
        const bug =
          state.fails?.[testInfo.project.name] ?? known[preset]?.[state.name];
        test.fail(bug !== undefined, bug);
        await open(page, machine, state, preset);
        for (const colorScheme of ["light", "dark"] as const) {
          // oxlint-disable-next-line no-await-in-loop -- one appearance at a time
          await page.emulateMedia({ colorScheme });
          // oxlint-disable-next-line no-await-in-loop -- one scan at a time
          expect.soft(await findings(page), colorScheme).toEqual([]);
        }
        await page.emulateMedia({ reducedMotion: "reduce" });
        expect.soft(await findings(page), "reduced motion").toEqual([]);
      });

      // The zoom check runs once per state, on typical when the state opens there.
      const zoomOn = state.presets.includes("typical")
        ? "typical"
        : state.presets[0];
      if (zoomOn === preset) {
        test(`${state.name} at 200% zoom`, async ({
          machine,
          page,
        }, testInfo) => {
          const bug =
            state.fails?.[testInfo.project.name] ??
            known[preset]?.[`${state.name} at 200% zoom`];
          test.fail(bug !== undefined, bug);
          const shown = await open(page, machine, state, preset);
          // The smallest window at 200% zoom lays the page out in half its pixels.
          await page.setViewportSize({
            height: smallestWindow.height / 2,
            width: smallestWindow.width / 2,
          });
          expect.soft(await findings(page), "axe").toEqual([]);
          expect
            .soft(await pastTheWindow(shown), "past the window")
            .toEqual([]);
        });
      }
    }
  });
}
