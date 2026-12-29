// The mocked CLI transport. The tests run against the Vite dev server, which has no Tauri runtime,
// so this fixture stands in for the Rust supervisor, and for the serve child behind it, under the
// app's real transport module (src/cli/transport.ts): the page's Tauri calls come here, to the
// test, and so does its WebSocket to serve's door, through Playwright's routeWebSocket. The page
// asks `serve_door` where the door is each time it connects, as in the app; the mock answers with
// a door of its own, whose connections it serves as serve does. Every command is a JSON-RPC `run`
// request the app sends on the door; the mock answers it with the events the test registered, as
// `event` notifications and then the run's response, and records every command line, cancel and
// serve request.
//
//   import { expect, test } from "./harness/cli.ts";
//   test("…", async ({ cli, page }) => {
//     cli.register(["version"], { events: [{ type: "version", cli_version: "1.2.0" }] });
//     …
//     expect(cli.commands).toEqual([["version", "--json"]]);
//   });
//
// A command line the CLI would refuse (by src/cli/commands.gen.ts), or one with no registered
// reply but `skill history`, fails the test once it ends, unless the test takes it with
// takeRefusals().
//
// The app checks the machine on launch (src/startup/startup.ts), so the mock starts out with a
// passing launch: `version` and `doctor` replies, and a serve child that sends its first inventory
// on the first connection to its door, which the first command opens. This machine, its settings,
// its sources and the skills another tool installed come in the inventory: serveEmit fills in this
// machine, the default settings, no sources and no such skills unless the test's inventory says
// otherwise. A test replaces any reply with register() and onServeStart().
//
// A test can point `serve_door` at a real `agentx serve` instead, with serveAt(): the page's
// connection then goes to that serve, and only the Rust shell's own commands come to the mock.
//
// The mock also answers the native open dialog of Tauri's dialog plugin with the path a test gives
// answerOpenDialog(), or with null, a Cancel, until one does, and records every Tauri call in `calls`.
// It drags and drops files and folders on the window with dragOver(), dragLeave() and drop(), as
// the webview's drag and drop events of Tauri report them.
import { once } from "node:events";
import { setImmediate } from "node:timers/promises";

import { test as base } from "@playwright/test";
import type { Page, WebSocketRoute } from "@playwright/test";

import { SCHEMA_VERSION } from "#/cli/events.gen.ts";
import type {
  Configuration,
  LibraryPlacement,
  ListedSkill,
  LogEvent,
  SkillNode,
  SkillOccurrence,
  SkillOrigin,
} from "#/cli/events.gen.ts";
import type { ServeEvent } from "#/cli/transport.ts";

import type { Door } from "../../scripts/agentx-serve.ts";
import { refusal } from "./command-line.ts";

type EventType = ServeEvent["type"];

/**
 * An event with only the fields a test checks. The mock adds schema_version. A `refresh_complete`
 * or `search` event of serve's is the mock's answer to the request of that id.
 */
export type InlineEvent = {
  [T in EventType]: { type: T } & Partial<
    Omit<Extract<ServeEvent, { type: T }>, "type">
  >;
}[EventType];

export interface Reply {
  /** The events on stdout, in order. */
  events?: InlineEvent[];
  /** The log events on stderr, sent after the events. */
  logs?: Partial<Omit<LogEvent, "type">>[];
  exitCode?: number;
  /** Holds the run after this many events, until release(), expire() or a cancel. */
  holdAfter?: number;
}

export interface Resolution {
  path: string | null;
  found: "bundled" | "path" | null;
}

/** What a serve child the app starts sends on the first connection to its door. */
export interface ServeStart {
  events?: InlineEvent[];
}

/** The door of every serve child of the mock, as `serve_door` answers. */
const door: Door = { token: "e2e-t0ken", url: "ws://127.0.0.1:4999/" };

/** The library on the machine a passing launch reports. */
export const libraryPath = "/home/me/.agentx/skills";

/** The skills folder of the Universal configuration on that machine. */
export const universalPath = "/home/me/.agents/skills";

/**
 * A configuration as an inventory lists it, with `overrides` in place of the defaults: one that
 * reads Universal's skills folder sees what Universal places, any other places by symlink. It
 * reads the skills folder in its own folder, and Universal's when it reads it, and no plugin
 * folder.
 */
export const configuration = (
  id: string,
  overrides: Partial<Configuration> = {}
): Configuration => {
  const path = overrides.path ?? `/home/me/.${id}`;
  const readsUniversal = overrides.reads_universal === true;
  return {
    client: id,
    enabled_plugins: {},
    files: null,
    id,
    name: id,
    path,
    placement: readsUniversal ? "universal" : "symlink",
    plugin_dirs: [],
    reads_universal: false,
    skill_dirs: [...(readsUniversal ? [universalPath] : []), `${path}/skills`],
    ...overrides,
  };
};

/** The Universal configuration, which a machine has when an agent there reads its folder. */
export const universalConfiguration = (
  overrides: Partial<Configuration> = {}
): Configuration =>
  configuration("universal", {
    name: "Universal",
    path: universalPath,
    skill_dirs: [universalPath],
    ...overrides,
  });

/** The configurations of the fixtures that read Universal's skills folder. */
export const universalReaders = ["codex", "gemini-cli"];

/**
 * Universal's link to the library skill `name`, and what each of `readers` sees through it, as a
 * library entry lists them.
 */
export const universalPlacements = (
  name: string,
  readers = universalReaders
): LibraryPlacement[] => [
  ...readers.map((id): LibraryPlacement => ({
    configuration: id,
    kind: "universal",
    mode: "universal",
    path: `${universalPath}/${name}`,
  })),
  {
    configuration: "universal",
    kind: "symlink",
    mode: "symlink",
    path: `${universalPath}/${name}`,
  },
];

/** An occurrence of a skill at `path`, of content `hash`, that leads to `resolved`. */
export const occurrenceAt = (
  path: string,
  hash: string,
  kind: SkillOccurrence["kind"] = "directory",
  resolved = path
): SkillOccurrence => ({
  content_hash: hash,
  id: `occurrence:${path}`,
  kind,
  path,
  resolved_path: resolved,
});

/**
 * A skill node named `name` from `origin`, at `occurrences`, each version described as
 * `description`; `id` is its logical and its physical id.
 */
export const skillNode = (
  id: string,
  name: string,
  origin: SkillOrigin,
  description: string,
  occurrences: SkillOccurrence[]
): SkillNode => {
  const hashes = [...new Set(occurrences.map((p) => p.content_hash))];
  hashes.sort();
  return {
    logical_id: id,
    name,
    occurrences,
    origin,
    physical_id: id,
    versions: hashes.map((hash) => ({ content_hash: hash, description })),
  };
};

/** The label of the machine a passing launch reports. */
export const machineLabel = "studio-mac";

/**
 * A serve child's first inventory, with these configurations. Serve adds the fields an inventory
 * must have (serveEmit), its child's instance id among them.
 */
export const firstInventory = (configurations = ["claude-code", "codex"]) =>
  ({
    configurations: configurations.map((id) => configuration(id)),
    library: [],
    scan_counter: 1,
    type: "inventory",
  }) satisfies InlineEvent;

/** Doctor's rows on a machine where everything passes. */
export const passingDoctor: InlineEvent[] = [
  { check: "git", detail: "git 2.43.0", status: "ok", type: "doctor" },
  {
    check: "fork_merges",
    detail: "merge-tree works",
    status: "ok",
    type: "doctor",
  },
  {
    check: "commit_identity",
    detail: "commit ids match",
    status: "ok",
    type: "doctor",
  },
  { check: "home", detail: "/home/me/.agentx", status: "ok", type: "doctor" },
  { check: "lock", detail: "free", status: "ok", type: "doctor" },
  {
    check: "mutations",
    detail: "none unfinished",
    status: "ok",
    type: "doctor",
  },
  {
    check: "settings",
    detail: "/home/me/.agentx/settings.json",
    status: "ok",
    type: "doctor",
  },
  {
    check: "store",
    detail: "/home/me/.agentx/store.git",
    status: "ok",
    type: "doctor",
  },
  {
    check: "library",
    detail: "/home/me/.agentx/skills",
    status: "ok",
    type: "doctor",
  },
  {
    check: "clients",
    detail: "2 of 12 registered clients detected",
    status: "info",
    type: "doctor",
  },
];

/** This machine, as the inventory of a passing launch lists it. */
const thisMachine = {
  derivation: "random",
  home: "/home/me/.agentx",
  id: "machine-1",
  label: machineLabel,
  library: libraryPath,
  settings_file: "/home/me/.agentx/settings.json",
  universal: universalPath,
} as const;

/** The serve log file on the machine a passing launch reports. */
export const serveLogPath = "/home/me/.local/state/agentx/logs/serve.log";

/**
 * The CLI version a passing launch reports: a source build's, which sends no usage data, so the
 * telemetry question never shows unless a test reports a release version.
 */
export const cliVersion = "dev";

/** Doctor's passing rows with `changes` put in place of the rows of the same check. */
export const doctorWith = (...changes: InlineEvent[]): InlineEvent[] =>
  passingDoctor.map(
    (row) =>
      changes.find(
        (c) =>
          c.type === "doctor" && row.type === "doctor" && c.check === row.check
      ) ?? row
  );

/**
 * The keys of the reads the kept reads' index in IndexedDB names, such as `files:notes`. The app
 * keeps a read after it shows it, so a test that relaunches waits for the key first.
 */
export const keptReads = async (page: Page) => {
  await page.addScriptTag({
    type: "module",
    url: "/e2e/harness/kept-reads.ts",
  });
  await page.waitForFunction(() => "keptReads" in window);
  return await page.evaluate(async () => await window.keptReads());
};

/** A registered reply, and for one that holds, what releases it. */
export interface Registered {
  /** Sends the rest of the events and ends the run. */
  release: () => void;
  /** Ends the run as the supervisor does when its deadline passes. */
  expire: () => void;
  /** Resolves with the run id once the app has run the command line. */
  started: Promise<string>;
}

declare global {
  interface Window {
    agentxMockCli: (command: string, args: unknown) => Promise<unknown>;
    agentxEmit: (event: string, payload: unknown) => void;
  }
}

// The page side. It replaces the Tauri runtime's IPC and event plumbing, as mockIPC does with its
// shouldMockEvents option, and passes every other command to the test through the exposed binding.
const installInPage = () => {
  const handlers = new Map<number, (data: unknown) => void>();
  const listeners = new Map<string, number[]>();
  let next = 1;
  const unregister = (id: number) => {
    handlers.delete(id);
  };
  Object.assign(window, {
    __TAURI_EVENT_PLUGIN_INTERNALS__: {
      unregisterListener: (_event: string, id: number) => {
        unregister(id);
      },
    },
    __TAURI_INTERNALS__: {
      invoke: async (command: string, args: Record<string, unknown> = {}) => {
        const event = String(args.event);
        if (command === "plugin:event|listen") {
          const handler = Number(args.handler);
          listeners.set(event, [...(listeners.get(event) ?? []), handler]);
          return handler;
        }
        if (command === "plugin:event|unlisten") {
          const id = Number(args.eventId);
          listeners.set(
            event,
            (listeners.get(event) ?? []).filter((h) => h !== id)
          );
          return null;
        }
        const answer = await window.agentxMockCli(command, args);
        // A Rust command's Err reaches the page as the bare value, as Tauri rejects with it.
        if (
          typeof answer === "object" &&
          answer !== null &&
          "tauriReject" in answer
        ) {
          throw answer.tauriReject;
        }
        return answer;
      },
      metadata: {
        currentWebview: { label: "main", windowLabel: "main" },
        currentWindow: { label: "main" },
      },
      transformCallback: (
        handler?: (data: unknown) => void,
        onlyOnce = false
      ) => {
        const id = next;
        next += 1;
        handlers.set(id, (data) => {
          if (onlyOnce) {
            unregister(id);
          }
          handler?.(data);
        });
        return id;
      },
      unregisterCallback: unregister,
    },
  });
  let eventId = 1;
  window.agentxEmit = (event, payload) => {
    for (const id of listeners.get(event) ?? []) {
      handlers.get(id)?.({ event, id: eventId, payload });
      eventId += 1;
    }
  };
};

/** A refresh or search request serve has not answered yet, and the child it was sent to. */
interface Asked {
  method: "refresh" | "search";
  query: string;
  childId: number;
}

/** The event as the CLI writes it. */
const full = <E extends object>(event: E) => ({
  schema_version: SCHEMA_VERSION,
  ...event,
});

const line = (args: readonly string[]) => args.join(" ");

const field = (args: unknown, key: string): unknown =>
  typeof args === "object" && args !== null
    ? Reflect.get(args, key)
    : undefined;

/** The agent whose own file `editor_open` was asked to open, when it named one. */
const agentOf = (args: unknown) => {
  const agent = field(args, "agent");
  return agent === undefined ? {} : { agent };
};

interface Pending {
  reply: Reply;
  /** Dispatches "started" with the run id, and "resume" with "release" or "cancel". */
  signals: EventTarget;
}

/** The detail of the first `type` event `target` dispatches from now. */
const nextDetail = async (
  target: EventTarget,
  type: string
): Promise<unknown> => {
  const dispatched: unknown[] = await once(target, type);
  const [event] = dispatched;
  return event instanceof CustomEvent ? event.detail : undefined;
};

export class MockCli {
  /** Every command line, as the supervisor would run it (with --json). */
  readonly commands: string[][] = [];
  /** The run id of every cancel (`$/cancelRequest`). */
  readonly cancels: string[] = [];
  /** The deadline of every run, in order; null for a run with none. */
  readonly deadlines: (number | null)[] = [];
  /** The text each run that was given one read on stdin, by its command line without --json. */
  readonly stdins: { args: string[]; text: string }[] = [];
  /**
   * Every refresh and search request the page sent serve, in order, as the store made it: a JSON
   * object with `type`, `request_id` and, for a search, `query`.
   */
  readonly serveRequests: string[] = [];
  /** The paths of every call to the opener plugin's reveal, in order: what the app showed in Finder. */
  readonly reveals: string[][] = [];
  /** Every URL the app opened in the browser through the opener plugin, in order. */
  readonly openedUrls: string[] = [];
  /** The options of every native open dialog the app showed (the dialog plugin's open), in order. */
  readonly openDialogs: unknown[] = [];
  /** Every Tauri command the page called, in order: the supervisor's and the plugins'. */
  readonly calls: string[] = [];
  /**
   * Every file the app opened in an editor, in order, with the editor: `{ kind: "system" }` for
   * the opener plugin's open, else the editor the saved preferences held when `editor_open` ran.
   */
  readonly editorOpens: { path: string; editor: unknown; agent?: unknown }[] =
    [];
  /** The source URL of every listing request the page sent serve, in order. */
  readonly listingsRead: string[] = [];
  /** The request id of every refresh and search request, in order. */
  get requestIds(): string[] {
    return this.serveRequests.map((written) => {
      const request: unknown = JSON.parse(written);
      return typeof request === "object" &&
        request !== null &&
        "request_id" in request
        ? String(request.request_id)
        : "";
    });
  }

  /** Every value the app set serve's debug level to (`serve_verbose`), in order. */
  readonly serveVerbose: boolean[] = [];
  /** What the app told the Tauri shell of the telemetry setting, in order (`set_telemetry`). */
  readonly telemetryTold: unknown[] = [];

  /** How many times the app started serve. */
  serveStarts = 0;
  /**
   * Whether serve answers each refresh request as it reads it, ok, as after a scan that found no
   * change. A test that answers the requests itself, to say when and with what, turns it off first.
   */
  answersRefreshes = true;

  private readonly page: Page;
  private readonly replies = new Map<string, Pending>();
  private readonly running = new Map<string, Pending>();
  /** The refresh and search requests serve has not answered, by request id. */
  private readonly asked = new Map<string, Asked>();
  /** What serve answers a listing request with, by source URL. */
  private readonly listed = new Map<
    string,
    { commit?: string; skills: ListedSkill[] }
  >();
  private readonly problems: string[] = [];
  private resolution: Resolution = {
    found: "bundled",
    path: "/Applications/agentx.app/Contents/MacOS/agentx",
  };
  private childId = 1;
  private serving = false;
  /** The door of a real serve that `serve_door` answers with, in place of the mock's own. */
  private realDoor: Door | undefined;
  /** What `serve_door` refuses with while serve cannot start, as refuseDoor() says. */
  private doorRefusal: string | undefined;
  /** How the last serve child ended, as `serve_end` answers; null when the test did not say. */
  private end: { reason: string; failed: boolean } | null = null;
  /**
   * What each serve child sends a later connection first, as serve does: its last inventory and
   * the last `error` since, by child id.
   */
  private readonly retained = new Map<number, object[]>();
  /** The open connection to each serve child's door, by child id. */
  private readonly connections = new Map<number, WebSocketRoute>();
  /** Dispatches "open <child id>" when the page opens a connection to a serve child's door. */
  private readonly doorEvents = new EventTarget();
  /** The events a serve child sends on the first connection to its door, until one opens. */
  private readonly owed = new Map<number, InlineEvent[]>();
  private serveStart: ServeStart = { events: [firstInventory()] };
  private openAnswer: string | null = null;
  private editors: { id: string; name: string }[] = [];
  private failingOpens = false;
  private failingReveals = false;
  private readonly missingPaths = new Set<string>();
  // The app's preferences file, which outlives a page reload as the file outlives a restart.
  private preferences: unknown = { editor: { kind: "system" } };
  // The app update the next checks find, and how an install of it ends.
  private appUpdate: { version: string; current_version: string } | null = null;
  /** The version the app reports for itself. */
  appVersion = "0.3.0";
  /** The `track` argument of each update check, in order. */
  readonly appUpdateTracks: unknown[] = [];
  /** Where the `agentx` command stands, as the Rust side's `cli_command` answers. */
  private cliCommand: unknown = {
    first: null,
    linked: false,
    supported: false,
  };
  /** How the next Install or Remove of the command ends: done, cancelled at the prompt, or failed. */
  private cliCommandEnd: "done" | "failed" = "done";
  /** The `cli_command_install` and `cli_command_remove` calls, in order. */
  readonly cliCommandRuns: string[] = [];
  private holdingInstall = false;
  /** How the held install ended, once the test ended it: failed or not. */
  private installEnded: boolean | undefined;
  private readonly installSignals = new EventTarget();
  /** How many times the app checked for its own update. */
  appUpdateChecks = 0;
  /** How many times the app asked to restart, to run the update it installed. */
  restarts = 0;

  constructor(page: Page) {
    this.page = page;
    this.register(["version"], {
      events: [{ cli_version: cliVersion, type: "version" }],
    });
    this.register(["doctor"], { events: passingDoctor });
    this.register(["machine"], {
      events: [{ ...thisMachine, type: "machine" }],
    });
  }

  async install() {
    await this.page.exposeBinding(
      "agentxMockCli",
      async (_source, command: string, args: unknown) =>
        await this.handle(command, args)
    );
    await this.page.addInitScript(installInPage);
    await this.page.routeWebSocket(/^ws:\/\/127\.0\.0\.1:4999\//u, (ws) => {
      this.connect(ws);
    });
  }

  /** What every later native open dialog returns: the path the user picks, or null for Cancel. */
  answerOpenDialog(path: string | null) {
    this.openAnswer = path;
  }

  /** The editors every later detection finds on the machine, in the order the app lists them. */
  answerEditors(editors: { id: string; name: string }[]) {
    this.editors = editors;
  }

  /**
   * Runs the app as on macOS: the webview reports a Mac platform from the next page load, which
   * `src/lib/platform.ts` reads. The suite runs as Linux otherwise.
   */
  async runAsMac() {
    await this.page.addInitScript(() => {
      Object.defineProperty(navigator, "platform", { get: () => "MacIntel" });
    });
  }

  /** Makes a later reveal of each of `paths` fail, as for a path that does not exist. */
  missing(...paths: string[]) {
    for (const p of paths) {
      this.missingPaths.add(p);
    }
  }

  /** Whether a reveal of `paths` fails: every one does after `failReveals`, or one of a missing path. */
  private revealFails(paths: unknown) {
    return (
      this.failingReveals ||
      (Array.isArray(paths) ? paths : [paths]).some((p) =>
        this.missingPaths.has(String(p))
      )
    );
  }

  /** Whether every later reveal fails, as when the path no longer exists. */
  failReveals(fail = true) {
    this.failingReveals = fail;
  }

  /** Whether every later open in an editor fails, as when the editor cannot start. */
  failEditorOpens(fail = true) {
    this.failingOpens = fail;
  }

  /** The app's preferences as last saved, or as the test set them with `savePreferences`. */
  get savedPreferences(): unknown {
    return this.preferences;
  }

  /** Sets the app's preferences file, as an earlier run of the app would have left it. */
  savePreferences(preferences: unknown) {
    this.preferences = preferences;
  }

  /** Where the `agentx` command stands from the next read on. */
  answerCliCommand(state: {
    supported: boolean;
    first: { path: string; ours: boolean } | null;
    linked: boolean;
  }) {
    this.cliCommand = state;
  }

  /** How every later Install or Remove of the command ends. */
  endCliCommandRuns(end: "done" | "failed") {
    this.cliCommandEnd = end;
  }

  /** The app update every later check finds, as `version` over `current`; null for none. */
  offerAppUpdate(version: string | null, current = "0.3.0") {
    this.appUpdate =
      version === null ? null : { current_version: current, version };
  }

  /**
   * Holds the next install of the app update until `endAppUpdateInstall`, so a test can send
   * its progress with `appUpdateProgress` meanwhile.
   */
  holdAppUpdateInstall() {
    this.holdingInstall = true;
    this.installEnded = undefined;
  }

  /** Ends the held install: it succeeds, or fails as with a bad signature. */
  endAppUpdateInstall({ failed = false } = {}) {
    this.installEnded = failed;
    this.installSignals.dispatchEvent(new CustomEvent("end"));
  }

  /** Sends the download's progress of the install going on, in bytes. */
  async appUpdateProgress(downloaded: number, total: number) {
    await this.emit("app-update-progress", [{ downloaded, total }]);
  }

  /** Clicks an item of the macOS app menu: Settings… or Check for Updates…. */
  async clickAppMenu(item: "settings" | "check-updates") {
    await this.emit("app-menu", [item]);
  }

  /** Drags files or folders, by path, over the window, as the webview's drag and drop reports it. */
  async dragOver(paths: string[]) {
    const position = { x: 400, y: 300 };
    await this.emit("tauri://drag-enter", [{ paths, position }]);
    await this.emit("tauri://drag-over", [{ position }]);
  }

  /** The drag leaves the window, or is cancelled. */
  async dragLeave() {
    await this.emit("tauri://drag-leave", [null]);
  }

  /** Drops what is dragged over the window: files or folders, by path. */
  async drop(paths: string[]) {
    await this.emit("tauri://drag-drop", [
      { paths, position: { x: 400, y: 300 } },
    ]);
  }

  /** What the supervisor reports about the CLI. */
  resolveTo(resolution: Resolution) {
    this.resolution = resolution;
  }

  /**
   * Answers every later run of `args` with `reply`, replacing what was registered for it before.
   * `args` are the arguments the app passes, without --json.
   */
  register(args: readonly string[], reply: Reply = {}): Registered {
    const reason = refusal(args);
    if (reason !== undefined) {
      throw new Error(
        `registered "${line(args)}", which the CLI would refuse: ${reason}`
      );
    }
    const signals = new EventTarget();
    this.replies.set(line(args), { reply, signals });
    return {
      expire: () => {
        signals.dispatchEvent(new CustomEvent("resume", { detail: "expire" }));
      },
      release: () => {
        signals.dispatchEvent(new CustomEvent("resume", { detail: "release" }));
      },
      started: (async () => String(await nextDetail(signals, "started")))(),
    };
  }

  /** The refusals so far, which then no longer fail the test. */
  takeRefusals(): string[] {
    return this.problems.splice(0);
  }

  /** Fails the test on a command line the mock refused or had no reply for. */
  verify() {
    if (this.problems.length > 0) {
      throw new Error(`the mocked CLI refused:\n${this.problems.join("\n")}`);
    }
  }

  /**
   * Sets what serve answers a listing request for the source at `url` with: its skills, at
   * `commit` for a fetched source. Serve holds no listing of a source never set.
   */
  serveListing(url: string, skills: ListedSkill[], commit?: string) {
    this.listed.set(
      url,
      commit === undefined ? { skills } : { commit, skills }
    );
  }

  /**
   * Sends serve stdout events on the door of the current child, as `event` notifications of
   * serve's own, once the page has connected to it; to `childId`, a child that ended, they are
   * dropped, as its connection closed. An inventory gets the fields it must have and the test
   * left out: no items, this machine, and `instance-<child id>`. A `refresh_complete` or `search`
   * event is serve's response to the request of its `request_id` instead, which only a request
   * serve has not answered gets; the child it was sent to answers it once. The page has handled
   * them when it returns.
   */
  async serveEmit(events: InlineEvent[], childId = this.childId) {
    await this.emitMessages(this.ownMessages(events, childId), childId);
  }

  /** The messages that carry serve events of `childId`'s, as serveEmit sends them. */
  private ownMessages(events: InlineEvent[], childId: number): object[] {
    return events.flatMap((event) => {
      if (event.type === "refresh_complete" || event.type === "search") {
        return this.answer(event, childId);
      }
      return [
        {
          jsonrpc: "2.0",
          method: "event",
          params: {
            event: full(
              event.type === "inventory"
                ? {
                    adoptable: [],
                    arrivals: [],
                    configurations: [],
                    edges: [],
                    installs: [],
                    instance_id: `instance-${childId}`,
                    library: [],
                    machine: thisMachine,
                    mcp_servers: [],
                    plugins: [],
                    sets: [],
                    settings: { ignore_system_files: true },
                    skills: [],
                    sources: [],
                    warnings: [],
                    ...event,
                  }
                : event
            ),
            stream: "stdout",
          },
        },
      ];
    });
  }

  /** Serve's response to the refresh or search request an answer event names, if it awaits one. */
  private answer(
    event: Extract<InlineEvent, { type: "refresh_complete" | "search" }>,
    childId: number
  ): object[] {
    const id = event.request_id ?? "";
    const asked = this.asked.get(id);
    if (asked === undefined) {
      return [];
    }
    if (asked.childId === childId) {
      this.asked.delete(id);
    }
    const instanceId = event.instance_id ?? `instance-${childId}`;
    if (event.type === "search") {
      return [
        {
          id,
          jsonrpc: "2.0",
          result: {
            instance_id: instanceId,
            query: event.query ?? asked.query,
            results: event.results ?? [],
          },
        },
      ];
    }
    return [
      event.ok === false
        ? {
            error: { code: -32_000, message: event.error ?? "the scan failed" },
            id,
            jsonrpc: "2.0",
          }
        : {
            id,
            jsonrpc: "2.0",
            result: {
              instance_id: instanceId,
              scan_counter: event.scan_counter ?? 1,
            },
          },
    ];
  }

  /**
   * Sends serve stderr log events on the door of the current child, or of `childId`, as serve
   * sends them: each an `event` notification of serve's own on stream stderr.
   */
  async serveLog(
    logs: Partial<Omit<LogEvent, "type">>[],
    childId = this.childId
  ) {
    await this.emitMessages(
      logs.map((log) => ({
        jsonrpc: "2.0",
        method: "event",
        params: { event: full({ type: "log", ...log }), stream: "stderr" },
      })),
      childId
    );
  }

  /**
   * Ends the current serve child: its connection closes, and `serve_end` answers with `end`, how
   * the supervisor saw it end, or null when the test does not say. The next child is the one
   * serveRestart() starts, as the supervisor's restart does, or the one `serve_door` starts at
   * once when the page asks first. The page has handled the close when it returns.
   */
  async serveExit(end?: { reason: string; failed?: boolean }) {
    const ended = this.childId;
    this.serving = false;
    this.end =
      end === undefined ? null : { failed: end.failed ?? false, ...end };
    // An ended child answers nothing more.
    for (const [id, asked] of this.asked) {
      if (asked.childId === ended) {
        this.asked.delete(id);
      }
    }
    const ws = this.connections.get(ended);
    this.connections.delete(ended);
    if (ws === undefined) {
      return;
    }
    const asked = nextDetail(this.doorEvents, "end");
    await ws.close({ code: 1006 });
    await asked;
    // The page gets the answer to `serve_end` before the evaluation that follows it.
    await setImmediate();
    await this.handled();
  }

  /**
   * Makes `serve_door` refuse with `reason`, as the Rust shell does for a serve that cannot
   * start, until it is called with none.
   */
  refuseDoor(reason?: string) {
    this.doorRefusal = reason;
  }

  /** Answers `serve_door` with the door of a real `agentx serve` from now on. */
  serveAt(real: Door) {
    this.realDoor = real;
  }

  /** What every later serve child does when the app starts it. */
  onServeStart(start: ServeStart) {
    this.serveStart = start;
  }

  /**
   * Starts a new serve child, as the supervisor's restart does: the page's next connection is to
   * it, and its id goes on later events.
   */
  serveRestart(childId: number) {
    this.childId = childId;
    this.serving = true;
  }

  /**
   * Forgets the serve child, as closing the app does: after a page reload, the next serve start
   * is a first start, which sends its first inventory again.
   */
  restart() {
    this.serving = false;
  }

  /** Whether `childId` is the serve child that runs. */
  private live(childId: number) {
    return this.serving && childId === this.childId;
  }

  /** The open connection to `childId`'s door, once the page has opened one. */
  private async connection(childId: number): Promise<WebSocketRoute> {
    const open = this.connections.get(childId);
    if (open !== undefined) {
      return open;
    }
    await nextDetail(this.doorEvents, `open ${childId}`);
    return await this.connection(childId);
  }

  /**
   * Serves a connection the page opened to the door: the current child's, which sends what it
   * owes the first connection, then answers what the page sends on it.
   */
  private connect(ws: WebSocketRoute) {
    const { childId } = this;
    const presented = new URL(ws.url()).searchParams.get("token");
    if (presented !== door.token || !this.serving) {
      this.problems.push(
        `the page connected to serve's door ${presented === door.token ? "while no serve ran" : "without its token"}`
      );
      void ws.close({ code: 1008 });
      return;
    }
    this.connections.set(childId, ws);
    ws.onMessage((data) => {
      const message: unknown = JSON.parse(String(data));
      this.read(message, childId);
    });
    ws.onClose(() => {
      if (this.connections.get(childId) === ws) {
        this.connections.delete(childId);
      }
    });
    const owed = this.owed.get(childId);
    this.owed.delete(childId);
    this.send(
      ws,
      childId,
      owed === undefined
        ? (this.retained.get(childId) ?? [])
        : this.ownMessages(owed, childId)
    );
    this.doorEvents.dispatchEvent(new CustomEvent(`open ${childId}`));
  }

  /** Sends JSON-RPC messages on `childId`'s door, and waits until the page has handled them. */
  private async emitMessages(messages: object[], childId = this.childId) {
    if (!this.live(childId)) {
      return;
    }
    this.send(await this.connection(childId), childId, messages);
    await this.handled();
  }

  /** Sends messages on a connection to `childId`'s door, and retains what serve resends. */
  private send(ws: WebSocketRoute, childId: number, messages: object[]) {
    for (const message of messages) {
      const params = field(message, "params");
      const type =
        field(message, "method") === "event" &&
        field(params, "id") === undefined
          ? field(field(params, "event"), "type")
          : undefined;
      if (type === "inventory") {
        this.retained.set(childId, [message]);
      } else if (type === "error") {
        const inventory = (this.retained.get(childId) ?? []).find(
          (m) =>
            field(field(field(m, "params"), "event"), "type") === "inventory"
        );
        this.retained.set(
          childId,
          inventory === undefined ? [message] : [inventory, message]
        );
      }
      ws.send(JSON.stringify(message));
    }
  }

  /**
   * Waits until the page has handled what was sent on the door: it is dispatched to the page in
   * order with this evaluation.
   */
  private async handled() {
    await this.page.evaluate(() => true);
  }

  private async emit(event: string, payloads: unknown[]) {
    await this.page.evaluate(
      ([name, all]) => {
        for (const payload of all) {
          window.agentxEmit(name, payload);
        }
      },
      [event, payloads] as const
    );
  }

  private refuse(message: string): never {
    this.problems.push(message);
    throw new Error(message);
  }

  private handle(command: string, args: unknown): unknown {
    this.calls.push(command);
    switch (command) {
      case "cli_resolve": {
        return {
          found: this.resolution.found,
          path: this.resolution.path,
        };
      }
      case "serve_door": {
        if (this.realDoor !== undefined) {
          return this.realDoor;
        }
        if (this.doorRefusal !== undefined) {
          return { tauriReject: this.doorRefusal };
        }
        if (!this.serving) {
          this.startServe();
        }
        return door;
      }
      case "serve_end": {
        this.doorEvents.dispatchEvent(new CustomEvent("end"));
        return this.end;
      }
      case "plugin:opener|reveal_item_in_dir": {
        const paths = field(args, "paths");
        this.reveals.push(
          Array.isArray(paths) ? paths.map(String) : [String(paths)]
        );
        if (this.revealFails(paths)) {
          throw new Error("No such file or directory");
        }
        return null;
      }
      case "plugin:opener|open_url": {
        this.openedUrls.push(String(field(args, "url")));
        return null;
      }
      case "plugin:dialog|open": {
        this.openDialogs.push(field(args, "options"));
        return this.openAnswer;
      }
      default: {
        return this.handleShell(command, args);
      }
    }
  }

  /**
   * Starts a serve child, which sends what onServeStart says on the first connection to its door.
   * A child that ended is followed by a new one, with the next id, as the supervisor's restart is.
   */
  private startServe() {
    if (this.serveStarts > 0) {
      this.childId += 1;
    }
    this.serveStarts += 1;
    this.serving = true;
    this.owed.set(this.childId, this.serveStart.events ?? []);
  }

  /** The Rust shell's own commands beside the supervisor's: the editor and the app's preferences. */
  private handleShell(command: string, args: unknown): unknown {
    switch (command) {
      case "plugin:opener|open_path":
      case "editor_open": {
        const path = String(field(args, "path"));
        if (command === "editor_open" && field(args, "editor") !== undefined) {
          return this.refuse("editor_open takes the path alone");
        }
        this.editorOpens.push({
          // The Rust side opens with the editor the preferences hold; the call names only the file.
          editor:
            command === "editor_open"
              ? field(this.preferences, "editor")
              : { kind: "system" },
          path,
          ...agentOf(args),
        });
        if (this.failingOpens) {
          throw new Error(`couldn't open ${path}`);
        }
        return null;
      }
      case "plugin:path|resolve_directory": {
        // The home folder, the one the fixtures' paths are in.
        return "/home/me";
      }
      case "serve_log_path": {
        return serveLogPath;
      }
      case "serve_verbose": {
        this.serveVerbose.push(field(args, "on") === true);
        return null;
      }
      case "set_telemetry": {
        this.telemetryTold.push(args);
        return null;
      }
      case "app_settings": {
        return {
          editors: this.editors,
          preferences: this.preferences,
          track_default: this.appVersion.includes("-nightly.")
            ? "nightly"
            : "stable",
          version: this.appVersion,
        };
      }
      case "preferences_write": {
        this.preferences = field(args, "preferences");
        return null;
      }
      case "app_update_check": {
        this.appUpdateChecks += 1;
        this.appUpdateTracks.push(field(args, "track"));
        return this.appUpdate;
      }
      case "app_update_install": {
        return this.installAppUpdate();
      }
      case "app_restart": {
        this.restarts += 1;
        return null;
      }
      case "cli_command": {
        return this.cliCommand;
      }
      case "cli_command_install":
      case "cli_command_remove": {
        return this.runCliCommand(command);
      }
      default: {
        return this.refuse(
          `the app called ${command}, which the supervisor does not have`
        );
      }
    }
  }

  /** Install or Remove of the `agentx` command, which ends as `endCliCommandRuns` said. */
  private runCliCommand(command: string): unknown {
    this.cliCommandRuns.push(command);
    if (this.cliCommandEnd === "failed") {
      return {
        tauriReject: "~/.local/bin/agentx is another agentx. Remove it first",
      };
    }
    const install = command === "cli_command_install";
    this.cliCommand = {
      first: install ? { ours: true, path: "~/.local/bin/agentx" } : null,
      linked: install,
      supported: true,
    };
    return null;
  }

  private async installAppUpdate() {
    // Held, a test can offer a newer update meanwhile, as a check that ends before the install
    // starts does.
    if (this.holdingInstall && this.installEnded === undefined) {
      await nextDetail(this.installSignals, "end");
    }
    if (this.appUpdate === null) {
      throw new Error("no update was found to install");
    }
    if (this.installEnded === true) {
      throw new Error("signature does not match");
    }
    return this.appUpdate.version;
  }

  /** Reads one JSON-RPC message the page sent on `childId`'s door, as serve does. */
  private read(message: unknown, childId: number) {
    const method = field(message, "method");
    const id = String(field(message, "id"));
    const params = field(message, "params");
    if (field(message, "jsonrpc") !== "2.0") {
      this.refuse(`serve read a message that is no JSON-RPC 2.0 message`);
    }
    if (method === "run") {
      const runArgs = field(params, "args");
      const deadline = field(params, "deadline_ms");
      this.deadlines.push(typeof deadline === "number" ? deadline : null);
      const stdin = field(params, "stdin");
      if (typeof stdin === "string" && Array.isArray(runArgs)) {
        this.stdins.push({ args: runArgs.map(String), text: stdin });
      }
      // Serve answers a run when it ends; it reads the next line meanwhile.
      void this.run(
        Array.isArray(runArgs) ? runArgs.map(String) : [],
        id,
        childId
      );
    } else if (method === "$/cancelRequest") {
      const runId = String(field(params, "id"));
      this.cancels.push(runId);
      this.running
        .get(runId)
        ?.signals.dispatchEvent(
          new CustomEvent("resume", { detail: "cancel" })
        );
    } else if (method === "refresh" || method === "search") {
      const given = field(params, "query");
      const query = typeof given === "string" ? given : "";
      this.asked.set(id, { childId, method, query });
      this.serveRequests.push(
        JSON.stringify(
          method === "refresh"
            ? { request_id: id, type: method }
            : { query, request_id: id, type: method }
        )
      );
      if (method === "refresh" && this.answersRefreshes) {
        void this.answerRefresh(id, childId);
      }
    } else if (method === "listing") {
      const source = String(field(params, "source"));
      this.listingsRead.push(source);
      void this.answerListing(id, source, childId);
    } else {
      this.refuse(`serve has no method ${String(method)}`);
    }
  }

  /** Serve's response to a listing request: the listing serveListing() set, or an error. */
  private async answerListing(id: string, source: string, childId: number) {
    const held = this.listed.get(source);
    try {
      await this.emitMessages(
        [
          held === undefined
            ? {
                error: { code: -32_000, message: `no listing of ${source}` },
                id,
                jsonrpc: "2.0",
              }
            : {
                id,
                jsonrpc: "2.0",
                result: { instance_id: `instance-${childId}`, source, ...held },
              },
        ],
        childId
      );
    } catch {
      // The page closed while the request waited: nothing reads its answer.
    }
  }

  private async answerRefresh(id: string, childId: number) {
    try {
      await this.serveEmit(
        [{ request_id: id, type: "refresh_complete" }],
        childId
      );
    } catch {
      // The page closed while the request waited: nothing reads its answer.
    }
  }

  private async run(args: string[], runId: string, childId: number) {
    try {
      await this.runReply(args, runId, childId);
    } catch {
      // The page closed while the run went on: nothing reads its answer.
    }
  }

  /**
   * Whether `args` fetch the history of a skill and the test registered no reply: the app runs that
   * a moment after a skill of a writable source opens. The source then gives none, and `commands`
   * leaves the run out.
   */
  private isUnheardHistory(args: string[]) {
    return (
      line(args.slice(0, 2)) === "skill history" &&
      !this.replies.has(line(args))
    );
  }

  private async runReply(args: string[], runId: string, childId: number) {
    if (this.isUnheardHistory(args)) {
      await this.emitMessages(
        [
          {
            id: runId,
            jsonrpc: "2.0",
            result: { cancelled: false, exit_code: 0, timed_out: false },
          },
        ],
        childId
      );
      return;
    }
    this.commands.push([...args, "--json"]);
    const notify = async (params: object[]) => {
      await this.emitMessages(
        params.map((p) => ({
          jsonrpc: "2.0",
          method: "event",
          params: { id: runId, ...p },
        })),
        childId
      );
    };
    const pending = this.replies.get(line(args));
    const problem =
      refusal(args) ??
      (pending === undefined ? "the test registered no reply" : undefined);
    if (problem !== undefined || pending === undefined) {
      // Serve would run it, and the CLI refuse it: the run fails, and so does the test.
      const message = `"${line(args)}": ${problem ?? ""}`;
      this.problems.push(message);
      await this.emitMessages(
        [{ error: { code: -32_602, message }, id: runId, jsonrpc: "2.0" }],
        childId
      );
      return;
    }
    const { reply, signals } = pending;
    const events = (reply.events ?? []).map(full);
    const held = reply.holdAfter ?? events.length;
    const send = async (chunk: object[]) => {
      await notify(chunk.map((event) => ({ event, stream: "stdout" })));
    };
    // Listen before the first events go out: the test may release the run as soon as it sees them.
    const resumed =
      reply.holdAfter === undefined ? "release" : nextDetail(signals, "resume");
    this.running.set(runId, pending);
    signals.dispatchEvent(new CustomEvent("started", { detail: runId }));
    await send(events.slice(0, held));
    const resumedWith = await resumed;
    const cancelled = resumedWith === "cancel";
    const timedOut = resumedWith === "expire";
    this.running.delete(runId);
    const stopped = cancelled || timedOut;
    if (!stopped) {
      await send(events.slice(held));
    }
    const logs = (reply.logs ?? []).map((log) => full({ type: "log", ...log }));
    await notify(logs.map((event) => ({ event, stream: "stderr" })));
    await this.emitMessages(
      [
        {
          id: runId,
          jsonrpc: "2.0",
          result: {
            cancelled,
            // A cancel or a deadline stops agentx with SIGTERM, on which it reports the stop and
            // exits 9.
            exit_code: stopped ? 9 : (reply.exitCode ?? 0),
            timed_out: timedOut,
          },
        },
      ],
      childId
    );
  }
}

/** Where the app sends usage data (src/lib/telemetry.ts). */
export const posthogHost = "https://eu.i.posthog.com";

/**
 * Playwright's test with a `cli` fixture: the mocked CLI. It is installed for every test of a file
 * that imports this `test`, before any hook opens the page, so the app never loads without it.
 */
export const test = base.extend<{ cli: MockCli }>({
  cli: [
    async ({ page }, provide) => {
      const cli = new MockCli(page);
      // No test sends usage data to PostHog: what a test does not intercept itself is answered here.
      await page.route(`${posthogHost}/**`, async (route) => {
        await route.fulfill({ body: "{}", contentType: "application/json" });
      });
      await cli.install();
      await provide(cli);
      cli.verify();
    },
    { auto: true },
  ],
});

export { expect } from "@playwright/test";
