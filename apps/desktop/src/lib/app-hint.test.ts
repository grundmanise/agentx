// A CLI hint that names a flag or an `agentx` command, in the words of the place that shows it:
// the shared rules, as a table.
import assert from "node:assert/strict";
import { test } from "node:test";

import { againRule, doctorRule, rewriteHint } from "#/lib/app-hint.ts";

const sharedTable: [string | undefined, string | undefined][] = [
  [
    "run 'agentx doctor' and check the library it names",
    "use Run checks in Settings to check the library",
  ],
  [
    "run 'agentx doctor' and check agentx home",
    "use Run checks in Settings to check agentx home",
  ],
  [
    "make SKILL.md UTF-8 text, then run the command again",
    "make SKILL.md UTF-8 text, then publish again",
  ],
  [
    "check that you can write to the library",
    "check that you can write to the library",
  ],
  [undefined, undefined],
];

for (const [hint, want] of sharedTable) {
  test(`rewriteHint(${JSON.stringify(hint)})`, () => {
    assert.equal(
      rewriteHint(hint, [doctorRule, againRule("publish again")]),
      want
    );
  });
}
