// Runs the frontend in a browser against its own `agentx serve` on this machine (ADR 0016, ADR 0022).
//
//   node scripts/serve.ts dev       the source, on Vite's development server
//   node scripts/serve.ts preview   the built bundle, so that a bug only the build has shows too
//
// It starts Vite on the first free port from 1430 (dev) or 1431 (preview), so that several
// worktrees can run at once, then starts serve with its WebSocket door on a free port, and reads
// the address and token from serve's `listening` event. A plugin answers
// GET /agentx-serve.json with them, only to a page that names this machine.
// The page asks for them each time it connects to serve, so the bundle holds no token and one
// build works with any serve.
// The CLI is built from apps/cli, or AGENTX_CLI names it (agentx-serve.ts). Serve uses this
// shell's environment, so AGENTX_HOME and HOME decide which home it serves.
import path from "node:path";

import { build, createServer, preview } from "vite";
import type { Connect, Plugin } from "vite";

import { cliPath, startServe } from "./agentx-serve.ts";
import type { Door } from "./agentx-serve.ts";

/** Where the page asks for the address and token of serve's WebSocket door. */
const doorPath = "/agentx-serve.json";

const ports = { dev: 1430, preview: 1431 } as const;
type Mode = keyof typeof ports;

const isMode = (value: string | undefined): value is Mode =>
  value === "dev" || value === "preview";

const appDir = path.join(import.meta.dirname, "..");

const fail = (message: string): never => {
  process.stderr.write(`serve: ${message}\n`);
  process.exit(1);
};

/** The names of this machine, the only ones the door's answer goes to. */
const localNames = new Set(["127.0.0.1", "localhost"]);

/**
 * Whether a request's Host names this machine. A page reached through another name, such as one an
 * attacker's DNS points here, does not get the token.
 */
const named = (host: string | undefined): boolean =>
  host !== undefined &&
  URL.canParse(`http://${host}`) &&
  localNames.has(new URL(`http://${host}`).hostname);

/**
 * Answers the page's request for the door, before Vite's fallback answers it with index.html.
 * Vite starts before serve, so the door is set once serve listens.
 */
const doorPlugin = (): { plugin: Plugin; open: (door: Door) => void } => {
  let body = "";
  const answer: Connect.NextHandleFunction = (req, res, next) => {
    if (req.method !== "GET" || req.url?.split("?")[0] !== doorPath) {
      next();
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    if (!named(req.headers.host)) {
      res.statusCode = 403;
      res.end();
      return;
    }
    if (body === "") {
      res.statusCode = 503;
      res.end();
      return;
    }
    res.setHeader("Content-Type", "application/json");
    res.end(body);
  };
  return {
    open: (door) => {
      body = JSON.stringify(door);
    },
    plugin: {
      configurePreviewServer: (server) => {
        server.middlewares.use(answer);
      },
      configureServer: (server) => {
        server.middlewares.use(answer);
      },
      name: "agentx-serve-door",
    },
  };
};

const mode = process.argv.at(2);
if (!isMode(mode)) {
  process.stderr.write("usage: node scripts/serve.ts dev|preview\n");
  process.exit(2);
}
const cli = (() => {
  try {
    return cliPath();
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
})();
if (mode === "preview") {
  await build({ root: appDir });
}

const door = doorPlugin();
// Vite sends CORS headers to a localhost origin by default, which would let a page of another
// site on this machine read the token from the door's answer, so they are turned off.
const startServer = async () => {
  const options = { plugins: [door.plugin], root: appDir };
  const port = ports[mode];
  if (mode === "preview") {
    return await preview({
      ...options,
      preview: { cors: false, port, strictPort: false },
    });
  }
  const dev = await createServer({
    ...options,
    server: { cors: false, port, strictPort: false },
  });
  return await dev.listen();
};
const server = await startServer();

const serve = startServe(cli);
const listening = await (async () => {
  try {
    return await serve.door;
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
})();
if (listening === null) {
  // Serve ended before it listened, such as on a flag it refused.
  await server.close();
  process.exit(await serve.exited);
}
door.open(listening);

server.printUrls();

let stopping = false;
const stop = async (code: number) => {
  if (stopping) {
    return;
  }
  stopping = true;
  await server.close();
  serve.end();
  process.exit(Math.max(code, await serve.exited));
};
process.on("SIGINT", () => {
  void stop(0);
});
process.on("SIGTERM", () => {
  void stop(0);
});

// Serve ending on its own leaves the page with nothing to talk to.
const code = await serve.exited;
if (!stopping) {
  process.stderr.write(`serve: agentx serve exited with code ${code}\n`);
  await stop(code === 0 ? 1 : code);
}
