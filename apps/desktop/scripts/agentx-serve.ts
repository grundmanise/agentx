// The agentx serve a launcher starts for the frontend in a browser (ADR 0022): `pnpm dev:serve`
// (serve.ts) starts one, and the end-to-end tests that run against a real serve start theirs.
//
// The CLI is built from apps/cli, the commit the frontend's generated event types come from;
// AGENTX_CLI names another executable instead.
import { spawn, spawnSync } from "node:child_process";
import type { ChildProcessByStdio } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";

import { slot } from "#/lib/slot.ts";

/** What serve's `listening` event says: where its WebSocket door is, and its token. */
export interface Door {
  url: string;
  token: string;
}

const appDir = path.join(import.meta.dirname, "..");
const cliDir = path.join(appDir, "..", "cli");

/** The agentx to serve with: AGENTX_CLI, or one built from apps/cli. */
export const cliPath = (): string => {
  const given = process.env.AGENTX_CLI;
  if (given !== undefined && given !== "") {
    return given;
  }
  const out = path.join(appDir, "node_modules", ".cache", "agentx", "agentx");
  mkdirSync(path.dirname(out), { recursive: true });
  const built = spawnSync("go", ["build", "-o", out, "."], {
    cwd: cliDir,
    stdio: "inherit",
  });
  if (built.error !== undefined) {
    throw new Error(
      `cannot run go to build the CLI (${built.error.message}); set AGENTX_CLI to an agentx`
    );
  }
  if (built.status !== 0) {
    throw new Error("go build of apps/cli failed");
  }
  return out;
};

/** A string field of an event, or "" when it has none. */
const field = (event: object, key: string): string => {
  const value: unknown = Reflect.get(event, key);
  return typeof value === "string" ? value : "";
};

/**
 * The door a line of serve's stdout names, when it is the `listening` event. An `error` event,
 * which serve writes when it ends before it listens, is shown, since with --json serve says why on
 * stdout alone.
 */
const parseDoor = (line: string): Door | null => {
  let event: unknown = null;
  try {
    event = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof event !== "object" || event === null) {
    return null;
  }
  const type = field(event, "type");
  if (type === "error") {
    const hint = field(event, "hint");
    process.stderr.write(
      `agentx serve: ${field(event, "message")}\n${hint === "" ? "" : `  ${hint}\n`}`
    );
  }
  const [url, token] = [field(event, "url"), field(event, "token")];
  return type === "listening" && url !== "" && token !== ""
    ? { token, url }
    : null;
};

/** A running `agentx serve --json`, owned by the process that started it. */
export interface Serve {
  /**
   * Where its door is, once it listens; null when it ended before it listened. It rejects when
   * serve could not start.
   */
  door: Promise<Door | null>;
  /** Its exit code, once it ended. */
  exited: Promise<number>;
  /** Closes its standard input, on which it ends. */
  end: () => void;
  /** Kills it, for one that did not end once asked. */
  kill: () => void;
  /** Its process id; undefined when it could not start. */
  pid: number | undefined;
}

/**
 * Starts `agentx serve --json` in `env` (this process's environment when none is given), with its
 * standard error on this process's. Serve ends when its standard input closes, so the pipe stays
 * open, and unwritten, until end().
 */
export const startServe = (cli: string, env?: NodeJS.ProcessEnv): Serve => {
  const child: ChildProcessByStdio<Writable, Readable, null> = spawn(
    cli,
    ["serve", "--json"],
    { env, stdio: ["pipe", "pipe", "inherit"] }
  );
  const closed = slot<number>();
  child.once("close", (code) => {
    closed.put(code ?? 128);
  });
  const exit = async (): Promise<number> => (await closed.take()) ?? 128;
  let startError: Error | undefined;
  child.once("error", (error) => {
    startError = error;
  });
  // Serve writes the `listening` event early, and nothing after it; an `error` event before it is
  // shown. A serve that could not start ends its standard output too, after its error.
  const readDoor = async (): Promise<Door | null> => {
    for await (const line of createInterface({ input: child.stdout })) {
      const found = parseDoor(line);
      if (found !== null) {
        return found;
      }
    }
    if (startError !== undefined) {
      throw new Error(`cannot start ${cli}: ${startError.message}`);
    }
    return null;
  };
  return {
    door: readDoor(),
    end: () => {
      child.stdin.end();
    },
    exited: exit(),
    kill: () => {
      child.kill("SIGKILL");
    },
    pid: child.pid,
  };
};
