// The parts of the sync popover that the title bar's status opens (DESIGN.md §6 "Publish status
// (title bar)"): a group of skills under its caption, a row for each skill, a short line, and the
// footer that says when the sources were last checked. Each is a closed part: it
// takes what it shows and what to call, never a class.
import { useId } from "react";
import type { ReactNode } from "react";

import { trackAttribute } from "#/lib/track.ts";
import type { Tracked } from "#/lib/track.ts";

/** A group of rows under its caption, named by it, with what acts on the whole group at the right. */
export const SyncGroup = ({
  caption,
  action,
  children,
}: {
  caption: string;
  action?: ReactNode;
  children: ReactNode;
}) => {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-1">
      <div className="mb-1 flex items-center justify-between gap-6 px-2">
        <h3 id={id} className="type-caption text-popover-caption m-0 truncate">
          {caption}
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
};

/** The rows of a group, one skill each. */
export const SyncRows = ({ children }: { children: ReactNode }) => (
  <ul className="m-0 flex list-none flex-col p-0">{children}</ul>
);

/**
 * A skill in a group: a button that opens it, a click on which is sent under `track`, one name
 * for every row of the group.
 */
export const SyncRow = ({
  name,
  onOpen,
  track,
}: Tracked & {
  name: string;
  onOpen: () => void;
}) => (
  <li>
    <button
      type="button"
      {...trackAttribute(track)}
      onClick={onOpen}
      className="rounded-popover-row hover:bg-popover-row-hover focus-visible:outline-shell-focus-ring flex h-8 w-full cursor-pointer items-center px-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <span className="type-secondary text-text-primary truncate">{name}</span>
    </button>
  </li>
);

/** One short line in the popover, such as what the synced state says. */
export const SyncNote = ({ children }: { children: ReactNode }) => (
  <p className="type-secondary text-text-muted m-0 px-2">{children}</p>
);

/** When the sources were last checked, at the right. */
export const SyncFooter = ({ checked }: { checked: string }) => (
  <p className="type-secondary text-text-hint m-0 px-2 text-right">{checked}</p>
);
