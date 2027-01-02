// The app's one way to the CLI: runs whose lines arrive as they are written, and the serve the
// page's launcher keeps open, whose own lines arrive the same way. Every run goes through serve,
// with JSON-RPC 2.0 (ADR 0016), on serve's WebSocket door, inside the Tauri window as in a browser
// (ADR 0022, socket-wire.ts). Events are typed by events.gen.ts, which is generated from the CLI of
// this app's own release, so no schema_version is checked here. An event of a type the app does
// not know is passed on as it came.
import type {
  CliEvent,
  ListedSkill,
  LogEvent,
  SearchResult,
} from "#/cli/events.gen.ts";
import { socketWire as wire } from "#/cli/socket-wire.ts";
import {
  logCommandEnd,
  logCommandStart,
  useActivityLog,
} from "#/store/activity-log.ts";

/** A line a child wrote that is not a JSON object. */
export interface InvalidLine {
  stream: "stdout" | "stderr";
  line: string;
}

/** One line of a run: an event on stdout, a log event on stderr, or an invalid line. */
export type RunLine =
  | { kind: "event"; event: CliEvent }
  | { kind: "log"; event: LogEvent }
  | ({ kind: "invalid" } & InvalidLine);

export interface RunResult {
  /** The exit code; null when a signal ended the CLI, or when the run is lost. */
  exitCode: number | null;
  /** The events on stdout, in order. */
  events: CliEvent[];
  /** The log events on stderr, in order. */
  logs: LogEvent[];
  invalid: InvalidLine[];
  cancelled: boolean;
  timedOut: boolean;
  /**
   * How the connection to serve closed after the run was sent and before serve answered it: the
   * command may have gone on to its end, and the app has no exit code of it.
   */
  lost?: string;
}

export interface Run {
  runId: string;
  /** The lines as they arrive, closed when the run ends. */
  lines: ReadableStream<RunLine>;
  /** How the run ended. It rejects when the CLI could not be started. */
  result: Promise<RunResult>;
}

export interface RunOptions {
  /** Stops the run when it passes; the result then has timedOut. */
  deadlineMs?: number;
  /** The text the command reads on stdin. It is in no line of the activity log. */
  stdin?: string;
}

export interface Resolution {
  /** The CLI's path; null when none was found. */
  path: string | null;
  /**
   * Inside the Tauri window, found next to the app, or, in a debug build, on the login shell's
   * PATH; in a browser, the CLI of the serve whose door the path is.
   */
  found: "bundled" | "path" | "serve" | null;
}

/**
 * Serve's answer to a refresh request, as the store reads it: whether the scan it asked for
 * succeeded. Serve answers the `refresh` request; rpc-client.ts makes this event of the answer.
 */
export interface RefreshCompleteEvent {
  type: "refresh_complete";
  schema_version: number;
  request_id: string;
  instance_id: string;
  ok: boolean;
  scan_counter?: number;
  error?: string;
}

/** Serve's answer to a search request, as the store reads it, made the same way. */
export interface SearchEvent {
  type: "search";
  schema_version: number;
  request_id: string;
  instance_id: string;
  query: string;
  results: SearchResult[];
}

/**
 * Serve's answer to a listing request, as the store reads it, made the same way: the skills of
 * the source at `commit`, or none when serve holds no listing of the source.
 */
export interface ListingEvent {
  type: "listing";
  schema_version: number;
  request_id: string;
  instance_id: string;
  source: string;
  commit?: string;
  skills?: ListedSkill[];
}

/** An event of the serve child's own: one it wrote, or an answer to a request of the store. */
export type ServeEvent =
  | CliEvent
  | RefreshCompleteEvent
  | SearchEvent
  | ListingEvent;

/** The requests the store sends to the serve child. */
export interface RefreshRequest {
  type: "refresh";
  request_id: string;
  /** What changed, when that is known: serve then reads that alone, not the whole machine. */
  only?: "sets";
}
export interface SearchRequest {
  type: "search";
  request_id: string;
  query: string;
}
export interface ListingRequest {
  type: "listing";
  request_id: string;
  source: string;
}
export type ServeRequest = RefreshRequest | SearchRequest | ListingRequest;

/**
 * One line of the serve child's own output, with the id of the child that wrote it: an event on
 * stdout, a log event on stderr, or an invalid line.
 */
export type ServeLine = { childId: number } & (
  | { kind: "event"; event: ServeEvent }
  | { kind: "log"; event: LogEvent }
  | ({ kind: "invalid" } & InvalidLine)
);

/**
 * A serve child that ended: its connection to serve's door closed, or could not open. The next
 * connection opens after restartInMs.
 */
export interface ServeExit {
  childId: number;
  /** Why: how serve ended, how the connection closed, or why it could not open. */
  reason: string;
  /** Whether serve failed: it exited with a code other than 0, or could not be reached. */
  failed: boolean;
  restartInMs: number;
}

type MaybePromise<T> = T | Promise<T>;

/** What the transport sends through: serve's door. */
export interface Wire {
  resolve: () => Promise<Resolution>;
  /** Runs the command line; each line goes to onLine as it arrives, before the run ends. */
  run: (
    runId: string,
    args: readonly string[],
    options: RunOptions,
    onLine: (line: RunLine) => void
  ) => Promise<RunResult>;
  cancel: (runId: string) => MaybePromise<boolean>;
  onRunEnd: (
    handle: (end: { runId: string; exitCode: number | null }) => void
  ) => MaybePromise<() => void>;
  serve: {
    logPath: () => MaybePromise<string>;
    onEvent: (handle: (line: ServeLine) => void) => MaybePromise<() => void>;
    onExit: (handle: (exit: ServeExit) => void) => MaybePromise<() => void>;
    request: (request: ServeRequest) => Promise<void>;
    start: () => Promise<number>;
    verbose: (on: boolean) => MaybePromise<void>;
  };
}

/** A stream and the functions that feed it. Nothing waits on its reader: it holds every chunk. */
const channel = <T>() => {
  let controller: ReadableStreamDefaultController<T> | undefined;
  // A stream its reader cancelled takes no more chunks and cannot be closed.
  let open = true;
  const stream = new ReadableStream<T>({
    cancel: () => {
      open = false;
    },
    start: (c) => {
      controller = c;
    },
  });
  return {
    close: () => {
      if (open) {
        open = false;
        controller?.close();
      }
    },
    push: (chunk: T) => {
      if (open) {
        controller?.enqueue(chunk);
      }
    },
    stream,
  };
};

/** Where the CLI is, and how it was found. */
export const resolveCli = async (): Promise<Resolution> => await wire.resolve();

/**
 * The arguments as they are sent: with `--verbose`, before a `--` that ends the flags, while the
 * activity log's Debug output is on.
 */
const sentArgs = (args: readonly string[]): readonly string[] => {
  if (!useActivityLog.getState().debug || args.includes("--verbose")) {
    return args;
  }
  const end = args.indexOf("--");
  const at = end === -1 ? args.length : end;
  return [...args.slice(0, at), "--verbose", ...args.slice(at)];
};

/**
 * Runs `agentx <args> --json`. The wire adds `--json`. Every run is a line of the activity log
 * (src/store/activity-log.ts), from its start to how it ended.
 */
export const run = (
  given: readonly string[],
  options: RunOptions = {}
): Run => {
  const args = sentArgs(given);
  const logged = logCommandStart(args);
  const runId = crypto.randomUUID();
  const lines = channel<RunLine>();
  const start = async (): Promise<RunResult> => {
    try {
      const result = await wire.run(runId, args, options, lines.push);
      logCommandEnd(logged, result);
      return result;
    } catch (error) {
      logCommandEnd(logged, {
        cancelled: false,
        events: [],
        exitCode: null,
        invalid: [],
        logs: [],
        startError: String(error),
        timedOut: false,
      });
      throw error;
    } finally {
      lines.close();
    }
  };
  return { lines: lines.stream, result: start(), runId };
};

/** Stops a run, even one that has not started yet. False when no such run is going. */
export const cancel = async (runId: string): Promise<boolean> =>
  await wire.cancel(runId);

/** Calls `handle` with the run id and exit code each time any run ends. */
export const onRunEnd = async (
  handle: (end: { runId: string; exitCode: number | null }) => void
): Promise<() => void> => await wire.onRunEnd(handle);

export const serve = {
  /** The path of the serve log file, which holds everything serve wrote to stderr. */
  logPath: async () => await wire.serve.logPath(),
  /** Calls `handle` with every line of every serve child's output, each stream in order. */
  onEvent: async (handle: (line: ServeLine) => void) =>
    await wire.serve.onEvent(handle),
  /** Calls `handle` each time a serve child ends. */
  onExit: async (handle: (exit: ServeExit) => void) =>
    await wire.serve.onExit(handle),
  /** Sends one request to the serve child. */
  request: async (request: ServeRequest) => {
    await wire.serve.request(request);
  },
  /** Connects to serve unless a connection is open, and gives its child id. */
  start: async () => await wire.serve.start(),
  /** Whether serve logs at debug level; a change restarts serve. */
  verbose: async (on: boolean) => {
    await wire.serve.verbose(on);
  },
};
