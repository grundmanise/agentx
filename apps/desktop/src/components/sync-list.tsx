// The parts of the sync popover that the title bar's status opens (DESIGN.md §6 "Publish status
// (title bar)"): the groups, which scroll when the window has no room for them all, a group of
// skills under its caption, a row for each skill, a short line, and the footer that says when the
// sources were last checked and holds the popover's button. Each is a closed part: it takes what it
// shows and what to call, never a class.
import { useId } from "react";
import type { ReactNode } from "react";

import { Badge } from "#/components/ui/badge.tsx";
import { Button } from "#/components/ui/button.tsx";
import { Checkbox } from "#/components/ui/checkbox.tsx";

/** The groups, which give up height before the footer does. */
export const SyncGroups = ({ children }: { children: ReactNode }) => (
  <div className="gap-popover flex min-h-0 flex-col overflow-y-auto">
    {children}
  </div>
);

/** The rows of a group under its caption, named by it. */
export const SyncGroup = ({
  caption,
  children,
}: {
  caption: string;
  children: ReactNode;
}) => {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h3
        id={id}
        className="type-caption text-popover-caption m-0 truncate px-2"
      >
        {caption}
      </h3>
      <ul className="m-0 flex list-none flex-col p-0">{children}</ul>
    </section>
  );
};

/**
 * A skill in a group. Its name is the checkbox's label, whose hit area covers the row, so a click
 * anywhere on it checks the skill, but on Edit, which sits above it.
 */
export const SyncRow = ({
  name,
  fresh,
  checked,
  disabled,
  onToggle,
  onEdit,
}: {
  name: string;
  /** Whether the skill was never published, which a pill says. */
  fresh: boolean;
  checked: boolean;
  disabled: boolean;
  onToggle: () => void;
  onEdit: () => void;
}) => {
  const id = useId();
  return (
    <li className="rounded-popover-row hover:bg-popover-row-hover relative flex h-8 items-center gap-2 px-2">
      {/* Above the name's hit area, which comes after it. */}
      <span className="relative z-10 flex flex-none">
        <Checkbox
          track="sync.toggle-skill"
          id={id}
          checked={checked}
          disabled={disabled}
          onCheckedChange={onToggle}
        />
      </span>
      <label
        htmlFor={id}
        className="type-secondary text-text-primary min-w-0 cursor-pointer truncate after:absolute after:inset-0"
      >
        {name}
      </label>
      {fresh && <Badge tone="neutral">New</Badge>}
      <span className="relative ml-auto flex pl-4">
        <Button
          track="sync.edit-skill"
          variant="link"
          size="inline"
          aria-label={`Edit ${name}`}
          onClick={onEdit}
        >
          <span className="type-secondary">Edit</span>
        </Button>
      </span>
    </li>
  );
};

/** One short line in the popover, such as what the synced state says. */
export const SyncNote = ({ children }: { children: ReactNode }) => (
  <p className="type-secondary text-text-muted m-0 px-2">{children}</p>
);

/** When the sources were last checked, and the popover's button at its right. */
export const SyncFooter = ({
  checked,
  children,
}: {
  checked: string;
  children?: ReactNode;
}) => (
  <div className="flex flex-none items-center justify-between gap-6 px-2">
    <p className="type-secondary text-text-hint m-0">{checked}</p>
    {children}
  </div>
);
