// The Fork dialog: a CLI hint in its words (`forkHint`), the form a refusal leaves (`formAfter`),
// and the name it suggests (`firstName`).
import assert from "node:assert/strict";
import { test } from "node:test";

import type { ErrorEvent } from "#/cli/events.gen.ts";
import { firstName, forkHint, formAfter } from "#/screens/skills/fork.ts";
import type { ForkFields } from "#/screens/skills/fork.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";

const refused = (message: string, hint: string): ErrorEvent => ({
  code: "refused",
  hint,
  message,
  schema_version: 1,
  type: "error",
});

const beside =
  "fork it under a new name with 'agentx skill fork pdf --name <new>'";

const gitRepo = refused(
  "pdf has a Git repository at /home/me/.agents/skills/pdf/.git",
  `move .git out of the skill, then run 'agentx skill fork pdf' again, or ${beside}`
);

// [the CLI's error, the form as the refusal leaves it, the hint the dialog shows]
const forkTable: [ErrorEvent, ForkFields, string | undefined][] = [
  // Fork ran with the switch off: exit 6 turns it on, and no name is typed yet.
  [gitRepo, "on", "move .git out of the skill, or type a new name"],
  // Fork ran with the switch on and the skill's own name typed.
  [gitRepo, "named", "move .git out of the skill"],
  [gitRepo, "off", "move .git out of the skill, or use a different name"],
  [
    refused(
      "/home/me/.agents/skills/pdf is a symlink to /home/me/work/pdf; forking pdf in its place moves the library directory into the fork's worktree and would move the link rather than the files it leads to",
      `replace the link with the directory it points to, then run 'agentx skill fork pdf' again, or ${beside}`
    ),
    "on",
    "replace the link with the directory it points to, then fork again, or type a new name",
  ],
  [
    refused(
      "the library and agentx home are on different file systems, so pdf cannot be moved into its fork's worktree",
      `keep AGENTX_HOME and AGENTX_LIBRARY on one file system, or ${beside}`
    ),
    "on",
    "keep the library and agentx home on one file system, or type a new name",
  ],
  [
    refused(
      "pdf is already a hub skill",
      "fork it under a new name with 'agentx skill fork pdf --name <new>'"
    ),
    "on",
    "type a new name",
  ],
  [
    refused(
      "Pdf is not a valid skill name",
      "fork it under a valid name with 'agentx skill fork Pdf --name <new>'"
    ),
    "on",
    "type a valid new name",
  ],
  [
    refused(
      "the store already holds notes as a hub skill",
      "choose another name with --name <new>"
    ),
    "named",
    "choose another name",
  ],
  [
    refused(
      "the store already holds pdf as a hub skill",
      "choose another name with --name <new>"
    ),
    "on",
    "type a new name",
  ],
  [
    refused(
      "/home/me/.agentx/worktrees/pdf already exists",
      "move it aside, then run 'agentx skill fork pdf' again"
    ),
    "on",
    "move it aside, then fork again",
  ],
  [
    refused(
      "the import branch refs/heads/managed/pdf records no version agentx can read",
      "run 'agentx doctor' and check the store it names"
    ),
    "on",
    "use Run checks in Settings to check the store",
  ],
  [
    refused(
      "pdf changed while it was being forked, so nothing was changed",
      "run the command again"
    ),
    "on",
    "fork again",
  ],
  // A hint with no flag or command is shown as the CLI wrote it.
  [
    refused(
      "a skill name is at most 64 characters",
      "choose a name such as my-skill"
    ),
    "on",
    "choose a name such as my-skill",
  ],
];

for (const [error, form, want] of forkTable) {
  test(`forkHint(${JSON.stringify(error.hint)}, form ${form})`, () => {
    assert.equal(forkHint(error, 6, "pdf", form), want);
  });
}

// [exit code, switch on when Fork ran, name typed, the form the refusal leaves]
const formTable: [number | null, boolean, string, ForkFields][] = [
  [6, false, "", "on"],
  [6, true, "pdf", "named"],
  [6, true, "", "on"],
  [10, false, "", "off"],
  [null, false, "", "off"],
];

for (const [exitCode, renaming, name, want] of formTable) {
  test(`formAfter(${exitCode}, ${renaming}, ${JSON.stringify(name)})`, () => {
    assert.equal(formAfter(exitCode, renaming, name), want);
  });
}

test("forkHint tells a refusal by exit 6 and the code refused, not by the message alone", () => {
  const error = {
    ...refused(
      "pdf has a Git repository at /home/me/.agents/skills/pdf/.git",
      "move .git out of the skill"
    ),
    code: "internal",
  } as const;
  assert.equal(forkHint(error, 10, "pdf", "off"), "move .git out of the skill");
});

const pluginRow = (name: string): SkillRow => ({
  agents: [],
  description: "",
  enabled: true,
  group: "",
  hasUpdate: false,
  key: name,
  kind: "plugin",
  modified: false,
  name,
  occurrences: [],
  pills: [],
  published: false,
  universal: false,
});

test("firstName: my-<name>, cut to the limit without a hyphen at its end", () => {
  assert.equal(firstName(pluginRow("pdf")), "my-pdf");
  const long = `${"a".repeat(60)}-bcd`;
  const suggested = firstName(pluginRow(long));
  assert.equal(suggested, `my-${"a".repeat(60)}`);
  assert.ok(suggested.length <= 64);
});
