// The screen gallery: every screen and main dialog on an empty, a typical and a heavy machine, at a
// laptop's window and the app's smallest, under a light and a dark system appearance. The app is
// dark only, so both appearances match one screenshot.
import {
  gallery,
  launched,
  states,
  unstable,
  windowSizes,
} from "../harness/gallery.ts";
import { expectScreen, test } from "../harness/serve.ts";

for (const preset of gallery) {
  test.describe(preset, () => {
    test.use({ preset });
    for (const state of states.filter((s) => s.presets.includes(preset))) {
      test(state.name, async ({ machine, page }, testInfo) => {
        const bug = state.fails?.[testInfo.project.name];
        test.fail(bug !== undefined, bug);
        await page.goto(`/#/${state.route}`);
        await launched(page, machine);
        await state.open(page, preset);
        const mask = [...unstable(page), ...(state.mask?.(page) ?? [])];
        for (const size of windowSizes) {
          // oxlint-disable-next-line no-await-in-loop -- one window size at a time
          await page.setViewportSize(size);
          for (const colorScheme of ["light", "dark"] as const) {
            // oxlint-disable-next-line no-await-in-loop -- one appearance at a time
            await page.emulateMedia({ colorScheme });
            // oxlint-disable-next-line no-await-in-loop -- one screenshot at a time
            await expectScreen(
              page,
              machine,
              `${state.name}-${preset}-${size.width}x${size.height}.png`,
              mask
            );
          }
        }
      });
    }
  });
}
