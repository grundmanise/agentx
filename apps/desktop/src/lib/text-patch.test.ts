import assert from "node:assert/strict";
import { test } from "node:test";

import { patchOf } from "#/lib/text-patch.ts";

const lines = Array.from({ length: 12 }, (_, i) => `${i + 1}`);

test("a patch holds each change with three kept lines round it", () => {
  assert.equal(patchOf(lines, lines, []), "");
  assert.equal(
    patchOf(
      lines,
      lines.map((line) => (line === "5" ? "five" : line)),
      [{ from: 4, newFrom: 4, newTo: 5, to: 5 }]
    ),
    "@@ -2,7 +2,7 @@\n 2\n 3\n 4\n-5\n+five\n 6\n 7\n 8\n"
  );
  assert.equal(
    patchOf(
      lines,
      [...lines.slice(1), "13"],
      [
        { from: 0, newFrom: 0, newTo: 0, to: 1 },
        { from: 12, newFrom: 11, newTo: 12, to: 12 },
      ]
    ),
    "@@ -1,4 +1,3 @@\n-1\n 2\n 3\n 4\n@@ -10,3 +9,4 @@\n 10\n 11\n 12\n+13\n"
  );
});
