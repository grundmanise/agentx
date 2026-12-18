// Publishing your own skills to the hub: a new skill from its Publish dialog, then edits from the
// title bar's Publish all, a skill another machine published to first, and hubs that take no push.
// The hub's branch of each skill holds what the library holds once it is published, the title
// bar counts what `agentx scan --json` says is unpublished, and a refusal loses nothing.
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

import {
  agentx,
  expect,
  expectScreen,
  journal,
  launchPassed,
  scan,
  sourceRepo,
  test,
} from "../harness/serve.ts";
import type { Machine } from "../harness/serve.ts";
import { openCreateSkillDialog } from "../harness/skills-header.ts";

/** The typical preset's hub. */
const typicalHub = "example-dev/agentx-hub";

const git = (machine: Machine, hub: string, ...args: string[]) => {
  const ran = spawnSync(
    "git",
    [`--git-dir=${path.join(machine.remotes, `${hub}.git`)}`, ...args],
    { encoding: "utf-8", env: machine.env }
  );
  return ran.status === 0 ? ran.stdout : undefined;
};

/** The files the hub's branch of `name` holds, by path inside the skill; none without a branch. */
const onHub = (machine: Machine, hub: string, name: string) => {
  const listed = git(
    machine,
    hub,
    "ls-tree",
    "-r",
    "--name-only",
    `skills/${name}`
  );
  return Object.fromEntries(
    (listed ?? "")
      .split("\n")
      .filter((file) => file !== "")
      .map((file) => [
        file.slice(name.length + 1),
        git(machine, hub, "show", `skills/${name}:${file}`),
      ])
  );
};

/** How many commits the hub's branch of `name` holds. */
const hubCommits = (machine: Machine, hub: string, name: string) =>
  Number(git(machine, hub, "rev-list", "--count", `skills/${name}`));

const skillDir = (machine: Machine, name: string) =>
  path.join(machine.home, ".agents", "skills", name);

/** The files of the library's skill `name`, by path inside it. */
const inLibrary = (machine: Machine, name: string) => {
  const dir = skillDir(machine, name);
  const files = readdirSync(dir, { encoding: "utf-8", recursive: true }).filter(
    (file) => statSync(path.join(dir, file)).isFile()
  );
  return Object.fromEntries(
    files.map((file) => [file, readFileSync(path.join(dir, file), "utf-8")])
  );
};

/** What the title bar counts: hub skills edited since they were published, and those never published. */
const unpublished = async (machine: Machine) => {
  const inventory = await scan(machine);
  return inventory.library.filter(
    (entry) =>
      entry.kind === "managed" &&
      entry.subpath === undefined &&
      (entry.state === "modified" ||
        (entry.drift?.includes("not published") ?? false))
  ).length;
};

const toasts = (page: Page) => page.getByRole("region", { name: /^Messages/u });
/** Waits for the toasts to go, so that the screenshot does not depend on how fast the run was. */
const quiet = async (page: Page) => {
  await expect(toasts(page).getByRole("listitem")).toHaveCount(0);
};
const pane = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Skill details" })
    .getByRole("article", { name });
const syncPill = (page: Page) =>
  page.getByRole("banner").getByRole("button", { name: /to publish|Synced/u });

const openSkill = async (page: Page, name: string) => {
  await page
    .getByRole("navigation", { name: "Skills" })
    .getByRole("button", { exact: true, name })
    .click();
  await expect(
    pane(page, name).getByRole("heading", { level: 1, name })
  ).toBeVisible();
};

/** Publish on the banner `banner` of `name`, then Publish in its dialog. */
const publish = async (page: Page, name: string, banner: string) => {
  await pane(page, name)
    .getByRole("note", { name: banner })
    .getByRole("button", { exact: true, name: "Publish" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Publish changes" });
  await dialog.getByRole("button", { exact: true, name: "Publish" }).click();
  await expect(dialog).toBeHidden();
};

/** Points the hub at github.com/<slug> from Settings, on a machine with none set. */
const linkHub = async (page: Page, slug: string) => {
  await launchPassed(page);
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { exact: true, name: "Settings" })
    .click();
  const form = page.getByRole("form", { name: "Hub URL" });
  await form
    .getByRole("textbox", { name: "Hub URL" })
    .fill(`https://github.com/${slug}`);
  await form.getByRole("button", { exact: true, name: "Save" }).click();
  await expect(toasts(page).getByText("Linked hub")).toBeVisible();
  await quiet(page);
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { exact: true, name: "Skills" })
    .click();
};

/** A skill made on a machine with an agent, as a person does with `agentx skill new`. */
const memo = async (machine: Machine) => {
  mkdirSync(path.join(machine.home, ".claude"));
  await agentx(
    machine,
    "skill",
    "new",
    "memo",
    "--description",
    "Write a one-page decision memo"
  );
  return inLibrary(machine, "memo");
};

test.describe("on a machine with a hub", () => {
  test.use({ preset: "typical" });

  test("a new skill from its Publish dialog, then edits to it and another from Publish all", async ({
    machine,
    page,
  }) => {
    await page.goto("/#/skills");
    await expect(syncPill(page)).toHaveText(
      `${await unpublished(machine)} to publish`
    );

    await openCreateSkillDialog(page);
    const create = page.getByRole("dialog", { name: "Create skill" });
    await create.getByRole("textbox", { name: "Name" }).fill("incident-notes");
    await create
      .getByRole("textbox", { name: "Description" })
      .fill("Write up an incident: timeline, cause and follow-ups");
    await create.getByRole("button", { exact: true, name: "Create" }).click();
    await expect(syncPill(page)).toHaveText("2 to publish");
    expect(await unpublished(machine)).toBe(2);
    await publish(page, "incident-notes", "Not published");
    await expect(
      toasts(page).getByText("Published incident-notes skill")
    ).toBeVisible();
    expect(onHub(machine, typicalHub, "incident-notes")).toEqual(
      inLibrary(machine, "incident-notes")
    );
    await expect(syncPill(page)).toHaveText("1 to publish");

    const skillMd = path.join(skillDir(machine, "incident-notes"), "SKILL.md");
    writeFileSync(
      skillMd,
      `${readFileSync(skillMd, "utf-8")}\n## Follow-ups\n\nGive each one an owner and a date.\n`
    );
    writeFileSync(
      path.join(skillDir(machine, "incident-notes"), "timeline.md"),
      "# Timeline\n\nOne line per event, in UTC.\n"
    );
    await expect(
      pane(page, "incident-notes").getByRole("note", {
        name: "Edits not published",
      })
    ).toBeVisible();
    await expect(syncPill(page)).toHaveText("2 to publish");
    expect(await unpublished(machine)).toBe(2);

    await syncPill(page).click();
    await page
      .getByRole("dialog", { name: "Sync" })
      .getByRole("button", { exact: true, name: "Publish all" })
      .click();
    await expect(toasts(page).getByText("Published 2 skills")).toBeVisible();
    await expect(syncPill(page)).toHaveText("Synced");
    expect(await unpublished(machine)).toBe(0);
    for (const name of ["incident-notes", "standup-summary"]) {
      expect(onHub(machine, typicalHub, name)).toEqual(
        inLibrary(machine, name)
      );
    }
    expect(hubCommits(machine, typicalHub, "incident-notes")).toBe(2);
    await expect(pane(page, "incident-notes").getByRole("note")).toHaveCount(0);
    // The focus leaves the title bar's pill, whose tooltip says when the hub was checked.
    await openSkill(page, "incident-notes");
    await quiet(page);
    expect(journal(machine)).toEqual([]);
    await expectScreen(page, machine, "published.png");
  });

  test("another machine published first: the publish is refused, and both versions are kept", async ({
    machine,
    page,
    secondMachine,
  }) => {
    // The page's serve checked the hub once, at its start, before the other machine publishes.
    await expect
      .poll(async () => {
        const inventory = await scan(machine);
        return inventory.updates_checked;
      })
      .toBeDefined();
    await agentx(
      secondMachine,
      "source",
      "add",
      `https://github.com/${typicalHub}`,
      "--hub"
    );
    await agentx(secondMachine, "skill", "add", "--name", "release-notes");
    const theirs = path.join(
      secondMachine.home,
      ".agents",
      "skills",
      "release-notes",
      "SKILL.md"
    );
    writeFileSync(
      theirs,
      readFileSync(theirs, "utf-8").replace(
        "Write a short announcement",
        "Write a two-line announcement"
      )
    );
    await agentx(secondMachine, "skill", "publish", "release-notes");
    const published = onHub(machine, typicalHub, "release-notes");

    const mine = path.join(skillDir(machine, "release-notes"), "SKILL.md");
    writeFileSync(
      mine,
      `${readFileSync(mine, "utf-8")}\n## Tone\n\nThank the people who reported bugs.\n`
    );
    const edited = inLibrary(machine, "release-notes");
    await page.goto("/#/skills");
    await openSkill(page, "release-notes");
    await publish(page, "release-notes", "Edits not published");
    await expect(
      toasts(page).getByText(
        "There is a newer version of release-notes skill on the hub. Update it first, then publish your changes."
      )
    ).toBeVisible();
    await expect(
      toasts(page).getByRole("button", { name: "Update" })
    ).toBeVisible();
    expect(inLibrary(machine, "release-notes")).toEqual(edited);
    expect(onHub(machine, typicalHub, "release-notes")).toEqual(published);
    expect(journal(machine)).toEqual([]);
    // Alt+T opens the toasts, which then stay until they close.
    await page.keyboard.press("Alt+KeyT");
    await expectScreen(page, machine, "published-elsewhere.png");
  });
});

test("a hub whose hook refuses the push: the app says so, and the skill stays unpublished", async ({
  machine,
  page,
}) => {
  sourceRepo(machine, "example-dev/agentx-hub", []);
  const hook = path.join(
    machine.remotes,
    "example-dev",
    "agentx-hub.git",
    "hooks",
    "pre-receive"
  );
  writeFileSync(
    hook,
    '#!/bin/sh\necho "pushes are closed for review" >&2\nexit 1\n'
  );
  chmodSync(hook, 0o755);
  const files = await memo(machine);
  await page.goto("/#/skills");
  await linkHub(page, "example-dev/agentx-hub");
  await openSkill(page, "memo");
  await publish(page, "memo", "Not published");
  await expect(
    toasts(page).getByText(
      "The hub declined skills/memo: pre-receive hook declined: pushes are closed for review. Publish again once the hub takes it."
    )
  ).toBeVisible();
  await expect(
    pane(page, "memo").getByRole("note", { name: "Not published" })
  ).toBeVisible();
  expect(onHub(machine, "example-dev/agentx-hub", "memo")).toEqual({});
  expect(inLibrary(machine, "memo")).toEqual(files);
  expect(journal(machine)).toEqual([]);
  await expectScreen(page, machine, "hub-declined.png");
});

test("a read-only hub: Publish and Publish all say why, and publish nothing", async ({
  machine,
  page,
}) => {
  test.skip(
    process.getuid?.() === 0,
    "root may write to any folder, so no hub is read-only to it"
  );
  sourceRepo(machine, "example-dev/agentx-hub", []);
  const bare = path.join(machine.remotes, "example-dev", "agentx-hub.git");
  spawnSync("chmod", ["-R", "a-w", bare]);
  try {
    const files = await memo(machine);
    await page.goto("/#/skills");
    await linkHub(page, "example-dev/agentx-hub");
    await openSkill(page, "memo");
    const publishButton = pane(page, "memo")
      .getByRole("note", { name: "Not published" })
      .getByRole("button", { exact: true, name: "Publish" });
    await expect(publishButton).toHaveAttribute("aria-disabled", "true");
    await syncPill(page).click();
    await expect(
      page
        .getByRole("dialog", { name: "Sync" })
        .getByRole("button", { exact: true, name: "Publish all" })
    ).toHaveAttribute("aria-disabled", "true");
    await page.keyboard.press("Escape");
    // A click away closes the tooltip the title bar's pill shows once the focus is back on it.
    await openSkill(page, "memo");
    await publishButton.hover();
    await expect(page.getByRole("tooltip")).toHaveText(
      "example-dev/agentx-hub is read-only"
    );
    expect(onHub(machine, "example-dev/agentx-hub", "memo")).toEqual({});
    expect(inLibrary(machine, "memo")).toEqual(files);
    expect(journal(machine)).toEqual([]);
    await expectScreen(page, machine, "hub-read-only.png");
  } finally {
    spawnSync("chmod", ["-R", "u+w", bare]);
  }
});
