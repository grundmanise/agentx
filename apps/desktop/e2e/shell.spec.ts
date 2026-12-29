import type { Page } from "@playwright/test";

import { expect, test } from "./harness/cli.ts";

const main = (page: Page) => page.getByRole("navigation", { name: "Main" });

const bottom = (box: { height: number; y: number } | null) =>
  box === null ? Number.NaN : box.y + box.height;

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

test("Settings sits at the bottom of the sidebar", async ({ page }) => {
  await page.goto("/");
  const sidebar = await page.getByRole("complementary").boundingBox();
  const settings = await main(page)
    .getByRole("link", { name: "Settings" })
    .boundingBox();
  // The sidebar's own padding is under it.
  expect(bottom(sidebar) - bottom(settings)).toBe(14);
});

test("moves between screens from the sidebar, with the submenu of Skills only while Skills or Sources shows", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    main(page).getByRole("button", { name: "New set" })
  ).toBeVisible();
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
  await expect(
    main(page).getByRole("button", { name: "New set" })
  ).toBeVisible();

  await main(page).getByRole("link", { name: "Agents" }).click();
  await expect(main(page).getByRole("link")).toHaveText([
    "Skills",
    "Agents",
    "MCPs",
    "Plugins",
    "Settings",
  ]);
  await expect(main(page).getByRole("button", { name: "New set" })).toHaveCount(
    0
  );

  await main(page).getByRole("link", { name: "Skills" }).click();
  await expect(main(page).getByRole("link", { name: "Sources" })).toBeVisible();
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
