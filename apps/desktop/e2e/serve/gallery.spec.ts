// The screen gallery: every screen and main dialog on an empty, a typical and a heavy machine, at a
// laptop's window and the app's smallest. The app is dark only, so one appearance covers it.
import {
  gallery,
  launched,
  moreAgents,
  selectUninstalled,
  states,
  windowSizes,
} from "../harness/gallery.ts";
import { expect, expectScreen, test } from "../harness/serve.ts";

for (const preset of gallery) {
  test.describe(preset, () => {
    test.use({ preset });
    for (const state of states.filter((s) => s.presets.includes(preset))) {
      test(state.name, async ({ machine, page }) => {
        await page.goto(`/#/${state.route}`);
        await launched(page, machine);
        await state.open(page, preset);
        for (const size of windowSizes) {
          // oxlint-disable-next-line no-await-in-loop -- one window size at a time
          await page.setViewportSize(size);
          // oxlint-disable-next-line no-await-in-loop -- one screenshot at a time
          await expectScreen(
            page,
            machine,
            `${state.name}-${preset}-${size.width}x${size.height}.png`
          );
        }
      });
    }
  });
}

test.describe("heavy", () => {
  test.use({ preset: "heavy" });

  test("a click reaches the button that opens Where to install", async ({
    machine,
    page,
  }, testInfo) => {
    test.fail(
      testInfo.project.name === "webkit",
      "WebKit lays the Selected skills toolbar's more agents button under Add"
    );
    await page.goto("/#/sources");
    await launched(page, machine);
    await selectUninstalled(page);
    const reached = await moreAgents(page).evaluate((button) => {
      const box = button.getBoundingClientRect();
      const hit = document.elementFromPoint(
        box.x + box.width / 2,
        box.y + box.height / 2
      );
      return hit !== null && button.contains(hit);
    });
    expect(reached).toBe(true);
  });
});
