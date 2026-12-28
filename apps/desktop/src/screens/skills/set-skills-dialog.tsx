// The dialog that puts skills of this machine into the open set, which Add in its header opens: the
// skills the set does not hold, a search over them, and one `set add` for those checked.
import { useState } from "react";

import type { SkillSet } from "#/cli/events.gen.ts";
import { CheckOption } from "#/components/filter-controls.tsx";
import { SearchIcon } from "#/components/icons/search.tsx";
import { Button } from "#/components/ui/button.tsx";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "#/components/ui/dialog.tsx";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "#/components/ui/input-group.tsx";
import { groupLabel } from "#/screens/skills/projection.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import { useSkillRows } from "#/screens/skills/rows.ts";
import { addToSet, settable } from "#/screens/skills/sets.ts";

const matches = (row: SkillRow, text: string) =>
  row.name.toLowerCase().includes(text) ||
  row.description.toLowerCase().includes(text);

/** The search, a checkbox per skill the set lacks, and the buttons. Mounted while the dialog is open. */
const SetSkillsForm = ({
  set,
  onClose,
}: {
  set: SkillSet;
  onClose: () => void;
}) => {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const rows = settable(useSkillRows()).filter(
    (row) => !row.sets.some((s) => s.name === set.name)
  );
  rows.sort((a, b) => a.name.localeCompare(b.name));
  const text = query.trim().toLowerCase();
  const shown = rows.filter((row) => matches(row, text));
  const chosen = rows.filter((row) => picked.has(row.key));
  return (
    <form
      className="gap-dialog flex flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        if (chosen.length > 0) {
          onClose();
          void addToSet(set.name, chosen);
        }
      }}
    >
      <DialogHeader>
        <DialogTitle>{`Add to ${set.name}`}</DialogTitle>
      </DialogHeader>
      <div className="flex flex-col gap-3">
        <InputGroup>
          <InputGroupAddon>
            <SearchIcon size="xs" />
          </InputGroupAddon>
          <InputGroupInput
            autoFocus
            kind="list-search"
            type="search"
            aria-label="Search skills"
            placeholder="Search skills"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
            }}
          />
        </InputGroup>
        {shown.length === 0 ? (
          <p className="type-secondary text-text-muted m-0 py-2 text-center">
            {rows.length === 0
              ? "Every skill is in this set"
              : "No skills match"}
          </p>
        ) : (
          // A new search starts the list at its top.
          <fieldset
            key={text}
            aria-label="Skills"
            className="max-h-add-skill-list m-0 min-w-0 overflow-y-auto border-0 p-0"
          >
            {shown.map((row) => (
              <CheckOption
                key={row.key}
                track="set-skills-dialog.toggle"
                checked={picked.has(row.key)}
                onChange={(on) => {
                  const next = new Set(picked);
                  if (on) {
                    next.add(row.key);
                  } else {
                    next.delete(row.key);
                  }
                  setPicked(next);
                }}
              >
                <span className="type-body text-text-primary min-w-0 flex-1 truncate">
                  {row.name}
                </span>
                <span className="type-secondary text-text-muted min-w-0 truncate">
                  {row.plugin?.name ?? groupLabel(row.group)}
                </span>
              </CheckOption>
            ))}
          </fieldset>
        )}
      </div>
      <DialogFooter>
        <DialogClose asChild>
          <Button track="set-skills-dialog.cancel" variant="ghost">
            Cancel
          </Button>
        </DialogClose>
        <Button
          track="set-skills-dialog.add"
          type="submit"
          variant="primary"
          disabled={chosen.length === 0}
        >
          {chosen.length === 0 ? "Add" : `Add ${chosen.length}`}
        </Button>
      </DialogFooter>
    </form>
  );
};

export const SetSkillsDialog = ({
  set,
  open,
  onOpenChange,
}: {
  set: SkillSet;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent>
      <SetSkillsForm
        set={set}
        onClose={() => {
          onOpenChange(false);
        }}
      />
    </DialogContent>
  </Dialog>
);
