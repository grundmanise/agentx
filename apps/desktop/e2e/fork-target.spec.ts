// The name the Fork dialog suggests, over the pure function of fork.ts.
import { expect, test } from "@playwright/test";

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
  expect(firstName(pluginRow("pdf"))).toBe("my-pdf");
  const long = `${"a".repeat(60)}-bcd`;
  const suggested = firstName(pluginRow(long));
  expect(suggested).toBe(`my-${"a".repeat(60)}`);
  expect(suggested.length).toBeLessThanOrEqual(64);
});
