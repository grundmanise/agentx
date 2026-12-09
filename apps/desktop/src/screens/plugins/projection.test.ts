// How the Plugins screen shows a plugin's version.
import assert from "node:assert/strict";
import { test } from "node:test";

import { shortVersion } from "#/screens/plugins/projection.ts";

test("a commit id shows as its first seven characters, any other version as it is", () => {
  assert.equal(
    shortVersion("305bdd24b3e770484cf4c1c5b6a72334c68ba598"),
    "305bdd2"
  );
  assert.equal(shortVersion("A".repeat(64)), "AAAAAAA");
  assert.equal(shortVersion("1.4.0"), "1.4.0");
  assert.equal(shortVersion("2026120812345678"), "2026120812345678");
  assert.equal(shortVersion(""), "");
});
