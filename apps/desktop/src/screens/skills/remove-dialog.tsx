// The Remove dialog (DESIGN.md §6 "Banner actions and dialogs"): what leaves the machine with the
// skill, the agents that still see it somewhere Remove leaves, the folder its links lead to, which
// stays, and for a skill of a writable source, whether it is deleted from the source too. Remove
// runs `skill remove <name>`; with that checked it is Delete and adds --remote. It never offers an
// Undo: a skill of this machine and unpublished edits are gone. A skill only agents' own folders
// hold is removed by its folder's name, every folder of it and link to it at once.
import { useId, useRef, useState } from "react";

import { EXIT_CODES } from "#/cli/events.gen.ts";
import type { Configuration } from "#/cli/events.gen.ts";
import { AgentLogo } from "#/components/agent-logo.tsx";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "#/components/ui/alert-dialog.tsx";
import { Button } from "#/components/ui/button.tsx";
import { Checkbox } from "#/components/ui/checkbox.tsx";
import { andList } from "#/lib/plural.ts";
import {
  importOf,
  removalOf,
  removeArgs,
  removeName,
} from "#/screens/skills/placements.ts";
import { shortSource } from "#/screens/skills/projection.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import { directChangesDeclined } from "#/screens/skills/publish.ts";
import { inWritableSource } from "#/screens/skills/writable.ts";
import { agentx } from "#/store/runner.ts";
import { sourcesOf, useAppStore } from "#/store/store.ts";

/** The label of the Remove control for `row`: the runner's name for it. */
export const removeLabel = (row: Pick<SkillRow, "key">) => `remove ${row.key}`;

/** The agents that still see the skill after Remove, through a link or a folder it leaves. */
const Kept = ({ keeping }: { keeping: Configuration[] }) => {
  if (keeping.length === 0) {
    return null;
  }
  const see = keeping.length === 1 ? "sees" : "see";
  return (
    <p className="type-body text-text-secondary m-0">
      {`${andList(keeping.map((c) => c.name))} still ${see} it: Remove leaves links and folders under another name.`}
    </p>
  );
};

/** The folders the links Remove takes lead to, which stay. */
const Origins = ({ origins }: { origins: string[] }) => {
  if (origins.length === 0) {
    return null;
  }
  return (
    <p className="type-body text-text-secondary m-0 break-words">
      {`${origins.length === 1 ? "The original folder stays" : "The original folders stay"} at ${andList(origins)}`}
    </p>
  );
};

/** What is lost with the skill: a skill only this machine holds, or edits not published. */
export const lossOf = (row: SkillRow, origins: string[]) => {
  if (row.kind === "machine") {
    // The original folder stays, and the skill with it.
    return origins.length === 0
      ? "It is only on this machine, so it is deleted."
      : undefined;
  }
  return row.kind === "source" && row.modified
    ? "Edits you have not published are deleted."
    : undefined;
};

export const RemoveDialog = ({
  row,
  configurations,
  open,
  onClose,
  onCloseAutoFocus,
  onRemoved,
}: {
  row: SkillRow;
  configurations: Configuration[];
  open: boolean;
  onClose: () => void;
  /** Moves focus when the dialog closes, when it has no trigger to return to; `removed` is true after Remove. */
  onCloseAutoFocus?: (event: Event, removed: boolean) => void;
  /**
   * Runs once the skill is removed, in the same update as the list without it, when the app still
   * shows the place Remove was confirmed in.
   */
  onRemoved?: () => void;
}) => {
  // The choice lasts one confirmation: each time the dialog opens the box starts unticked, so the
  // source's skill goes only when it is ticked in the confirmation that removes.
  const [remote, setRemote] = useState(false);
  const [shown, setShown] = useState(open);
  if (open !== shown) {
    setShown(open);
    if (open) {
      setRemote(false);
    }
  }
  const checkboxId = useId();
  const sources = useAppStore(sourcesOf);
  const { losing, keeping, origins } = removalOf(row, configurations);
  // A copy of a library skill: the library skill stays.
  const result = importOf(row);
  const kept =
    result !== undefined && "copyOf" in result ? result.copyOf : undefined;
  // Whether this close is the confirmation, for `onCloseAutoFocus`.
  const removed = useRef(false);
  const loss = lossOf(row, origins);
  const offersRemote = inWritableSource(row, sources);
  const deletes = offersRemote && remote;
  const source = shortSource(row.entry?.source ?? "");
  const title = deletes
    ? `Delete ${row.name} from ${source}?`
    : `Remove ${row.name} from this machine?`;
  const remove = () => {
    const base = removeArgs(removeName(row) ?? row.name);
    const args = deletes ? [...base, "--remote"] : base;
    const place = window.location.hash;
    const run = async () => {
      const outcome = await agentx(args, {
        failure: directChangesDeclined,
        label: removeLabel(row),
        success: deletes
          ? `Deleted ${row.name} from ${source}`
          : `Removed ${row.name} skill`,
      });
      if (
        outcome.exitCode === EXIT_CODES.ok &&
        window.location.hash === place
      ) {
        onRemoved?.();
      }
    };
    void run();
    removed.current = true;
    onClose();
  };
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          onClose();
        }
      }}
    >
      <AlertDialogContent
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event, removed.current);
          removed.current = false;
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>
            {kept === undefined ? title : "Remove duplicate?"}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {kept !== undefined &&
              `This will keep the ${kept} skill in your library, but remove the duplicate skill from:`}
            {kept === undefined &&
              (losing.length > 0
                ? "Removes it from:"
                : "Removes it from your library.")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {/* The one block that scrolls: past the dialog's height, the header, the consequence and
            the buttons stay, and the agents scroll between them. */}
        {losing.length > 0 && (
          <ul
            aria-label="Agents that see it"
            className="type-body text-text-secondary m-0 flex min-h-0 list-none flex-col gap-2 overflow-y-auto p-0"
          >
            {losing.map((c) => (
              <li key={c.id} className="flex items-center gap-2.5">
                <AgentLogo client={c} size={20} decorative />
                {c.name}
              </li>
            ))}
          </ul>
        )}
        <Kept keeping={keeping} />
        <Origins origins={origins} />
        {loss !== undefined && (
          <p className="type-body text-text-secondary m-0">{loss}</p>
        )}
        {offersRemote && (
          <label htmlFor={checkboxId} className="flex items-start gap-2.5">
            <Checkbox
              track="remove-dialog.toggle-delete-from-source"
              id={checkboxId}
              checked={remote}
              onCheckedChange={(checked) => {
                setRemote(checked === true);
              }}
            />
            <span className="type-body text-text-primary">
              {`Also delete it from ${source}`}
            </span>
          </label>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel asChild>
            <Button track="remove-dialog.cancel" variant="ghost">
              Cancel
            </Button>
          </AlertDialogCancel>
          <Button
            track="remove-dialog.confirm"
            variant="danger"
            onClick={remove}
          >
            {deletes ? "Delete" : "Remove"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
