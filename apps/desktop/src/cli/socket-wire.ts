// The wire to serve: JSON-RPC 2.0 over serve's WebSocket door (docs/spec/cli-contract.md, The
// WebSocket door), in the app as in a browser (ADR 0022). The page asks its launcher where the door
// is each time it connects: inside the Tauri window the Rust shell answers the command
// `serve_door`, and in a browser `pnpm dev:serve` answers GET /agentx-serve.json, each with the url
// and token of serve's `listening` event. One connection carries every run and request of the
// page, and stands for a serve child: each connection has a child id of its own, a closed one is a
// child that ended, and the next one is its restart, with the supervisor's backoff. Inside the
// window, the Rust shell's `serve_end` says why a serve whose connection closed ended. The JSON-RPC
// itself is rpc-client.ts.
import { invoke } from "@tauri-apps/api/core";

import { isObject, peer, rpcCalls, wireEvents } from "#/cli/rpc-client.ts";
import type { Peer } from "#/cli/rpc-client.ts";
import type { Resolution, ServeExit, Wire } from "#/cli/transport.ts";
import { inApp } from "#/lib/platform.ts";
import { slot } from "#/lib/slot.ts";

/** The path, on the page's own server, that answers where serve's door is. */
const DOOR_PATH = "/agentx-serve.json";

// The restart backoff of the supervisor (src-tauri/src/supervisor.rs): the first delay, the cap,
// and how long a connection must have stayed open for the next delay to start from the first.
const BACKOFF_FIRST_MS = 500;
const BACKOFF_CAP_MS = 30_000;
const BACKOFF_RESET_MS = 60_000;

/** Where serve's door is, as its `listening` event says. */
interface Door {
  url: string;
  token: string;
}

const isDoor = (value: unknown): value is Door =>
  isObject(value) &&
  typeof value.url === "string" &&
  typeof value.token === "string";

/** Where the door is, as the page's server says; undefined when it knows of no serve. */
const fetchDoor = async (): Promise<Door | undefined> => {
  try {
    const response = await fetch(DOOR_PATH, {
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (!response.ok) {
      return undefined;
    }
    const body: unknown = await response.json();
    return isDoor(body) ? body : undefined;
  } catch {
    return undefined;
  }
};

/**
 * Where the door is, as the page's launcher says: the Rust shell inside the Tauri window, which
 * says why when serve is not ready, or the page's own server in a browser.
 */
const askDoor = async (): Promise<Door> => {
  if (inApp) {
    const door: unknown = await invoke("serve_door").catch((error: unknown) => {
      throw new Error(String(error));
    });
    if (!isDoor(door)) {
      throw new Error("the app named no door of agentx serve");
    }
    return door;
  }
  const door = await fetchDoor();
  if (door === undefined) {
    throw new Error(
      `no agentx serve answers this page: ${DOOR_PATH} names none, so start the page with pnpm dev:serve`
    );
  }
  return door;
};

/** How a serve child ended. */
type End = Pick<ServeExit, "reason" | "failed">;

const isEnd = (value: unknown): value is End =>
  isObject(value) &&
  typeof value.reason === "string" &&
  typeof value.failed === "boolean";

/**
 * How the serve whose door is at `url` ended, now that the connection to it closed with `code`:
 * inside the Tauri window as the Rust shell says once it has seen serve end, which carries why;
 * else, as for a serve that still runs or in a browser, how the connection closed.
 */
const endOf = async (url: string, code: number): Promise<End> => {
  const closed = {
    failed: false,
    reason: `the connection to agentx serve closed with code ${code}`,
  };
  if (!inApp) {
    return closed;
  }
  try {
    const end: unknown = await invoke("serve_end", { url });
    return isEnd(end) ? end : closed;
  } catch {
    return closed;
  }
};

const events = wireEvents();

/** Whether serve was started: its own events are passed on, and a closed connection reopens. */
let started = false;

/**
 * Opens a connection; `onClose` is called as soon as an open one closes, with how serve ended
 * once that is known. The connection's requests fail with it.
 */
const open = async (
  childId: number,
  onClose: (end: Promise<End>, openedAt: number) => void
): Promise<Peer> => {
  const door = await askDoor();
  const ws = new WebSocket(
    `${door.url}?token=${encodeURIComponent(door.token)}`
  );
  const connected = peer(
    childId,
    (message) => {
      ws.send(JSON.stringify({ jsonrpc: "2.0", ...message }));
    },
    started,
    events.emitLine
  );
  ws.addEventListener("message", ({ data }) => {
    connected.receive(data);
  });

  const opened = slot<boolean>();
  ws.addEventListener("open", () => {
    opened.put(true);
  });
  ws.addEventListener("close", () => {
    opened.put(false);
  });
  if ((await opened.take()) !== true) {
    throw new Error(`cannot connect to agentx serve at ${door.url}`);
  }
  const openedAt = Date.now();

  ws.addEventListener("close", ({ code }) => {
    const end = endOf(door.url, code);
    onClose(end, openedAt);
    void (async () => {
      const { reason } = await end;
      connected.close(reason);
    })();
  });
  return connected;
};

/** The connection open or opening, if any, and its child id. */
let current: Promise<Peer> | undefined;
let currentChild = 0;
/** The child id of the next connection; the first is 1. */
let nextChild = 1;
let delay = BACKOFF_FIRST_MS;
let reopening: ReturnType<typeof setTimeout> | undefined;

/** The connection, opened when there is none. */
const connection = async (): Promise<Peer> => {
  if (current !== undefined) {
    return await current;
  }
  clearTimeout(reopening);
  reopening = undefined;
  const childId = nextChild;
  nextChild += 1;

  /** Reports this connection as a serve child that ended, and opens another after the delay. */
  const restart = (end: End) => {
    const wait = delay;
    delay = Math.min(delay * 2, BACKOFF_CAP_MS);
    events.emitExit({ childId, restartInMs: wait, ...end });
    reopening = setTimeout(() => {
      reopening = undefined;
      void (async () => {
        try {
          await connection();
        } catch {
          // A connection that cannot open restarts itself.
        }
      })();
    }, wait);
  };

  const opening = open(childId, (end, openedAt) => {
    if (currentChild !== childId) {
      return;
    }
    current = undefined;
    if (Date.now() - openedAt >= BACKOFF_RESET_MS) {
      delay = BACKOFF_FIRST_MS;
    }
    if (started) {
      void (async () => {
        restart(await end);
      })();
    }
  });
  current = opening;
  currentChild = childId;
  try {
    return await opening;
  } catch (error) {
    if (currentChild === childId) {
      current = undefined;
      // While serve is started, a connection that cannot open, as while serve is not ready, is a
      // child that could not start, and is tried again.
      if (started) {
        restart({
          failed: true,
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    }
    throw error;
  }
};

/** Inside the Tauri window, the CLI the Rust shell found; in a browser, the door of the page's serve. */
const resolve = async (): Promise<Resolution> => {
  if (inApp) {
    return await invoke<Resolution>("cli_resolve");
  }
  const door = await fetchDoor();
  return door === undefined
    ? { found: null, path: null }
    : { found: "serve", path: door.url };
};

const calls = rpcCalls({
  connection,
  current: (): Promise<Peer> | undefined => (started ? current : undefined),
  emitLine: events.emitLine,
  onRunEnd: events.emitRunEnd,
  onStart: () => {
    started = true;
  },
});

export const socketWire: Wire = {
  cancel: calls.cancel,
  onRunEnd: events.onRunEnd,
  resolve,
  run: calls.run,
  serve: {
    logPath: async () => {
      if (!inApp) {
        throw new Error("the serve log is not reachable from a browser");
      }
      return await invoke<string>("serve_log_path");
    },
    onEvent: events.onLine,
    onExit: events.onExit,
    request: calls.request,
    start: calls.start,
    verbose: async (on: boolean) => {
      if (!inApp) {
        throw new Error("serve's log level cannot be set from a browser");
      }
      await invoke("serve_verbose", { on });
    },
  },
};
