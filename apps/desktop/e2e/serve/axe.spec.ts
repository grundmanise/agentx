// axe on every state of the screen gallery: the serious and critical findings, by rule and count,
// are the app's known ones below, with and without reduced motion. A new finding fails, and so
// does a fixed one, which leaves the table to update.
import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";

import {
  animationsEnded,
  gallery,
  launched,
  states,
} from "../harness/gallery.ts";
import { expect, test } from "../harness/serve.ts";
import type { PresetName } from "../presets/index.ts";

/** The serious and critical findings of one axe scan, as how many elements each rule found. */
const scan = async (page: Page): Promise<Record<string, number>> => {
  await animationsEnded(page);
  const { violations } = await new AxeBuilder({ page }).analyze();
  return Object.fromEntries(
    violations
      .filter(({ impact }) => impact === "serious" || impact === "critical")
      .map(({ id, nodes }) => [id, nodes.length])
  );
};

/**
 * The page's findings once two scans in a row agree: a text half faded in, as a toast or a banner
 * that shows after a background check, fails contrast in one scan and not the next.
 */
const findings = async (page: Page): Promise<Record<string, number>> => {
  let last = await scan(page);
  for (let scans = 0; scans < 3; scans += 1) {
    // oxlint-disable-next-line no-await-in-loop -- one scan at a time
    const next = await scan(page);
    if (JSON.stringify(next) === JSON.stringify(last)) {
      return next;
    }
    last = next;
  }
  return last;
};

/**
 * The app's known findings, by preset and state, as how many elements each rule finds:
 * label-content-name-mismatch, a button whose name leaves out its text (Sort's "A-Z", a source
 * pill's count, a row's text); color-contrast, a plugin's version and a line number on an added
 * line under 4.5:1; aria-required-attr, a sheet's Resize handle, a focusable separator with no
 * aria-valuenow.
 */
const known: Partial<
  Record<PresetName, Record<string, Record<string, number>>>
> = {
  empty: {
    plugins: { "label-content-name-mismatch": 1 },
    skills: { "label-content-name-mismatch": 1 },
  },
  heavy: {
    skills: { "label-content-name-mismatch": 8 },
    sources: { "label-content-name-mismatch": 9 },
  },
  typical: {
    "activity-log": { "aria-required-attr": 1 },
    plugins: { "color-contrast": 1, "label-content-name-mismatch": 2 },
    skills: { "label-content-name-mismatch": 8 },
    sources: { "label-content-name-mismatch": 7 },
    "whats-new": {
      "aria-required-attr": 1,
      "color-contrast": 4,
      "label-content-name-mismatch": 1,
    },
  },
};

for (const preset of gallery) {
  test.describe(preset, () => {
    test.use({ preset });
    test.slow(preset === "heavy", "a heavy machine shows 300 skills");
    for (const state of states.filter((s) => s.presets.includes(preset))) {
      test(state.name, async ({ machine, page }) => {
        await page.goto(`/#/${state.route}`);
        await launched(page, machine);
        await state.open(page, preset);
        const expected = known[preset]?.[state.name] ?? {};
        expect.soft(await findings(page)).toEqual(expected);
        await page.emulateMedia({ reducedMotion: "reduce" });
        expect.soft(await findings(page), "reduced motion").toEqual(expected);
      });
    }
  });
}
