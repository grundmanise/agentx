// The skills new in the sources: each skill the inventory's arrivals say a fetch found in a source
// after it was added, that this machine has not installed since, and that the user has not seen
// before the app last started. Opening a source on the Sources screen sees its new
// skills: their source loses its dot and the sidebar its count at once, and their rows keep the
// New badge until the app starts again. Which ones were seen is kept in localStorage, so a new
// skill the user never saw is still new after a restart. The marks are read once, when the
// module loads, which is when the app starts: the skills seen before then are no longer new.
import { useEffect, useMemo } from "react";
import { create } from "zustand";

import type { Arrival, Install } from "#/cli/events.gen.ts";
import { sourceDir } from "#/screens/sources/projection.ts";
import type { SkillCard, SourcePill } from "#/screens/sources/projection.ts";
import { useAppStore } from "#/store/store.ts";

const KEY = "agentx.new-skills";

/** The marks of the arrivals the user saw: this run's, then those of runs before. */
interface Marks {
  /** Seen in this run: still new until the app starts again. */
  seen: string[];
  /** Seen in a run before: no longer new. */
  done: string[];
}

/** An arrival's mark: a skill that leaves its source and comes back is new again. */
export const arrivalKey = (a: Arrival) =>
  `${a.source}\u0000${a.dir}\u0000${a.time}`;

const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((v): v is string => typeof v === "string")
    : [];

const write = (marks: Marks) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(marks));
  } catch {
    // Storage is full or blocked: the marks hold until the app quits.
  }
};

/** The marks as the app starts: what the last run saw is done now. */
const start = (): Marks => {
  let marks: Marks = { done: [], seen: [] };
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    if (typeof parsed === "object" && parsed !== null) {
      marks = {
        done: [
          ...strings(Reflect.get(parsed, "done")),
          ...strings(Reflect.get(parsed, "seen")),
        ],
        seen: [],
      };
    }
  } catch {
    // Unreadable marks count as none: every arrival not installed is new.
  }
  write(marks);
  return marks;
};

const useMarks = create<{
  seen: ReadonlySet<string>;
  done: ReadonlySet<string>;
}>()(() => {
  const { done, seen } = start();
  return { done: new Set(done), seen: new Set(seen) };
});

/** Whether this machine installed the arrival's skill, by its source and directory, once it arrived. */
const installedSince = (a: Arrival, installs: readonly Install[]) => {
  const at = Date.parse(a.time);
  return installs.some(
    (i) =>
      i.source === a.source &&
      i.dir === a.dir &&
      i.added !== undefined &&
      Date.parse(i.added) >= at
  );
};

const noArrivals: Arrival[] = [];
const noInstalls: Install[] = [];

/** The new skills, by source and directory; with those seen in this run. */
export const newArrivals = (
  arrivals: readonly Arrival[],
  installs: readonly Install[],
  done: ReadonlySet<string>
) =>
  arrivals.filter(
    (a) => !done.has(arrivalKey(a)) && !installedSince(a, installs)
  );

/** The new skills, seen in this run or not: the rows that show the New badge. */
export const useNewSkills = () => {
  const arrivals = useAppStore((s) => s.inventory?.arrivals) ?? noArrivals;
  const installs = useAppStore((s) => s.inventory?.installs) ?? noInstalls;
  const done = useMarks((s) => s.done);
  return useMemo(
    () => newArrivals(arrivals, installs, done),
    [arrivals, installs, done]
  );
};

/** The new skills the user has not seen: the sidebar's count and the sources' dots. */
export const useUnseenSkills = () => {
  const fresh = useNewSkills();
  const seen = useMarks((s) => s.seen);
  return useMemo(
    () => fresh.filter((a) => !seen.has(arrivalKey(a))),
    [fresh, seen]
  );
};

/**
 * Sees the new skills of the source at `url`. The marks keep only arrivals the inventory still
 * lists, so they never outgrow the sources.
 */
export const seeSource = (url: string) => {
  const { inventory } = useAppStore.getState();
  const arrivals = inventory?.arrivals ?? noArrivals;
  const { done, seen } = useMarks.getState();
  const fresh = newArrivals(arrivals, inventory?.installs ?? noInstalls, done)
    .filter((a) => a.source === url && !seen.has(arrivalKey(a)))
    .map(arrivalKey);
  if (fresh.length === 0) {
    return;
  }
  const listed = new Set(arrivals.map(arrivalKey));
  const marks = {
    done: [...done].filter((k) => listed.has(k)),
    seen: [...[...seen].filter((k) => listed.has(k)), ...fresh],
  };
  useMarks.setState({ done: new Set(marks.done), seen: new Set(marks.seen) });
  write(marks);
};

/** Whether a card is one of the new skills, by its source and directory. */
export const isNew = (card: SkillCard, arrivals: readonly Arrival[]) => {
  const dir = sourceDir(card.source, card.skillMd.subpath);
  return arrivals.some((a) => a.dir === dir && a.source === card.source);
};

/** Whether a card is a new skill. */
export const useIsNew = (card: SkillCard) => isNew(card, useNewSkills());

/**
 * The URLs of the sources that hold new skills the user has not seen. The open pill's source,
 * once its list shows while no search does, has its new skills seen.
 */
export const useUnseenSources = (
  pill: SourcePill | undefined,
  query: string
) => {
  const open = query.trim() === "" ? pill?.source.url : undefined;
  const listed = useAppStore(
    (s) => pill !== undefined && s.listings[pill.key] !== undefined
  );
  const unseen = useUnseenSkills();
  const sources = useMemo(() => new Set(unseen.map((a) => a.source)), [unseen]);
  useEffect(() => {
    if (open !== undefined && listed && sources.has(open)) {
      seeSource(open);
    }
  }, [open, listed, sources]);
  return sources;
};
