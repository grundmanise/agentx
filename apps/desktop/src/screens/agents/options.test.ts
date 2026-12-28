import assert from "node:assert/strict";
import { test } from "node:test";

import type { AgentOptionValue } from "#/cli/events.gen.ts";
import {
  changeText,
  editorOf,
  editText,
  HIDDEN,
  parseText,
} from "#/screens/agents/options.ts";

const option = (
  type: AgentOptionValue["type"],
  value?: unknown
): AgentOptionValue => ({ key: "k", listed: true, type, value });

test("an option is edited as its type says, or as JSON when its value is of another", () => {
  const cases: [AgentOptionValue, string][] = [
    [option("boolean"), "switch"],
    [option("boolean", { until: "today" }), "json"],
    [option("enum", "never"), "choice"],
    [option("enum", { granular: true }), "json"],
    [option("integer", 3), "number"],
    [option("list", ["a", "b"]), "lines"],
    [option("list", ["two\nlines"]), "json"],
    [option("list", [{ matcher: "*" }]), "json"],
    [option("object", true), "json"],
    [option("any", "text"), "text"],
    [option("string", HIDDEN), "text"],
  ];
  for (const [o, kind] of cases) {
    assert.equal(editorOf(o), kind, JSON.stringify(o));
  }
});

test("a typed text is the value it stands for, and a credential never starts as text", () => {
  assert.equal(editText(option("string", HIDDEN)), "");
  assert.equal(editText(option("list", ["a", "b"])), "a\nb");
  assert.deepEqual(parseText(option("list"), "a\n\n b \n"), {
    value: ["a", " b "],
  });
  assert.deepEqual(parseText(option("integer"), "12"), { value: 12 });
  assert.deepEqual(parseText(option("integer"), " "), { value: undefined });
  assert.deepEqual(parseText(option("integer"), "x"), {
    problem: "this is not a number",
  });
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
