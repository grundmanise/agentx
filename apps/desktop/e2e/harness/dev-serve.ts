// `pnpm dev:serve` (scripts/serve.ts) on the test's machine: the page's way to serve in a browser.
import { spawn } from "node:child_process";
import { once } from "node:events";
import path from "node:path";
import { createInterface } from "node:readline";

import { expect, test as harness } from "./serve.ts";

const appDir = path.join(import.meta.dirname, "..", "..");

/** The port of a `pnpm dev:serve` on the test's machine, ended with the test. */
export const test = harness.extend<{ devServe: number }>({
  devServe: async ({ machine }, provide) => {
    const child = spawn(process.execPath, ["scripts/serve.ts", "dev"], {
      cwd: appDir,
      env: { ...machine.env, AGENTX_CLI: machine.cli, NO_COLOR: "1" },
      stdio: ["ignore", "pipe", "inherit"],
    });
    const exited = once(child, "close");
    try {
      let port = 0;
      for await (const line of createInterface({ input: child.stdout })) {
        const local = /Local:\s+http:\/\/localhost:(?<port>\d+)\//u.exec(line);
        if (local?.groups !== undefined) {
          port = Number(local.groups.port);
          break;
        }
      }
      // What Vite writes later goes nowhere, so its pipe never fills.
      child.stdout.resume();
      expect(port, "the port pnpm dev:serve names").toBeGreaterThan(0);
      await provide(port);
    } finally {
      child.kill("SIGTERM");
      await exited;
    }
  },
});
