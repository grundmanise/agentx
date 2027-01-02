// Selecting several rows of a list as the system's own lists do: Cmd on macOS or Ctrl on Linux with
// a click picks a row or drops it, Shift with a click picks every row from the last one clicked, and
// the two together add that range. A list names its rows by key and says in which order it shows
// them, so any list can use it; `src/lib/sweep.ts` is the same with the button held.
import { useRef, useState } from "react";

import { isMac } from "#/lib/platform.ts";

export interface Picks {
  keys: ReadonlySet<string>;
  /** The row a range starts from: the last one clicked. */
  anchor?: string;
}

/** What the keys held with a click ask for. */
export interface PickMode {
  /** Cmd or Ctrl: change the row, or add the range, and keep the other picks. */
  add: boolean;
  /** Shift: every row from the anchor. */
  range: boolean;
}

export const noPicks: Picks = { keys: new Set<string>() };

/** What a click picks, by the keys held with it; undefined for a click alone. */
export const pickModeOf = (event: {
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}): PickMode | undefined => {
  const add = event.metaKey || (!isMac && event.ctrlKey);
  return add || event.shiftKey ? { add, range: event.shiftKey } : undefined;
};

/** The picks a change starts from: with none, the row that is open, once the user opened it. */
const heldKeys = ({ keys, anchor }: Picks, open: string | undefined) =>
  keys.size === 0 && anchor !== undefined && anchor === open
    ? new Set([anchor])
    : keys;

/** The rows of `order` from `from` to `to`, both included; `to` alone when `from` is not shown. */
const between = (
  order: readonly string[],
  from: string | undefined,
  to: string
) => {
  const start = from === undefined ? -1 : order.indexOf(from);
  const end = order.indexOf(to);
  return start === -1 || end === -1
    ? [to]
    : order.slice(Math.min(start, end), Math.max(start, end) + 1);
};

/** `picks` after Cmd or Ctrl with a click on `key`. */
export const toggled = (
  picks: Picks,
  key: string,
  open: string | undefined
): Picks => {
  if (picks.keys.size === 0) {
    const keys = new Set(heldKeys(picks, open)).add(key);
    return { anchor: key, keys };
  }
  const keys = new Set(picks.keys);
  if (!keys.delete(key)) {
    keys.add(key);
  }
  return keys.size === 0 ? noPicks : { anchor: key, keys };
};

/** `picks` with every row from the anchor, or from the open one, to `key`, and with `add` the others too. */
export const extended = (
  picks: Picks,
  key: string,
  {
    add,
    open,
    order,
  }: { add: boolean; open: string | undefined; order: readonly string[] }
): Picks => {
  const from = picks.keys.size === 0 ? open : (picks.anchor ?? open);
  const range = between(order, from, key);
  return {
    anchor: from !== undefined && range.includes(from) ? from : key,
    keys: new Set([...(add ? heldKeys(picks, open) : []), ...range]),
  };
};

/** `picks` with every row a sweep went over, from the one it started on to `key`. */
export const swept = (
  picks: Picks,
  { from, to }: { from: string; to: string },
  { open, order }: { open: string | undefined; order: readonly string[] }
): Picks => ({
  anchor: from,
  keys: new Set([...heldKeys(picks, open), ...between(order, from, to)]),
});

/**
 * The picked rows of a list, none when it becomes the list `of` something else. `all` are the keys it holds, and one that left is picked no longer;
 * `order` are those it shows, top to bottom; `open` is the row shown beside it.
 */
export const useMultiSelect = ({
  all,
  of,
  order,
  open,
}: {
  all: readonly string[];
  of: string | undefined;
  order: readonly string[];
  open: string | undefined;
}) => {
  const [picks, setPicks] = useState(noPicks);
  const [shown, setShown] = useState(of);
  if (of !== shown) {
    setShown(of);
    setPicks(noPicks);
  }
  const held: Picks = {
    ...picks,
    keys: new Set(all.filter((key) => picks.keys.has(key))),
  };
  /** The picks before a menu picked its own row, or before a sweep. */
  const before = useRef(noPicks);
  return {
    /** Picks no row; the next range starts from `anchor`. */
    clear: (anchor?: string) => {
      setPicks(anchor === undefined ? noPicks : { ...noPicks, anchor });
    },
    /** Picks `key` alone for a menu opened on it, until `restore`. */
    hold: (key: string) => {
      before.current = held;
      setPicks({ anchor: key, keys: new Set([key]) });
    },
    pick: (key: string, { add, range }: PickMode) => {
      setPicks(
        range
          ? extended(held, key, { add, open, order })
          : toggled(held, key, open)
      );
    },
    picked: held.keys,
    restore: () => {
      setPicks(before.current);
    },
    /** Picks the rows between two, for a sweep that `starts` or goes on. */
    sweep: (from: string, to: string, starts: boolean) => {
      if (starts) {
        before.current = held;
      }
      setPicks(swept(before.current, { from, to }, { open, order }));
    },
  };
};
