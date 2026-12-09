// The Settings page: This machine (the label, saved with `config set label`, and the machine id),
// Comparing edits (`config set ignore_system_files`), Storage (the library's path and the
// store's size from `machine`) and Run checks. Every row reads
// the store, whose machine and settings come with the inventory, and every control runs exactly
// its command. The Editor and App cards fill from one read of the app's own settings.
import type { Page } from "@playwright/test";

import {
  MACHINE_ID,
  inventoryWith,
  machine,
  scanned,
} from "./fixtures/settings.ts";
import {
  configuration,
  expect,
  libraryPath,
  machineLabel,
  test,
} from "./harness/cli.ts";
import type { InlineEvent, MockCli } from "./harness/cli.ts";

declare global {
  interface Window {
    appRowsSeen?: string[];
  }
}

const launchLines = [
  ["version", "--json"],
  ["doctor", "--json"],
];

/** The measurement of the store, which Settings runs each time it shows. */
const storeLines = [["machine", "--json"]];

const isLaunchOrLoad = (line: string[]) =>
  [...launchLines, ...storeLines].some(
    (known) => known.join(" ") === line.join(" ")
  );

/** The command lines the page ran: every line but the launch's and the store's reads. */
const later = (cli: MockCli) => cli.commands.filter((l) => !isLaunchOrLoad(l));

/** How many times `args` ran. */
const runs = (cli: MockCli, args: string[]) =>
  cli.commands.filter((l) => l.join(" ") === [...args, "--json"].join(" "))
    .length;

const toasts = (page: Page) => page.getByRole("region", { name: /^Messages/u });
const section = (page: Page, name: string) =>
  page.getByRole("region", { exact: true, name });
const labelField = (page: Page) =>
  page.getByRole("textbox", { name: "Machine label" });
const ignoreSwitch = (page: Page) =>
  page.getByRole("switch", { name: "Ignore system files" });

const openSettings = async (
  cli: MockCli,
  page: Page,
  first: InlineEvent = inventoryWith()
) => {
  cli.onServeStart({ events: [first] });
  cli.register(["machine"], { events: [machine()] });
  await page.goto("/#/settings");
  await expect(
    page.getByRole("heading", { level: 1, name: "Settings" })
  ).toBeVisible();
  await expect(labelField(page)).toHaveValue(machineLabel);
  await expect(ignoreSwitch(page)).toBeVisible();
};

test("each card shows what the store holds", async ({ cli, page }) => {
  await openSettings(cli, page);
  const cards = page.getByRole("main").getByRole("region");
  await expect(cards).toHaveText([
    /^This machine/u,
    /^Hub/u,
    /^Skills/u,
    /^Editor/u,
    /^App/u,
    /^Snapshot/u,
  ]);

  const thisMachine = section(page, "This machine");
  await expect(thisMachine).toContainText(
    "Shown on skills you publish from here."
  );
  await expect(thisMachine).toContainText(MACHINE_ID);
  await expect(thisMachine).toContainText(`Library${libraryPath}`);
  await expect(thisMachine).toContainText("Store1.5 MiB");

  await expect(section(page, "Skills")).toContainText(
    ".DS_Store, Thumbs.db and editor backups never count as edits. A skill's own .gitignore always applies."
  );
  await expect(ignoreSwitch(page)).toBeChecked();

  // The inventory carries no `telemetry` value: nothing is sent, so the switch is off.
  const app = section(page, "App");
  await expect(app).toContainText(
    "Help improve agentx with anonymous usage data. What is sent"
  );
  await expect(
    app.getByRole("switch", { name: "Anonymous analytics and crash reporting" })
  ).not.toBeChecked();
});

test("the store and the sources say Measuring until each measurement ends", async ({
  cli,
  page,
}) => {
  cli.onServeStart({
    events: [
      {
        ...inventoryWith(),
        sources: [
          { id: "1111111111111111", url: "https://github.com/acme/skills" },
        ],
      },
    ],
  });
  const first = cli.register(["machine"], {
    events: [machine(1_572_864, 44_040_192)],
    holdAfter: 0,
  });
  await page.goto("/#/settings");
  await first.started;
  const thisMachine = section(page, "This machine");
  await expect(thisMachine).toContainText("StoreMeasuring…");
  await expect(thisMachine).toContainText("SourcesMeasuring…");
  first.release();
  await expect(thisMachine).toContainText("Store1.5 MiB");
  await expect(thisMachine).toContainText("Sources42.0 MiB");

  // Shown again, Settings measures again and shows no size from the time before.
  const second = cli.register(["machine"], {
    events: [machine(3 * 1024 * 1024, 48 * 1024 * 1024)],
    holdAfter: 0,
  });
  await page.getByRole("link", { name: "Skills" }).click();
  await page.getByRole("link", { name: "Settings" }).click();
  await second.started;
  await expect(thisMachine).toContainText("StoreMeasuring…");
  await expect(thisMachine).toContainText("SourcesMeasuring…");
  second.release();
  await expect(thisMachine).toContainText("Store3.0 MiB");
  await expect(thisMachine).toContainText("Sources48.0 MiB");
});

test("Library, Store and Sources each say what they hold from an info icon their row shows", async ({
  cli,
  page,
}) => {
  cli.onServeStart({
    events: [
      {
        ...inventoryWith(),
        sources: [
          { id: "1111111111111111", url: "https://github.com/acme/skills" },
        ],
      },
    ],
  });
  cli.register(["machine"], { events: [machine(1_572_864, 44_040_192)] });
  await page.goto("/#/settings");
  const thisMachine = section(page, "This machine");
  const tips = {
    Library: "The folder your agents read skills from.",
    Sources:
      "A copy of each source you added, so agentx can list its skills and check them for updates.",
    Store: "The history of every skill in your library, and the hub's skills.",
  };
  const shown = async (name: keyof typeof tips) => {
    await thisMachine
      .getByRole("button", { exact: true, name: `About ${name}` })
      .focus();
    await expect(page.getByRole("tooltip")).toHaveText(tips[name]);
  };
  // The icon shows only while its row is pointed at, anywhere along it.
  const storeInfo = thisMachine.getByRole("button", {
    exact: true,
    name: "About Store",
  });
  await expect(storeInfo).toHaveCSS("opacity", "0");
  await thisMachine.getByText("1.5 MiB").hover();
  await expect(storeInfo).toHaveCSS("opacity", "1");
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await shown("Library");
  await shown("Store");
  await shown("Sources");
});

test("the Editor and App rows show together with the inventory's, from one read each time Settings shows", async ({
  cli,
  page,
}) => {
  // Each set of rows the page held, in order, as the page changed: the two cards' rows, and the
  // label, which the inventory fills.
  await page.addInitScript(() => {
    const seen: string[] = [];
    window.appRowsSeen = seen;
    new MutationObserver(() => {
      const rows = {
        automaticChecks: '[aria-label="Automatic update checks"]',
        editor: '[role="radiogroup"][aria-label="Editor"]',
        label: '[aria-label="Machine label"]',
        openAfterCreate: '[aria-label="Open editor after creating a skill"]',
        track: '[aria-label="Update track"]',
        version:
          '[data-ph-capture-attribute-action="settings.check-updates-now"]',
      };
      const shown = Object.entries(rows)
        .filter(([, row]) => document.querySelector(row) !== null)
        .map(([name]) => name)
        .join(" ");
      if (seen.at(-1) !== shown) {
        seen.push(shown);
      }
    }).observe(document, { childList: true, subtree: true });
  });
  await openSettings(cli, page);
  await expect(
    section(page, "App").getByRole("radiogroup", { name: "Update track" })
  ).toBeVisible();
  expect(await page.evaluate(() => window.appRowsSeen)).toEqual([
    "",
    "automaticChecks editor label openAfterCreate track version",
  ]);
  const reads = () => cli.calls.filter((c) => c === "app_settings").length;
  const before = reads();

  await page.getByRole("link", { name: "Skills" }).click();
  await page.getByRole("link", { name: "Settings" }).click();
  await expect.poll(reads).toBe(before + 1);
});

test("Enter with a new label runs config set label and toasts; the field shows the label of the next inventory", async ({
  cli,
  page,
}) => {
  await openSettings(cli, page);
  const set = cli.register(["config", "set", "label", "work laptop"], {
    events: [{ type: "settings" }],
    holdAfter: 0,
  });
  await labelField(page).fill("work laptop");
  await labelField(page).press("Enter");
  await set.started;
  await expect(labelField(page)).toHaveAttribute("aria-busy", "true");
  set.release();
  await expect(toasts(page).getByText("Label saved")).toBeVisible();
  await scanned(cli, inventoryWith({ label: "work laptop", scanCounter: 2 }));
  await expect(labelField(page)).not.toHaveAttribute("aria-busy");
  await expect(labelField(page)).toHaveValue("work laptop");

  expect(later(cli)).toEqual([
    ["config", "set", "label", "work laptop", "--json"],
  ]);
});

test("losing focus with a changed label saves it", async ({ cli, page }) => {
  await openSettings(cli, page);
  cli.register(["config", "set", "label", "studio"], {
    events: [{ type: "settings" }],
  });
  await labelField(page).fill("studio");
  await labelField(page).blur();
  await expect(toasts(page).getByText("Label saved")).toBeVisible();
  await scanned(cli, inventoryWith({ label: "studio", scanCounter: 2 }));
  await expect(labelField(page)).toHaveValue("studio");
  expect(later(cli)).toEqual([["config", "set", "label", "studio", "--json"]]);
});

test("a label the CLI refuses shows its message under the field, sentence-cased", async ({
  cli,
  page,
}) => {
  await openSettings(cli, page);
  const message =
    "the label must be one non-empty line with no control character in it";
  cli.register(["config", "set", "label", " "], {
    events: [{ message, type: "error" }],
    exitCode: 1,
  });
  await labelField(page).fill(" ");
  await labelField(page).press("Enter");
  const thisMachine = section(page, "This machine");
  await expect(thisMachine.getByRole("alert")).toHaveText(
    "The label must be one non-empty line with no control character in it."
  );
  await expect(labelField(page)).toHaveAttribute("aria-invalid", "true");
  // The field keeps what was typed.
  await expect(labelField(page)).toHaveValue(" ");
  expect(later(cli)).toEqual([["config", "set", "label", " ", "--json"]]);
  await scanned(cli, inventoryWith({ scanCounter: 2 }));
  // Typing a new label and saving it takes the message away.
  cli.register(["config", "set", "label", "studio"], {
    events: [{ type: "settings" }],
  });
  await labelField(page).fill("studio");
  await labelField(page).press("Enter");
  await expect(toasts(page).getByText("Label saved")).toBeVisible();
  await expect(thisMachine.getByRole("alert")).toHaveCount(0);
});

test("a label refusal with a hint shows the message then the hint as one paragraph, the label keeping its case", async ({
  cli,
  page,
}) => {
  await openSettings(cli, page);
  cli.register(["config", "set", "label", "studio"], {
    events: [
      {
        code: "internal",
        hint: "check that you can write to agentx home",
        message: "studio could not be saved: settings.json is read-only",
        type: "error",
      },
    ],
    exitCode: 10,
  });
  await labelField(page).fill("studio");
  await labelField(page).press("Enter");
  const alert = section(page, "This machine").getByRole("alert");
  // One paragraph in one colour: the message, then the hint.
  await expect(alert).toHaveText(
    "studio could not be saved: settings.json is read-only. Check that you can write to agentx home."
  );
  await expect(alert).toHaveJSProperty("tagName", "P");
});

test("the switch runs config set ignore_system_files true, then false, each with its toast", async ({
  cli,
  page,
}) => {
  await openSettings(cli, page, inventoryWith({ ignore: false }));
  await expect(ignoreSwitch(page)).not.toBeChecked();

  const on = cli.register(["config", "set", "ignore_system_files", "true"], {
    events: [{ type: "settings" }],
    holdAfter: 0,
  });
  await ignoreSwitch(page).click();
  await on.started;
  await expect(ignoreSwitch(page)).toHaveAttribute("aria-busy", "true");
  // The switch shows the setting as the inventory lists it until the next inventory.
  await expect(ignoreSwitch(page)).not.toBeChecked();
  on.release();
  await expect(
    toasts(page).getByText("System files are ignored")
  ).toBeVisible();
  await scanned(cli, inventoryWith({ ignore: true, scanCounter: 2 }));
  await expect(ignoreSwitch(page)).toBeChecked();
  await expect(ignoreSwitch(page)).not.toHaveAttribute("aria-busy");

  cli.register(["config", "set", "ignore_system_files", "false"], {
    events: [{ type: "settings" }],
  });
  // The whole row is the hit target.
  await section(page, "Skills")
    .getByText("Ignore system files", { exact: true })
    .click();
  await expect(
    toasts(page).getByText("System files count as edits now")
  ).toBeVisible();
  await scanned(cli, inventoryWith({ ignore: false, scanCounter: 3 }));
  await expect(ignoreSwitch(page)).not.toBeChecked();
  expect(later(cli)).toEqual([
    ["config", "set", "ignore_system_files", "true", "--json"],
    ["config", "set", "ignore_system_files", "false", "--json"],
  ]);
});

test("Default skills folder: Choose… sets the folder picked, Use library goes back, and a refusal says why", async ({
  cli,
  page,
}) => {
  await openSettings(cli, page);
  const row = section(page, "Skills")
    .locator('[data-slot="item"]')
    .filter({ hasText: "Default skills folder" });
  await expect(row).toContainText(
    "Where hub skills you create or install on this machine go."
  );
  await expect(row).toContainText("Library");

  const folder = "/home/me/Code/skills";
  cli.answerOpenDialog(folder);
  cli.register(["config", "skills-folder", folder], {
    events: [{ type: "settings" }],
  });
  await row.getByRole("button", { name: "Choose…" }).click();
  await expect(
    toasts(page).getByText(`New hub skills go in ${folder}`)
  ).toBeVisible();
  await scanned(cli, inventoryWith({ scanCounter: 2, skillsFolder: folder }));
  await expect(row).toContainText(folder);

  cli.register(["config", "skills-folder", "--library"], {
    events: [{ type: "settings" }],
  });
  await row.getByRole("button", { name: "Use library" }).click();
  await expect(
    toasts(page).getByText("New hub skills go in the library")
  ).toBeVisible();
  await scanned(cli, inventoryWith({ scanCounter: 3 }));
  await expect(row.getByRole("button", { name: "Use library" })).toHaveCount(0);

  const inHome = "/home/me/.agentx/skills";
  cli.answerOpenDialog(inHome);
  cli.register(["config", "skills-folder", inHome], {
    events: [
      {
        code: "refused",
        message: `${inHome} is inside agentx home, /home/me/.agentx`,
        type: "error",
      },
    ],
    exitCode: 6,
  });
  await row.getByRole("button", { name: "Choose…" }).click();
  await expect(
    toasts(page).getByText(`${inHome} is inside agentx home, /home/me/.agentx.`)
  ).toBeVisible();
  expect(later(cli)).toEqual([
    ["config", "skills-folder", folder, "--json"],
    ["config", "skills-folder", "--library", "--json"],
    ["config", "skills-folder", inHome, "--json"],
  ]);
});

/** A library skill as an inventory lists it. */
const librarySkill = (
  name: string,
  more: { fork_id?: string; source?: string }
) => ({
  content_hash: "sha256:0",
  kind: "managed" as const,
  name,
  placements: [],
  universal: [],
  ...more,
});

test("Run checks shows every check in a dialog over Settings, until Done, with Copy report", async ({
  cli,
  page,
}) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await openSettings(cli, page, {
    ...inventoryWith(),
    configurations: ["claude-code", "codex", "cursor"].map((id) =>
      configuration(id)
    ),
    library: [
      librarySkill("notes", { fork_id: "f1" }),
      librarySkill("review", {
        fork_id: "f2",
        source: "https://github.com/me/skills",
      }),
      librarySkill("pdf", { source: "https://github.com/acme/skills" }),
    ],
  });
  await section(page, "This machine")
    .getByRole("button", { name: "Run checks" })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading")).toHaveText("You're all set");
  await expect(
    page.getByRole("region", { name: "Startup checks" })
  ).toHaveCount(0);
  const rows = dialog
    .getByRole("list", { name: "Checks" })
    .getByRole("listitem");
  const row = (label: string) => rows.filter({ hasText: label });
  await expect(rows.getByText("Passed:", { exact: true })).toHaveCount(4);
  await expect(row("git 2.40 or newer")).toContainText("git 2.43.0");
  await expect(row("Store opens")).toContainText(
    "2 hub skills, 1 from sources"
  );
  await expect(row("Watching this machine")).toContainText("Found 3 agents");
  // It stays until Done, which has the focus.
  await page.waitForTimeout(800);
  await expect(dialog).toBeVisible();
  const done = dialog.getByRole("button", { name: "Done" });
  await expect(done).toBeFocused();
  await expect(dialog.getByRole("button", { name: "Open agentx" })).toHaveCount(
    0
  );
  // The checks scroll from the keyboard: their pane takes the focus.
  const pane = dialog.getByRole("region", { name: "Checks" });
  await pane.focus();
  await expect(pane).toBeFocused();

  await dialog.getByRole("button", { name: "Copy report" }).click();
  await expect
    .poll(
      async () =>
        await page.evaluate(async () => await navigator.clipboard.readText())
    )
    .toContain("✓ git");
  await done.click();
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole("heading", { level: 1, name: "Settings" })
  ).toBeVisible();
  await expect(page).toHaveURL(/#\/settings$/u);
  // The checks ran again, `version` and `doctor`, and the serve child already running answered
  // the last one: none was started again.
  expect(runs(cli, ["version"])).toBe(2);
  expect(runs(cli, ["doctor"])).toBe(2);
  expect(cli.serveStarts).toBe(1);
});
