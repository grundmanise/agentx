// Waits for the animations an element runs, such as a sheet's or a popover's opening, to end, so
// its boxes are its own.
import type { Locator, Page } from "@playwright/test";

export const settled = async (element: Locator) => {
  await element.evaluate(async (el) => {
    await Promise.all(
      el.getAnimations().map(async (a) => {
        await a.finished;
      })
    );
  });
};

/**
 * Goes back to the screen before, and gives the entrances that play as `selector` shows again, by
 * the names of their keyframes.
 */
export const entrancesOnReturn = async (page: Page, selector: string) =>
  await page.evaluate(async (css) => {
    history.back();
    let shown: Element | undefined;
    while (shown === undefined) {
      // oxlint-disable-next-line no-await-in-loop, promise/avoid-new -- one frame after the other
      await new Promise((resolve) => {
        requestAnimationFrame(resolve);
      });
      shown = [...document.querySelectorAll(css)].find((el) =>
        el.checkVisibility()
      );
    }
    return shown
      .getAnimations()
      .flatMap((a) => (a instanceof CSSAnimation ? [a.animationName] : []));
  }, selector);
