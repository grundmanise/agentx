// Runs one shard of the serve suite. The shards share the tests by the time each took in an earlier
// run (serve-durations.json, written by scripts/serve-durations.ts): the slowest first, each to the
// shard with the least time so far. A test with no time counts the median, so without the file each
// shard gets every n-th test.
//
//   node scripts/serve-shard.ts 2/3 [playwright test options]
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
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

const read: unknown = existsSync("serve-durations.json")
  ? JSON.parse(readFileSync("serve-durations.json", "utf-8"))
  : {};
const durations = new Map(
  Object.entries(typeof read === "object" && read !== null ? read : {}).filter(
    (entry): entry is [string, number] => typeof entry[1] === "number"
  )
);
const timed = tests.map((test) =>
  durations.get(test.replace(/^(?<head>\[[^\]]+\] › \S+):\d+:\d+/u, "$<head>"))
);
const known = timed.filter((duration) => duration !== undefined);
known.sort((a, b) => a - b);
const median = known[Math.floor(known.length / 2)] ?? 1;
const weight = (i: number) => timed[i] ?? median;

const order = tests.map((_, i) => i);
order.sort((a, b) => weight(b) - weight(a) || a - b);
const loads = Array.from({ length: total }, () => 0);
const mine: string[] = [];
for (const i of order) {
  const least = loads.indexOf(Math.min(...loads));
  loads[least] = (loads[least] ?? 0) + weight(i);
  if (least === index - 1) {
    mine.push(tests[i] ?? "");
  }
}

const list = path.join(
  mkdtempSync(path.join(tmpdir(), "serve-shard-")),
  "tests.txt"
);
writeFileSync(list, mine.join("\n"));

const run = spawnSync("pnpm", [...playwright, "--test-list", list], {
  stdio: "inherit",
});
process.exit(run.status ?? 1);
