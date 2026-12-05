// The name the Fork dialog suggests, over the pure function of fork.ts.
import assert from "node:assert/strict";
import { test } from "node:test";

import { firstName } from "#/screens/skills/fork.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";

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
