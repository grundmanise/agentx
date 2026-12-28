// A column's title that sorts the table (DESIGN.md §6 "Column title").
import { ArrowDownIcon } from "#/components/icons/arrow-down.tsx";
import { ArrowUpIcon } from "#/components/icons/arrow-up.tsx";
import { Button } from "#/components/ui/button.tsx";
import type { Column, Sort } from "#/lib/table-sort.ts";
import type { Tracked } from "#/lib/track.ts";

export const SortHead = ({
  column,
  sort,
  onSort,
  track,
}: Tracked & {
  column: Pick<Column<never>, "down" | "title">;
  /** What the table is sorted by. */
  sort: Sort | undefined;
  onSort: (column: Pick<Column<never>, "down" | "title">) => void;
}) => {
  const sorted = sort?.column === column.title;
  return (
    <Button
      variant="column"
      size="column"
      track={track}
      onClick={() => {
        onSort(column);
      }}
    >
      <span className="truncate">{column.title}</span>
      {sorted && (
        <>
          {sort.down ? (
            <ArrowDownIcon size="2xs" />
          ) : (
            <ArrowUpIcon size="2xs" />
          )}
          <span className="sr-only">
            {sort.down ? "sorted down" : "sorted up"}
          </span>
        </>
      )}
    </Button>
  );
};
