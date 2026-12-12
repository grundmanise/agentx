// The pending merge of draft as `skill show draft` reports it: two files left to resolve, one
// both sides changed and one the update deleted, and one file that merged on its own.
import type { ConflictEvent } from "#/cli/events.gen.ts";

const skillLocal = `---
name: draft
description: Turn a design doc into a task list, grouped by area.
---

# Draft

Read the design doc and write a task list.

## Steps

1. List the open questions first.
2. Group the tasks by area: UI, CLI, docs.
3. Write one line per task, in the imperative.
4. Keep the list under 30 tasks.
`;

const skillRemote = `---
name: draft
description: Turn a design doc into a task list, grouped by area and owner.
---

# Draft

Read the design doc and write a task list.

## Steps

1. List the open questions first.
2. Group the tasks by area: UI, CLI, docs.
3. Write one line per task, with its owner at the end.
`;

const toneLocal = `# Tone

Write for people who build the product.
Prefer "add" over "implement".
Keep each line under 100 characters.
`;

const exampleLocal = `# Example

- Add the search field to Sources.
`;

const exampleRemote = `# Example

- Add the search field to Sources (UI, Ana).
- Document the search field (docs, Ben).
`;

export const draftConflict: ConflictEvent = {
  base: "b0",
  files: [
    {
      base: "b1",
      mine: "m1",
      mine_text: skillLocal,
      path: "SKILL.md",
      theirs: "t1",
      theirs_text: skillRemote,
    },
    {
      base: "b2",
      mine: "m2",
      mine_text: toneLocal,
      path: "references/tone.md",
      theirs: null,
    },
  ],
  kind: "managed",
  merged: [
    {
      base: "b3",
      mine: "m3",
      mine_text: exampleLocal,
      path: "references/example.md",
      theirs: "t3",
      theirs_text: exampleRemote,
    },
  ],
  mine: "m0",
  name: "draft",
  schema_version: 7,
  theirs: "t0",
  type: "conflict",
};
