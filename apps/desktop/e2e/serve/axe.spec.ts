// axe on every state of the screen gallery: no serious or critical finding, with and without
// reduced motion.
import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";

import {
  animationsEnded,
  gallery,
  launched,
  states,
} from "../harness/gallery.ts";
import { expect, test } from "../harness/serve.ts";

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

for (const preset of gallery) {
  test.describe(preset, () => {
    test.use({ preset });
    test.slow(preset === "heavy", "a heavy machine shows 300 skills");
    for (const state of states.filter((s) => s.presets.includes(preset))) {
      test(state.name, async ({ machine, page }) => {
        await page.goto(`/#/${state.route}`);
        await launched(page, machine);
        await state.open(page, preset);
        expect.soft(await findings(page), "reduced motion").toEqual({});
        await page.emulateMedia({ reducedMotion: "no-preference" });
        expect.soft(await findings(page)).toEqual({});
      });
    }
  });
}
