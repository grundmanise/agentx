import { expect, test } from "./harness/cli.ts";

const placeholder = "Search skills or run a command";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Skills" })).toBeVisible();
});

for (const shortcut of ["Meta+K", "Control+K"]) {
  test(`${shortcut} toggles the palette, which opens empty and focused`, async ({
    page,
  }) => {
    const input = page.getByPlaceholder(placeholder);
    await page.keyboard.press(shortcut);
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("");

    await page.keyboard.type("add");
    await page.keyboard.press(shortcut);
    await expect(page.getByRole("dialog")).toBeHidden();

    await page.keyboard.press(shortcut);
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("");
  });
}

test("opens from the command field and closes with Escape, which focuses the field again", async ({
  page,
}) => {
  const field = page.getByRole("button", { name: placeholder });
  await field.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(field).toBeFocused();
});

test("filters by substring and runs the active row with Enter", async ({
  page,
}) => {
  await page.keyboard.press("Control+K");
  await page.keyboard.type("SERV");
  await expect(page.getByRole("option")).toHaveText(["MCP servers"]);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(
    page.getByRole("heading", { name: "MCP servers" })
  ).toBeVisible();
});

test("says when nothing matches", async ({ page }) => {
  await page.keyboard.press("Control+K");
  await page.keyboard.type("zzz");
  await expect(page.getByText("No matches")).toBeVisible();
});
