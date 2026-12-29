import { test as base } from "@playwright/test";
import type { Page, WebSocketRoute } from "@playwright/test";

import { SCHEMA_VERSION } from "#/cli/events.gen.ts";

import { expect, test } from "./harness/cli.ts";

// The transport on serve's WebSocket door, in what e2e/serve cannot make a real serve do: end
// under the Rust shell and wait to restart, send a line that is not JSON or an error answer, or be
// missing. A harness module calls the transport module and writes what it receives into the page:
// one list item per line, result, serve line or serve exit, as "<what> <JSON>". Inside the Tauri
// window the mocked Rust shell names the door (`serve_door`), starts serve and says how it ended
// (`serve_end`); in a browser there is no Tauri runtime, so the test stands in for
// `pnpm dev:serve` by answering /agentx-serve.json and for serve with a routed WebSocket.

const received = (page: Page) =>
  page.getByRole("list", { name: "Received" }).getByRole("listitem");

/** What the page received, each item as its kind and its parsed JSON. */
const items = async (page: Page) => {
  const texts = await received(page).allTextContents();
  return texts.map((text) => {
    const space = text.indexOf(" ");
    const value: unknown = JSON.parse(text.slice(space + 1));
    return { value, what: text.slice(0, space) };
  });
};

/** Opens a page that holds only the harness module, so the app does not launch. */
const openHarness = async (page: Page) => {
  await page.route("/", async (route) => {
    await route.fulfill({
      body: '<!doctype html><script type="module" src="/e2e/harness/transport.ts"></script>',
      contentType: "text/html",
    });
  });
  await page.goto("/");
  await page.waitForFunction(() => "transport" in window);
};

test.describe("in the app", () => {
  test.beforeEach(async ({ cli, page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Skills" })).toBeVisible();
    // The launch ran version and doctor; each test reads only its own lines.
    await expect.poll(() => cli.commands.length).toBe(2);
    cli.commands.splice(0);
    await page.addScriptTag({
      type: "module",
      url: "/e2e/harness/transport.ts",
    });
    await page.waitForFunction(() => "transport" in window);
  });

  test("a reader may stop reading a run's lines", async ({ cli, page }) => {
    const version = cli.register(["version"], {
      events: [
        { cli_version: "1.2.0", type: "version" },
        { ok: true, type: "result" },
      ],
      holdAfter: 1,
    });
    await page.evaluate(() => window.transport.runAndStopReading(["version"]));
    await expect(received(page)).toHaveCount(1);

    version.release();
    await expect(received(page)).toHaveCount(2);
    const [, result] = await items(page);
    expect(result).toMatchObject({
      value: { events: [{ type: "version" }, { type: "result" }], exitCode: 0 },
      what: "result",
    });
  });

  test("a serve exit is reported, and later events carry the new child's id", async ({
    cli,
    page,
  }) => {
    await page.evaluate(async () => await window.transport.serveStart());
    const doctor = cli.register(["doctor"], { holdAfter: 0 });
    await page.evaluate(() => window.transport.run(["doctor"]));
    await doctor.started;
    await cli.serveEmit([{ type: "inventory" }]);
    await cli.serveExit({
      failed: true,
      reason: "agentx serve exited with code 1: boom",
    });
    cli.serveRestart(2);
    await cli.serveEmit([{ type: "inventory" }]);

    await expect(received(page)).toHaveCount(4);
    const all = await items(page);
    const [first] = all;
    const [exit, next] = all.filter((item) => item.what !== "result").slice(1);
    expect(first).toMatchObject({ value: { childId: 1 }, what: "serve" });
    // The run the child had not answered is lost, with how the child ended, as the Rust shell saw it.
    expect(all.filter((item) => item.what === "result")).toEqual([
      {
        value: expect.objectContaining({
          exitCode: null,
          lost: "agentx serve exited with code 1: boom",
        }),
        what: "result",
      },
    ]);
    expect(exit).toEqual({
      value: {
        childId: 1,
        failed: true,
        reason: "agentx serve exited with code 1: boom",
        restartInMs: 500,
      },
      what: "exit",
    });
    expect(next).toMatchObject({ value: { childId: 2 }, what: "serve" });
  });

  test("a command run while serve waits to restart starts the next child at once", async ({
    cli,
    page,
  }) => {
    await page.evaluate(async () => await window.transport.serveStart());
    await cli.serveExit();
    await page.evaluate(() => window.transport.run(["version"]));

    await expect(received(page).filter({ hasText: /^result /u })).toHaveCount(
      1
    );
    const all = await items(page);
    expect(all.find((item) => item.what === "result")).toMatchObject({
      value: { events: [{ type: "version" }], exitCode: 0 },
    });
    // A connection that closed while serve still runs carries no reason of serve's own.
    expect(all.find((item) => item.what === "exit")).toEqual({
      value: {
        childId: 1,
        failed: false,
        reason: "the connection to agentx serve closed with code 1006",
        restartInMs: 500,
      },
      what: "exit",
    });
    expect(cli.serveStarts).toBe(2);
  });

  test("the mock refuses a command line the CLI would refuse", async ({
    cli,
    page,
  }) => {
    const url = "https://github.com/acme/skills";
    await page.evaluate((u) => {
      window.transport.run(["skill", "add", u, "--tooo", "x"]);
      window.transport.run(["skill", "addd", u]);
      window.transport.run(["skill", "remove", "pdf", "--remote=yes"]);
      window.transport.run(["skill", "list"]);
    }, url);

    await expect(received(page)).toHaveCount(4);
    const refused = cli.takeRefusals();
    expect(refused).toEqual([
      `"skill add ${url} --tooo x": agentx skill add has no flag --tooo`,
      `"skill addd ${url}": agentx skill has no command "addd"`,
      `"skill remove pdf --remote=yes": --remote is a boolean flag and takes no value, but was given "yes"`,
      `"skill list": the test registered no reply`,
    ]);
    const errors = await items(page);
    expect(errors.map((item) => item.what)).toEqual([
      "error",
      "error",
      "error",
      "error",
    ]);
    expect(cli.commands).toEqual([
      ["skill", "add", url, "--tooo", "x", "--json"],
      ["skill", "addd", url, "--json"],
      ["skill", "remove", "pdf", "--remote=yes", "--json"],
      ["skill", "list", "--json"],
    ]);
  });
});

// In a browser: the door /agentx-serve.json names, and the routed serve behind it.
const DOOR = { token: "t0k/en", url: "ws://127.0.0.1:4999/" };

/** What serve was sent, and the connections it was sent on, in order. */
interface Serve {
  connections: WebSocketRoute[];
  received: Record<string, unknown>[];
}

const startServe = async (
  page: Page,
  onOpen?: (ws: WebSocketRoute) => void
) => {
  const serve: Serve = { connections: [], received: [] };
  await page.route("/agentx-serve.json", async (route) => {
    await route.fulfill({ json: DOOR });
  });
  await page.routeWebSocket(/^ws:\/\/127\.0\.0\.1:4999\//u, (ws) => {
    serve.connections.push(ws);
    ws.onMessage((data) => {
      if (typeof data === "string") {
        const message: unknown = JSON.parse(data);
        if (typeof message === "object" && message !== null) {
          serve.received.push({ ...message });
        }
      }
    });
    onOpen?.(ws);
  });
  return serve;
};

const sendEvent = (ws: WebSocketRoute, params: Record<string, unknown>) => {
  ws.send(JSON.stringify({ jsonrpc: "2.0", method: "event", params }));
};

const answer = (ws: WebSocketRoute, id: unknown, result: unknown) => {
  ws.send(JSON.stringify({ id, jsonrpc: "2.0", result }));
};

const inventory = (counter: number) => ({
  instance_id: "i1",
  mcp_servers: [],
  plugins: [],
  scan_counter: counter,
  schema_version: SCHEMA_VERSION,
  skills: [],
  type: "inventory",
});

/** The requests serve received with this method. */
const sent = (serve: Serve, method: string) =>
  serve.received.filter((m) => m.method === method);

base.describe("in a browser", () => {
  base(
    "a line of a run that is not JSON is passed on as invalid, and kept with the result",
    async ({ page }) => {
      const serve = await startServe(page);
      await openHarness(page);
      const runId = await page.evaluate(() =>
        window.transport.run(["version"])
      );
      await expect.poll(() => sent(serve, "run")).toHaveLength(1);
      const [ws] = serve.connections;
      if (ws === undefined) {
        throw new Error("no connection");
      }
      sendEvent(ws, { id: runId, line: "not json", stream: "stdout" });
      answer(ws, runId, { cancelled: false, exit_code: 0, timed_out: false });

      await expect(received(page)).toHaveCount(2);
      expect(await items(page)).toEqual([
        {
          value: { kind: "invalid", line: "not json", stream: "stdout" },
          what: "line",
        },
        {
          value: {
            cancelled: false,
            events: [],
            exitCode: 0,
            invalid: [{ line: "not json", stream: "stdout" }],
            logs: [],
            timedOut: false,
          },
          what: "result",
        },
      ]);
    }
  );

  base(
    "a listing serve holds none of is a listing event with no skills",
    async ({ page }) => {
      const serve = await startServe(page, (ws) => {
        sendEvent(ws, { event: inventory(1), stream: "stdout" });
      });
      await openHarness(page);
      await page.evaluate(async () => {
        await window.transport.serveStart();
        await window.transport.serveRequest({
          request_id: "l1",
          source: "https://github.com/acme/none",
          type: "listing",
        });
      });
      await expect.poll(() => sent(serve, "listing")).toHaveLength(1);
      const [ws] = serve.connections;
      ws?.send(
        JSON.stringify({
          error: {
            code: -32_000,
            message: "no listing of https://github.com/acme/none",
          },
          id: "l1",
          jsonrpc: "2.0",
        })
      );

      await expect(received(page)).toHaveCount(2);
      const [, listing] = await items(page);
      expect(listing?.value).toEqual({
        childId: 1,
        event: {
          instance_id: "i1",
          request_id: "l1",
          schema_version: SCHEMA_VERSION,
          source: "https://github.com/acme/none",
          type: "listing",
        },
        kind: "event",
      });
    }
  );

  base(
    "a refresh whose scan failed is a refresh_complete that is not ok",
    async ({ page }) => {
      const serve = await startServe(page, (ws) => {
        sendEvent(ws, { event: inventory(1), stream: "stdout" });
      });
      await openHarness(page);
      await page.evaluate(async () => {
        await window.transport.serveStart();
        await window.transport.serveRequest({
          request_id: "r1",
          type: "refresh",
        });
      });
      await expect.poll(() => sent(serve, "refresh")).toHaveLength(1);
      const [ws] = serve.connections;
      ws?.send(
        JSON.stringify({
          error: { code: -32_000, message: "the scan failed: disk full" },
          id: "r1",
          jsonrpc: "2.0",
        })
      );

      await expect(received(page)).toHaveCount(2);
      const [, failed] = await items(page);
      expect(failed?.value).toEqual({
        childId: 1,
        event: {
          error: "the scan failed: disk full",
          instance_id: "i1",
          ok: false,
          request_id: "r1",
          schema_version: SCHEMA_VERSION,
          type: "refresh_complete",
        },
        kind: "event",
      });
    }
  );

  base("with no serve for the page, a run fails to start", async ({ page }) => {
    await page.route("/agentx-serve.json", async (route) => {
      await route.fulfill({ status: 404 });
    });
    await openHarness(page);
    await page.evaluate(() => window.transport.run(["version"]));

    await expect(received(page)).toHaveCount(1);
    expect(await received(page).textContent()).toContain(
      "no agentx serve answers this page"
    );
  });
});
