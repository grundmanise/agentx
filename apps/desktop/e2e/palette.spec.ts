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

for (const [action, dialog] of [
  ["Add skill", "Add skill"],
  ["Create skill", "Create skill"],
  ["Show activity log", "Activity log"],
] as const) {
  test(`Escape on the dialog ${action} opens focuses what had the focus before the palette`, async ({
    page,
  }) => {
    const link = page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { exact: true, name: "Skills" });
    await link.focus();
    await page.keyboard.press("Control+K");
    await page.keyboard.type(action);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: dialog })).toBeVisible();
    await expect(
      page.getByRole("dialog", { includeHidden: true, name: "Command palette" })
    ).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(link).toBeFocused();
  });
}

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
