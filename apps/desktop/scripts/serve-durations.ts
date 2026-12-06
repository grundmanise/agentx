// A Playwright reporter: writes how long each test of the serve suite took to
// test-results/serve-durations.json, which scripts/serve-shard.ts reads to share the tests among
// its shards. Each test goes by its line of `playwright test --list` without the line and column.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import type {
  FullConfig,
  Reporter,
  TestCase,
  TestResult,
} from "@playwright/test/reporter";

export default class ServeDurations implements Reporter {
  private readonly durations: Record<string, number> = {};
  private outputDir = "test-results";

  onBegin(config: FullConfig) {
    this.outputDir = config.projects[0]?.outputDir ?? this.outputDir;
  }

  onTestEnd(test: TestCase, result: TestResult) {
    const [, project, file, ...titles] = test.titlePath();
    this.durations[[`[${project}]`, file, ...titles].join(" › ")] =
      result.duration;
  }

  onEnd() {
    mkdirSync(this.outputDir, { recursive: true });
    writeFileSync(
      path.join(this.outputDir, "serve-durations.json"),
      `${JSON.stringify(this.durations, null, 2)}\n`
    );
  }
}
