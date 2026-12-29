import type { Page } from "@playwright/test";

import { expect, test } from "./harness/cli.ts";

const main = (page: Page) => page.getByRole("navigation", { name: "Main" });

test("opens on Skills and lists the screens in sidebar order", async ({
  page,
}) => {
  await page.goto("/");
  const nav = main(page);
  await expect(nav.getByRole("link")).toHaveText([
    "Skills",
    "Sources",
    "Agents",
    "MCPs",
    "Plugins",
    "Settings",
  ]);
  await expect(nav.getByRole("link", { name: "Skills" })).toHaveAttribute(
    "aria-current",
    "page"
  );
  await expect(page.getByRole("heading", { name: "Skills" })).toBeVisible();

  // Each link's icon is an inline SVG, hidden from screen readers and from the tab order.
  const icons = nav.getByRole("link").locator("svg");
  await expect(icons).toHaveCount(6);
  expect(
    await icons.evaluateAll((svgs) =>
      svgs.every(
        (svg) =>
          svg.getAttribute("aria-hidden") === "true" &&
          svg.getAttribute("focusable") === "false"
      )
    )
  ).toBe(true);
});

test("moves between screens from the sidebar, Sources nested under Skills", async ({
  page,
}) => {
  await page.goto("/");
  await main(page).getByRole("link", { name: "Sources" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Sources" })
  ).toBeVisible();
  await expect(page).toHaveURL(/#\/sources$/u);
  await expect(
    main(page).getByRole("link", { name: "Sources" })
  ).toHaveAttribute("aria-current", "page");
  await expect(
    main(page).getByRole("link", { name: "Skills" })
  ).not.toHaveAttribute("aria-current", "page");
});

test("keeps Skills active on a screen nested under it", async ({ page }) => {
  await page.goto("/#/skills/review/pdf");
  await expect(
    main(page).getByRole("link", { name: "Skills" })
  ).toHaveAttribute("aria-current", "page");
  // A skill named like a screen is a skill.
  await page.goto("/#/skills/sources");
  await expect(
    main(page).getByRole("link", { name: "Skills" })
  ).toHaveAttribute("aria-current", "page");
});

const back = (page: Page) =>
  page.getByRole("button", { exact: true, name: "Back" });

const forward = (page: Page) =>
  page.getByRole("button", { exact: true, name: "Forward" });

const shows = async (page: Page, name: string) => {
  await expect(
    page.getByRole("heading", { exact: true, level: 1, name })
  ).toBeVisible();
};

const go = async (page: Page, name: string) => {
  await main(page).getByRole("link", { exact: true, name }).click();
  await shows(page, name);
};

test("Back and Forward step through the screens shown, up to either end", async ({
  page,
}) => {
  await page.goto("/");
  await shows(page, "Skills");
  await expect(back(page)).toBeDisabled();
  await expect(forward(page)).toBeDisabled();

  await go(page, "Plugins");
  await go(page, "Settings");
  // The screen shown, opened again, is no step.
  await page.keyboard.press("Control+,");
  await back(page).click();
  await shows(page, "Plugins");
  await back(page).click();
  await shows(page, "Skills");
  await expect(back(page)).toBeDisabled();
  await page.reload();
  await forward(page).click();
  await shows(page, "Plugins");

  // A new screen takes the place of what was ahead.
  await expect(forward(page)).toBeEnabled();
  await go(page, "MCPs");
  await expect(forward(page)).toBeDisabled();
});

test("the keyboard goes back and forward, but not under a dialog", async ({
  page,
}) => {
  await page.goto("/");
  await go(page, "Plugins");
  await page.keyboard.press("Alt+ArrowLeft");
  await shows(page, "Skills");
  await page.keyboard.press("Alt+ArrowRight");
  await shows(page, "Plugins");

  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Alt+ArrowLeft");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await shows(page, "Plugins");
});
