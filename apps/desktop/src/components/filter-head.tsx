// The filter of a table's column, after the column's title (DESIGN.md §6 "Column title").
import { FilterIcon } from "#/components/icons/filter.tsx";
import { Button } from "#/components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuChoice,
  DropdownMenuChoices,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu.tsx";
import type { Tracked } from "#/lib/track.ts";

export const FilterHead = <T extends string>({
  title,
  options,
  value,
  onChange,
  track,
}: Tracked & {
  /** The title of the column. */
  title: string;
  /** The first stands for no filter. */
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) => {
  const chosen = options.find((o) => o.value === value);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant={value === options[0]?.value ? "plain" : "filter-active"}
          size="chip"
          track={track}
          aria-label={`Filter ${title}: ${chosen?.label ?? ""}`}
        >
          <FilterIcon size="2xs" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent placement="below-start">
        <DropdownMenuChoices
          value={value}
          onValueChange={(next) => {
            const option = options.find((o) => o.value === next);
            if (option !== undefined) {
              onChange(option.value);
            }
          }}
        >
          {options.map((o) => (
            <DropdownMenuChoice key={o.value} value={o.value} track={track}>
              {o.label}
            </DropdownMenuChoice>
          ))}
        </DropdownMenuChoices>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
