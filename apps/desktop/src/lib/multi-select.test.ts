import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  extended,
  noPicks,
  pickModeOf,
  swept,
  toggled,
} from "#/lib/multi-select.ts";
import type { Picks } from "#/lib/multi-select.ts";

const order = ["a", "b", "c", "d", "e"];
const picked = (keys: string[], anchor = keys.at(-1)): Picks => ({
  anchor,
  keys: new Set(keys),
});
/** The row the user opened, with none picked. */
const opened = (anchor: string): Picks => ({ ...noPicks, anchor });

describe("toggled", () => {
  const cases: [string, Picks, string, string | undefined, string[]][] = [
    ["picks a row", noPicks, "b", undefined, ["b"]],
    ["keeps the row the user opened", opened("a"), "c", "a", ["a", "c"]],
    ["leaves out a row the app opened", noPicks, "c", "a", ["c"]],
    ["picks the open row alone", opened("a"), "a", "a", ["a"]],
    ["adds a row", picked(["b"]), "d", "a", ["b", "d"]],
    ["drops a row", picked(["b", "d"]), "b", "a", ["d"]],
    ["drops the last row", picked(["b"]), "b", "a", []],
  ];
  for (const [name, picks, key, open, keys] of cases) {
    it(name, () => {
      assert.deepEqual([...toggled(picks, key, open).keys], keys);
    });
  }
});

describe("extended", () => {
  const cases: [string, Picks, string, boolean, string[], string][] = [
    ["starts from the open row", noPicks, "d", false, ["b", "c", "d"], "b"],
    ["goes up", picked(["d"]), "b", false, ["b", "c", "d"], "d"],
    [
      "replaces the range before",
      picked(["b", "c", "d"], "b"),
      "a",
      false,
      ["a", "b"],
      "b",
    ],
    ["adds the range", picked(["a", "c"]), "d", true, ["a", "c", "d"], "c"],
    [
      "starts over when its anchor is not shown",
      picked(["z"]),
      "c",
      false,
      ["c"],
      "c",
    ],
  ];
  for (const [name, picks, key, add, keys, anchor] of cases) {
    it(name, () => {
      const next = extended(picks, key, { add, open: "b", order });
      assert.deepEqual([...next.keys], keys);
      assert.equal(next.anchor, anchor);
    });
  }
});

it("a sweep adds the rows it went over, either way", () => {
  const at = { open: undefined, order };
  assert.deepEqual(
    [...swept(picked(["a"]), { from: "c", to: "e" }, at).keys],
    ["a", "c", "d", "e"]
  );
  assert.deepEqual(
    [...swept(noPicks, { from: "c", to: "b" }, at).keys],
    ["b", "c"]
  );
});

it("a click alone picks nothing", () => {
  const keys = { ctrlKey: false, metaKey: false, shiftKey: false };
  assert.equal(pickModeOf(keys), undefined);
  assert.deepEqual(pickModeOf({ ...keys, shiftKey: true }), {
    add: false,
    range: true,
  });
});
