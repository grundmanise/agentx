import { defaultRangeExtractor, useVirtualizer } from "@tanstack/react-virtual";
import type { Range } from "@tanstack/react-virtual";
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { PointerEvent } from "react";

import type { Configuration, SkillSet, Source } from "#/cli/events.gen.ts";
import { AgentLogo, LogoStack } from "#/components/agent-logo.tsx";
import {
  ExpandToggle,
  FilterChip,
  FilterTagsChip,
  SortToggle,
} from "#/components/filter-controls.tsx";
import { RefreshIcon } from "#/components/icons/refresh.tsx";
import { SearchIcon } from "#/components/icons/search.tsx";
import { SectionToggle } from "#/components/section-toggle.tsx";
import { SetDot } from "#/components/set-tag.tsx";
import { SplitButton } from "#/components/split-button.tsx";
import { Button } from "#/components/ui/button.tsx";
import {
  Collapsible,
  CollapsibleContent,
} from "#/components/ui/collapsible.tsx";
import { DropdownMenuItem } from "#/components/ui/dropdown-menu.tsx";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "#/components/ui/input-group.tsx";
import { Spinner } from "#/components/ui/spinner.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "#/components/ui/tooltip.tsx";
import { formatAgo } from "#/lib/dates.ts";
import { pickModeOf } from "#/lib/multi-select.ts";
import type { PickMode, useMultiSelect } from "#/lib/multi-select.ts";
import { useOnNewKey } from "#/lib/new-key.ts";
import { useNow } from "#/lib/now.ts";
import { openSource } from "#/lib/source-route.ts";
import { startSweep } from "#/lib/sweep.ts";
import { cn } from "#/lib/utils.ts";
import { AddSkillDialog } from "#/screens/skills/add-skill-dialog.tsx";
import { AdoptDialog } from "#/screens/skills/adopt-dialog.tsx";
import { useAdoptRun } from "#/screens/skills/adopt.ts";
import { CreateSkillDialog } from "#/screens/skills/create-dialog.tsx";
import { startDrag } from "#/screens/skills/drag.ts";
import { FilterPopover } from "#/screens/skills/filter-popover.tsx";
import { importPlan } from "#/screens/skills/import-plan.ts";
import { GROUP_DISK, nextOrder } from "#/screens/skills/projection.ts";
import type {
  Filters,
  Group,
  Sections,
  SkillRow,
  SortOrder,
  Subgroup,
} from "#/screens/skills/projection.ts";
import { useSkillRows } from "#/screens/skills/rows.ts";
import {
  isRail,
  railHeight,
  sizeRails,
  useRailHeader,
} from "#/screens/skills/section-rails.ts";
import { SetMenu, SetSwitch } from "#/screens/skills/set-menu.tsx";
import {
  seesUniversal,
  UNIVERSAL,
  universalFirst,
} from "#/screens/skills/sightings.ts";
import { SkillMenu } from "#/screens/skills/skill-menu.tsx";
import { SkillRowItem } from "#/screens/skills/skill-row.tsx";
import { checkUpdates, useCheckingUpdates } from "#/screens/skills/updates.ts";
import { defaultSource } from "#/screens/skills/writable.ts";
import { sourcesOf, useAppStore } from "#/store/store.ts";

/** What the agent chip says: the one agent chosen, or how many choices, one per tag. */
const agentChipLabel = (agents: string[], chosen: Configuration[]): string => {
  const [one] = agents;
  if (agents.length !== 1 || one === undefined) {
    return `${agents.length} selected`;
  }
  if (one === UNIVERSAL) {
    return "Universal";
  }
  return chosen[0]?.name ?? one;
};

/** What the list says when it shows no skill: there is `none`, or the search and filters hide all. */
const emptyList = (none: boolean, inSet: boolean) => {
  if (!none) {
    return "No skills match";
  }
  return inSet
    ? "No skills yet. Open Skills and drag some onto this set."
    : "No skills yet";
};

/** How many logos the agent chip shows at rest: its tags name the rest. */
const CHIP_LOGOS = 3;

/**
 * The chip in the filter row that echoes the agent filter. One agent: its logo and name, with a
 * cross that clears it. Several: a few logos and how many, opening on hover or focus into a
 * removable tag per chosen agent (`FilterTagsChip`), Universal first, then in the order they were
 * chosen.
 */
export const AgentFilterChip = ({
  agents: checked,
  configurations,
  onClear,
  onRemove,
}: {
  agents: string[];
  configurations: Configuration[];
  onClear: () => void;
  /** Takes one agent, a configuration id or `UNIVERSAL`, off the filter. */
  onRemove: (agent: string) => void;
}) => {
  const agents = universalFirst(checked, (id) => id);
  const universal = configurations.filter(seesUniversal);
  const chosen = agents
    .flatMap((id) =>
      id === UNIVERSAL ? universal : configurations.filter((c) => c.id === id)
    )
    .filter((c, i, all) => all.indexOf(c) === i);
  const [single] = chosen;
  const summary = (
    <LogoStack
      clients={chosen.slice(0, CHIP_LOGOS)}
      size={16}
      tooltip={false}
      decorative
    />
  );
  if (agents.length === 1) {
    return (
      <FilterChip
        track="skills.clear-agent-filter"
        clearLabel="Clear agents"
        onClear={onClear}
      >
        {agents[0] !== UNIVERSAL && single !== undefined ? (
          <AgentLogo client={single} size={16} />
        ) : (
          summary
        )}
        <span className="truncate">{agentChipLabel(agents, chosen)}</span>
      </FilterChip>
    );
  }
  const tags = agents.map((id) => {
    if (id === UNIVERSAL) {
      return {
        icon: (
          <LogoStack
            clients={universal.slice(0, 2)}
            size={16}
            tooltip={false}
            decorative
          />
        ),
        key: id,
        label: "Universal",
      };
    }
    const configuration = configurations.find((c) => c.id === id);
    return {
      icon:
        configuration === undefined ? null : (
          <AgentLogo
            client={configuration}
            size={16}
            tooltip={false}
            decorative
          />
        ),
      key: id,
      label: configuration?.name ?? id,
    };
  });
  return (
    <FilterTagsChip
      track="skills.agent-filter"
      summary={summary}
      label={agentChipLabel(agents, chosen)}
      tags={tags}
      onRemove={onRemove}
    />
  );
};

/** When the sources were last checked for updates; nothing until a check ended. */
const LastChecked = () => {
  const lastChecked = useAppStore((s) => s.inventory?.updates_checked);
  const now = useNow();
  const ago =
    lastChecked === undefined ? undefined : formatAgo(lastChecked, now);
  return ago === undefined ? null : (
    <span className="text-text-muted block">Last checked {ago}</span>
  );
};

/**
 * The ghost Check updates, an icon button as square as Add's three-dots trigger and named by its
 * label, which its tooltip shows over when the sources were last checked, by serve or by hand.
 * While the check runs it is pending (DESIGN.md §6): a `Spinner`
 * takes the refresh icon's place until the check ends.
 */
const CheckUpdates = () => {
  const running = useCheckingUpdates();
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          track="skills.check-updates"
          variant="ghost"
          size="icon-sm"
          aria-label="Check updates"
          aria-busy={running}
          onClick={() => {
            void checkUpdates();
          }}
        >
          {running ? <Spinner /> : <RefreshIcon />}
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        Check updates
        <LastChecked />
      </TooltipContent>
    </Tooltip>
  );
};

/**
 * Import all, at the right end of the Unmanaged group's header while the group holds a skill
 * `skill import` can take: it opens the import dialog for every such skill.
 */
const AdoptAll = ({ onOpen }: { onOpen: () => void }) => {
  const inventory = useAppStore((s) => s.inventory);
  const rows = useSkillRows();
  const busy = useAdoptRun((s) => s.run !== undefined);
  if (importPlan(rows, inventory).skills.length === 0) {
    return null;
  }
  return (
    <Button
      track="skills.import-all"
      variant="accent"
      size="inline"
      disabled={busy}
      onClick={onOpen}
    >
      <span className="type-button-sm">Import all</span>
    </Button>
  );
};

/** View source, which opens the group's source on the Sources screen. */
const ViewSource = ({ url }: { url: string }) => (
  <Button
    track="skills.view-source"
    variant="group-label"
    size="inline"
    onClick={() => {
      openSource(url);
    }}
  >
    <span className="type-button-sm">View source</span>
  </Button>
);

/** The control at the right end of a group's header, if the group has one. */
const groupAction = (
  group: Group,
  sources: readonly Source[],
  inSet: boolean,
  onAdoptAll: () => void
) => {
  if (group.key === GROUP_DISK) {
    // It imports every unmanaged skill, not those of a set.
    return inSet ? null : <AdoptAll onOpen={onAdoptAll} />;
  }
  const url = group.source;
  return url !== undefined && sources.some((s) => s.url === url) ? (
    <ViewSource url={url} />
  ) : null;
};

/**
 * One thing the list places at its own offset: the space above a group or a plugin, a group's
 * header, a plugin's header, or a row, with its place among the rows of its group or plugin.
 */
type Item =
  | {
      kind: "gap";
      key: string;
      group: Group;
      /** The space above a group (`group.spacing`) or above a plugin (`subgroup.spacing`). */
      above: "group" | "subgroup";
    }
  | { kind: "header"; key: string; group: Group }
  | {
      kind: "subheader";
      key: string;
      group: Group;
      subgroup: Subgroup;
    }
  | {
      kind: "row";
      key: string;
      group: Group;
      subgroup?: Subgroup;
      row: SkillRow;
      at: number;
      size: number;
    };

/** The rows of a group, or of one plugin in it, as items. */
const rowItems = (group: Group, rows: SkillRow[], subgroup?: Subgroup) =>
  rows.map((row, at): Item => ({
    at,
    group,
    key: `row:${row.key}`,
    kind: "row",
    row,
    size: rows.length,
    ...(subgroup === undefined ? {} : { subgroup }),
  }));

/** The items under a group's header: its rows, or in PLUGINS each plugin's header and rows. */
const bodyOf = (group: Group, collapse: Sections): Item[] => {
  if (group.subgroups === undefined) {
    return rowItems(group, group.rows);
  }
  return group.subgroups.flatMap((subgroup, at): Item[] => {
    const open = collapse.expanded.has(subgroup.key);
    return [
      ...(at === 0
        ? []
        : [
            {
              above: "subgroup",
              group,
              key: `gap:subgroup:${subgroup.key}`,
              kind: "gap",
            } satisfies Item,
          ]),
      {
        group,
        key: `subgroup:${subgroup.key}`,
        kind: "subheader",
        subgroup,
      },
      ...(open ? rowItems(group, subgroup.rows, subgroup) : []),
    ];
  });
};

/**
 * The headers and rows in the order the list shows them, with the space above each group and
 * plugin but the first; a collapsed group or plugin shows its header only.
 */
const itemsOf = (groups: Group[], collapse: Sections): Item[] =>
  groups.flatMap((group, i): Item[] => {
    const open = !collapse.collapsed.has(group.key);
    return [
      ...(i === 0
        ? []
        : [
            {
              above: "group",
              group,
              key: `gap:group:${group.key}`,
              kind: "gap",
            } satisfies Item,
          ]),
      { group, key: `group:${group.key}`, kind: "header" },
      ...(open ? bodyOf(group, collapse) : []),
    ];
  });

/**
 * The headers each item is under, by their index: its group's header, then in PLUGINS its
 * plugin's header. A header is under itself; the space above a group or plugin is under none.
 */
const headersOf = (items: Item[]): number[][] => {
  let header = -1;
  let subheader = -1;
  return items.map((item, index) => {
    if (item.kind === "gap") {
      return [];
    }
    if (item.kind === "header") {
      header = index;
      subheader = -1;
      return [index];
    }
    if (item.kind === "subheader") {
      subheader = index;
      return [header, index];
    }
    return item.subgroup === undefined ? [header] : [header, subheader];
  });
};

/** The height of the headers pinned above the item at `index`, in px, not counting the item. */
const pinnedAbove = (
  headers: number[][],
  virtualizer: { measurementsCache: { size: number }[] },
  index: number
) =>
  (headers[index] ?? [])
    .filter((header) => header !== index)
    .reduce(
      (sum, header) => sum + (virtualizer.measurementsCache[header]?.size ?? 0),
      0
    );

/** Each header's section, by the header's index: the index of the last item under it. */
const sectionsOf = (headers: number[][]) => {
  const sections = new Map<number, number>();
  for (const [index, under] of headers.entries()) {
    for (const header of under) {
      sections.set(header, index);
    }
  }
  return sections;
};

/**
 * The height the list assumes for an item it has not drawn yet, in px, close to what the tokens
 * give: a group's header, and a row with `row.spacing` above it, with or without its description
 * line and, with `tags`, the line of its sets. Each item takes its measured height once it is
 * drawn.
 */
const estimatedHeight = (item: Item | undefined, tags: boolean) => {
  if (item?.kind === "gap") {
    return item.above === "group" ? 16 : 8;
  }
  if (item?.kind === "header" || item?.kind === "subheader") {
    return 32;
  }
  return (
    (item?.row.description === "" ? 46 : 68) +
    (tags && item !== undefined && item.row.sets.length > 0 ? 26 : 0)
  );
};

/**
 * The height a drawn item takes in the list: the height the browser lays it out at, up to the
 * next whole pixel. Every item then starts on a whole pixel, where the list can scroll to, and
 * none overlaps the next.
 */
const measuredHeight = (element: Element, entry?: ResizeObserverEntry) =>
  isRail(element)
    ? railHeight(element)
    : Math.ceil(
        entry?.borderBoxSize[0]?.blockSize ??
          element.getBoundingClientRect().height
      );

/** How many items the list keeps drawn beyond each edge of what shows. */
const OVERSCAN = 8;

/** A drawn space above a group or plugin: the list sets its offset from the top. */
const PLACED_GAP_GROUP = "pt-group-spacing absolute top-0 left-0 w-full";
const PLACED_GAP_SUBGROUP = "pt-subgroup-top absolute top-0 left-0 w-full";
/**
 * A group's rail: the list sets its offset from the top. It keeps no height; its span covers the
 * group, lets the pointer through to the rows under it, and holds the group's header, which pins
 * at the top of the list while the span shows. Its layer is above a plugin's rail, so a plugin's
 * header slides under the group's.
 */
const RAIL_GROUP = "absolute top-0 left-0 z-10 h-0 w-full";
/** A plugin's rail, whose span covers the plugin and holds its header, pinned under the group's. */
const RAIL_SUBGROUP = "absolute top-0 left-0 z-5 h-0 w-full";
/** The span of a rail: the list sets its height to cover the section. */
const RAIL_SPAN = "pointer-events-none absolute top-0 left-0 w-full";
/** A header in its rail: the list's background behind it, and the pointer on it. */
const PINNED_GROUP = "bg-shell-content-bg pointer-events-auto sticky top-0";
/** A plugin's header, inset under its group's caption. */
const PINNED_SUBGROUP =
  "bg-shell-content-bg top-group-header pl-subgroup-indent pointer-events-auto sticky flex";
/** A row of a group, inset so its fill sits under the group's caption. */
const PLACED_ROW =
  "pl-subgroup-indent absolute top-0 left-0 isolate flex w-full";
/** A row after the first of its group, `row.spacing` below the row before it. */
const PLACED_ROW_AFTER =
  "pt-rows pl-subgroup-indent absolute top-0 left-0 isolate flex w-full";
/** A row of a plugin's subgroup, inset so its fill sits under the plugin's name. */
const PLACED_SUBROW =
  "pl-subgroup-nested absolute top-0 left-0 isolate flex w-full";
const PLACED_SUBROW_AFTER =
  "pt-rows pl-subgroup-nested absolute top-0 left-0 isolate flex w-full";

/** Where a row is placed: after the first of its block, `row.spacing` lower; in a subgroup, further in. */
const placedRow = (item: { at: number; subgroup?: Subgroup }) => {
  if (item.subgroup === undefined) {
    return item.at === 0 ? PLACED_ROW : PLACED_ROW_AFTER;
  }
  return item.at === 0 ? PLACED_SUBROW : PLACED_SUBROW_AFTER;
};

/** The drawn part of a group's rows, or of one plugin's: its header when that is drawn, and its drawn rows. */
interface DrawnPart {
  subgroup?: Subgroup;
  subheader?: { index: number; item: Item & { kind: "subheader" } };
  rows: { index: number; item: Item & { kind: "row" } }[];
}

/** The drawn part of one group: its header when that is drawn, and its drawn parts. */
interface DrawnGroup {
  group: Group;
  header?: { index: number; item: Item & { kind: "header" } };
  /** The drawn spaces above the group and above its plugins. */
  gaps: { index: number; item: Item & { kind: "gap" } }[];
  parts: DrawnPart[];
}

/** The drawn items by group and plugin, in order. */
const drawnGroups = (items: Item[], indexes: number[]): DrawnGroup[] => {
  const drawn: DrawnGroup[] = [];
  for (const index of indexes) {
    const item = items[index];
    if (item === undefined) {
      continue;
    }
    let last = drawn.at(-1);
    if (last?.group !== item.group) {
      last = { gaps: [], group: item.group, parts: [] };
      drawn.push(last);
    }
    if (item.kind === "header") {
      last.header = { index, item };
      continue;
    }
    if (item.kind === "gap") {
      last.gaps.push({ index, item });
      continue;
    }
    let part = last.parts.at(-1);
    if (part === undefined || part.subgroup !== item.subgroup) {
      part =
        item.subgroup === undefined
          ? { rows: [] }
          : { rows: [], subgroup: item.subgroup };
      last.parts.push(part);
    }
    if (item.kind === "subheader") {
      part.subheader = { index, item };
    } else {
      part.rows.push({ index, item });
    }
  }
  return drawn;
};

type Selection = ReturnType<typeof useMultiSelect>;

/**
 * The rows in their groups, each group under its header. Only the headers and rows near the part
 * of the list that shows are in the document, so the list stays quick with hundreds of skills:
 * each group's label carries its full count, and each row its place in its group. The selected
 * row comes into view when the selection changes.
 */
const SkillGroups = ({
  rows,
  groups,
  configurations,
  inSet,
  selectedKey,
  selection,
  onSelect,
  onRemoved,
  onAdoptAll,
  collapse,
  onToggleGroup,
  onToggle,
}: {
  /** The rows of the list, before the filters. */
  rows: SkillRow[];
  /** The rows that pass the filters, grouped. */
  groups: Group[];
  configurations: Configuration[];
  /** Whether the list is an open set's. */
  inSet: boolean;
  selectedKey: string | undefined;
  /** The picked rows, by their keys, and the ways to pick them. */
  selection: Selection;
  onSelect: (row: SkillRow) => void;
  /** Runs once Remove removed skills, by their keys, in the same update as the list without them. */
  onRemoved: (gone: ReadonlySet<string>) => void;
  /** Opens the import dialog for every unmanaged skill. */
  onAdoptAll: () => void;
  /** The collapsed groups and the open plugin subgroups. */
  collapse: Sections;
  /** Collapses or expands a group, by its key. */
  onToggleGroup: (key: string) => void;
  /** Collapses or expands a plugin's subgroup, by its key. */
  onToggle: (key: string) => void;
}) => {
  // What the rows' banners read besides the row, for their alert triangles.
  const sources = useAppStore(sourcesOf);
  const conflicts = useAppStore((s) => s.conflicts);
  const facts = useMemo(() => ({ conflicts, sources }), [conflicts, sources]);
  // `select` and `pick` stay the same functions on every render, and call the latest of these.
  const latest = useRef({ onSelect, selection });
  useEffect(() => {
    latest.current = { onSelect, selection };
  }, [onSelect, selection]);
  const pick = useCallback((row: SkillRow, mode: PickMode) => {
    latest.current.selection.pick(row.key, mode);
  }, []);
  const { picked } = selection;
  const scroller = useRef<HTMLElement>(null);
  const items = useMemo(() => itemsOf(groups, collapse), [groups, collapse]);
  // Where the selected row is among the items, or -1 when the filters leave it out.
  const selectedIndex = useMemo(
    () =>
      items.findIndex(
        (item) => item.kind === "row" && item.row.key === selectedKey
      ),
    [items, selectedKey]
  );
  // The headers each item is under, and the end of each header's section.
  const headers = useMemo(() => headersOf(items), [items]);
  const sections = useMemo(() => sectionsOf(headers), [headers]);
  // The height of the headers pinned above the selected row, which it comes into view below.
  const [pinnedHeight, setPinnedHeight] = useState(0);
  // The virtualizer's functions return new values while they stay the same functions, which
  // React Compiler cannot memoize, so it skips this component. The component reads them on
  // every render and passes none of them to a memoized component.
  // oxlint-disable-next-line react/incompatible-library
  const virtualizer = useVirtualizer({
    count: items.length,
    // The library sets each drawn item's offset and the list's height on the elements itself.
    directDomUpdates: true,
    directDomUpdatesMode: "position",
    estimateSize: useCallback(
      (index: number) => estimatedHeight(items[index], !inSet),
      [inSet, items]
    ),
    getItemKey: useCallback(
      (index: number) => items[index]?.key ?? index,
      [items]
    ),
    getScrollElement: () => scroller.current,
    measureElement: measuredHeight,
    // An item measured or drawn can change where a section ends.
    onChange: (instance) => {
      sizeRails(instance, sections);
    },
    overscan: OVERSCAN,
    // The headers of what shows stay drawn, so they pin; and the selected row stays drawn
    // wherever the list is scrolled to, so it keeps the focus a click gave it.
    rangeExtractor: useCallback(
      (range: Range) => {
        const shown = defaultRangeExtractor(range);
        const indexes = new Set(shown);
        for (const index of shown) {
          for (const header of headers[index] ?? []) {
            indexes.add(header);
          }
        }
        if (selectedIndex !== -1) {
          indexes.add(selectedIndex);
        }
        const drawn = [...indexes];
        drawn.sort((a, b) => a - b);
        return drawn;
      },
      [headers, selectedIndex]
    ),
    scrollPaddingStart: pinnedHeight,
  });
  // A click counts from where the list is now: the virtualizer learns of a scroll a frame later.
  const select = useCallback(
    (row: SkillRow) => {
      virtualizer.scrollOffset = scroller.current?.scrollTop ?? null;
      latest.current.onSelect(row);
    },
    [virtualizer]
  );
  const railHeader = useRailHeader(virtualizer);
  useLayoutEffect(() => {
    sizeRails(virtualizer, sections);
  });
  useLayoutEffect(() => {
    setPinnedHeight(pinnedAbove(headers, virtualizer, selectedIndex));
  }, [headers, selectedIndex, virtualizer]);

  // A header that is pinned stays at the top when a click collapses or expands its section: the
  // list scrolls back to where the header pins, under the headers it is under.
  const toggle = (index: number, onKey: () => void) => {
    const header = virtualizer.measurementsCache[index];
    const offset = virtualizer.scrollOffset ?? 0;
    if (header !== undefined) {
      const place = header.start - pinnedAbove(headers, virtualizer, index);
      if (offset > place) {
        virtualizer.scrollToOffset(place);
      }
    }
    onKey();
  };

  // The selected row comes into view when the selection changes (a key press, a click, or a route
  // another screen opened), when it goes to another group, such as the source it is published to,
  // and when the filters list it again. A list that changes around the same selected row stays where
  // it is, and so does a list shown again after another screen. The first time, such as a skill the
  // Plugins screen opens, the row comes to the top, under its pinned headers; after that the list
  // scrolls as little as it can.
  const scrolled = useRef(false);
  const selectedItem = items[selectedIndex];
  const selectedPlace =
    selectedItem?.kind === "row"
      ? `${selectedItem.group.key} ${selectedItem.key}`
      : undefined;
  useOnNewKey(selectedPlace, () => {
    virtualizer.scrollToIndex(selectedIndex, {
      align: scrolled.current ? "auto" : "start",
    });
    scrolled.current = true;
  });

  // What the list draws, by its place on the screen: a sweep and a drag read it as they go.
  const shownItems = useRef(items);
  useEffect(() => {
    shownItems.current = items;
  }, [items]);
  const itemAt = (target: EventTarget | null) => {
    const placed =
      target instanceof Element
        ? target.closest<HTMLElement>("[data-index]")
        : null;
    return shownItems.current[Number(placed?.dataset.index ?? -1)];
  };
  const drawnRows = () =>
    [...(scroller.current?.querySelectorAll("li[data-index]") ?? [])].flatMap(
      (element) => {
        const item = itemAt(element);
        return item?.kind === "row"
          ? { box: element.getBoundingClientRect(), key: item.row.key }
          : [];
      }
    );

  /** What a drag or a right-click on `row` is for: every picked skill when it is one of them. */
  const withPicked = (row: SkillRow) =>
    picked.has(row.key) ? rows.filter((r) => picked.has(r.key)) : [row];

  // A press on a row may drag its skill, with the other picked ones when it is picked, and one on
  // a header the skills listed under it. With Cmd or Ctrl held, a press on a row not picked yet
  // picks the rows it goes over.
  const press = (e: PointerEvent<HTMLElement>) => {
    const item = itemAt(e.target);
    if (item === undefined || item.kind === "gap") {
      return;
    }
    const mode = pickModeOf(e);
    if (
      item.kind === "row" &&
      mode !== undefined &&
      !picked.has(item.row.key)
    ) {
      if (
        mode.add &&
        !mode.range &&
        e.button === 0 &&
        e.pointerType !== "touch"
      ) {
        startSweep(e, {
          from: item.row.key,
          list: e.currentTarget,
          onSweep: (to, first) => {
            latest.current.selection.sweep(item.row.key, to, first);
          },
          rows: drawnRows,
        });
      }
      return;
    }
    startDrag(e, () => {
      const drawn = new Map(drawnRows().map(({ box, key }) => [key, box]));
      const placeOf = (row: SkillRow) => drawn.get(row.key);
      if (item.kind !== "row") {
        const { rows: under } =
          item.kind === "header" ? item.group : item.subgroup;
        return { placeOf, rows: under };
      }
      return {
        placeOf,
        pressed: item.row.key,
        rows: withPicked(item.row),
      };
    });
  };

  const drawnItems = drawnGroups(
    items,
    virtualizer.getVirtualItems().map((v) => v.index)
  );
  return (
    <SkillMenu
      configurations={configurations}
      rowsAt={(target) => {
        const item = itemAt(target);
        return item?.kind === "row" ? withPicked(item.row) : [];
      }}
      selection={selection}
      onRemoved={onRemoved}
    >
      <nav
        ref={scroller}
        aria-label="Skills"
        onPointerDown={press}
        className="pr-split-list-right pb-split-list-bottom pl-split-list-left min-h-0 flex-1 overflow-auto pt-0"
      >
        {groups.length === 0 ? (
          <p className="type-secondary text-text-hint m-0 py-10 text-center">
            {emptyList(rows.length === 0, inSet)}
          </p>
        ) : (
          <div ref={virtualizer.containerRef} className="relative">
            {drawnItems.map(({ group, header, gaps, parts }) => (
              <Collapsible
                key={group.key}
                asChild
                open={!collapse.collapsed.has(group.key)}
                onOpenChange={() => {
                  // Only a drawn header's toggle opens or closes the group.
                  if (header !== undefined) {
                    toggle(header.index, () => {
                      onToggleGroup(group.key);
                    });
                  }
                }}
              >
                <section
                  aria-label={`${group.label} (${group.rows.length})`}
                  className="contents"
                >
                  {gaps.map(({ index, item }) => (
                    <div
                      key={item.key}
                      ref={virtualizer.measureElement}
                      data-index={index}
                      aria-hidden="true"
                      className={
                        item.above === "group"
                          ? PLACED_GAP_GROUP
                          : PLACED_GAP_SUBGROUP
                      }
                    />
                  ))}
                  {header !== undefined && (
                    <div
                      ref={virtualizer.measureElement}
                      data-index={header.index}
                      data-rail=""
                      className={RAIL_GROUP}
                    >
                      <div className={RAIL_SPAN}>
                        <div ref={railHeader} className={PINNED_GROUP}>
                          <SectionToggle
                            track="skills.toggle-group"
                            level="group"
                            label={group.label}
                            title={group.source}
                            mark={
                              group.source !== undefined &&
                              defaultSource(sources)?.url === group.source
                                ? "Default"
                                : undefined
                            }
                            count={group.rows.length}
                            action={groupAction(
                              group,
                              sources,
                              inSet,
                              onAdoptAll
                            )}
                            revealAction={group.key !== GROUP_DISK}
                          />
                        </div>
                      </div>
                    </div>
                  )}
                  {/* The group's drawn rows and plugins, which the list places itself. */}
                  <CollapsibleContent asChild>
                    <div className="contents">
                      {parts.map(({ subgroup, subheader, rows: partRows }) => {
                        const list = (
                          <ul className="contents">
                            {partRows.map(({ index, item }) => (
                              <li
                                key={item.key}
                                ref={virtualizer.measureElement}
                                data-index={index}
                                aria-posinset={item.at + 1}
                                aria-setsize={item.size}
                                className={placedRow(item)}
                              >
                                <SkillRowItem
                                  row={item.row}
                                  configurations={configurations}
                                  facts={facts}
                                  selected={item.row.key === selectedKey}
                                  tags={!inSet}
                                  picked={picked.has(item.row.key)}
                                  lit={
                                    picked.size > 0
                                      ? picked.has(item.row.key)
                                      : item.row.key === selectedKey
                                  }
                                  onSelect={select}
                                  onPick={pick}
                                />
                              </li>
                            ))}
                          </ul>
                        );
                        if (subgroup === undefined) {
                          return <Fragment key="rows">{list}</Fragment>;
                        }
                        return (
                          <Collapsible
                            key={subgroup.key}
                            asChild
                            open={collapse.expanded.has(subgroup.key)}
                            onOpenChange={() => {
                              // Only a drawn header's toggle opens or closes the plugin.
                              if (subheader !== undefined) {
                                toggle(subheader.index, () => {
                                  onToggle(subgroup.key);
                                });
                              }
                            }}
                          >
                            <section
                              aria-label={`${subgroup.label} (${subgroup.rows.length})`}
                              className="contents"
                            >
                              {subheader !== undefined && (
                                <div
                                  ref={virtualizer.measureElement}
                                  data-index={subheader.index}
                                  data-rail=""
                                  className={RAIL_SUBGROUP}
                                >
                                  <div className={RAIL_SPAN}>
                                    <div
                                      ref={railHeader}
                                      className={PINNED_SUBGROUP}
                                    >
                                      <SectionToggle
                                        track="skills.toggle-subgroup"
                                        label={subgroup.label}
                                        count={subgroup.rows.length}
                                        detail={subgroup.marketplace}
                                      />
                                    </div>
                                  </div>
                                </div>
                              )}
                              <CollapsibleContent asChild>
                                {list}
                              </CollapsibleContent>
                            </section>
                          </Collapsible>
                        );
                      })}
                    </div>
                  </CollapsibleContent>
                </section>
              </Collapsible>
            ))}
          </div>
        )}
      </nav>
    </SkillMenu>
  );
};

/**
 * Add, a button group that opens the Add skill dialog, and whose menu opens the Create skill
 * dialog. The dialogs' open state lives here, so opening or closing one draws this group again
 * and no row of the list.
 */
const AddSkills = () => {
  const [adding, setAdding] = useState(false);
  const [creating, setCreating] = useState(false);
  return (
    <>
      <SplitButton
        track="skills.add"
        size="sm"
        onClick={() => {
          setAdding(true);
        }}
        menuLabel="More add actions"
        menu={
          <DropdownMenuItem
            track="skills.create-skill"
            onSelect={() => {
              setCreating(true);
            }}
          >
            <span className="type-body text-text-primary">Create skill</span>
          </DropdownMenuItem>
        }
      >
        Add
      </SplitButton>
      <AddSkillDialog open={adding} onOpenChange={setAdding} />
      <CreateSkillDialog open={creating} onOpenChange={setCreating} />
    </>
  );
};

/** The title of the list: Skills, or the open set's dot and name. */
const Title = ({ set }: { set: SkillSet | undefined }) =>
  set === undefined ? (
    <h1 className="type-page-title text-text-primary m-0">Skills</h1>
  ) : (
    <h1
      title={set.name}
      className="type-page-title text-text-primary m-0 -my-1 flex min-w-0 items-baseline gap-3 py-1"
    >
      <span className="self-center">
        <SetDot color={set.color} off={set.disabled} size="lg" />
      </span>
      <span
        className={cn(
          "truncate",
          set.disabled === true && "text-text-disabled"
        )}
      >
        {set.name}
      </span>
    </h1>
  );

/**
 * The left column of the Skills screen: title and count, Check updates, Add and Create, the search field, the
 * filter row, and the rows in their groups. An open set has its own name for a title and its menu in place of the
 * actions.
 */
export const SkillList = ({
  set,
  rows,
  groups,
  configurations,
  filters,
  onFilters,
  order,
  onOrder,
  selectedKey,
  selection,
  onSelect,
  onRemoved,
  collapse,
  onToggleGroup,
  onToggle,
  onToggleAll,
}: {
  /** The open set; the list holds every skill when there is none. */
  set: SkillSet | undefined;
  /** The rows of the list, before the filters. */
  rows: SkillRow[];
  /** The rows that pass the filters, grouped. */
  groups: Group[];
  configurations: Configuration[];
  filters: Filters;
  onFilters: (filters: Filters) => void;
  order: SortOrder;
  onOrder: (order: SortOrder) => void;
  selectedKey: string | undefined;
  /** The picked rows, by their keys, and the ways to pick them. */
  selection: Selection;
  onSelect: (row: SkillRow) => void;
  /** Runs once Remove removed skills, by their keys, in the same update as the list without them. */
  onRemoved: (gone: ReadonlySet<string>) => void;
  /** The collapsed groups and the open plugin subgroups. */
  collapse: Sections;
  /** Collapses or expands a group, by its key. */
  onToggleGroup: (key: string) => void;
  /** Collapses or expands a plugin's subgroup, by its key. */
  onToggle: (key: string) => void;
  /** Expands every group and plugin's subgroup, or collapses every one. */
  onToggleAll: (open: boolean) => void;
}) => {
  const [adopting, setAdopting] = useState(false);
  // Whether any group is open; a plugin's subgroup shows only while its group is open.
  const anyOpen = groups.some((g) => !collapse.collapsed.has(g.key));
  return (
    <section
      aria-label="Skills list"
      className="w-split-list bg-shell-content-bg border-shell-divider flex flex-none flex-col border-r"
    >
      <div className="pt-split-header-top px-split-header flex items-end justify-between gap-3 pb-0">
        <div className="flex min-w-0 items-baseline gap-3">
          <Title set={set} />
          <span
            aria-label={`${rows.length} skills`}
            className="type-technical text-text-caption"
          >
            {rows.length}
          </span>
        </div>
        <div className="gap-button flex items-center">
          {set === undefined ? (
            <>
              <CheckUpdates />
              <AddSkills />
            </>
          ) : (
            <>
              <SetSwitch key={set.name} set={set} />
              <SetMenu set={set} />
            </>
          )}
        </div>
      </div>
      <div className="pt-split-toolbar-top px-split-toolbar pb-split-toolbar-bottom gap-split-toolbar flex flex-col">
        <InputGroup>
          <InputGroupAddon>
            <SearchIcon size="xs" />
          </InputGroupAddon>
          <InputGroupInput
            kind="list-search"
            type="search"
            aria-label="Filter skills by name"
            placeholder="Search"
            value={filters.name}
            onChange={(e) => {
              onFilters({ ...filters, name: e.target.value });
            }}
          />
        </InputGroup>
        <div className="gap-split-filter flex min-w-0 items-center">
          <FilterPopover
            rows={rows}
            configurations={configurations}
            filters={filters}
            inSet={set !== undefined}
            onChange={onFilters}
          />
          {filters.agents.length > 0 && (
            <AgentFilterChip
              agents={filters.agents}
              configurations={configurations}
              onClear={() => {
                onFilters({ ...filters, agents: [] });
              }}
              onRemove={(agent) => {
                onFilters({
                  ...filters,
                  agents: filters.agents.filter((a) => a !== agent),
                });
              }}
            />
          )}
          <span className="flex-1" />
          <ExpandToggle
            track="skills.expand-all"
            open={anyOpen}
            disabled={groups.length === 0}
            onToggle={() => {
              onToggleAll(!anyOpen);
            }}
          />
          <SortToggle
            track="skills.sort"
            order={order}
            onToggle={() => {
              onOrder(nextOrder(order));
            }}
          />
        </div>
      </div>
      <SkillGroups
        key={set?.name ?? ""}
        rows={rows}
        groups={groups}
        configurations={configurations}
        inSet={set !== undefined}
        selectedKey={selectedKey}
        selection={selection}
        onSelect={onSelect}
        onRemoved={onRemoved}
        collapse={collapse}
        onToggleGroup={onToggleGroup}
        onToggle={onToggle}
        onAdoptAll={() => {
          setAdopting(true);
        }}
      />
      {/* The last rows stay clear of the floating bar. */}
      <AdoptDialog open={adopting} onOpenChange={setAdopting} />
    </section>
  );
};
