import assert from "node:assert/strict";
import { test } from "node:test";

import { fileEdit } from "#/screens/agents/file-edit.ts";

const old = [
  "# Rules",
  "",
  "## Setup",
  "Run setup.",
  "```sh",
  "# first",
  "make",
  "```",
  "",
  "## Tests",
  "Run all.",
];

test("an edit counts its lines and names the sections they are in", () => {
  const now = [
    ...old.slice(0, 6),
    "make all",
    "```",
    "",
    "## Review ##",
    "Ask first.",
  ];
  assert.deepEqual(
    fileEdit(old, now, [
      { from: 6, newFrom: 6, newTo: 7, to: 7 },
      { from: 9, newFrom: 9, newTo: 11, to: 11 },
    ]),
    { added: 3, removed: 3, sections: ["Setup", "Tests", "Review"] }
  );
});

test("a blank line and a file without headings name no section", () => {
  assert.deepEqual(
    fileEdit(
      old,
      [...old.slice(0, 8), ...old.slice(9)],
      [{ from: 8, newFrom: 8, newTo: 8, to: 9 }]
    ),
    { added: 0, removed: 1, sections: [] }
  );
  assert.deepEqual(
    fileEdit([], ["Be brief."], [{ from: 0, newFrom: 0, newTo: 1, to: 0 }]),
    { added: 1, removed: 0, sections: [] }
  );
});
