import { useRef, useState } from "react";
import type { ReactElement } from "react";

import type { SkillSet } from "#/cli/events.gen.ts";
import { ActionOption, CheckOption } from "#/components/filter-controls.tsx";
import { AddIcon } from "#/components/icons/add.tsx";
import { SearchIcon } from "#/components/icons/search.tsx";
import { SetDot } from "#/components/set-tag.tsx";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "#/components/ui/input-group.tsx";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "#/components/ui/popover.tsx";
import { isComposing } from "#/lib/composing.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import {
  addToSet,
  createSet,
  removeFromSet,
  SET_NAME_LIMIT,
  setCalled,
  setLabel,
  useSets,
} from "#/screens/skills/sets.ts";
import { usePending } from "#/store/runner.ts";

/** Whether the set holds every row, some or none. */
const holds = (set: SkillSet, rows: SkillRow[]) => {
  const n = rows.filter((row) =>
    row.sets.some((s) => s.name === set.name)
  ).length;
  if (n === 0) {
    return false;
  }
  return n === rows.length ? true : "indeterminate";
};

const SetOption = ({
  set,
  rows,
  onChange,
}: {
  set: SkillSet;
  rows: SkillRow[];
  onChange: (add: boolean) => void;
}) => (
  <CheckOption
    track="set-picker.toggle"
    checked={holds(set, rows)}
    pending={usePending(setLabel(set.name))}
    onChange={onChange}
  >
    <SetDot color={set.color} size="md" />
    <span className="type-secondary text-text-primary min-w-0 truncate">
      {set.name}
    </span>
  </CheckOption>
);

const CreateOption = ({
  name,
  onClick,
}: {
  name: string;
  onClick: () => void;
}) => (
  <ActionOption
    track="set-picker.create"
    icon={<AddIcon size="xs" />}
    pending={usePending(setLabel(name))}
    onClick={onClick}
  >
    {`Create "${name}"`}
  </ActionOption>
);

/** The picker's search, a row per set, and the row that makes a set of a new name. */
const Options = ({
  rows,
  onPick,
}: {
  rows: SkillRow[];
  onPick: () => void;
}) => {
  const sets = useSets();
  const [query, setQuery] = useState("");
  const typed = query.trim();
  const shown = sets.filter((s) =>
    s.name.toLowerCase().includes(typed.toLowerCase())
  );
  const pending = usePending(
    setLabel((setCalled(sets, typed) ?? shown[0])?.name ?? typed)
  );
  const isNew = typed !== "" && setCalled(sets, typed) === undefined;

  const change = async (set: SkillSet, add: boolean) => {
    onPick();
    await (add ? addToSet(set.name, rows) : removeFromSet(set.name, rows));
  };
  const make = async () => {
    onPick();
    if ((await createSet(typed, rows)) !== undefined) {
      setQuery("");
    }
  };
  // Enter takes the set of that name, else the first one listed, else makes it.
  const enter = () => {
    const set = setCalled(sets, typed) ?? shown[0];
    if (typed === "" || pending) {
      return;
    }
    if (set === undefined) {
      void make();
    } else {
      void change(set, holds(set, rows) !== true);
    }
  };

  return (
    <>
      <InputGroup>
        <InputGroupAddon>
          <SearchIcon size="xs" />
        </InputGroupAddon>
        <InputGroupInput
          kind="list-search"
          aria-label="Find or create a set"
          placeholder="Find or create a set"
          maxLength={SET_NAME_LIMIT}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value.replaceAll(/\p{Cc}/gu, ""));
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.repeat && !isComposing(e)) {
              enter();
            }
          }}
        />
      </InputGroup>
      <fieldset
        aria-label="Sets"
        className="max-h-set-picker-list m-0 flex min-w-0 flex-col overflow-y-auto border-0 p-0 pt-2"
      >
        {shown.map((set) => (
          <SetOption
            key={set.name}
            set={set}
            rows={rows}
            onChange={(add) => {
              void change(set, add);
            }}
          />
        ))}
        {isNew && (
          <CreateOption
            name={typed}
            onClick={() => {
              void make();
            }}
          />
        )}
        {sets.length === 0 && typed === "" && (
          <p className="type-secondary text-text-hint m-0 px-2 py-1.5">
            No sets yet. Type a name to make one.
          </p>
        )}
      </fieldset>
    </>
  );
};

/**
 * The way into sets without dragging: a popover with a checkbox per set, on for one that holds
 * every skill of `rows` and a dash for one that holds some, and a search that also makes a new set.
 */
export const SetPicker = ({
  rows,
  onDone,
  children,
}: {
  rows: SkillRow[];
  /** Called when the picker closes after a set was picked in it. */
  onDone?: () => void;
  /** The button that opens it. */
  children: ReactElement;
}) => {
  const picked = useRef(false);
  return (
    <Popover
      onOpenChange={(open) => {
        if (!open && picked.current) {
          onDone?.();
        }
        picked.current = false;
      }}
    >
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent padding="rows" aria-label="Sets">
        <Options
          rows={rows}
          onPick={() => {
            picked.current = true;
          }}
        />
      </PopoverContent>
    </Popover>
  );
};
