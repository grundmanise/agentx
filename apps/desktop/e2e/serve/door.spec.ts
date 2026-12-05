// The page's way to serve in a browser, through `pnpm dev:serve` (scripts/serve.ts): its answer at
// /agentx-serve.json with serve's door and token. Only a client that names this machine gets the
// token, and a page of another origin cannot read it.
import { once } from "node:events";
import { createServer } from "node:http";

import { connectLocal, test } from "../harness/dev-serve.ts";
import { expect } from "../harness/serve.ts";

/**
 * Sends one request to the page's server as a client that names `host`, the way a client that is
 * not a browser can, and returns the status and body of the answer.
 */
const ask = async (port: number, host: string, target: string) => {
  const socket = await connectLocal(port);
  socket.setEncoding("utf-8");
  socket.write(
    [
      `GET ${target} HTTP/1.1`,
      `Host: ${host}`,
      "Connection: close",
      "",
      "",
    ].join("\r\n")
  );
  let answer = "";
  for await (const chunk of socket) {
    answer += String(chunk);
  }
  const split = answer.indexOf("\r\n\r\n");
  return {
    body: answer.slice(split + 4),
    status: Number(answer.split(" ").at(1)),
  };
};

test("only a client that names this machine gets serve's door and token", async ({
  browser,
  devServe: port,
}) => {
  const local = `localhost:${port}`;
  for (const host of [local, `127.0.0.1:${port}`]) {
    // oxlint-disable-next-line no-await-in-loop -- one request at a time
    const answer = await ask(port, host, "/agentx-serve.json");
    expect(answer.status).toBe(200);
    expect(JSON.parse(answer.body)).toEqual({
      token: expect.any(String),
      url: expect.stringMatching(/^ws:\/\/127\.0\.0\.1:\d+/u),
    });
  }

  // A name an attacker's DNS points at this machine, and an address of the network.
  for (const host of [`attacker.example:${port}`, `192.0.2.2:${port}`]) {
    // oxlint-disable-next-line no-await-in-loop -- one request at a time
    const refused = await ask(port, host, "/agentx-serve.json");
    expect(refused.status).toBe(403);
  }

  // A page of another origin on this machine asks for the token.
  const site = createServer((_request, response) => {
    response.end("<!doctype html>");
  }).listen(0, "127.0.0.1");
  await once(site, "listening");
  const address = site.address();
  if (address === null || typeof address === "string") {
    throw new Error("the other origin's server has no port");
  }
  const context = await browser.newContext();
  const other = await context.newPage();
  await other.goto(`http://localhost:${address.port}/`);
  const read = await other.evaluate(async (url) => {
    try {
      const response = await fetch(url);
      return await response.text();
    } catch {
      return "refused";
    }
  }, `http://${local}/agentx-serve.json`);
  expect(read).toBe("refused");
  await context.close();
  site.close();
});
