// The app's store of what the CLI reports. Only CLI events change it: the serve child's
// (src/store/feed.ts) and those of one-shot commands (src/store/runner.ts and
// src/store/loaders.ts). Every screen renders from it, and the app never predicts a result: a
// control shows its command as pending, and the store changes only when the CLI answers.
import { create } from "zustand";

import type {
  AgentEvent,
  ConflictEvent,
  DiffEvent,
  HistoryEvent,
  InventoryEvent,
  ListedSkill,
  MachineEvent,
  SkillFileEvent,
  SkillVersionEvent,
  Source,
} from "#/cli/events.gen.ts";

/**
 * A source's skills as serve's `listing` gave them, each with the id of the source, and the commit
 * they were read at: none for a source not fetched.
 */
export interface Listing {
  commit?: string;
  skills: (ListedSkill & { source: string })[];
}

/** Why a command or the serve child failed, as the CLI said it. */
export interface Problem {
  message: string;
  hint?: string;
}

/**
 * Whether the inventory shown is the machine as it is now: "stale" while a restarted serve child
 * has not sent its first inventory yet, "failed" when the last refresh failed.
 */
export type Freshness =
  | { kind: "fresh" }
  | { kind: "stale" }
  | { kind: "failed"; error: string };

/** Which serve child and instance the inventory shown came from, and its scan counter. */
export interface Applied {
  childId: number;
  instanceId: string;
  counter: number;
}

/** A problem a serve child reported with an `error` event of its own, and kept running. */
export interface ServeError {
  childId: number;
  /** The error event's code, such as `store`. */
  code: string;
  problem: Problem;
}

/** A serve child that ended, and why; the next one follows. */
export interface ServeEnd {
  childId: number;
  problem: Problem;
}

export interface AppState {
  /** The last inventory applied, from the active serve child only. */
  inventory: InventoryEvent | undefined;
  applied: Applied | undefined;
  freshness: Freshness;
  /** Refresh requests sent and not acknowledged yet: request id → the serve child it went to. */
  refreshes: Record<string, number>;
  /** How the last serve child that ended did so. */
  serveEnd: ServeEnd | undefined;
  /**
   * The last problem a serve child reported, such as a scan that failed or a directory it cannot
   * watch: serve keeps running and answering, and reports it with an `error` event.
   */
  serveError: ServeError | undefined;
  /**
   * The store and its size on disk, from `machine`, measured each time Settings shows Storage:
   * the inventory leaves them out, since every git write changes the size. Undefined while it is
   * measured, "unknown" when it could not be.
   */
  store:
    | Pick<MachineEvent, "store" | "store_bytes" | "sources" | "sources_bytes">
    | "unknown"
    | undefined;
  /** Whether the telemetry question was answered this session: it is not asked again. */
  telemetryAnswered: boolean;
  /** The controls whose command runs: label → run id. */
  pending: Record<string, string>;
  /**
   * The skills of each source opened so far, by source id, as serve's `listing` gave them, with
   * the commit they were read at.
   */
  listings: Record<string, Listing>;
  /**
   * What `skill show` read of each skill so far, by the row's key: its files, its unpublished
   * edits, what its update changes and its history. The detail pane reads a skill when it is
   * selected; the Publish dialog and the What's new sheet show the same read.
   */
  skillReads: Record<string, SkillRead>;
  /**
   * The commits `skill history` last listed of each skill of a writable source, by the row's key,
   * with the version of the skill it was run for: its source's history as fetched then, where
   * `skill show` lists the one fetched before.
   */
  skillHistories: Record<string, SkillHistory>;
  /**
   * The SKILL.md of each skill of a source read so far, by the Sources card's key, from
   * `source read`: a row of the Sources list reads it when it opens.
   */
  skillMds: Record<string, SkillMdRead>;
  /**
   * What `agent show`, or a command that changed an agent's own files, last said of each agent, by
   * configuration id. In memory only: it holds the values and the texts of those files.
   */
  agentReads: Record<string, AgentRead>;
  /**
   * The last `conflict` event of each skill, by name, from the commands the runner ran this
   * session: which files a pending merge left to resolve. Gone on a restart, when a skill with a
   * pending merge has none.
   */
  conflicts: Record<string, ConflictEvent>;
}

/**
 * One read of `skill show` for a skill, kept with the version of the skill it was read for. It
 * stays while a later version is read, and that read replaces it in one write, so every section
 * that shows it changes at once. `edits` are the files edited since the version the skill is
 * compared with, and `update` what its update changes: the `diff` events that say `update`.
 */
export type SkillRead =
  | {
      version: string;
      files: SkillFileEvent[];
      edits: DiffEvent[];
      update: DiffEvent[];
      history: HistoryEvent[];
      /** The versions of a skill of a source that this machine held, newest first. */
      versions: SkillVersionEvent[];
      /** The files a pending merge has left to resolve, with both versions' text. */
      conflict?: ConflictEvent;
      failed?: undefined;
    }
  | { version: string; files?: undefined; failed: true; problem: Problem };

/** What `skill history` listed of a skill, and the version of the skill it was run for. */
export interface SkillHistory {
  version: string;
  history: HistoryEvent[];
}

/**
 * One read of `source read` for a skill of a source, kept with the version it was read for, its
 * subpath and the tree the source listed it at, so that a fetch that changes the skill never
 * shows the SKILL.md of the version before it.
 */
export type SkillMdRead =
  | { version: string; file: SkillFileEvent; failed?: undefined }
  | { version: string; file?: undefined; failed: true };

/** What an agent's own files said last, and why the read after it failed, if it did. */
export interface AgentRead {
  event?: AgentEvent;
  problem?: Problem;
}

export const useAppStore = create<AppState>()(() => ({
  agentReads: {},
  applied: undefined,
  conflicts: {},
  freshness: { kind: "stale" },
  inventory: undefined,
  listings: {},
  pending: {},
  refreshes: {},
  serveEnd: undefined,
  serveError: undefined,
  skillHistories: {},
  skillMds: {},
  skillReads: {},
  store: undefined,
  telemetryAnswered: false,
}));

const noSources: Source[] = [];

/** The sources of the settings, as the inventory lists them; none before the first inventory. */
export const sourcesOf = (s: AppState): Source[] =>
  s.inventory?.sources ?? noSources;
