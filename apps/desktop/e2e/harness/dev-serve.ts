// `pnpm dev:serve` (scripts/serve.ts) on the test's machine: the page's way to serve in a browser.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { connect } from "node:net";
import path from "node:path";
import { createInterface } from "node:readline";

import { expect, test as harness } from "./serve.ts";

const appDir = path.join(import.meta.dirname, "..", "..");

/** The port of a `pnpm dev:serve` on the test's machine, ended with the test. */
export const test = harness.extend<{ devServe: number }>({
  devServe: async ({ machine }, provide, testInfo) => {
    const child = spawn(process.execPath, ["scripts/serve.ts", "dev"], {
      cwd: appDir,
      env: { ...machine.env, AGENTX_CLI: machine.cli, NO_COLOR: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stderr = "";
    child.stderr.setEncoding("utf-8");
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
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
      expect(
        child.exitCode,
        `pnpm dev:serve ended early:\n${stderr}`
      ).toBeNull();
    } finally {
      child.kill("SIGTERM");
      await exited;
      await testInfo.attach("dev-serve-stderr", { body: stderr });
    }
  },
});

/** A connection to the page's server on the loopback address, IPv4 or IPv6, it listens on. */
export const connectLocal = async (port: number) => {
  const sockets = ["127.0.0.1", "::1"].map((address) => connect(port, address));
  const opened = await Promise.any(
    sockets.map(async (socket) => {
      await once(socket, "connect");
      return socket;
    })
  ).catch(() => {
    throw new Error(`nothing listens on localhost:${port}`);
  });
  for (const socket of sockets) {
    if (socket !== opened) {
      socket.destroy();
    }
  }
  return opened;
};
