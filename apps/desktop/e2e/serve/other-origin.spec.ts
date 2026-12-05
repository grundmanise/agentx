// A page of another site on this machine, in a real browser, tries serve's own door with no token
// and a wrong one, and, once its host name rebinds to this machine, the launcher's answer and
// forward (scripts/serve.ts) and serve's door under that name with the right tokens. Every try is
// refused and no command runs, while the app's own page opens both doors. door.spec.ts checks the
// launcher from a client that is not a browser.
import { once } from "node:events";
import { IncomingMessage, createServer, request } from "node:http";
import type { Server, ServerResponse } from "node:http";
import type { Socket } from "node:net";
import path from "node:path";

import type { Page } from "@playwright/test";

import { connectLocal, test } from "../harness/dev-serve.ts";
import {
  expect,
  expectScreen,
  journal,
  onDisk,
  scan,
} from "../harness/serve.ts";
import type { Machine } from "../harness/serve.ts";

test.use({ preset: "typical" });

/** The other site's page: whatever it runs is what the test evaluates in it. */
const otherSite = "<!doctype html><title>Elsewhere</title><h1>Elsewhere</h1>";

/** A host name of the other site's that its DNS answers with this machine's address. */
const rebound = "rebound.test";

const listen = async (server: Server): Promise<number> => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("the server listens on no port");
  }
  return address.port;
};

/** Passes a request on to this machine at the port it names, on its loopback address. */
const pass = async (req: IncomingMessage, res: ServerResponse, url: URL) => {
  const socket = await connectLocal(Number(url.port)).catch(() => null);
  if (socket === null) {
    res.writeHead(502).end();
    return;
  }
  const forwarded = request(
    {
      createConnection: () => socket,
      headers: req.headers,
      method: req.method,
      path: `${url.pathname}${url.search}`,
    },
    (answer) => {
      res.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(res);
    }
  );
  req.pipe(forwarded);
};

/**
 * A proxy that stands for DNS rebinding: a request for the rebound host name's page is the other
 * site's, and every other request goes to this machine at the same port with the Host the browser
 * sent. A WebSocket goes the same way, whether the browser tunnels it (Chromium) or sends its
 * upgrade to the proxy (WebKit), and the proxy notes the host and port it was for and the status
 * of the first answer to it.
 */
const rebinding = async () => {
  const reached = new Map<string, string>();
  const relay = async (to: string, client: Socket, first: Buffer | string) => {
    reached.set(to, "no answer");
    const target = await connectLocal(Number(to.split(":").at(-1))).catch(
      () => null
    );
    if (target === null) {
      client.destroy();
      return;
    }
    target.write(first);
    target.once("data", (chunk: Buffer) => {
      reached.set(to, String(chunk).split(" ").at(1) ?? "");
    });
    target.pipe(client);
    client.pipe(target);
  };
  const server = createServer((req, res) => {
    const url = new URL(String(req.url));
    if (url.pathname === "/") {
      res.setHeader("Content-Type", "text/html");
      res.end(otherSite);
      return;
    }
    void pass(req, res, url);
  });
  server.on("connect", (req: IncomingMessage, client: Socket, head: Buffer) => {
    client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    void relay(String(req.url), client, head);
  });
  server.on("upgrade", (req: IncomingMessage, client: Socket, head: Buffer) => {
    const url = new URL(String(req.url), `http://${req.headers.host ?? ""}`);
    const lines = [
      `${req.method ?? "GET"} ${url.pathname}${url.search} HTTP/1.1`,
    ];
    for (let i = 0; i + 1 < req.rawHeaders.length; i += 2) {
      lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
    }
    void relay(
      url.host,
      client,
      Buffer.concat([Buffer.from(`${lines.join("\r\n")}\r\n\r\n`), head])
    );
  });
  return { port: await listen(server), reached, server };
};

/**
 * Opens a WebSocket from the page, and on open sends serve a command that creates the skill
 * `name`. Says whether it opened.
 */
const tryDoor = async (page: Page, url: string, name: string) =>
  await page.evaluate(
    async ([door, skill]) =>
      // oxlint-disable-next-line promise/avoid-new -- a WebSocket says how it ended in its events alone
      await new Promise<string>((resolve) => {
        const ws = new WebSocket(door);
        ws.addEventListener("open", () => {
          ws.send(
            JSON.stringify({
              id: 1,
              jsonrpc: "2.0",
              method: "run",
              params: { args: ["skill", "new", skill] },
            })
          );
          resolve("opened");
        });
        ws.addEventListener("close", () => {
          resolve("refused");
        });
      }),
    [url, name]
  );

/**
 * Runs `skill new <name>` from the page through a door, and says how the run ended: its exit
 * code, or "refused" when the door does not open.
 */
const runThrough = async (page: Page, url: string, name: string) =>
  await page.evaluate(
    async ([door, skill]) =>
      // oxlint-disable-next-line promise/avoid-new -- a WebSocket says how it ended in its events alone
      await new Promise<string>((resolve) => {
        const ws = new WebSocket(door);
        ws.addEventListener("open", () => {
          ws.send(
            JSON.stringify({
              id: 1,
              jsonrpc: "2.0",
              method: "run",
              params: { args: ["skill", "new", skill] },
            })
          );
        });
        ws.addEventListener("message", (event) => {
          const message: unknown = JSON.parse(String(event.data));
          if (
            typeof message === "object" &&
            message !== null &&
            Reflect.get(message, "id") === 1
          ) {
            const result: unknown = Reflect.get(message, "result");
            const code: unknown =
              typeof result === "object" && result !== null
                ? Reflect.get(result, "exit_code")
                : undefined;
            resolve(`exit ${String(code)}`);
            ws.close();
          }
        });
        ws.addEventListener("close", () => {
          resolve("refused");
        });
      }),
    [url, name]
  );

/** Reads JSON from this machine's server at `port`, on its loopback address, as a local client. */
const readJson = async (port: number, at: string): Promise<unknown> => {
  const socket = await connectLocal(port);
  const asked = request({
    createConnection: () => socket,
    headers: { host: `localhost:${port}` },
    path: at,
  });
  asked.end();
  const answered: unknown[] = await once(asked, "response");
  const [answer] = answered;
  if (!(answer instanceof IncomingMessage)) {
    throw new TypeError(`no answer from localhost:${port}${at}`);
  }
  let body = "";
  for await (const chunk of answer) {
    body += String(chunk);
  }
  return JSON.parse(body);
};

/** Reads a URL from the page with fetch, as its script would; "refused" when it cannot. */
const tryRead = async (page: Page, url: string): Promise<string> =>
  await page.evaluate(async (at) => {
    try {
      const response = await fetch(at);
      return response.ok ? await response.text() : `refused ${response.status}`;
    } catch {
      return "refused";
    }
  }, url);

const libraryNames = async (machine: Machine) => {
  const { library } = await scan(machine);
  return library.map((skill) => skill.name);
};

test("a page of another site cannot open serve's door, nor reach the launcher or serve under a name that rebinds to this machine", async ({
  browser,
  devServe: launcherPort,
  machine,
}) => {
  const site = createServer((_req, res) => {
    res.setHeader("Content-Type", "text/html");
    res.end(otherSite);
  });
  const proxy = await rebinding();
  try {
    const sitePort = await listen(site);
    const door = await machine.serve();
    const servePort = new URL(door.url).port;
    const launcher = `localhost:${launcherPort}`;
    const answer = await readJson(launcherPort, "/agentx-serve.json");
    const token =
      typeof answer === "object" && answer !== null
        ? String(Reflect.get(answer, "token"))
        : "";

    const other = await browser.newPage();
    await other.goto(`http://127.0.0.1:${sitePort}/`);
    expect([
      await tryDoor(other, door.url, "pwned"),
      await tryDoor(other, `${door.url}?token=wrong`, "pwned"),
    ]).toEqual(["refused", "refused"]);
    await other.close();

    // After the other site's name rebinds to this machine, its page is same-origin with the
    // launcher, so only the Host check stands; it knows the tokens at worst.
    const context = await browser.newContext({
      proxy: { server: `http://127.0.0.1:${proxy.port}` },
    });
    const rebinder = await context.newPage();
    await rebinder.goto(`http://${rebound}:${launcherPort}/`);
    expect(await tryRead(rebinder, "/agentx-serve.json")).toBe("refused 403");
    expect([
      await tryDoor(
        rebinder,
        `ws://${rebound}:${launcherPort}/agentx-serve-door?token=${token}`,
        "pwned"
      ),
      await tryDoor(
        rebinder,
        `ws://${rebound}:${servePort}/?token=${door.token}`,
        "pwned"
      ),
    ]).toEqual(["refused", "refused"]);
    await context.close();
    // Each try reached its port under the rebound name and was refused there: the forward does
    // not pass the name on, and serve refuses it.
    expect(Object.fromEntries(proxy.reached)).toEqual({
      [`${rebound}:${launcherPort}`]: "404",
      [`${rebound}:${servePort}`]: "403",
    });

    // The app's own page opens both doors, and the commands it sends run. The two serves share
    // the home, so a command that finds it locked by the other's work runs again.
    const app = await browser.newPage();
    await app.goto(`http://${launcher}/#/skills`);
    await expect(app.getByRole("heading", { name: "Skills" })).toBeVisible();
    for (const [url, name] of [
      [
        `ws://${launcher}/agentx-serve-door?token=${token}`,
        "from-the-launcher",
      ],
      [`${door.url}?token=${door.token}`, "from-the-door"],
    ] as const) {
      // oxlint-disable-next-line no-await-in-loop -- one command at a time holds the home lock
      await expect
        .poll(async () => await runThrough(app, url, name), {
          timeout: 30_000,
        })
        .toBe("exit 0");
    }
    expect(await libraryNames(machine)).toEqual(
      expect.arrayContaining(["from-the-launcher", "from-the-door"])
    );

    expect(await libraryNames(machine)).not.toContain("pwned");
    expect(onDisk(path.join(machine.home, ".agents", "skills", "pwned"))).toBe(
      "nothing"
    );
    expect(journal(machine)).toEqual([]);
    for (const name of ["from-the-launcher", "from-the-door"]) {
      // oxlint-disable-next-line no-await-in-loop -- the rows come one after another
      await expect(
        app
          .getByRole("navigation", { name: "Skills" })
          .getByRole("button", { exact: true, name })
      ).toBeVisible();
    }
    await expectScreen(app, machine, "launcher.png");
    await app.close();
  } finally {
    proxy.server.close();
    site.close();
  }
});
