// The serve child's events into the store, by the inventory ordering contract
// (docs/spec/inventory-ordering.md). Only the active child counts: a later child replaces it, and
// the events of a child that ended or was replaced are dropped. Within one serve instance an
// inventory applies only when its scan counter goes up; a new instance applies whatever it sends
// first, since counters are never compared across instances. An `update_check` event ends an update
// check that no inventory follows: one that is ok puts its time into the inventory kept, as
// `updates_checked`, which is where every view reads that time. The activity log
// (src/store/activity-log.ts) records what went wrong with serve, in the CLI's own words: a scan
// or update check that failed, an `error` event and a warning it logged, and each start and exit
// of the active child.
import type {
  InventoryEvent,
  LogEvent,
  SearchResult,
} from "#/cli/events.gen.ts";
import { serve } from "#/cli/transport.ts";
import type {
  ListingEvent,
  RefreshCompleteEvent,
  SearchEvent,
  ServeEvent,
  ServeExit,
  ServeLine,
} from "#/cli/transport.ts";
import {
  eventLine,
  formatDuration,
  lastStderr,
  logBackground,
  serveLogLine,
} from "#/store/activity-log.ts";
import { useAppStore } from "#/store/store.ts";
import type { AppState, Problem } from "#/store/store.ts";

/** The serve child whose events count; 0 before the first one starts. */
let active = 0;
/** The last serve child that ended. */
let ended = 0;
/** Each child's last `error` event: why it ended, if it does. */
const errors = new Map<number, Problem>();

const set = useAppStore.setState;

/** Sends a refresh request to the active child; one that cannot be sent waits for the next child. */
const send = async (requestId: string) => {
  set((s) => ({ refreshes: { ...s.refreshes, [requestId]: active } }));
  try {
    await serve.request({ request_id: requestId, type: "refresh" });
  } catch {
    // Serve is not running: a restarted child gets the request again.
  }
};

/** Who waits for the answer to a refresh request, by request id. */
const waiters = new Map<string, (event?: RefreshCompleteEvent) => void>();

/** Whether the last serve child ended and none comes back: no request is answered until Retry. */
let gone = false;

/** Answers every waiter with undefined: serve ended for good, and answers none of them. */
const release = () => {
  for (const put of waiters.values()) {
    put();
  }
  waiters.clear();
};

/** Sends again, with a new id, a request an earlier child did not answer; its waiter waits on. */
const resend = async (requestId: string) => {
  const next = crypto.randomUUID();
  const waiter = waiters.get(requestId);
  if (waiter !== undefined) {
    waiters.delete(requestId);
    waiters.set(next, waiter);
  }
  await send(next);
};

/** What a search resolves with: the results, or undefined when it was not answered. */
type Answer = SearchResult[] | undefined;

/**
 * One answer handed from an event to whoever waits for it, as the transport hands a run its end:
 * a stream of one chunk, read once.
 */
const slot = <T>() => {
  let controller: ReadableStreamDefaultController<T | undefined> | undefined;
  const stream = new ReadableStream<T | undefined>({
    start: (c) => {
      controller = c;
    },
  });
  return {
    put: (value?: T) => {
      controller?.enqueue(value);
      controller?.close();
      controller = undefined;
    },
    take: async (): Promise<T | undefined> => {
      const read = await stream.getReader().read();
      return read.value;
    },
  };
};

/**
 * Asks the serve child to scan again, as after every command that may have changed something and
 * for Rescan this machine. It resolves with the request's `refresh_complete`, ok or with the error
 * the scan failed with, once the store holds the inventory of that scan: what follows a command
 * shows with the inventory, in the same frame. A request the serve child does not answer goes to
 * the next child; when serve ended and none comes back, it resolves with undefined.
 */
export const refresh = async (): Promise<RefreshCompleteEvent | undefined> => {
  const requestId = crypto.randomUUID();
  const answer = slot<RefreshCompleteEvent>();
  waiters.set(requestId, answer.put);
  await send(requestId);
  if (gone) {
    release();
  }
  return await answer.take();
};

/** The search request last sent and not answered yet: the one whose answer counts. */
let latestSearch:
  | { requestId: string; answer: ReturnType<typeof slot<SearchResult[]>> }
  | undefined;

/** Gives up on the search request waiting, if any: its answer, should it come, is dropped. */
const dropSearch = () => {
  latestSearch?.answer.put();
  latestSearch = undefined;
};

/**
 * Asks the serve child to search every source for `query` (docs/spec/cli-contract.md, Serve), and
 * resolves with the matching `search` event's results. Only the latest request counts: sending
 * another resolves the one before with undefined, and an answer to an older request id is dropped.
 * A serve child that is not running answers nothing, so the search resolves with undefined.
 */
export const search = async (query: string): Promise<Answer> => {
  dropSearch();
  const requestId = crypto.randomUUID();
  const answer = slot<SearchResult[]>();
  latestSearch = { answer, requestId };
  try {
    await serve.request({ query, request_id: requestId, type: "search" });
  } catch {
    if (latestSearch.requestId === requestId) {
      dropSearch();
    }
  }
  return await answer.take();
};

/** Answers the search request waiting, when the event is its; an older request's answer is dropped. */
const answerSearch = (event: SearchEvent) => {
  if (
    latestSearch !== undefined &&
    latestSearch.requestId === event.request_id
  ) {
    latestSearch.answer.put(event.results);
    latestSearch = undefined;
  }
};

/** The listing requests sent and not answered yet, by request id. */
const listings = new Map<string, ReturnType<typeof slot<ListingEvent>>>();

/** Gives up on every listing request waiting: a child that ended answers none. */
const dropListings = () => {
  for (const answer of listings.values()) {
    answer.put();
  }
  listings.clear();
};

/**
 * Asks the serve child for the skills of the source at `url` (docs/spec/cli-contract.md, Serve),
 * which it answers from memory, and resolves with the matching `listing` event; undefined when
 * the serve child is not running or ends before it answers.
 */
export const listing = async (
  url: string
): Promise<ListingEvent | undefined> => {
  const requestId = crypto.randomUUID();
  const answer = slot<ListingEvent>();
  listings.set(requestId, answer);
  try {
    await serve.request({
      request_id: requestId,
      source: url,
      type: "listing",
    });
  } catch {
    listings.delete(requestId);
    answer.put();
  }
  return await answer.take();
};

/** Answers the listing request the event names. */
const answerListing = (event: ListingEvent) => {
  listings.get(event.request_id)?.put(event);
  listings.delete(event.request_id);
};

/**
 * Makes `childId` the active child, unless a later one already is. The inventory shown stays until
 * the new child sends its own, and the requests sent to earlier children go to it with new ids.
 */
const activate = (childId: number) => {
  if (childId <= active) {
    return;
  }
  active = childId;
  gone = false;
  logBackground("background scan started");
  // A search the child before did not answer is never answered: the new child's index is asked anew.
  dropSearch();
  dropListings();
  const { refreshes } = useAppStore.getState();
  const unanswered = Object.keys(refreshes).filter(
    (id) => (refreshes[id] ?? 0) < childId
  );
  set({
    refreshes: Object.fromEntries(
      Object.entries(refreshes).filter(([id]) => !unanswered.includes(id))
    ),
  });
  void Promise.all(unanswered.map(resend));
};

/** Starts the serve child unless one runs, and makes it the active one. */
export const startServe = async (): Promise<number> => {
  const childId = await serve.start();
  activate(childId);
  return childId;
};

/** Retry on the stale bar: starts serve if it ended for good, then asks it to scan again. */
export const retryRefresh = async () => {
  try {
    await startServe();
  } catch (error) {
    set({ freshness: { error: String(error), kind: "failed" } });
    return;
  }
  await refresh();
};

/**
 * The inventory that arrived while a command that writes ran or a refresh request waited for its
 * answer. Serve writes a scan's inventory, then the answers to the requests the scan satisfies:
 * the store takes both at once, with the answer, so that the list and what waits for the answer
 * change in the same frame.
 */
let held: { childId: number; event: InventoryEvent } | undefined;

/** The store with an inventory in it; nothing when the same instance already applied a counter as high. */
const withInventory = (
  childId: number,
  event: InventoryEvent
): Partial<AppState> => {
  const { applied } = useAppStore.getState();
  if (
    applied !== undefined &&
    applied.childId === childId &&
    applied.instanceId === event.instance_id &&
    event.scan_counter <= applied.counter
  ) {
    return {};
  }
  return {
    applied: {
      childId,
      counter: event.scan_counter,
      instanceId: event.instance_id,
    },
    freshness: { kind: "fresh" },
    inventory: event,
  };
};

/** The store with the held inventory in it, which is then held no longer. */
const withHeld = (): Partial<AppState> => {
  const waiting = held;
  held = undefined;
  return waiting === undefined
    ? {}
    : withInventory(waiting.childId, waiting.event);
};

/**
 * The actions that run now. An action runs several commands and shows as one update: while it
 * runs, every inventory is held, a command of it asks for no scan of its own, and what
 * `withUpdate` is given waits. When the last action ends, one refresh request brings the inventory
 * of all its commands, and the store takes it with what waited, in the same frame.
 */
let actions = 0;
/** What waits for the update of the actions that run. */
let waiting: (() => void)[] = [];

/** Whether an action of several commands runs. */
export const inAction = () => actions > 0;

/** Shows `show` now, or, while an action runs, with the update that ends it. */
export const withUpdate = (show: () => void) => {
  if (actions === 0) {
    show();
  } else {
    waiting.push(show);
  }
};

/**
 * The commands that write and have not ended. Serve watches the files such a command changes, and
 * may send their inventory before the command ends: it is held for the next answer.
 */
let writing = 0;

/**
 * Holds the inventories that arrive from now on, for a command that writes and has just started.
 * What it returns is called once the command ended: it asks for the scan that follows the
 * command, and resolves as `refresh` does.
 */
export const holdForWrite = () => {
  writing += 1;
  return async () => {
    const answer = refresh();
    writing -= 1;
    return await answer;
  };
};

/** Applies an inventory, or holds it for an action that runs, a command that writes or a refresh request that waits for its answer. */
const applyInventory = (childId: number, event: InventoryEvent) => {
  if (
    actions > 0 ||
    writing > 0 ||
    Object.keys(useAppStore.getState().refreshes).length > 0
  ) {
    held = { childId, event };
    return;
  }
  set(withInventory(childId, event));
};

/**
 * The inventory of the machine as it is now, for an action that reads it between two of its
 * commands: the scan is asked for and its inventory held, not shown.
 */
export const scanned = async (): Promise<InventoryEvent | undefined> => {
  await refresh();
  return held?.event ?? useAppStore.getState().inventory;
};

/**
 * Runs `action`, which runs several commands one after another, as one update of the screen:
 * the list, the toasts and what the action itself gives `withUpdate` change once, when it ends.
 */
export const asOneUpdate = async <T>(action: () => Promise<T>): Promise<T> => {
  actions += 1;
  try {
    return await action();
  } finally {
    if (actions === 1) {
      await refresh();
    }
    actions -= 1;
    if (actions === 0) {
      const shows = waiting;
      waiting = [];
      set(withHeld());
      for (const show of shows) {
        show();
      }
    }
  }
};

/**
 * Clears an answered request, even when the inventory did not change, applies the inventory held
 * for it, then tells who waits for the answer.
 */
const acknowledge = (event: RefreshCompleteEvent) => {
  if (!event.ok) {
    logBackground(event.error ?? eventLine(event), { failed: true });
  }
  const { [event.request_id]: asked, ...rest } =
    useAppStore.getState().refreshes;
  set({
    ...(actions > 0 ? {} : withHeld()),
    ...(asked === undefined
      ? {}
      : {
          freshness: event.ok
            ? { kind: "fresh" }
            : { error: event.error ?? "the scan failed", kind: "failed" },
          refreshes: rest,
        }),
  });
  waiters.get(event.request_id)?.(event);
  waiters.delete(event.request_id);
};

const apply = (childId: number, event: ServeEvent) => {
  if (event.type === "inventory") {
    applyInventory(childId, event);
  } else if (event.type === "refresh_complete") {
    acknowledge(event);
  } else if (event.type === "search") {
    answerSearch(event);
  } else if (event.type === "listing") {
    answerListing(event);
  } else if (event.type === "update_check") {
    const { inventory } = useAppStore.getState();
    if (!event.ok) {
      // It carries no words of its own: a check that failed shows as the event.
      logBackground(eventLine(event), { failed: true });
    } else if (inventory !== undefined) {
      set({ inventory: { ...inventory, updates_checked: event.checked_at } });
    }
  } else if (event.type === "error") {
    logBackground(event.message, {
      failed: true,
      output: event.hint === undefined ? [] : [event.hint],
    });
    const problem: Problem =
      event.hint === undefined
        ? { message: event.message }
        : { hint: event.hint, message: event.message };
    errors.set(childId, problem);
    set({ serveError: { childId, code: event.code, problem } });
  }
};

/**
 * A warning serve logged is something the user should know about, such as a source the update
 * check could not fetch or a fork it could not repair: the activity log shows its message. Debug
 * lines, and whatever level a later CLI adds, stay in the serve log file, which the activity log
 * shows in the file manager.
 */
const applyLog = (event: LogEvent) => {
  if (event.level === "warn") {
    logBackground(event.message);
  }
};

const onLine = (line: ServeLine) => {
  if (line.childId < active || line.childId <= ended) {
    return;
  }
  activate(line.childId);
  if (line.kind === "event") {
    apply(line.childId, line.event);
  } else if (line.kind === "log") {
    applyLog(line.event);
  }
};

const onExit = (exit: ServeExit) => {
  ended = Math.max(ended, exit.childId);
  set(withHeld());
  const code = exit.exitCode === null ? "a signal" : `code ${exit.exitCode}`;
  const problem = errors.get(exit.childId) ?? {
    message: lastStderr(exit.stderr) ?? `agentx serve stopped with ${code}`,
  };
  errors.delete(exit.childId);
  logBackground(
    exit.exitCode === null
      ? "background scan stopped by the system"
      : `background scan stopped · exit ${exit.exitCode}`,
    {
      // A scan the app restarts on purpose, as the Debug output switch does, is no failure: it
      // ends on a signal or exits 0, and comes back.
      failed:
        !exit.restarting || (exit.exitCode !== null && exit.exitCode !== 0),
      note: exit.restarting
        ? `restarts in ${formatDuration(exit.restartInMs ?? 0)}`
        : "restart agentx to scan again",
      output: exit.stderr.map(serveLogLine),
    }
  );
  set({
    serveEnd: {
      childId: exit.childId,
      exitCode: exit.exitCode,
      problem,
      restarting: exit.restarting,
    },
  });
  // A restarted child is active only from its first line: one that ends before it writes any
  // still says whether serve comes back.
  if (exit.childId >= active) {
    set({
      freshness: exit.restarting
        ? { kind: "stale" }
        : { error: problem.message, kind: "failed" },
    });
    if (!exit.restarting) {
      gone = true;
      release();
    }
  }
};

/**
 * Where the serve log file is: everything serve wrote to stderr, this session and the ones before
 * it. Undefined when the supervisor does not answer.
 */
export const serveLogPath = async (): Promise<string | undefined> => {
  try {
    return await serve.logPath();
  } catch {
    return undefined;
  }
};

/**
 * Whether serve logs at debug level, for its log file. The supervisor restarts the serve child
 * on a change, which shows as any restart does.
 */
export const setServeDebug = async (on: boolean) => {
  try {
    await serve.verbose(on);
  } catch {
    // The switch still decides how the one-shot commands run.
  }
};

let connected = false;

/** Feeds the store from every serve child, from now on. Called once, before serve starts. */
export const connect = async () => {
  if (connected) {
    return;
  }
  connected = true;
  await serve.onEvent(onLine);
  await serve.onExit(onExit);
};
