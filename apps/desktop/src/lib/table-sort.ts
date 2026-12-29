// Sorting a table by a click on a column's title. What a table is sorted by is kept in memory, by
// the table's name, so it stays as the user goes from one agent, tab or screen to the next.
import { create } from "zustand";

export interface Column<Row> {
  title: string;
  /** What the column sorts a row by. A row with nothing there goes last, whichever way it sorts. */
  by: (row: Row) => number | string | undefined;
  /** Whether the first click sorts down: the newest first, or the most. */
  down?: boolean;
}

export interface Sort {
  /** The title of the column. */
  column: string;
  down: boolean;
}

const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

const isNothing = (value: number | string | undefined) =>
  value === undefined || value === "";

/** A copy of `rows` sorted by a column; rows that tie, or with no `sort` all, keep their order. */
export const sortRows = <Row>(
  rows: readonly Row[],
  columns: readonly Column<Row>[],
  sort: Sort | undefined
): Row[] => {
  const column = columns.find(({ title }) => title === sort?.column);
  if (column === undefined) {
    return [...rows];
  }
  const keyed = rows.map((row) => ({ row, value: column.by(row) }));
  const way = sort?.down === true ? -1 : 1;
  keyed.sort((a, b) => {
    if (isNothing(a.value) || isNothing(b.value)) {
      return Number(isNothing(a.value)) - Number(isNothing(b.value));
    }
    return typeof a.value === "number" && typeof b.value === "number"
      ? way * (a.value - b.value)
      : way * collator.compare(String(a.value), String(b.value));
  });
  return keyed.map(({ row }) => row);
};

/** What a click on a column sorts by: it, then the other way, then what the table starts sorted by. */
export const nextSort = (
  { title, down = false }: Pick<Column<never>, "down" | "title">,
  sort: Sort | undefined
): Sort | undefined => {
  if (sort?.column !== title) {
    return { column: title, down };
  }
  return sort.down === down ? { column: title, down: !down } : undefined;
};

const useSorts = create<Partial<Record<string, Sort>>>(() => ({}));

/**
 * What `table` is sorted by, `standard` until a click says otherwise, and what sorts it. With no
 * `standard`, the table starts in an order that no column holds.
 */
export const useTableSort = (table: string, standard?: Sort) => {
  const sort = useSorts((sorts) => sorts[table]) ?? standard;
  return {
    onSort: (column: Pick<Column<never>, "down" | "title">) => {
      useSorts.setState({ [table]: nextSort(column, sort) });
    },
    sort,
  };
};
