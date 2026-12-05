// Runs one shard of the serve suite: every n-th test of its list, so that the slow tests of one
// file spread over the shards. Playwright's own --shard gives each shard a block of tests in file
// order.
//
//   node scripts/serve-shard.ts 2/3 [playwright test options]   every third test, from the second
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const [shard = "", ...options] = process.argv.slice(2);
const [index = 0, total = 0] = shard.split("/").map(Number);
if (!(Number.isInteger(index) && index >= 1 && index <= total)) {
  console.error(
    "usage: node scripts/serve-shard.ts <i>/<n> [playwright test options]"
  );
  process.exit(2);
}

const playwright = [
  "exec",
  "playwright",
  "test",
  "--config",
  "playwright.serve.config.ts",
  ...options,
];
const tests = execFileSync("pnpm", [...playwright, "--list"], {
  encoding: "utf-8",
})
  .split("\n")
  .map((line) => line.trim())
  .filter((line) => line.startsWith("["));
const list = path.join(
  mkdtempSync(path.join(tmpdir(), "serve-shard-")),
  "tests.txt"
);
writeFileSync(list, tests.filter((_, i) => i % total === index - 1).join("\n"));

const run = spawnSync("pnpm", [...playwright, "--test-list", list], {
  stdio: "inherit",
});
process.exit(run.status ?? 1);
