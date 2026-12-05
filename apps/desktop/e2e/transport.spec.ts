import { test as base } from "@playwright/test";
import type { Page, WebSocketRoute } from "@playwright/test";

import { expect, firstInventory, test } from "./harness/cli.ts";

// The transport on serve's WebSocket door, under each of the page's launchers. A harness module
// calls the transport module and writes what it receives into the page: one list item per line,
// result, serve line or serve exit, as "<what> <JSON>". Inside the Tauri window the mocked Rust
// shell names the door (`serve_door`), starts serve and says how it ended (`serve_end`); in a
// browser there is no Tauri runtime, so the test stands in for `pnpm dev:serve` by answering
// /agentx-serve.json and for serve with a routed WebSocket, and checks the JSON-RPC itself.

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

  test("the first run starts serve, whose lines are passed on, in order, once serve is started", async ({
    cli,
    page,
  }) => {
    // A page with the harness module alone: the app does not launch, so nothing started serve.
    cli.restart();
    await openHarness(page);
    cli.commands.splice(0);

    await page.evaluate(() => window.transport.run(["version"]));
    await expect(received(page)).toHaveCount(2);
    expect(cli.serveStarts).toBe(2);
    await cli.serveLog([{ level: "warn", message: "cannot fetch a source" }]);
    await cli.serveEmit([
      { checked_at: "2026-11-24T09:00:00Z", ok: true, type: "update_check" },
    ]);
    // Serve is not started yet: its lines wait.
    await expect(received(page)).toHaveCount(2);

    // The page numbers its connections from 1 again: its first is to serve's second child.
    expect(
      await page.evaluate(async () => await window.transport.serveStart())
    ).toBe(1);
    await expect(received(page)).toHaveCount(5);
    const lines = await items(page);
    expect(lines.slice(2)).toEqual([
      {
        value: {
          childId: 1,
          event: expect.objectContaining(firstInventory()),
          kind: "event",
        },
        what: "serve",
      },
      {
        value: {
          childId: 1,
          event: {
            level: "warn",
            message: "cannot fetch a source",
            schema_version: 5,
            type: "log",
          },
          kind: "log",
        },
        what: "serve",
      },
      {
        value: {
          childId: 1,
          event: {
            checked_at: "2026-11-24T09:00:00Z",
            ok: true,
            schema_version: 5,
            type: "update_check",
          },
          kind: "event",
        },
        what: "serve",
      },
    ]);
    expect(cli.serveStarts).toBe(2);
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
    const [exit, next] = all.filter((item) => item.what !== "error").slice(1);
    expect(first).toMatchObject({ value: { childId: 1 }, what: "serve" });
    // The run the child had not answered fails with how the child ended, as the Rust shell saw it.
    expect(all.filter((item) => item.what === "error")).toEqual([
      {
        value:
          "Error: agentx serve exited with code 1: boom, which stopped the command",
        what: "error",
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
      window.transport.run(["skill", "list", "--remote=yes"]);
      window.transport.run(["skill", "list"]);
    }, url);

    await expect(received(page)).toHaveCount(4);
    const refused = cli.takeRefusals();
    expect(refused).toEqual([
      `"skill add ${url} --tooo x": agentx skill add has no flag --tooo`,
      `"skill addd ${url}": agentx skill has no command "addd"`,
      `"skill list --remote=yes": --remote is a boolean flag and takes no value, but was given "yes"`,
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
      ["skill", "list", "--remote=yes", "--json"],
      ["skill", "list", "--json"],
    ]);
  });
});

// In a browser: the door /agentx-serve.json names, and the routed serve behind it.
const DOOR = { token: "t0k/en", url: "ws://127.0.0.1:4999/" };

/** What serve was sent, and the connections it was sent on, in order. */
interface Serve {
  connections: WebSocketRoute[];
  urls: string[];
  received: Record<string, unknown>[];
}

const startServe = async (
  page: Page,
  onOpen?: (ws: WebSocketRoute) => void
) => {
  const serve: Serve = { connections: [], received: [], urls: [] };
  await page.route("/agentx-serve.json", async (route) => {
    await route.fulfill({ json: DOOR });
  });
  await page.routeWebSocket(/^ws:\/\/127\.0\.0\.1:4999\//u, (ws) => {
    serve.connections.push(ws);
    serve.urls.push(ws.url());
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
  schema_version: 5,
  skills: [],
  type: "inventory",
});

/** The requests serve received with this method. */
const sent = (serve: Serve, method: string) =>
  serve.received.filter((m) => m.method === method);

base.describe("in a browser", () => {
  base(
    "a run is a run request whose events stream before its result",
    async ({ page }) => {
      const serve = await startServe(page);
      await openHarness(page);
      const runId = await page.evaluate(() =>
        window.transport.run(["version"])
      );

      await expect.poll(() => sent(serve, "run")).toHaveLength(1);
      expect(serve.urls).toEqual([
        `${DOOR.url}?token=${encodeURIComponent(DOOR.token)}`,
      ]);
      expect(sent(serve, "run")).toEqual([
        {
          id: runId,
          jsonrpc: "2.0",
          method: "run",
          params: { args: ["version"], deadline_ms: null },
        },
      ]);
      const [ws] = serve.connections;
      if (ws === undefined) {
        throw new Error("no connection");
      }
      sendEvent(ws, {
        event: { cli_version: "1.2.0", schema_version: 5, type: "version" },
        id: runId,
        stream: "stdout",
      });
      await expect(received(page)).toHaveCount(1);

      sendEvent(ws, {
        event: { level: "info", message: "hi", schema_version: 5, type: "log" },
        id: runId,
        stream: "stderr",
      });
      sendEvent(ws, { id: runId, line: "not json", stream: "stdout" });
      answer(ws, runId, { cancelled: false, exit_code: 0, timed_out: false });

      await expect(received(page)).toHaveCount(4);
      expect(await items(page)).toEqual([
        {
          value: {
            event: { cli_version: "1.2.0", schema_version: 5, type: "version" },
            kind: "event",
          },
          what: "line",
        },
        {
          value: {
            event: {
              level: "info",
              message: "hi",
              schema_version: 5,
              type: "log",
            },
            kind: "log",
          },
          what: "line",
        },
        {
          value: { kind: "invalid", line: "not json", stream: "stdout" },
          what: "line",
        },
        {
          value: {
            cancelled: false,
            events: [
              { cli_version: "1.2.0", schema_version: 5, type: "version" },
            ],
            exitCode: 0,
            invalid: [{ line: "not json", stream: "stdout" }],
            logs: [
              { level: "info", message: "hi", schema_version: 5, type: "log" },
            ],
            timedOut: false,
          },
          what: "result",
        },
      ]);
    }
  );

  base("cancel sends $/cancelRequest with the run's id", async ({ page }) => {
    const serve = await startServe(page);
    await openHarness(page);
    const runId = await page.evaluate(() => window.transport.run(["doctor"]));
    await expect.poll(() => sent(serve, "run")).toHaveLength(1);

    expect(
      await page.evaluate(
        async (id) => await window.transport.cancel(id),
        runId
      )
    ).toBe(true);
    await expect
      .poll(() => sent(serve, "$/cancelRequest"))
      .toEqual([
        { jsonrpc: "2.0", method: "$/cancelRequest", params: { id: runId } },
      ]);
    const [ws] = serve.connections;
    answer(ws, runId, {
      cancelled: true,
      exit_code: 9,
      timed_out: false,
    });
    await expect(received(page)).toHaveCount(1);
    expect(await items(page)).toEqual([
      {
        value: {
          cancelled: true,
          events: [],
          exitCode: 9,
          invalid: [],
          logs: [],
          timedOut: false,
        },
        what: "result",
      },
    ]);
    // A run that ended is no longer going.
    expect(
      await page.evaluate(
        async (id) => await window.transport.cancel(id),
        runId
      )
    ).toBe(false);
  });

  base(
    "serve's start passes on its inventory, and refresh, search and listing answer as events",
    async ({ page }) => {
      const serve = await startServe(page, (ws) => {
        // Serve's last inventory is the first message of every connection.
        sendEvent(ws, { event: inventory(3), stream: "stdout" });
      });
      await openHarness(page);

      expect(
        await page.evaluate(async () => await window.transport.serveStart())
      ).toBe(1);
      await expect(received(page)).toHaveCount(1);

      await page.evaluate(async () => {
        await window.transport.serveRequest({
          request_id: "r1",
          type: "refresh",
        });
        await window.transport.serveRequest({
          query: "pdf",
          request_id: "s1",
          type: "search",
        });
        await window.transport.serveRequest({
          request_id: "l1",
          source: "https://github.com/acme/skills",
          type: "listing",
        });
        await window.transport.serveRequest({
          request_id: "l2",
          source: "https://github.com/acme/none",
          type: "listing",
        });
      });
      await expect
        .poll(() => serve.received)
        .toEqual([
          { id: "r1", jsonrpc: "2.0", method: "refresh" },
          {
            id: "s1",
            jsonrpc: "2.0",
            method: "search",
            params: { query: "pdf" },
          },
          {
            id: "l1",
            jsonrpc: "2.0",
            method: "listing",
            params: { source: "https://github.com/acme/skills" },
          },
          {
            id: "l2",
            jsonrpc: "2.0",
            method: "listing",
            params: { source: "https://github.com/acme/none" },
          },
        ]);
      const [ws] = serve.connections;
      if (ws === undefined) {
        throw new Error("no connection");
      }
      // A changed inventory reaches the client before the answer that names it.
      sendEvent(ws, { event: inventory(4), stream: "stdout" });
      answer(ws, "r1", { instance_id: "i1", scan_counter: 4 });
      answer(ws, "s1", { instance_id: "i1", query: "pdf", results: [] });
      answer(ws, "l1", {
        commit: "3f2a9c1",
        instance_id: "i1",
        skills: [],
        source: "https://github.com/acme/skills",
      });
      // Serve holds no listing of a URL that is no source: the event carries no skills.
      ws.send(
        JSON.stringify({
          error: { code: -32_000, message: "no listing" },
          id: "l2",
          jsonrpc: "2.0",
        })
      );
      sendEvent(ws, {
        event: {
          level: "warn",
          message: "careful",
          schema_version: 5,
          type: "log",
        },
        stream: "stderr",
      });

      await expect(received(page)).toHaveCount(7);
      expect(await items(page)).toEqual([
        {
          value: { childId: 1, event: inventory(3), kind: "event" },
          what: "serve",
        },
        {
          value: { childId: 1, event: inventory(4), kind: "event" },
          what: "serve",
        },
        {
          value: {
            childId: 1,
            event: {
              instance_id: "i1",
              ok: true,
              request_id: "r1",
              scan_counter: 4,
              schema_version: 5,
              type: "refresh_complete",
            },
            kind: "event",
          },
          what: "serve",
        },
        {
          value: {
            childId: 1,
            event: {
              instance_id: "i1",
              query: "pdf",
              request_id: "s1",
              results: [],
              schema_version: 5,
              type: "search",
            },
            kind: "event",
          },
          what: "serve",
        },
        {
          value: {
            childId: 1,
            event: {
              commit: "3f2a9c1",
              instance_id: "i1",
              request_id: "l1",
              schema_version: 5,
              skills: [],
              source: "https://github.com/acme/skills",
              type: "listing",
            },
            kind: "event",
          },
          what: "serve",
        },
        {
          value: {
            childId: 1,
            event: {
              instance_id: "i1",
              request_id: "l2",
              schema_version: 5,
              source: "https://github.com/acme/none",
              type: "listing",
            },
            kind: "event",
          },
          what: "serve",
        },
        {
          value: {
            childId: 1,
            event: {
              level: "warn",
              message: "careful",
              schema_version: 5,
              type: "log",
            },
            kind: "log",
          },
          what: "serve",
        },
      ]);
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
          schema_version: 5,
          type: "refresh_complete",
        },
        kind: "event",
      });
    }
  );

  base(
    "a closed connection is a serve exit, and the next connection is a new child",
    async ({ page }) => {
      const serve = await startServe(page, (ws) => {
        sendEvent(ws, { event: inventory(1), stream: "stdout" });
      });
      await openHarness(page);
      await page.evaluate(async () => await window.transport.serveStart());
      await expect(received(page)).toHaveCount(1);
      const runId = await page.evaluate(() => window.transport.run(["doctor"]));
      await expect.poll(() => sent(serve, "run")).toHaveLength(1);

      await serve.connections[0]?.close({ code: 1011 });

      // The run's connection closed, so serve stopped the command: the run did not end on its own.
      await expect(received(page)).toHaveCount(4);
      const [first, ...rest] = await items(page);
      expect(first).toMatchObject({ value: { childId: 1 }, what: "serve" });
      expect(rest).toEqual(
        expect.arrayContaining([
          {
            value:
              "Error: the connection to agentx serve closed with code 1011, which stopped the command",
            what: "error",
          },
          {
            value: {
              childId: 1,
              failed: false,
              reason: "the connection to agentx serve closed with code 1011",
              restartInMs: 500,
            },
            what: "exit",
          },
          {
            value: { childId: 2, event: inventory(1), kind: "event" },
            what: "serve",
          },
        ])
      );
      expect(serve.connections).toHaveLength(2);
      expect(runId).not.toBe("");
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
