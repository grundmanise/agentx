// Update many skills at once from the Update skills dialog: six installed skills of two sources,
// three with a clean update, one edited locally whose update conflicts, one removed upstream and
// one left unticked. What the dialog says of each lands on disk and in `agentx scan --json`.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import {
  agentx,
  expect,
  expectScreen,
  journal,
  pushToSource,
  scan,
  sourceRepo,
  test,
} from "../harness/serve.ts";
import type { Machine, Skill } from "../harness/serve.ts";

const northwind = "northwind/skills";
const southwind = "southwind/skills";

/** A skill whose one line of guidance is `line`. */
const skill = (name: string, line: string): Skill => ({
  body: `# ${name}\n\n${line}\n`,
  description: `Guidance for ${name.replaceAll("-", " ")}`,
  name,
});

/** The SKILL.md agentx installs of `skill(name, line)`. */
const skillMd = (name: string, line: string) =>
  `---\nname: ${name}\ndescription: ${skill(name, line).description}\n---\n\n${skill(name, line).body}`;

const installed = "Keep it short.";
const upstream = "Keep it short, and link the issue.";
const edited = "Keep it brief.";

const clean = ["api-style", "commit-style", "docs-style"];

const library = (machine: Machine, name: string) =>
  readFileSync(
    path.join(machine.home, ".agents", "skills", name, "SKILL.md"),
    "utf-8"
  );

test("Update with one skill unticked: the clean ones update, the edited one waits as a merge, the rest stay", async ({
  machine,
  page,
}) => {
  mkdirSync(path.join(machine.home, ".claude"));
  sourceRepo(
    machine,
    northwind,
    clean.map((name) => skill(name, installed))
  );
  sourceRepo(machine, southwind, [
    skill("review-style", installed),
    skill("test-style", installed),
    skill("pr-style", installed),
  ]);
  await agentx(
    machine,
    "skill",
    "add",
    `https://github.com/${northwind}`,
    "--all"
  );
  await agentx(
    machine,
    "skill",
    "add",
    `https://github.com/${southwind}`,
    "--all"
  );
  writeFileSync(
    path.join(machine.home, ".agents", "skills", "test-style", "SKILL.md"),
    skillMd("test-style", edited)
  );
  pushToSource(machine, northwind, {
    skills: clean.map((name) => skill(name, upstream)),
  });
  pushToSource(machine, southwind, {
    removed: ["pr-style"],
    skills: [skill("review-style", upstream), skill("test-style", upstream)],
  });

  await page.goto("/#/skills");
  await page
    .getByRole("button", { exact: true, name: "Check updates" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Updates available" });
  const row = (name: string) =>
    dialog
      .getByRole("listitem")
      .filter({ has: page.getByRole("checkbox", { exact: true, name }) });
  // A skill removed upstream has no update to offer.
  await expect(
    dialog.getByRole("checkbox", { name: "All 5 selected" })
  ).toBeChecked();
  await expect(dialog.getByRole("checkbox", { name: "pr-style" })).toHaveCount(
    0
  );
  await expect(row("test-style")).toContainText(
    "Skill has local changes; update merges with edits."
  );
  await row("review-style").getByRole("checkbox").click();
  await dialog
    .getByRole("button", { exact: true, name: "Update 4 skills" })
    .click();

  const ended = page.getByRole("dialog", { name: "Some skills not updated" });
  await expect(ended.getByRole("status")).toHaveText("3 of 4 skills updated");
  // Once the run ended, every skill of the run is left, marked; the conflict says why.
  await expect(ended.getByRole("listitem")).toHaveCount(4);
  await expect(
    ended
      .getByRole("listitem")
      .filter({ hasText: /^Needs a merge: test-style/u })
  ).toContainText("Merge conflict. Open the skill to resolve it.");

  for (const name of clean) {
    expect(library(machine, name)).toBe(skillMd(name, upstream));
  }
  expect(library(machine, "test-style")).toBe(skillMd("test-style", edited));
  expect(library(machine, "review-style")).toBe(
    skillMd("review-style", installed)
  );
  expect(library(machine, "pr-style")).toBe(skillMd("pr-style", installed));
  const inventory = await scan(machine);
  const entries = new Map(
    inventory.library.map((entry) => [entry.name, entry])
  );
  expect(clean.map((name) => entries.get(name)?.candidate)).toEqual([
    undefined,
    undefined,
    undefined,
  ]);
  expect(entries.get("test-style")?.pending_merge).toBe(true);
  expect(entries.get("review-style")?.candidate).toBeDefined();
  expect(entries.get("pr-style")?.drift).toContain("upstream removed");
  expect(journal(machine)).toEqual([]);
  await expectScreen(page, machine, "update-dialog.png");
});
