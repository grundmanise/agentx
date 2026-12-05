// A page of another site on this machine tries to reach serve: through the launcher
// (scripts/serve.ts), which forwards serve's door at /agentx-serve-door, and at serve's own door.
// It cannot read the token from /agentx-serve.json, and every connection it opens with no token, a
// wrong token, or the right token under a host name that rebinds to this machine is refused. No
// command runs. The app's own page goes on through the launcher.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer, request } from "node:http";
import type { IncomingMessage, Server } from "node:http";
import { connect } from "node:net";
import type { Socket } from "node:net";
import path from "node:path";
import { createInterface } from "node:readline";
import { stripVTControlCharacters } from "node:util";

import type { Page } from "@playwright/test";

import {
  expect,
  expectScreen,
  journal,
  onDisk,
  scan,
  test,
} from "../harness/serve.ts";
import type { Machine } from "../harness/serve.ts";

test.use({ preset: "typical" });

const appDir = path.join(import.meta.dirname, "..", "..");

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

/** Starts `pnpm dev:serve` on the machine's home and gives its origin, once Vite listens. */
const startLauncher = async (machine: Machine) => {
  const child = spawn(
    process.execPath,
    [path.join(appDir, "scripts", "serve.ts"), "dev"],
    {
      cwd: appDir,
      env: { ...machine.env, AGENTX_CLI: machine.cli },
      stdio: ["ignore", "pipe", "inherit"],
    }
  );
  for await (const line of createInterface({ input: child.stdout })) {
    // Vite colours its URLs.
    const local = /Local:\s+(?<origin>http:\/\/localhost:\d+)/u.exec(
      stripVTControlCharacters(line)
    );
    const origin = local?.groups?.origin;
    if (origin !== undefined) {
      child.stdout.resume();
      return { child, origin };
    }
  }
  throw new Error("pnpm dev:serve ended before Vite listened");
};

/**
 * A proxy that stands for DNS rebinding: a request for the rebound host name's page is the other
 * site's, and every other request, and every tunnel, goes to this machine at the same port with
 * the Host the browser sent.
 */
const rebinding = async () => {
  const server = createServer((req, res) => {
    const url = new URL(String(req.url));
    if (url.pathname === "/") {
      res.setHeader("Content-Type", "text/html");
      res.end(otherSite);
      return;
    }
    const forwarded = request(
      {
        headers: req.headers,
        host: "127.0.0.1",
        method: req.method,
        path: `${url.pathname}${url.search}`,
        port: url.port,
      },
      (answer) => {
        res.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(res);
      }
    );
    req.pipe(forwarded);
  });
  server.on("connect", (req: IncomingMessage, client: Socket, head: Buffer) => {
    const port = Number(String(req.url).split(":").at(-1));
    const target = connect(port, "127.0.0.1", () => {
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      target.write(head);
      target.pipe(client);
      client.pipe(target);
    });
    target.on("error", () => {
      client.destroy();
    });
  });
  return { port: await listen(server), server };
};

/**
 * Opens a WebSocket from the page, and on open sends serve a command that would create a skill.
 * Says whether it opened.
 */
const tryDoor = async (page: Page, url: string): Promise<string> =>
  await page.evaluate(
    async (door) =>
      // oxlint-disable-next-line promise/avoid-new -- a WebSocket says how it ended in its events alone
      await new Promise<string>((resolve) => {
        const ws = new WebSocket(door);
        ws.addEventListener("open", () => {
          ws.send(
            JSON.stringify({
              id: 1,
              jsonrpc: "2.0",
              method: "run",
              params: { args: ["skill", "new", "pwned"] },
            })
          );
          resolve("opened");
        });
        ws.addEventListener("close", () => {
          resolve("refused");
        });
      }),
    url
  );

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

test("a page of another site cannot read serve's token or open its door, through the launcher or directly", async ({
  browser,
  machine,
}) => {
  const launcher = await startLauncher(machine);
  const site = createServer((_req, res) => {
    res.setHeader("Content-Type", "text/html");
    res.end(otherSite);
  });
  const proxy = await rebinding();
  try {
    const sitePort = await listen(site);
    const door = await machine.serve();
    const forward = `${launcher.origin.replace("http:", "ws:")}/agentx-serve-door`;
    const response = await fetch(`${launcher.origin}/agentx-serve.json`);
    const answer: unknown = await response.json();
    const token =
      typeof answer === "object" && answer !== null
        ? String(Reflect.get(answer, "token"))
        : "";
    const launcherPort = new URL(launcher.origin).port;
    const servePort = new URL(door.url).port;

    const other = await browser.newPage();
    await other.goto(`http://127.0.0.1:${sitePort}/`);
    expect(await tryRead(other, `${launcher.origin}/agentx-serve.json`)).toBe(
      "refused"
    );
    expect(
      await Promise.all(
        [
          forward,
          `${forward}?token=wrong`,
          door.url,
          `${door.url}?token=wrong`,
        ].map(async (url) => await tryDoor(other, url))
      )
    ).toEqual(["refused", "refused", "refused", "refused"]);

    // After the other site's name rebinds to this machine, its page is same-origin with the
    // launcher, so only the Host check stands; it knows the token at worst.
    const context = await browser.newContext({
      proxy: { server: `http://127.0.0.1:${proxy.port}` },
    });
    const rebinder = await context.newPage();
    await rebinder.goto(`http://${rebound}:${launcherPort}/`);
    expect(await tryRead(rebinder, "/agentx-serve.json")).toBe("refused 403");
    expect(
      await Promise.all(
        [
          `ws://${rebound}:${launcherPort}/agentx-serve-door?token=${token}`,
          `ws://${rebound}:${servePort}/?token=${door.token}`,
        ].map(async (url) => await tryDoor(rebinder, url))
      )
    ).toEqual(["refused", "refused"]);
    await context.close();
    await other.close();

    const { library } = await scan(machine);
    expect(library.map((skill) => skill.name)).not.toContain("pwned");
    expect(onDisk(path.join(machine.home, ".agents", "skills", "pwned"))).toBe(
      "nothing"
    );
    expect(journal(machine)).toEqual([]);

    // The app's own page reaches serve through the launcher's forward.
    const app = await browser.newPage();
    await app.goto(`${launcher.origin}/#/skills`);
    await expect(app.getByRole("heading", { name: "Skills" })).toBeVisible();
    await expect(
      app
        .getByRole("navigation", { name: "Skills" })
        .getByRole("button", { exact: true, name: "pdf-forms" })
    ).toBeVisible();
    await expectScreen(app, machine, "launcher.png");
    await app.close();
  } finally {
    proxy.server.close();
    site.close();
    launcher.child.kill("SIGTERM");
    await once(launcher.child, "exit");
  }
});
