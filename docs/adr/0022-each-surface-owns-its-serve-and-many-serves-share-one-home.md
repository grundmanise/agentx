---
status: accepted
date: 2026-12-03
---

# Each surface owns its serve, and many serves share one home

Since [ADR 0016](0016-serve-is-the-backend-of-the-app-and-of-the-frontend-in-a-browser.md) the desktop app starts `agentx serve` as its child and talks to it on its standard input and output, and the frontend in a browser talks to a serve that `pnpm dev:serve` started with `--listen`. One serve child runs per agentx home ([ADR 0001](0001-go-cli-owns-machine-and-account-tauri-renders.md)), and a second serve reports that another serve holds the lock and scans nothing (ADR 0016). The [CLI contract](../spec/cli-contract.md) names that lock `serve.lock`. So the two cannot run at once: with the frontend open in a browser, the app's own serve finds the lock held and says "agentx can't watch this machine".

A person works in one surface at a time: the app, a browser tab or the terminal. Serve is a local instance over the state that lives in agentx home and, beyond it, in the hub. So each surface starts its own serve and owns it, and many serves may run on one home.

## Decision

### Each surface owns its serve

A launcher, the app's Rust shell or the script behind `pnpm dev:serve`, starts `agentx serve --json` and keeps its standard input open. Serve opens its WebSocket door on a free port of `127.0.0.1`. Serve ends when its standard input closes, so it ends with the surface that started it. The launcher chooses the executable and the environment. The app's Rust shell also writes serve's standard error to its log and starts serve again after a crash; `pnpm dev:serve` leaves serve's standard error on the terminal and ends when serve ends.

```text
launcher ──starts, owns──▶ serve ◀──WebSocket── page
         ◀──asks for url, token───────────────── page
```

Serve writes one `listening` event on its standard output, with its `url` and `token`, as today. The page asks its launcher for them each time it connects, and gets the same `{url, token}` from both: the development server answers at `/agentx-serve.json`, as today, and the app's Rust shell answers the command `serve_door`. Until its serve names a door, the development server answers that serve is not ready. The app's Rust shell waits for the door instead, and starts serve again at once if it ended; it answers that serve is not ready when serve ends before it names one. When the connection drops, the page connects again and asks again, so a serve that restarted needs no message of its own. The page never looks for a door anywhere else.

### Many serves on one home

`serve.lock` goes. A second serve on the same home starts and serves as the first does. They stay correct together for the reasons the terminal CLI and the app already do:

- every command that writes takes the lock of agentx home;
- reconciliation runs under that lock and waits for it, so a second serve finds nothing left to put back;
- maintenance of the store takes git's own maintenance lock, and a serve that finds it taken leaves the run for later;
- an update check writes what it fetched under the lock;
- every write bumps the version file, which every serve watches, so each serve sees what another changed.

What doubles while two serves run is their own work: the file watches, the scans after a change, and the checks of the hub and the sources over the network.

### One door

The page talks to serve on the WebSocket door, in the app as in a browser. The app's Rust shell no longer relays serve's messages, and the app's content security policy allows `ws://127.0.0.1:*`. Serve always opens the door, so `--listen` goes. Once the app is on the door, serve's standard input carries nothing and only ends it, and its standard output carries only `listening`: JSON-RPC on the standard streams goes.

### Who may connect

A client presents the token, and serve checks the `Host` header, as ADR 0016 says. The check of the `Origin` header and `--origin` go. The token is random for each serve, written to no file and given out by the launcher alone, to its own page; the development server and its preview turn CORS off, so a page of another origin, one on `localhost` too, cannot read it from `/agentx-serve.json`. A web page without the token cannot connect, whatever its origin, and the `Host` check stops one that reaches the door through a name that resolves to this machine.

`agentx serve --once` goes too: `agentx scan --json` gives the same inventory.

## Why

The app and a browser tab no longer block each other, and nothing new is needed to find, share or stop a serve: the surface that starts one owns it, as MCP clients own the servers they start.

A surface talks only to the serve it started, from the executable it chose, so no version check is needed.

The frontend has one way to reach serve. The tests that run it in a browser against a real serve test the app's own way.

## Considered and rejected

One serve shared by every surface of a version, found through a file in agentx home, with no owner, ending when its last client leaves. It spares the duplicate watches and checks when two surfaces are open, which is rare. It costs a discovery file, a detached process, an exit when idle, a lock per version, a race between two starters, a settings change that reaches every client, and a cold start on every page reload with no other client.

The first surface owns the one serve, and the others attach to it: closing the app would stop the serve of a browser tab, and a page cannot start a serve again.

A serve that is always on, started at login: a background service to install, update and remove. It belongs with a door for a phone, in an ADR of its own.

Keeping the `Origin` check, with the origins each launcher passes: a second guard that adds nothing while the token is required, and one more thing every launcher must know about its page.

## Consequences

This amends ADR 0001 and ADR 0016: one serve runs per surface, and many may run per agentx home; the app reaches serve on the WebSocket door, guarded by its token and Host check alone. The [CLI contract](../spec/cli-contract.md) loses `serve.lock`, the refused lock and its retry on `refresh`, `--once`, `--origin`, and later `--listen` and JSON-RPC on the standard streams. The Help Center page on serve changes the same way.

The startup check "Watching this machine" loses its case of another serve holding the lock.

The end-to-end tests of the desktop app still mock the Rust shell, which now names the door, and put a mocked serve behind a WebSocket that the test routes.

The work lands in order, each step usable on its own: `serve.lock`, `--once` and `--origin` go, `pnpm dev:serve` stops passing `--origin`, and the door always opens; the app on the door, with its end-to-end tests on a mocked serve behind a WebSocket; JSON-RPC on the standard streams and `--listen` go, and `pnpm dev:serve` stops passing `--listen`; then a test of the app and a browser tab, each on its own serve, each seeing the other's change.
