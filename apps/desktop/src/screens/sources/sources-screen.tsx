import { useInterval } from "@mantine/hooks";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import type { LibraryEntry, SearchResult, Source } from "#/cli/events.gen.ts";
import { RefreshIcon } from "#/components/icons/refresh.tsx";
import { SearchIcon } from "#/components/icons/search.tsx";
import type { RimRun } from "#/components/progress-rim/rim-progress.ts";
import { notify, notifyError } from "#/components/toast.tsx";
import { Button } from "#/components/ui/button.tsx";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "#/components/ui/input-group.tsx";
import { Spinner } from "#/components/ui/spinner.tsx";
import { Toggle } from "#/components/ui/toggle.tsx";
import { problemSentence, skillNamesOf } from "#/lib/problem-text.ts";
import { useRouteSource } from "#/lib/source-route.ts";
import { cn } from "#/lib/utils.ts";
import { FloatingActionBar } from "#/screens/sources/action-bar.tsx";
import { addProblem } from "#/screens/sources/add-problem.ts";
import { AddSourceDialog } from "#/screens/sources/add-source-dialog.tsx";
import {
  addSource,
  stopAddingSource,
  useAddingSources,
} from "#/screens/sources/add-source.ts";
import { useAgentTargets } from "#/screens/sources/agent-targets.tsx";
import {
  isNew,
  useNewSkills,
  useUnseenSources,
} from "#/screens/sources/new-skills.ts";
import { OpenSource } from "#/screens/sources/open-source.tsx";
import {
  count,
  listingCards,
  pageRef,
  nameOrder,
  oneOfEachName,
  planAdds,
  resultCards,
  sameName,
  sourcePills,
} from "#/screens/sources/projection.ts";
import type {
  AddPlan,
  CardGroup,
  SkillCard,
  SourcePill,
} from "#/screens/sources/projection.ts";
import { SelectAllRow } from "#/screens/sources/select-all-row.tsx";
import { SkillList } from "#/screens/sources/skill-list.tsx";
import { SourceRow } from "#/screens/sources/source-row.tsx";
import { asOneUpdate, search, withUpdate } from "#/store/feed.ts";
import { loadListing } from "#/store/loaders.ts";
import { cancelCommand, agentx, usePending } from "#/store/runner.ts";
import { sourcesOf, useAppStore } from "#/store/store.ts";
import type { Listing } from "#/store/store.ts";

/** The pending label of the install the action bar runs. */
export const ADD_LABEL = "add skills";
/** The pending label of Refresh all, `source fetch --all`. */
const REFRESH_ALL_LABEL = "refresh all sources";
/** How long the search field waits after a change before it asks serve. */
const SEARCH_DEBOUNCE_MS = 150;

const noEntries: LibraryEntry[] = [];
const noCards: SkillCard[] = [];

type Selection = ReadonlyMap<string, SkillCard>;
const noSelection: Selection = new Map();

/** Whether the pill that was open is gone, its source removed. */
const isGone = (open: string | undefined, pills: SourcePill[]) =>
  open !== undefined && !pills.some((p) => p.key === open);

/**
 * The open pill: the one the user opened, or else the first, also once the one opened was removed.
 * `onGone` runs when the pill open at the last render is gone, its source removed.
 */
const useOpenPill = (
  pills: SourcePill[],
  active: string | undefined,
  onGone: () => void
) => {
  const [lastOpen, setLastOpen] = useState<string | undefined>();
  const pill = pills.find((p) => p.key === active) ?? pills[0];
  if (isGone(lastOpen, pills)) {
    onGone();
  }
  if (pill?.key !== lastOpen) {
    setLastOpen(pill?.key);
  }
  return pill;
};

/**
 * Loads what the open pill lists. Its listing is asked for with each inventory, which reads it only
 * when the inventory gives the source a commit the listing held is not of.
 */
const useOpenListing = (key: string | undefined) => {
  const inventory = useAppStore((s) => s.inventory);
  useEffect(() => {
    if (key !== undefined && inventory !== undefined) {
      void loadListing(key);
    }
  }, [key, inventory]);
};

/**
 * Refresh all: one `source fetch --all`. The inventory that follows gives each source's commit
 * and skill count.
 */
const refreshAll = async () => {
  await agentx(["source", "fetch", "--all"], { label: REFRESH_ALL_LABEL });
};

/** The pills, with the source Add source just added until the inventory lists it. */
const usePills = (sources: Source[]) => {
  const [justAdded, setJustAdded] = useState<Source | undefined>();
  // Once the inventory lists it, the inventory alone says whether it is there.
  if (justAdded !== undefined && sources.some((s) => s.id === justAdded.id)) {
    setJustAdded(undefined);
  }
  const pills = sourcePills(
    justAdded === undefined ? sources : [...sources, justAdded]
  );
  return { pills, setJustAdded };
};

/**
 * The cards the list shows of those `listed`: all of them, or with `onlyNew` the new skills.
 * `onNoneNew` runs when `onlyNew` has no new skill left to show, the last one added or gone.
 */
const useShownCards = (
  listed: SkillCard[],
  onlyNew: boolean,
  onNoneNew: () => void
) => {
  const newSkills = useNewSkills();
  const newCards = listed.filter((c) => isNew(c, newSkills));
  if (onlyNew && newCards.length === 0) {
    onNoneNew();
  }
  return { newCards, shown: onlyNew ? newCards : listed };
};

/** Each pill's count of matches, by its key, in place of its skill count. */
const matchCounts = (pills: SourcePill[], results: SearchResult[]) =>
  new Map(
    pills.map((p) => [p.key, results.filter((r) => r.source === p.url).length])
  );

/** The cards of a search's matches in the pill's source, A to Z. */
const matchedCards = (
  pill: SourcePill,
  results: SearchResult[],
  library: LibraryEntry[]
): SkillCard[] =>
  nameOrder(
    resultCards(
      results.filter((r) => r.source === pill.url),
      library,
      () => pageRef(pill.source)
    )
  );

/**
 * The card of the open source, which a search's results replace: folded, it fades out while its
 * room closes, and the results move up over it, so the card is never seen cut; unfolded, its room
 * opens while it fades in.
 */
const FoldingCard = ({
  folded,
  children,
}: {
  folded: boolean;
  children: ReactNode;
}) => (
  <div
    className={cn(
      "grid transition-all duration-300 ease-in-out",
      folded
        ? "grid-rows-source-card-folded -mt-page-title invisible"
        : "grid-rows-source-card"
    )}
  >
    <div
      className={cn(
        "min-h-0 min-w-0 transition-opacity",
        folded ? "opacity-0 duration-150" : "duration-300"
      )}
    >
      {children}
    </div>
  </div>
);

/** Whether the listing held of the source `id` is of the commit the inventory gives the source. */
const isListed = (
  sources: Source[],
  listings: Record<string, Listing>,
  id: string | undefined
) => {
  const source = sources.find((s) => s.id === id);
  const listing = id === undefined ? undefined : listings[id];
  return (
    source !== undefined &&
    listing !== undefined &&
    listing.commit === source.commit
  );
};

const noAll: ReadonlyMap<string, SkillCard[]> = new Map();

/** The listings of `allOf` whose source `keep` keeps. */
const only = (
  allOf: ReadonlyMap<string, SkillCard[]>,
  keep: (source: string) => boolean
) => new Map([...allOf].filter(([source]) => keep(source)));

/** The selection without the cards `drop` names. */
const without = (selection: Selection, drop: (card: SkillCard) => boolean) => {
  const next = new Map(selection);
  for (const [key, card] of selection) {
    if (drop(card)) {
      next.delete(key);
    }
  }
  return next;
};

/**
 * The Sources screen, under Skills: Refresh all and Add source, the sources as pills, the card of the open one with its facts,
 * Refresh and Remove, its skills as a list to open and select, search across every source through
 * serve, whose matches the pills count and the list shows source by source, and the floating bar that installs the selection with `skill add`. Every list comes from the
 * CLI: the app itself filters a list only to its new skills.
 */
export const SourcesScreen = () => {
  const sources = useAppStore(sourcesOf);
  const listings = useAppStore((s) => s.listings);
  const library = useAppStore((s) => s.inventory?.library) ?? noEntries;
  const adding = usePending(ADD_LABEL);
  const addingLinks = useAddingSources((s) => s.links);
  const refreshing = usePending(REFRESH_ALL_LABEL);

  // The pill the user opened; before any, the first pill is open.
  const [active, setActive] = useState<string | undefined>();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<SearchResult[] | undefined>();
  // Whether the list shows only the new skills, until another source opens or a search's matches
  // replace the list.
  const [onlyNew, setOnlyNew] = useState(false);
  // The selection spans sources: opening another pill keeps it.
  const [selection, setSelection] = useState<Selection>(noSelection);
  // The listings the user started from with Select all or the preselection, by source: each of
  // those sources takes `--all`.
  const [allOf, setAllOf] = useState<ReadonlyMap<string, SkillCard[]>>(noAll);
  // The install the bar's rim shows; it stays until the rim has faded.
  const [rim, setRim] = useState<RimRun | undefined>();
  const [dialogOpen, setDialogOpen] = useState(false);
  // The source Add source just added: its skills are selected once its listing is read.
  const [preselect, setPreselect] = useState<string | undefined>();
  const [now, setNow] = useState(() => Date.now());
  // The pill opened last, "" before any, for a load that finishes after the user moved on.
  const opened = useRef("");
  // Where focus goes when the Remove dialog closes and Remove cannot take it.
  const searchField = useRef<HTMLInputElement>(null);
  // The screen's scroll container, which the skill list scrolls in.
  const scroller = useRef<HTMLDivElement>(null);

  // The fetch labels keep time.
  useInterval(
    () => {
      setNow(Date.now());
    },
    60_000,
    { autoInvoke: true }
  );

  const { pills, setJustAdded } = usePills(sources);
  // A source removed while open, opened or first, takes its selection with it; the first pill opens.
  const activePill = useOpenPill(pills, active, () => {
    // A late preselection of a source just added must not land on the next one.
    opened.current = "";
    setActive(undefined);
    setOnlyNew(false);
    const kept = new Set(pills.map((p) => p.url));
    setSelection((prev) => without(prev, (c) => !kept.has(c.source)));
    setAllOf((prev) => only(prev, (source) => kept.has(source)));
  });

  useOpenListing(activePill?.key);

  const unseenSources = useUnseenSources(activePill, query);

  /** Sets the query; an empty one shows the listing, and the next search starts from it. */
  const changeQuery = (text: string) => {
    setQuery(text);
    if (text.trim() === "" && found !== undefined) {
      setFound(undefined);
      setOnlyNew(false);
    }
  };

  /** Makes `key` the open pill; the selection and a search stay. */
  const open = (key: string) => {
    opened.current = key;
    setActive(key);
    setOnlyNew(false);
    setPreselect(undefined);
    setNow(Date.now());
  };
  // View source on a skill group opens its source's pill, in place of a search.
  useRouteSource((url) => {
    const pill = pills.find((p) => p.url === url);
    if (pill !== undefined) {
      changeQuery("");
      open(pill.key);
    }
  });

  // A search answer replaces the listing. While the latest query waits for its answer, the last
  // answer stays, so the list and its Select all count change once, not back to the listing between.
  const results = query.trim() === "" ? undefined : found;
  const activeKey = activePill?.key;
  const matches =
    results === undefined ? undefined : matchCounts(pills, results);

  const listing =
    activePill === undefined ? undefined : listings[activePill.key];
  const listCards = (): SkillCard[] => {
    if (activePill === undefined) {
      return noCards;
    }
    if (results !== undefined) {
      return matchedCards(activePill, results, library);
    }
    return listing === undefined
      ? noCards
      : nameOrder(
          listingCards(
            listing.skills,
            activePill.url,
            library,
            pageRef(sources.find((s) => s.id === activePill.key))
          )
        );
  };
  const listed = listCards();
  const { newCards, shown } = useShownCards(listed, onlyNew, () => {
    setOnlyNew(false);
  });
  // Whether the list shows every skill of the open source.
  const whole = results === undefined && !onlyNew;
  const groups: CardGroup[] =
    activePill === undefined
      ? []
      : [
          {
            cards: shown,
            label: activePill.label,
            source: activePill.url,
          },
        ];
  const allCards = groups.flatMap((g) => g.cards);
  const selectable = allCards.filter((c) => c.status === undefined);
  const selectedCount = selectable.filter((c) => selection.has(c.key)).length;
  const selectableCount = oneOfEachName(selectable).length;

  // Each settled query asks serve once; the answer to the latest request replaces the listing.
  useEffect(() => {
    const text = query.trim();
    let stale = false;
    const timer =
      text === ""
        ? undefined
        : setTimeout(() => {
            void (async () => {
              const answer = await search(text);
              if (!stale && answer !== undefined) {
                setFound(answer);
                setOnlyNew(false);
              }
            })();
          }, SEARCH_DEBOUNCE_MS);
    return () => {
      stale = true;
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    };
  }, [query]);

  const onRefreshAll = async () => {
    changeQuery("");
    // The command never rejects: a failure is an outcome.
    await refreshAll();
  };

  const toggleCard = (card: SkillCard) => {
    setSelection((prev) => {
      const next = new Map(prev);
      if (next.has(card.key)) {
        next.delete(card.key);
      } else {
        // The library holds one skill of a name: selecting one deselects the other.
        for (const other of next.values()) {
          if (sameName(other, card)) {
            next.delete(other.key);
          }
        }
        next.set(card.key, card);
      }
      return next;
    });
  };
  const selectAll = () => {
    setSelection((prev) => {
      const next = new Map(prev);
      for (const card of oneOfEachName(selectable, next.values())) {
        next.set(card.key, card);
      }
      return next;
    });
    if (whole && activePill !== undefined) {
      const source = activePill.url;
      setAllOf((prev) => new Map(prev).set(source, shown));
    }
  };
  /** Whether the list shows the listing of the source to preselect. */
  const showsPreselect = () =>
    preselect === activeKey && whole && isListed(sources, listings, preselect);
  if (showsPreselect()) {
    setPreselect(undefined);
    selectAll();
  }
  /** Deselects the cards the list shows; the ones selected in other sources stay. */
  const clear = () => {
    const showing = new Set(shown.map((c) => c.key));
    setSelection((prev) => without(prev, (c) => showing.has(c.key)));
    if (whole && activePill !== undefined) {
      const source = activePill.url;
      setAllOf((prev) => only(prev, (s) => s !== source));
    }
  };

  const {
    chosen,
    clear: clearTargets,
    direct,
    noneChosen,
    remember,
    toggle: toggleTarget,
    universal,
  } = useAgentTargets();

  /**
   * Runs the plans one after another, `so` far: the skills that landed, the warnings of the plans
   * that ended with exit code 0, and whether one did not; `before` of `of` plans having ended.
   * The toast once every plan has ended with exit code 0 counts the skills of them all, its
   * warnings each once, since one toast replaces another. True when every plan ran to the end
   * with exit code 0.
   */
  const runPlans = async (
    plans: AddPlan[],
    so: { added: number; warnings: string[]; failed: boolean },
    before: number,
    of: number
  ): Promise<boolean> => {
    const [plan, ...rest] = plans;
    if (plan === undefined) {
      return true;
    }
    const outcome = await agentx(plan.args, {
      failure: (o) => {
        const error = o.events.find((e) => e.type === "error");
        const words = error === undefined ? undefined : addProblem(error);
        return words;
      },
      label: ADD_LABEL,
      // The rim reads the CLI's steps (three per skill and a rescan) as a share of the whole install.
      onProgress: (event) => {
        const steps =
          event.total === undefined || event.total === 0
            ? 0
            : event.current / event.total;
        setRim({ fraction: (before + steps) / of, state: "running" });
      },
      // A plan with more after it, or after one that failed, leaves the toast to the last one.
      success: () =>
        rest.length > 0 || so.failed
          ? undefined
          : `Added ${count(so.added + plan.names.length, "skill")}`,
      warnings: (logs) => [
        ...new Set([...so.warnings, ...logs.map((l) => l.message)]),
      ],
    });
    const installed = outcome.events
      .filter((e) => e.type === "library_skill")
      .map((e) => e.name);
    if (outcome.cancelled) {
      const steps = outcome.events.filter(
        (e) => e.type === "progress" && e.phase === "install"
      ).length;
      const added = so.added + steps;
      withUpdate(() => {
        notify(
          `Stopped. ${count(added, "skill")} ${added === 1 ? "was" : "were"} added.`
        );
      });
      return false;
    }
    if (outcome.exitCode === 0) {
      withUpdate(() => {
        setSelection((prev) => without(prev, (c) => c.source === plan.source));
        setAllOf((prev) => only(prev, (s) => s !== plan.source));
      });
    } else {
      const error = outcome.events.find((e) => e.type === "error");
      if (installed.length > 0 && error !== undefined) {
        // Some skills were skipped: what was added, and why the rest was not.
        const words = addProblem(error);
        withUpdate(() => {
          notifyError({
            details:
              words !== undefined || error.hint === undefined
                ? []
                : [error.hint],
            // In the app's words, the reason and its way out read as one sentence each.
            hint:
              words === undefined
                ? error.message
                : problemSentence(words, { keep: plan.names }),
            // A skill's name that starts the CLI's message keeps its case.
            keep: [
              ...plan.names,
              ...skillNamesOf(useAppStore.getState().inventory),
            ],
            message: `Added ${installed.length} of ${count(plan.names.length, "skill")}`,
          });
          setSelection((prev) =>
            without(
              prev,
              (c) => c.source === plan.source && installed.includes(c.name)
            )
          );
        });
      }
    }
    const ok = outcome.exitCode === 0;
    const restOk = await runPlans(
      rest,
      {
        added: so.added + installed.length,
        failed: so.failed || !ok,
        warnings: ok
          ? [
              ...so.warnings,
              ...outcome.logs
                .filter((l) => l.level === "warn")
                .map((l) => l.message),
            ]
          : so.warnings,
      },
      before + 1,
      of
    );
    return ok && restOk;
  };

  /**
   * Runs the plans as one install, its progress on the bar's rim: the cards, the selection and
   * the toast change once, when the last plan has ended.
   */
  const install = async (plans: AddPlan[]) => {
    setRim({ fraction: 0, state: "running" });
    const ok = await asOneUpdate(
      async () =>
        await runPlans(
          plans,
          { added: 0, failed: false, warnings: [] },
          0,
          plans.length
        )
    );
    // The rim fills and fades, or drains, before the bar may close (DESIGN.md §8 "Progress rim").
    setRim({ fraction: ok ? 1 : 0, state: ok ? "done" : "stopped" });
  };

  const add = async () => {
    remember();
    const plans = planAdds({
      allOf,
      every: direct.map((c) => c.id),
      selected: [...selection.values()],
      targets: chosen,
    });
    await install(plans);
  };

  /**
   * Adds the source of `typed` while the user goes on. Once added, it opens with every selectable
   * card selected, unless the user opened another pill meanwhile.
   */
  const addAndOpen = async (typed: string) => {
    const before = opened.current;
    const source = await addSource(typed);
    if (source === undefined) {
      return;
    }
    setJustAdded(source);
    if (opened.current !== before) {
      return;
    }
    open(source.id);
    changeQuery("");
    setPreselect(source.id);
  };

  const empty = (): string | undefined => {
    if (pills.length === 0) {
      return "Add a source to see its skills";
    }
    if (results !== undefined) {
      return shown.length === 0 ? "No skills match" : undefined;
    }
    if (activePill === undefined || listing === undefined || shown.length > 0) {
      return undefined;
    }
    return activePill.source.access === "writable"
      ? "This source is empty. Publish a skill to it from Skills."
      : "This source has no skills yet";
  };
  const emptyText = empty();

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={scroller}
        className="pt-page-top px-page pb-page gap-page-title flex min-h-0 flex-1 flex-col overflow-auto"
      >
        <div className="flex items-end justify-between gap-4">
          <h1 className="type-page-title text-text-primary m-0">Sources</h1>
          <div className="gap-button flex items-center">
            <Button
              variant="secondary"
              size="sm"
              track="sources.refresh-all"
              aria-busy={refreshing}
              disabled={refreshing || pills.length === 0}
              onClick={() => {
                void onRefreshAll();
              }}
            >
              {refreshing ? <Spinner /> : <RefreshIcon size="sm" />}
              Refresh all
            </Button>
            <Button
              variant="secondary"
              size="sm"
              track="sources.add"
              onClick={() => {
                setDialogOpen(true);
              }}
            >
              Add source
            </Button>
          </div>
        </div>
        <InputGroup>
          <InputGroupAddon kind="search">
            <SearchIcon size="sm" />
          </InputGroupAddon>
          <InputGroupInput
            kind="search"
            type="search"
            ref={searchField}
            aria-label="Search all sources"
            placeholder="Search all sources"
            value={query}
            onChange={(e) => {
              changeQuery(e.target.value);
            }}
          />
        </InputGroup>
        <SourceRow
          pills={pills}
          adding={addingLinks}
          active={activeKey}
          matches={matches}
          unseen={unseenSources}
          onOpen={open}
          onStop={stopAddingSource}
        />
        {activePill !== undefined && (
          <FoldingCard folded={results !== undefined}>
            <OpenSource
              // A new source gets a new card, so a Remove dialog open on the old one closes.
              key={activePill.key}
              pill={activePill}
              library={library}
              now={now}
              fallbackFocus={searchField}
            />
          </FoldingCard>
        )}
        {/* Over the card, so the results cover it as they move up into its place. */}
        <div className="bg-shell-content-bg gap-page-title relative z-10 flex flex-none flex-col">
          {allCards.length > 0 && (
            <div className="flex items-center">
              {newCards.length > 0 && (
                <div className="-my-px flex">
                  <Toggle
                    kind="new-skills"
                    track="sources.new-skills"
                    pressed={onlyNew}
                    onPressedChange={setOnlyNew}
                  >
                    {count(newCards.length, "new skill")}
                  </Toggle>
                </div>
              )}
              <div className="flex-1">
                <SelectAllRow
                  align="end"
                  track="sources.select-all"
                  selected={selectedCount}
                  total={selectableCount}
                  onSelectAll={selectAll}
                  onClear={clear}
                />
              </div>
            </div>
          )}
          {emptyText === undefined ? (
            <SkillList
              groups={groups.filter((g) => g.cards.length > 0)}
              selected={new Set(selection.keys())}
              onToggle={toggleCard}
              scroller={scroller}
            />
          ) : (
            <p className="type-secondary text-text-hint m-0 py-10 text-center">
              {emptyText}
            </p>
          )}
        </div>
        {/* Room for the floating bar over the last skill of the list. */}
        {selection.size > 0 && <div className="h-floating-bar flex-none" />}
      </div>
      <FloatingActionBar
        shown={selection.size > 0 || rim !== undefined}
        count={selection.size}
        direct={direct}
        universal={universal}
        targets={chosen}
        noneChosen={noneChosen}
        onToggleTarget={toggleTarget}
        onClearTargets={clearTargets}
        adding={adding || rim !== undefined}
        rim={rim}
        onRimSettled={() => {
          setRim(undefined);
        }}
        onAdd={() => {
          void add();
        }}
        onCancel={() => {
          void cancelCommand(ADD_LABEL);
        }}
      />
      <AddSourceDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onAdd={(typed) => {
          void addAndOpen(typed);
        }}
      />
    </div>
  );
};
