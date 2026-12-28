import assert from "node:assert/strict";
import { test } from "node:test";

import type { AgentOptionValue } from "#/cli/events.gen.ts";
import {
  changesOf,
  changeText,
  editorOf,
  editText,
  leavesOf,
  nameOf,
  parseText,
  pruned,
  treeOf,
  valueAt,
} from "#/screens/agents/options.ts";

const option = (
  type: AgentOptionValue["type"],
  value?: unknown
): AgentOptionValue => ({
  listed: true,
  path: ["k"],
  set: value !== undefined,
  type,
  value,
});

test("an option is edited as its type says, or as JSON when its value is of another", () => {
  const cases: [AgentOptionValue, string][] = [
    [option("boolean"), "switch"],
    [option("boolean", { until: "today" }), "json"],
    [option("enum", "never"), "choice"],
    [option("enum", { granular: true }), "json"],
    [option("integer", 3), "number"],
    [option("integer", "x"), "number"],
    [option("list", ["a", "b"]), "lines"],
    [option("list", ["two\nlines"]), "json"],
    [option("list", [{ matcher: "*" }]), "json"],
    [option("object", true), "json"],
    [option("any", "text"), "text"],
  ];
  for (const [o, kind] of cases) {
    assert.equal(editorOf(o), kind, JSON.stringify(o));
  }
});

test("a typed text is the value it stands for", () => {
  assert.equal(editText(option("list", ["a", "b"])), "a\nb");
  assert.deepEqual(parseText(option("list"), "a\n\n b \n"), {
    value: ["a", " b "],
  });
  assert.deepEqual(parseText(option("integer"), "12"), { value: 12 });
  assert.deepEqual(parseText(option("integer"), " "), { value: undefined });
  assert.deepEqual(parseText(option("integer"), "x"), { value: "x" });
  assert.deepEqual(parseText(option("object"), '{"a": 1}'), {
    value: { a: 1 },
  });
  assert.deepEqual(parseText(option("object"), "{"), {
    problem: "this is not valid JSON",
  });
});

test("a change of a list says the entries that went and came", () => {
  assert.deepEqual(changeText({ new: ["a", "c"], old: ["a", "b"] }), {
    came: "c",
    gone: "b",
  });
  assert.deepEqual(changeText({ new: ["a"], old: undefined }), {
    came: '["a"]',
  });
  assert.deepEqual(changeText({ new: undefined, old: true }), {
    came: "Not set",
    gone: "On",
  });
});

const nested: AgentOptionValue[] = [
  { group: true, listed: false, path: ["a"], set: true, type: "object" },
  { group: true, listed: false, path: ["a", "b"], set: true, type: "object" },
  { listed: false, path: ["a", "b", "x.y"], set: true, type: "any", value: 1 },
  { listed: true, path: ["a", "c"], set: false, type: "string" },
  { listed: false, path: ["a.c"], set: true, type: "any", value: "dotted" },
];

const names = (tree: ReturnType<typeof treeOf>) =>
  leavesOf(tree).map(({ path }) => nameOf(path));

test("options are in the groups the file has them in, whatever their names hold", () => {
  const tree = treeOf(nested);
  assert.deepEqual(names(tree), ["a.c", "a \u203A c", "a \u203A b \u203A x.y"]);
  assert.deepEqual(names(pruned(tree, (o) => o.set)), [
    "a.c",
    "a \u203A b \u203A x.y",
  ]);
  assert.deepEqual(valueAt(nested, ["a"]), { b: { "x.y": 1 } });
});

test("a change of a whole group is one of each option it changed", () => {
  const change = {
    at: "2026-01-02T03:04:05Z",
    by: "outside",
    file: "f",
    id: 1,
    new: { b: { "x.y": 1 }, c: "same" },
    old: { c: "same" },
    option: ["a"],
  } as const;
  const of = (...path: string[]) =>
    changesOf([{ ...change, option: [...change.option] }], {
      listed: true,
      path,
      set: true,
      type: "any",
    }).map(({ old, new: now }) => [old, now]);
  assert.deepEqual(of("a", "b", "x.y"), [[undefined, 1]]);
  assert.deepEqual(of("a", "c"), []);
  assert.deepEqual(of("a.c"), []);
});
