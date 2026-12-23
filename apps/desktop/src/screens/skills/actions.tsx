import { useRef, useState } from "react";
import { create } from "zustand";

import { EXIT_CODES } from "#/cli/events.gen.ts";
import type { CliEvent } from "#/cli/events.gen.ts";
import { MoreIcon } from "#/components/icons/more.tsx";
import { MorphButton } from "#/components/morph-button.tsx";
import { dismissToast } from "#/components/toast.tsx";
import type { ErrorToast } from "#/components/toast.tsx";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu.tsx";
import { Spinner } from "#/components/ui/spinner.tsx";
import { pickFolder } from "#/lib/file-dialog.ts";
import { revealIfThere, revealInFinder } from "#/lib/reveal.ts";
import type { Tracked } from "#/lib/track.ts";
// The buttons of the Skills detail pane's banners. Each runs exactly one command line and redraws from the inventory that
// follows; Use library version, when the CLI refuses it because the folder holds another version,
// opens a confirm dialog, whose Replace runs the same command with --force. Force update, on a
// pending merge, asks first too. Show merge folder runs no command: it shows the merge folder in Finder.
import { parentFolder } from "#/screens/skills/dropped-folders.ts";
import { MergeDialog } from "#/screens/skills/merge-dialog.tsx";
import { openSkill } from "#/screens/skills/open.ts";
import {
  adoptArgs,
  agentsWord,
  holdsOtherContent,
  placedCount,
} from "#/screens/skills/placements.ts";
import { shortSource, updateVersions } from "#/screens/skills/projection.ts";
import type { RowPlacement, SkillRow } from "#/screens/skills/projection.ts";
import { UpdateSheet } from "#/screens/skills/update-sheet.tsx";
import {
  settleMerge,
  updateLabel,
  updateSkill,
} from "#/screens/skills/updates.ts";
import type { Outcome } from "#/store/runner.ts";
import { agentx, stopOnClose, usePending } from "#/store/runner.ts";
import { useAppStore } from "#/store/store.ts";

/** The label of the Adopt control for `row`: the runner's name for it. */
const adoptLabel = (row: SkillRow) => `adopt ${row.key}`;

/** The label of the Use library version control for a placement of `row`. */
const putBackLabel = (row: SkillRow, placement: RowPlacement) =>
  `put back ${row.key} ${placement.configuration}`;

const addSourceLabel = (source: string) => `add source ${source}`;

/** The name the CLI reports for the skill a `skill import` run took over as a hub skill. */
const adoptedName = (events: CliEvent[]) =>
  events.find((e) => e.type === "library_skill")?.name;

/** A folder of the skill in an agent's skills folder that stopped an adoption, and why. */
interface LeftFolder {
  path: string;
  /** The CLI's words after the path, such as "folder is not readable by agentx". */
  why: string;
}

/** The CLI's words for each folder that stops an adoption (docs/spec/cli-contract.md, Unmanaged skills). */
const LEFT_FOLDER =
  /^"(?<path>.+?)" (?<why>contains files that differ from the skill version|is also read by .+ set to copy files, while .+ symlinks|folder is not writable by agentx|folder is not readable by agentx)$/u;

const DIFFERS = "contains files that differ from the skill version";

/** The CLI's hint for a folder whose name agentx cannot store a skill under (docs/spec/cli-contract.md, Unmanaged skills). */
const RENAME_FOLDER =
  /^rename (?<path>.+), then run 'agentx skill import <new name>'$/u;

/** The folders `<name> cannot be imported: "<path>" <why>, and …` names, or none for another refusal. */
const leftFolders = (name: string, message: string): LeftFolder[] => {
  const prefix = `${name} cannot be imported: `;
  if (!message.startsWith(prefix)) {
    return [];
  }
  const folders = message
    .slice(prefix.length)
    .split(", and ")
    .map((part) => LEFT_FOLDER.exec(part)?.groups);
  return folders.every((g) => g?.path !== undefined && g.why !== undefined)
    ? folders.map((g) => ({ path: g?.path ?? "", why: g?.why ?? "" }))
    : [];
};

/** The Replace confirm an adoption's toast opens for the folders whose files differ. */
export const useAdoptReplace = create<{
  request?: { row: SkillRow; paths: string[] };
}>(() => ({}));

/**
 * The error toast of an adoption the source no longer holds the skill for, of one whose folder has
 * a name agentx cannot store a skill under, or of one a folder of the skill in an agent's skills
 * folder stopped: each folder and why, as the CLI says it, and
 * Replace, which asks, then adopts with --force, for folders whose files differ. undefined for any
 * other failure.
 */
const adoptRefusal = (
  row: SkillRow,
  outcome: Outcome
): ErrorToast | undefined => {
  if (
    outcome.events.some((e) => e.type === "adoption" && e.problem === "removed")
  ) {
    return {
      hint: "The source moved or removed the skill. You can keep it unmanaged or reinstall it",
      keep: [row.name],
      message: `${row.name} skill wasn't imported`,
    };
  }
  const error = outcome.events.find((e) => e.type === "error");
  if (error?.type !== "error") {
    return undefined;
  }
  const rename = RENAME_FOLDER.exec(error.hint ?? "")?.groups?.path;
  if (rename !== undefined) {
    return {
      hint: `agentx can't store a skill under this name. Rename ${rename}, then import it again`,
      keep: [row.name],
      message: `${row.name} skill wasn't imported`,
    };
  }
  const folders = leftFolders(row.name, error.message);
  if (folders.length === 0) {
    return undefined;
  }
  const replace = folders.filter((f) => f.why === DIFFERS).map((f) => f.path);
  return {
    action:
      replace.length === 0
        ? undefined
        : {
            label: "Replace",
            onClick: () => {
              useAdoptReplace.setState({ request: { paths: replace, row } });
            },
            track: "adopt-toast.replace",
          },
    details: folders.map(({ path, why }) => `${path} ${why}`),
    keep: [row.name],
    lasting: true,
    message: `${row.name} skill wasn't imported`,
  };
};

/**
 * Adopt: the `skill import` command line of `adoptArgs` for an unmanaged skill, which agentx
 * manages from then on. A skill taken out of a client's own skills directory becomes a library
 * skill under its directory's name, so it is selected by the name the CLI reports. With `force`,
 * an agent's folder of the skill whose files differ gives way to it.
 */
export const adopt = async (row: SkillRow, force = false) => {
  const args = adoptArgs(row);
  if (args === undefined) {
    return;
  }
  const outcome = await agentx(force ? [...args, "--force"] : args, {
    failure: (failed) => adoptRefusal(row, failed),
    label: adoptLabel(row),
    success: (events) => `Imported ${adoptedName(events) ?? row.name} skill`,
  });
  const adopted = adoptedName(outcome.events);
  if (
    outcome.exitCode === EXIT_CODES.ok &&
    row.entry === undefined &&
    adopted !== undefined
  ) {
    openSkill(adopted);
  }
};

/** A small ghost button that runs a command, pending while the command and its inventory come. */
const ActionButton = ({
  track,
  label,
  pending,
  onClick,
}: Tracked & {
  label: string;
  pending: boolean;
  onClick: () => void;
}) => (
  <MorphButton
    morph={pending}
    track={track}
    variant="ghost"
    size="sm"
    disabled={pending}
    aria-busy={pending ? true : undefined}
    onClick={onClick}
  >
    {pending && <Spinner />}
    {label}
  </MorphButton>
);

/** Add to agents: `skill place <name>`, into every agent. */
export const AddToAgents = ({ row }: { row: SkillRow }) => {
  const label = `place ${row.key}`;
  const pending = usePending(label);
  return (
    <ActionButton
      track="skill-banner.add-to-agents"
      label="Add to agents"
      pending={pending}
      onClick={() => {
        void agentx(["skill", "place", row.name], {
          label,
          success: (events) =>
            `Added ${row.name} skill to ${agentsWord(placedCount(events))}`,
        });
      }}
    />
  );
};

/** Adopt, for an unmanaged skill `skill import` can take over. */
export const Adopt = ({ row }: { row: SkillRow }) => {
  const pending = usePending(adoptLabel(row));
  return (
    <ActionButton
      track="skill-banner.import"
      label="Import"
      pending={pending}
      onClick={() => {
        void adopt(row);
      }}
    />
  );
};

/**
 * Use library version: `skill place <name> --to <configuration>`. When the CLI refuses because the
 * folder holds another version, the dialog asks before running it again with --force. A link of
 * the user's holds nothing, so --force replaces it at once.
 */
export const PutBack = ({
  row,
  placement,
  agent,
}: {
  row: SkillRow;
  placement: RowPlacement;
  agent: string;
}) => {
  const label = putBackLabel(row, placement);
  const pending = usePending(label);
  const [confirm, setConfirm] = useState(false);
  const putBack = async (force: boolean) => {
    const args = ["skill", "place", row.name, "--to", placement.configuration];
    const outcome = await agentx(force ? [...args, "--force"] : args, {
      label,
      success: `${agent} now uses ${row.name} from your library`,
    });
    if (
      !force &&
      outcome.exitCode === EXIT_CODES.refused &&
      holdsOtherContent(outcome.events)
    ) {
      // The dialog answers this refusal: the error toast would only repeat it.
      dismissToast();
      setConfirm(true);
    }
  };
  return (
    <>
      <ActionButton
        track="skill-banner.reconnect"
        label="Use library version"
        pending={pending}
        onClick={() => {
          void putBack(placement.linksTo !== undefined);
        }}
      />
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{`Replace ${agent}'s copy?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {`${agent}'s copy of ${row.name} is different from the one in your library. Replacing it deletes ${agent}'s changes.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <p className="type-technical text-text-caption m-0 break-all">
            {placement.path}
          </p>
          <AlertDialogFooter>
            <AlertDialogCancel asChild>
              <Button track="reconnect-dialog.cancel" variant="ghost">
                Cancel
              </Button>
            </AlertDialogCancel>
            <Button
              track="reconnect-dialog.replace"
              variant="danger"
              onClick={() => {
                setConfirm(false);
                void putBack(true);
              }}
            >
              Replace
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

/**
 * The confirm that Replace on an adoption's toast opens: adopting with --force deletes the files
 * of the folders listed.
 */
export const AdoptReplaceConfirm = () => {
  const request = useAdoptReplace((s) => s.request);
  const close = () => {
    useAdoptReplace.setState({ request: undefined });
  };
  const one = request?.paths.length === 1;
  return (
    <AlertDialog
      open={request !== undefined}
      onOpenChange={(open) => {
        if (!open) {
          close();
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {one ? "Replace this folder?" : "Replace these folders?"}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {`${one ? "It contains" : "They contain"} files that differ from ${request?.row.name ?? ""} in your library. Importing the skill replaces ${one ? "it" : "them"}, and deletes those files.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {request?.paths.map((path) => (
          <p
            key={path}
            className="type-technical text-text-caption m-0 break-all"
          >
            {path}
          </p>
        ))}
        <AlertDialogFooter>
          <AlertDialogCancel asChild>
            <Button track="adopt-replace-dialog.cancel" variant="ghost">
              Cancel
            </Button>
          </AlertDialogCancel>
          <Button
            track="adopt-replace-dialog.replace"
            variant="danger"
            onClick={() => {
              close();
              if (request !== undefined) {
                void adopt(request.row, true);
              }
            }}
          >
            Replace
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

/** Add source: `source add <url>`, which ends the skill's "source removed" state. */
export const AddSource = ({ source }: { source: string }) => {
  const pending = usePending(addSourceLabel(source));
  return (
    <ActionButton
      track="skill-banner.add-source"
      label="Add source"
      pending={pending}
      onClick={() => {
        void agentx(["source", "add", source], {
          label: addSourceLabel(source),
          success: `Added ${shortSource(source)} source`,
        });
      }}
    />
  );
};

/** What the toast after Relink says, from the result's summary: linked, or restored. */
export const relinkedText = (
  name: string,
  folder: string,
  events: readonly CliEvent[]
) => {
  const summary = events.find((e) => e.type === "result")?.summary ?? "";
  if (summary.startsWith("restored ")) {
    return `Restored ${name} skill in ${folder}`;
  }
  if (summary.startsWith(`${name}'s skill folder is already `)) {
    return `${name} skill is already in ${folder}`;
  }
  return `Relinked ${name} skill to ${folder}`;
};

/**
 * Relink…: picks the folder in the open dialog, starting beside where the folder was, then runs
 * `skill relink <name> <folder>`. A refusal shows as an error toast.
 */
export const Relink = ({ row }: { row: SkillRow }) => {
  const label = `relink ${row.key}`;
  const pending = usePending(label);
  const was = row.entry?.skill_folder;
  return (
    <ActionButton
      track="skill-banner.relink"
      label="Relink…"
      pending={pending}
      onClick={() => {
        void (async () => {
          const folder = await pickFolder(
            `Relink ${row.name}`,
            was === undefined ? undefined : parentFolder(was)
          );
          if (folder === null) {
            return;
          }
          await agentx(["skill", "relink", row.name, folder], {
            keep: [row.name],
            label,
            success: (events) => relinkedText(row.name, folder, events),
          });
        })();
      }}
    />
  );
};

/** Open: selects the library skill `name`, which keeps the skill of the banner from being imported. */
export const OpenSkill = ({ name }: { name: string }) => (
  <Button
    track="skill-banner.open-skill"
    variant="ghost"
    size="sm"
    onClick={() => {
      openSkill(name);
    }}
  >
    {`Open ${name}`}
  </Button>
);

/** Update: `skill update <name>`, the primary action of an update's banner. */
export const UpdateButton = ({ row }: { row: SkillRow }) => {
  const pending = usePending(updateLabel(row.name));
  return (
    <MorphButton
      morph={pending}
      track="skill-banner.update"
      variant="primary"
      size="sm"
      disabled={pending}
      aria-busy={pending ? true : undefined}
      onClick={() => {
        void updateSkill(row);
      }}
    >
      {pending && <Spinner />}
      Update
    </MorphButton>
  );
};

/**
 * See changes: opens the What's new sheet of the skill's update, beside Update on an update's
 * banner. The sheet reads what the update changes and names its two versions, by date where the
 * CLI dates them.
 */
export const SeeChanges = ({ row }: { row: SkillRow }) => {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const { update } = row;
  if (update === undefined) {
    return null;
  }
  return (
    <>
      <Button
        track="skill-banner.see-changes"
        ref={button}
        variant="ghost"
        size="sm"
        onClick={() => {
          setOpen(true);
        }}
      >
        See changes
      </Button>
      <UpdateSheet
        update={update}
        versions={updateVersions(update)}
        open={open}
        onOpenChange={setOpen}
        onCloseAutoFocus={(e) => {
          // The sheet has no trigger: the focus goes back to See changes.
          e.preventDefault();
          button.current?.focus();
        }}
      />
    </>
  );
};

/** Shows `<checkout>/<name>` in Finder, or the checkout when it holds no folder of that name. */
const revealMergeFolder = async (checkout: string, name: string) => {
  if (!(await revealIfThere(`${checkout}/${name}`))) {
    await revealInFinder(checkout);
  }
};

/** Which banner action of a pending merge runs, by skill, so only that control shows it pending. */
type MergeAction = "apply";
const useMergeAction = create<Partial<Record<string, MergeAction>>>(() => ({}));

const runMergeAction = async (
  name: string,
  action: MergeAction,
  run: () => Promise<unknown>
) => {
  useMergeAction.setState({ [name]: action });
  try {
    await run();
  } finally {
    useMergeAction.setState({ [name]: undefined });
  }
};

/** Whether the update command of the skill called name runs, and whether `action` started it. */
const useMergePending = (name: string, action: MergeAction) => {
  const pending = usePending(updateLabel(name));
  const running = useMergeAction((s) => s[name]) === action;
  return { busy: pending && running, pending };
};

/**
 * More on a pending merge, for merging by hand: Show merge folder shows the skill's folder in the
 * checkout of the merge, `<agentx home>/merges/<name>`, in Finder. That folder is named after the
 * skill's folder in the source, which is the skill's name but for a skill at a repository's root
 * or one named otherwise: then the checkout itself is shown. Apply merge runs
 * `skill update <name> --continue`, which applies the merge with the files as the user left them;
 * a file still holding a conflict marker is refused, and the runner's toast names it.
 */
export const MergeMenu = ({ row }: { row: SkillRow }) => {
  const home = useAppStore((s) => s.inventory?.machine.home);
  const { busy, pending } = useMergePending(row.name, "apply");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          track="skill-banner.merge-menu"
          aria-label="Merge by hand"
          disabled={pending}
          aria-busy={busy ? true : undefined}
        >
          {busy ? <Spinner /> : <MoreIcon />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem
          track="skill-banner.show-merge-folder"
          disabled={home === undefined}
          onSelect={() => {
            if (home !== undefined) {
              void revealMergeFolder(`${home}/merges/${row.name}`, row.name);
            }
          }}
        >
          <span className="type-body text-text-primary">Show merge folder</span>
        </DropdownMenuItem>
        <DropdownMenuItem
          track="skill-banner.apply-merge"
          onSelect={() => {
            void runMergeAction(row.name, "apply", async () => {
              await settleMerge(row, ["--continue"]);
            });
          }}
        >
          <span className="type-body text-text-primary">Apply merge</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

/**
 * Resolve: opens the merge dialog of a pending merge, which reads its files from the skill's
 * `skill show`, the read the detail pane already holds.
 */
export const ResolveMerge = ({ row }: { row: SkillRow }) => {
  const [open, setOpen] = useState(false);
  const pending = usePending(updateLabel(row.name));
  const read = useAppStore((s) => s.skillReads[row.key]);
  return (
    <>
      <Button
        track="skill-banner.resolve"
        variant="primary"
        size="sm"
        disabled={pending}
        onClick={() => {
          setOpen(true);
        }}
      >
        Resolve
      </Button>
      <MergeDialog
        row={row}
        read={read}
        open={open}
        onOpenChange={stopOnClose([updateLabel(row.name)], setOpen)}
      />
    </>
  );
};
