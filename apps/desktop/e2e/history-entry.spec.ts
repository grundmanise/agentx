// The History sheet of a hub skill: the subject of the commit that created a fork links to its
// origin's page.
import type { Page } from "@playwright/test";

import { ACME, inventory, registerShowReads } from "./fixtures/skills.ts";
import { expect, test } from "./harness/cli.ts";
import type { MockCli } from "./harness/cli.ts";

const sheet = (page: Page) => page.getByRole("dialog", { name: "History" });
const details = (page: Page) =>
  page.getByRole("region", { name: "Skill details" });

/** Starts the app on the fixture machine, with the read of every skill. */
const start = (cli: MockCli) => {
  cli.onServeStart({ events: [inventory] });
  registerShowReads(cli);
};

/** Opens pdf-letters, a hub skill, and its History sheet. */
const openSheet = async (cli: MockCli, page: Page) => {
  start(cli);
  await page.goto("/#/skills/pdf-letters");
  await details(page).getByRole("button", { name: "Show all 4" }).click();
  await expect(sheet(page)).toBeVisible();
};

test("the subject of a fork's first commit links to the skill and the page it came from", async ({
  cli,
  page,
}) => {
  await openSheet(cli, page);
  const subject =
    "Fork pdf-letters from https://github.com/acme/skills/pdf at 3f2a9c1";
  const files = sheet(page).getByRole("button", {
    name: `Show the files of ${subject}`,
  });
  await files.click();
  await expect(files).toHaveAttribute("aria-expanded", "true");

  // The fork's name leads to the skill's folder at the forked commit, the source to its page.
  const links = sheet(page).getByRole("link");
  await expect(links).toHaveText(["pdf-letters", `${ACME}/pdf`]);
  await links.first().click();
  await links.last().click();
  await expect
    .poll(() => cli.openedUrls)
    .toEqual([`${ACME}/tree/3f2a9c1e8d7/pdf`, ACME]);
});
