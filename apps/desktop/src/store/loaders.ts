// The slices that one-shot reads fill: the store and what screens read on demand. This machine,
// its settings, its sources, the skills another tool installed and the time of the last update
// check come with the inventory instead (src/store/feed.ts).
import type {
  CliEvent,
  InstallableSkillEvent,
  SkillFileEvent,
} from "#/cli/events.gen.ts";
import { checksPass } from "#/startup/startup.ts";
import { keepAgentProblem } from "#/store/agent-reads.ts";
import { listing } from "#/store/feed.ts";
import { cachedRead, keepRead } from "#/store/read-cache.ts";
import { agentx, problemOf } from "#/store/runner.ts";
import type { CommandOptions } from "#/store/runner.ts";
import { sourcesOf, useAppStore } from "#/store/store.ts";
import type { AppState, SkillRead } from "#/store/store.ts";

/** The URL of the hub, as the inventory lists the sources; undefined when none is set. */
const hubUrl = () =>
  sourcesOf(useAppStore.getState()).find((s) => s.hub === true)?.url;

/**
 * Whether a skill's version names its content: it starts with the content hash. A read of a
 * version without one is not kept for the next launch, since it names no content.
 */
const hashed = (version: string) => version !== "" && !version.startsWith(":");

/**
 * Runs a command once the startup checks pass. A screen that shows the kept inventory under the
 * frosted pane asks for its reads as it mounts: such a read waits here, however long the checks
 * take.
 */
const runWhenReady = async (
  args: readonly string[],
  options: CommandOptions
) => {
  await checksPass();
  return await agentx(args, options);
};

// Each read's latest run: a slower earlier run of the same read does not overwrite a later one.
const latest = new Map<string, number>();
const running = new Map<string, Promise<void>>();
let runs = 0;

const runLoad = async (
  args: string[],
  read: (events: CliEvent[], state: AppState) => Partial<AppState>,
  mine: number
) => {
  const key = args.join(" ");
  const outcome = await runWhenReady(args, {
    label: `load ${key}`,
    sideEffect: false,
  });
  if (latest.get(key) !== mine) {
    // A later run replaced this one: it ends with that run, so its caller finds the store filled.
    await running.get(key);
  } else if (outcome.exitCode === 0) {
    useAppStore.setState((state) => read(outcome.events, state));
  }
};

const load = async (
  args: string[],
  read: (events: CliEvent[], state: AppState) => Partial<AppState>
) => {
  const key = args.join(" ");
  runs += 1;
  latest.set(key, runs);
  const run = runLoad(args, read, runs);
  running.set(key, run);
  await run;
};

/** The label of the control that loads `args`, for `usePending`. */
export const loadLabel = (args: string[]) => `load ${args.join(" ")}`;

// The latest measurement of the store: one that ends after a later one began, or after it was
// forgotten, writes nothing.
let measurement = 0;

const measure = async () => {
  measurement += 1;
  const mine = measurement;
  const args = ["machine"];
  const outcome = await runWhenReady(args, {
    label: loadLabel(args),
    sideEffect: false,
  });
  if (mine !== measurement) {
    return;
  }
  const event = outcome.events.find((e) => e.type === "machine");
  useAppStore.setState({
    store:
      outcome.exitCode === 0 && event !== undefined
        ? {
            sources: event.sources,
            sources_bytes: event.sources_bytes,
            store: event.store,
            store_bytes: event.store_bytes,
          }
        : "unknown",
  });
};

/**
 * Measures the store and the sources: `machine`, whose sizes the inventory leaves out.
 * Storage calls it each time it shows. Returns what forgets the measurement, for when Storage
 * hides: the next time it shows, the store is measured again.
 */
export const measureStore = (): (() => void) => {
  void measure();
  return () => {
    measurement += 1;
    useAppStore.setState({ store: undefined });
  };
};

/** The reads of a listing going on, by source id and the commit they read for. */
const listingReads = new Map<string, Promise<void>>();

const readListing = async (id: string, url: string) => {
  const answer = await listing(url);
  if (answer?.skills === undefined) {
    return;
  }
  const read = {
    commit: answer.commit,
    skills: answer.skills.map((skill) => ({ ...skill, source: id })),
  };
  useAppStore.setState((s) => ({ listings: { ...s.listings, [id]: read } }));
};

/**
 * Loads the skills of a source the inventory lists, for its open pill: one `listing` request,
 * which serve answers from memory for the commit its last inventory gave the source. A listing
 * the store holds at that commit is read no more, so the list changes once per fetch that moves
 * the source.
 */
export const loadListing = async (id: string) => {
  const state = useAppStore.getState();
  const source = sourcesOf(state).find((s) => s.id === id);
  const held = state.listings[id];
  if (
    source === undefined ||
    (held !== undefined && held.commit === source.commit)
  ) {
    return;
  }
  const key = `${id}\u0000${source.commit ?? ""}`;
  const going = listingReads.get(key);
  if (going !== undefined) {
    await going;
    return;
  }
  const read = readListing(id, source.url);
  listingReads.set(key, read);
  try {
    await read;
  } finally {
    listingReads.delete(key);
  }
};

/**
 * Loads your skills the hub holds that this machine has not installed:
 * `skill list --remote`, which fetches the hub. The Add screen calls it when the Your
 * skills pill opens. The list kept from an earlier launch for the same hub shows while
 * it runs.
 */
export const loadInstallable = async () => {
  const remote = hubUrl();
  if (
    remote !== undefined &&
    useAppStore.getState().installable === undefined
  ) {
    const kept = await cachedRead<InstallableSkillEvent[]>(
      "installable",
      remote,
      ""
    );
    if (
      kept !== undefined &&
      useAppStore.getState().installable === undefined
    ) {
      useAppStore.setState({ installable: kept });
    }
  }
  // Only what this run read is kept: a failed run leaves the list as it was.
  let read: InstallableSkillEvent[] | undefined;
  await load(["skill", "list", "--remote"], (events) => {
    read = events.filter((e) => e.type === "installable_skill");
    return { installable: read };
  });
  // The list belongs to the remote set when the command ran: kept only if that is still this one.
  const now = hubUrl();
  if (remote !== undefined && read !== undefined && now === remote) {
    void keepRead("installable", remote, "", read);
  }
};

// The version of each skill that was read, or is being read: row key → version.
const skillVersions = new Map<string, string>();

// A skill that leaves the library is read again when it comes back, even at the same version: its
// history starts again.
useAppStore.subscribe(({ inventory }, previous) => {
  if (inventory === previous.inventory || previous.inventory === undefined) {
    return;
  }
  const names = new Set(inventory?.library.map((e) => e.name));
  for (const entry of previous.inventory.library) {
    if (!names.has(entry.name)) {
      skillVersions.delete(entry.name);
    }
  }
});

/** What `skill show` emitted, as the store keeps it for `version`. */
const skillReadOf = (events: CliEvent[], version: string): SkillRead => {
  const diffs = events.filter((e) => e.type === "diff");
  return {
    conflict: events.find((e) => e.type === "conflict"),
    edits: diffs.filter((d) => d.update !== true),
    files: events.filter((e) => e.type === "skill_file"),
    history: events.filter((e) => e.type === "history"),
    update: diffs.filter((d) => d.update === true),
    version,
    versions: events.filter((e) => e.type === "skill_version"),
  };
};

/**
 * Loads all the detail pane shows of a skill beyond the inventory, in one read: `skill show`,
 * whose events are the skill's files, its unpublished edits, what its update changes and its
 * history. `key` is the row's key and `args` the arguments after `skill show`: the skill's name,
 * as the CLI looks it up, and its flags. `version` names what the read is of, the skill's content
 * and state from the inventory: the same version is read once, however often the skill is
 * selected, and a change to it reads again. The read of the version before stays in the store
 * until this one replaces it, in one write, so every section that shows it changes at once. A
 * failed read is kept as such, with the CLI's message, and tried again the next time the skill is
 * selected.
 */
export const loadSkill = async (
  key: string,
  args: readonly string[],
  version: string
) => {
  if (skillVersions.get(key) === version) {
    return;
  }
  skillVersions.set(key, version);
  // A read kept from an earlier launch for this version shows while `skill show` runs again: the
  // version names the skill's content and state, not each commit, such as an amended message.
  const kept = hashed(version)
    ? await cachedRead<SkillRead>("skill", key, version)
    : undefined;
  if (skillVersions.get(key) !== version) {
    return;
  }
  if (kept !== undefined) {
    useAppStore.setState((s) => ({
      skillReads: { ...s.skillReads, [key]: kept },
    }));
  }
  const outcome = await runWhenReady(["skill", "show", ...args], {
    label: `show ${key}`,
    sideEffect: false,
  });
  if (skillVersions.get(key) !== version) {
    return;
  }
  if (outcome.exitCode !== 0) {
    skillVersions.delete(key);
    // A kept read stays: it is this version's.
    if (kept === undefined) {
      const error = outcome.events.find((e) => e.type === "error");
      const problem = {
        message: error?.message ?? "agentx could not read the skill",
      };
      useAppStore.setState((s) => ({
        skillReads: {
          ...s.skillReads,
          [key]: { failed: true, problem, version },
        },
      }));
    }
    return;
  }
  const read = skillReadOf(outcome.events, version);
  // A read that says what the kept one says changes nothing on the screen, and is not written.
  if (kept === undefined || JSON.stringify(kept) !== JSON.stringify(read)) {
    useAppStore.setState((s) => ({
      skillReads: { ...s.skillReads, [key]: read },
    }));
    if (hashed(version)) {
      void keepRead("skill", key, version, read);
    }
  }
};

// The version of each skill of a source whose SKILL.md was read, or is being read: card key →
// version.
const skillMdVersions = new Map<string, string>();

/** What `source read` reads: the source's id or URL, the skill's subpath and the tree listed. */
export interface SkillMdRequest {
  source: string;
  /** "" for a skill at the root, which `source read` takes as ".". */
  subpath: string;
  tree: string;
}

/**
 * Loads the SKILL.md of a skill of a source, before it is installed: `source read <source>
 * <subpath>`, a read of the last fetch. `key` names the skill on the Sources screen. The same
 * subpath and tree are read once, however often the skill's row opens, and a fetch that changes
 * the tree reads again. A failed read is kept as such, and tried again the next time the row opens.
 */
export const loadSkillMd = async (key: string, request: SkillMdRequest) => {
  const version = `${request.subpath}\u0000${request.tree}`;
  if (skillMdVersions.get(key) === version) {
    return;
  }
  skillMdVersions.set(key, version);
  useAppStore.setState((s) => {
    const { [key]: previous, ...rest } = s.skillMds;
    return previous === undefined || previous.version === version
      ? s
      : { skillMds: rest };
  });
  // The SKILL.md kept from an earlier launch for this tree is this tree's.
  const kept =
    request.tree === ""
      ? undefined
      : await cachedRead<SkillFileEvent>("skill-md", key, version);
  if (skillMdVersions.get(key) !== version) {
    return;
  }
  if (kept !== undefined) {
    useAppStore.setState((s) => ({
      skillMds: { ...s.skillMds, [key]: { file: kept, version } },
    }));
    return;
  }
  const subpath = request.subpath === "" ? "." : request.subpath;
  const outcome = await runWhenReady(
    ["source", "read", request.source, subpath],
    {
      label: `read ${request.source} ${subpath}`,
      // The row says the file could not be read; a toast per row opened would add nothing.
      ownFailure: true,
      sideEffect: false,
    }
  );
  if (skillMdVersions.get(key) !== version) {
    return;
  }
  const file = outcome.events.find((e) => e.type === "skill_file");
  if (outcome.exitCode !== 0 || file === undefined) {
    useAppStore.setState((s) => ({
      skillMds: { ...s.skillMds, [key]: { failed: true, version } },
    }));
    skillMdVersions.delete(key);
    return;
  }
  useAppStore.setState((s) => ({
    skillMds: { ...s.skillMds, [key]: { file, version } },
  }));
  if (request.tree !== "") {
    void keepRead("skill-md", key, version, file);
  }
};

/**
 * Reads an agent's own files: `agent show`, whose event the runner puts in the store
 * (src/store/agent-reads.ts). What the last read said shows until this one answers. A failed read
 * keeps it, with the CLI's reason.
 */
export const loadAgent = async (id: string) => {
  const args = ["agent", "show", id];
  const outcome = await runWhenReady(args, {
    label: loadLabel(args),
    ownFailure: true,
    sideEffect: false,
  });
  if (outcome.exitCode !== 0) {
    keepAgentProblem(id, problemOf(args, outcome));
  }
};
