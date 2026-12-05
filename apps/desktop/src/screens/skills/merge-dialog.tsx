// The merge dialog of a pending merge (DESIGN.md §6 "Merge dialog"): nearly the whole window, the
// files the update changes in a rail when there are several, those left to resolve first, then
// those that merged on their own, and the open file's two versions side by side, Local, the
// library's, on the left and Remote, the update's, on the right, their lines aligned and the lines
// that differ tinted in each side's colour. Under each side its Keep button picks that side for the
// file, and a second press takes the pick back. A file that merged keeps the merge unless a side is
// picked. Apply update runs `skill update <name> --keep-local <path>… --keep-remote <path>…` once
// every file left to resolve has a side.
import { useState } from "react";

import type { ConflictEvent, ConflictFile } from "#/cli/events.gen.ts";
import { CheckIcon } from "#/components/icons/check.tsx";
import { MorphButton } from "#/components/morph-button.tsx";
import { Button } from "#/components/ui/button.tsx";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogStatus,
  DialogTitle,
} from "#/components/ui/dialog.tsx";
import { ItemButton, ItemGroup } from "#/components/ui/item.tsx";
import { Spinner } from "#/components/ui/spinner.tsx";
import { cn } from "#/lib/utils.ts";
import { readVersionOf } from "#/screens/skills/projection.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import { alone, sideBySide } from "#/screens/skills/side-by-side.ts";
import type { Cell } from "#/screens/skills/side-by-side.ts";
import { settleMerge, updateLabel } from "#/screens/skills/updates.ts";
import { usePending } from "#/store/runner.ts";
import type { SkillRead } from "#/store/store.ts";

export type Side = "local" | "remote";

const SIDES: Side[] = ["local", "remote"];
const LABEL: Record<Side, string> = { local: "Local", remote: "Remote" };
const DELETED: Record<Side, string> = {
  local: "Deleted locally",
  remote: "Deleted in update",
};

/** A side of a file: its text, nothing where that side deleted it, or no text the CLI reports. */
type Version =
  | { kind: "text"; text: string }
  | { kind: "gone" }
  | { kind: "unread" };

const versionOf = (blob: string | null, text: string | undefined): Version => {
  if (blob === null) {
    return { kind: "gone" };
  }
  return text === undefined ? { kind: "unread" } : { kind: "text", text };
};

const sidesOf = (file: ConflictFile): Record<Side, Version> => ({
  local: versionOf(file.mine, file.mine_text),
  remote: versionOf(file.theirs, file.theirs_text),
});

const Dot = ({ side }: { side: Side }) => (
  <span
    className={cn(
      "rounded-merge-dot size-2 flex-none",
      side === "local" ? "bg-diff-yours-label" : "bg-diff-theirs-label"
    )}
  />
);

const CellView = ({
  cell,
  side,
  dim,
}: {
  cell?: Cell;
  side: Side;
  dim: boolean;
}) => {
  if (cell === undefined) {
    return (
      <>
        <span className={cn("bg-code-filler", dim && "opacity-35")} />
        <span className={cn("bg-code-filler", dim && "opacity-35")} />
      </>
    );
  }
  const local = side === "local";
  const tint =
    cell.changed && (local ? "bg-diff-yours-line" : "bg-diff-theirs-line");
  return (
    <>
      <span
        className={cn(
          "type-code text-code-line-number pr-3 text-right select-none",
          tint,
          dim && "opacity-35"
        )}
      >
        {cell.number}
      </span>
      <span
        className={cn(
          "type-code pr-4 break-all whitespace-pre-wrap",
          cell.changed ? "text-code-strong" : "text-code-prose",
          tint,
          dim && "opacity-35"
        )}
      >
        {cell.segments === undefined
          ? cell.text || " "
          : cell.segments.map((s, i) => (
              <span
                key={i}
                className={cn(
                  s.changed &&
                    (local ? "bg-diff-yours-word" : "bg-diff-theirs-word")
                )}
              >
                {s.text}
              </span>
            ))}
      </span>
    </>
  );
};

const Note = ({ children }: { children: string }) => (
  <div className="flex flex-1 items-center justify-center">
    <p className="type-secondary text-text-hint m-0">{children}</p>
  </div>
);

/** One side on its own, when the other side has no text to line it up with. */
const Alone = ({
  version,
  side,
  dim,
}: {
  version: Version;
  side: Side;
  dim: boolean;
}) => {
  if (version.kind !== "text") {
    return (
      <div
        className={cn(
          "flex flex-1 items-center justify-center",
          dim && "opacity-35"
        )}
      >
        <p className="type-secondary text-text-hint m-0">
          {version.kind === "gone" ? DELETED[side] : "No preview"}
        </p>
      </div>
    );
  }
  return (
    <div className="grid-cols-merge-side grid content-start">
      {alone(version.text).map((cell) => (
        <CellView key={cell.number} cell={cell} side={side} dim={dim} />
      ))}
    </div>
  );
};

const Versions = ({
  file,
  choice,
}: {
  file: ConflictFile;
  choice: Side | undefined;
}) => {
  const sides = sidesOf(file);
  const { local, remote } = sides;
  const dim = (side: Side) => choice !== undefined && choice !== side;
  if (local.kind !== "text" || remote.kind !== "text") {
    return (
      <div className="grid min-h-0 flex-1 grid-cols-2">
        {SIDES.map((side) => (
          <div
            key={side}
            className="border-code-border flex min-h-0 flex-col overflow-auto py-3 first:border-r"
          >
            <Alone version={sides[side]} side={side} dim={dim(side)} />
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="min-h-0 flex-1 overflow-auto py-3">
      <div className="grid-cols-merge grid">
        {sideBySide(local.text, remote.text).map((row) => (
          <div
            key={`${row.local?.number ?? ""}:${row.remote?.number ?? ""}`}
            className="contents"
          >
            <CellView cell={row.local} side="local" dim={dim("local")} />
            <CellView cell={row.remote} side="remote" dim={dim("remote")} />
          </div>
        ))}
      </div>
    </div>
  );
};

/** A file of the rail: one left to resolve, or one that merged on its own. */
interface Entry {
  file: ConflictFile;
  merged: boolean;
}

const dotOf = (entry: Entry, choice: Side | undefined) => {
  if (choice !== undefined) {
    return "bg-diff-file-done";
  }
  return entry.merged ? "bg-diff-file-merged" : "bg-diff-file-pending";
};

const captionOf = (entry: Entry, choice: Side | undefined) => {
  if (choice !== undefined) {
    return LABEL[choice];
  }
  return entry.merged ? "Merged" : "";
};

const FileRail = ({
  entries,
  open,
  choices,
  onOpen,
}: {
  entries: Entry[];
  open: string;
  choices: ReadonlyMap<string, Side>;
  onOpen: (path: string) => void;
}) => (
  <div className="border-code-border w-merge-rail flex-none overflow-auto border-r p-2">
    <ItemGroup aria-label="Files">
      {entries.map((entry) => {
        const f = entry.file;
        const choice = choices.get(f.path);
        const caption = captionOf(entry, choice);
        return (
          <li key={f.path}>
            <ItemButton
              track="merge-dialog.open-file"
              aria-current={f.path === open ? true : undefined}
              onClick={() => {
                onOpen(f.path);
              }}
            >
              <span
                className={cn(
                  "rounded-merge-dot size-2 flex-none",
                  dotOf(entry, choice)
                )}
              />
              <span className="min-w-0 flex-1 truncate">{f.path}</span>
              {caption !== "" && (
                <span className="type-technical-sm text-text-caption">
                  {caption}
                </span>
              )}
            </ItemButton>
          </li>
        );
      })}
    </ItemGroup>
  </div>
);

/** The flags of `skill update` that give each file picked its side, in the rail's order. */
export const keepFlags = (
  entries: readonly Entry[],
  choices: ReadonlyMap<string, Side>
) =>
  entries.flatMap(({ file }) => {
    const side = choices.get(file.path);
    return side === undefined ? [] : [`--keep-${side}`, file.path];
  });

/**
 * The rail's files: those left to resolve, then those that merged, each by path as the CLI sorts
 * them; none when the read reports no conflict, every file resolved in the merge folder.
 */
const entriesOf = (conflict: ConflictEvent | undefined): Entry[] => [
  ...(conflict?.files ?? []).map((file) => ({ file, merged: false })),
  ...(conflict?.merged ?? []).map((file) => ({ file, merged: true })),
];

const MergeBody = ({
  row,
  conflict,
  onDone,
}: {
  row: SkillRow;
  conflict: ConflictEvent | undefined;
  onDone: () => void;
}) => {
  const entries = entriesOf(conflict);
  const toResolve = entries.filter((e) => !e.merged);
  const [current, setCurrent] = useState(entries[0]?.file.path ?? "");
  const [choices, setChoices] = useState<ReadonlyMap<string, Side>>(
    () => new Map()
  );
  const pending = usePending(updateLabel(row.name));
  const file = (entries.find((e) => e.file.path === current) ?? entries[0])
    ?.file;
  const decided = toResolve.filter((e) => choices.has(e.file.path)).length;
  const choose = (side: Side) => {
    if (file === undefined) {
      return;
    }
    const again = choices.get(file.path) === side;
    const next = new Map(choices);
    if (again) {
      next.delete(file.path);
    } else {
      next.set(file.path, side);
    }
    setChoices(next);
    const left = toResolve.find((e) => !next.has(e.file.path));
    if (!again && left !== undefined) {
      setCurrent(left.file.path);
    }
  };
  const commit = row.entry?.candidate?.upstream_commit.slice(0, 7);
  const apply = async () => {
    const flags = keepFlags(entries, choices);
    const outcome = await settleMerge(
      row,
      flags.length > 0 ? flags : ["--continue"]
    );
    if (outcome.exitCode === 0) {
      onDone();
    }
  };
  return (
    <>
      <div className="border-code-border bg-code-bg rounded-merge-frame flex min-h-0 flex-1 overflow-hidden border">
        {entries.length > 1 && (
          <FileRail
            entries={entries}
            open={file?.path ?? ""}
            choices={choices}
            onOpen={setCurrent}
          />
        )}
        {file === undefined ? (
          <Note>Nothing left to resolve</Note>
        ) : (
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="border-code-border grid grid-cols-2 border-b">
              {SIDES.map((side) => (
                <div
                  key={side}
                  className="border-code-border flex h-11 items-center gap-2.5 px-4 first:border-r"
                >
                  <Dot side={side} />
                  <span className="type-body text-text-primary font-medium">
                    {LABEL[side]}
                  </span>
                  <span className="type-technical-sm text-text-caption">
                    {side === "local"
                      ? "your edits"
                      : `update ${commit ?? ""}`.trim()}
                  </span>
                </div>
              ))}
            </div>
            <Versions file={file} choice={choices.get(file.path)} />
            <div className="border-code-border grid grid-cols-2 border-t">
              {SIDES.map((side) => {
                const chosen = choices.get(file.path) === side;
                return (
                  <div
                    key={side}
                    className="border-code-border flex justify-center p-3 first:border-r"
                  >
                    <Button
                      track={`merge-dialog.keep-${side}`}
                      variant={chosen ? "primary" : "secondary"}
                      size="sm"
                      aria-pressed={chosen}
                      disabled={pending}
                      onClick={() => {
                        choose(side);
                      }}
                    >
                      {chosen && <CheckIcon size="sm" />}
                      Keep {side}
                    </Button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
      <DialogFooter>
        <DialogStatus>
          {toResolve.length > 1 &&
            `${decided} of ${toResolve.length} files resolved`}
        </DialogStatus>
        <DialogClose asChild>
          <Button track="merge-dialog.cancel" variant="ghost">
            Cancel
          </Button>
        </DialogClose>
        <MorphButton
          morph={pending}
          track="merge-dialog.apply"
          variant="primary"
          disabled={pending || decided < toResolve.length}
          aria-busy={pending ? true : undefined}
          onClick={() => {
            void apply();
          }}
        >
          {pending && <Spinner />}
          Apply update
        </MorphButton>
      </DialogFooter>
    </>
  );
};

/** The dialog's body for `read`, the detail pane's `skill show` of the skill. */
const Body = ({
  row,
  read,
  onDone,
}: {
  row: SkillRow;
  read: SkillRead | undefined;
  onDone: () => void;
}) => {
  if (read === undefined || read.version !== readVersionOf(row)) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Spinner />
      </div>
    );
  }
  if (read.failed === true) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-1">
        <p className="type-secondary text-text-hint m-0">
          The merge could not be read
        </p>
        <p className="type-technical-sm text-text-caption m-0 break-all">
          {read.problem.message}
        </p>
      </div>
    );
  }
  return (
    <MergeBody
      key={read.conflict?.theirs ?? ""}
      row={row}
      conflict={read.conflict}
      onDone={onDone}
    />
  );
};

export const MergeDialog = ({
  row,
  read,
  open,
  onOpenChange,
}: {
  row: SkillRow;
  read: SkillRead | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent kind="fullscreen" aria-describedby={undefined}>
      <DialogHeader>
        <DialogTitle>Resolve {row.name} update</DialogTitle>
      </DialogHeader>
      <Body
        row={row}
        read={read}
        onDone={() => {
          onOpenChange(false);
        }}
      />
    </DialogContent>
  </Dialog>
);
