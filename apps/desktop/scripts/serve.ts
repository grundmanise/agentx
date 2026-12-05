// Runs the frontend in a browser against its own `agentx serve` on this machine (ADR 0016, ADR 0022).
//
//   node scripts/serve.ts dev       the source, on Vite's development server
//   node scripts/serve.ts preview   the built bundle, so that a bug only the build has shows too
//
// It starts serve with its WebSocket door on a free port and reads the address and token from
// serve's `listening` event, then starts Vite on the first free port from 1430 (dev) or 1431
// (preview), so that several worktrees can run at once. Vite forwards the door on its own port, at
// /agentx-serve-door, so that a browser reaches serve through the page's port alone, such as a port
// a container publishes. A plugin answers GET /agentx-serve.json with that address and serve's
// token. The page asks for them each time it connects to serve, so the bundle holds no token and
// one build works with any serve.
//
// Vite listens on localhost, or with --host on every interface, as inside the container
// (container/compose.yaml).
// The CLI is built from apps/cli, or AGENTX_CLI names it (agentx-serve.ts). Serve uses this
// shell's environment, so AGENTX_HOME and HOME decide which home it serves.
import path from "node:path";
import { parseArgs } from "node:util";

import { build, createServer, preview } from "vite";
import type { Connect, Plugin, ProxyOptions } from "vite";

import { cliPath, startServe } from "./agentx-serve.ts";
import type { Door } from "./agentx-serve.ts";

/** Where the page asks for the address and token of serve's WebSocket door. */
const doorPath = "/agentx-serve.json";
/** Where Vite forwards serve's door. */
const forwardPath = "/agentx-serve-door";

const ports = { dev: 1430, preview: 1431 } as const;
type Mode = keyof typeof ports;

const isMode = (value: string | undefined): value is Mode =>
  value === "dev" || value === "preview";

const appDir = path.join(import.meta.dirname, "..");

const fail = (message: string): never => {
  process.stderr.write(`serve: ${message}\n`);
  process.exit(1);
};

/** The host names serve answers to, which the forward passes on alone. */
const localNames = new Set(["127.0.0.1", "localhost"]);

const hostName = (host: string | undefined): string =>
  host !== undefined && URL.canParse(`http://${host}`)
    ? new URL(`http://${host}`).hostname
    : "";

/**
 * Forwards serve's door at forwardPath. Serve answers only a Host that names it, so the forward
 * names serve instead, after its own check of the page's Host.
 */
const forward = (door: Door): Record<string, ProxyOptions> => ({
  [forwardPath]: {
    bypass: (req) =>
      localNames.has(hostName(req.headers.host)) ? null : false,
    changeOrigin: true,
    rewrite: (url) => `/${url.slice(forwardPath.length)}`,
    target: door.url,
    ws: true,
  },
});

/**
 * Answers the page's request for the door with the forward on the page's own host and port, and
 * serve's token, before Vite's fallback answers it with index.html.
 */
const doorPlugin = (door: Door): Plugin => {
  const answer: Connect.NextHandleFunction = (req, res, next) => {
    if (req.method !== "GET" || req.url?.split("?")[0] !== doorPath) {
      next();
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        token: door.token,
        url: `ws://${req.headers.host}${forwardPath}`,
      })
    );
  };
  return {
    configurePreviewServer: (server) => {
      server.middlewares.use(answer);
    },
    configureServer: (server) => {
      server.middlewares.use(answer);
    },
    name: "agentx-serve-door",
  };
};

const { positionals, values } = (() => {
  try {
    return parseArgs({
      allowPositionals: true,
      options: { host: { type: "boolean" } },
    });
  } catch {
    return { positionals: [], values: {} };
  }
})();
const mode = positionals.at(0);
if (!isMode(mode) || positionals.length > 1) {
  process.stderr.write("usage: node scripts/serve.ts dev|preview [--host]\n");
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
  process.exit(await serve.exited);
}

// Vite sends CORS headers to a localhost origin by default, which would let a page of another
// site on this machine read the token from the door's answer, so they are turned off.
const startServer = async (door: Door) => {
  const options = { plugins: [doorPlugin(door)], root: appDir };
  const common = {
    cors: false,
    host: values.host === true ? true : undefined,
    port: ports[mode],
    proxy: forward(door),
    strictPort: false,
  };
  if (mode === "preview") {
    return await preview({ ...options, preview: common });
  }
  const dev = await createServer({ ...options, server: common });
  return await dev.listen();
};
const server = await startServer(listening);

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
