// The filter of a table's column, after the column's title (DESIGN.md §6 "Column title").
import { CheckOption } from "#/components/filter-controls.tsx";
import { FilterIcon } from "#/components/icons/filter.tsx";
import { Button } from "#/components/ui/button.tsx";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "#/components/ui/popover.tsx";
import type { Tracked } from "#/lib/track.ts";

export const FilterHead = <T extends string>({
  title,
  options,
  checked,
  onChange,
  track,
}: Tracked & {
  /** The title of the column. */
  title: string;
  options: { value: T; label: string }[];
  /** The values whose rows show; all of them is no filter. */
  checked: T[];
  onChange: (checked: T[]) => void;
}) => {
  const values = options.map((o) => o.value);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant={checked.length === values.length ? "plain" : "filter-active"}
          size="chip"
          track={track}
          aria-label={`Filter ${title}`}
        >
          <FilterIcon size="2xs" />
        </Button>
      </PopoverTrigger>
      <PopoverContent padding="rows" width="menu" aria-label={title}>
        {options.map(({ value, label }) => (
          <CheckOption
            key={value}
            track={track}
            checked={checked.includes(value)}
            onChange={(on) => {
              onChange(
                values.filter((v) => (v === value ? on : checked.includes(v)))
              );
            }}
          >
            <span className="type-secondary text-text-primary">{label}</span>
          </CheckOption>
        ))}
      </PopoverContent>
    </Popover>
  );
};
