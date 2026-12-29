// The Rename dialog, for a skill of this machine or of a writable source. Rename in the detail pane's action row opens it.
// `RenameDialogs`, which the Skills screen mounts once, shows it, so it
// outlives the detail pane of the skill renamed, which leaves the inventory. Rename runs `skill
// rename <old> <new>`, and the renamed skill is selected by its new name, shown once the inventory
// that follows holds it. A refusal, such as a name another skill has (exit 6), keeps the dialog
// open with the CLI's message and its hint in the dialog's own words (`renameHint`); a change to
// the name clears it.
import { useEffect, useId, useRef, useState } from "react";
import { create } from "zustand";

import { EXIT_CODES } from "#/cli/events.gen.ts";
import { MorphButton } from "#/components/morph-button.tsx";
import { ProblemText } from "#/components/problem-text.tsx";
import { Button } from "#/components/ui/button.tsx";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "#/components/ui/dialog.tsx";
import { Input } from "#/components/ui/input.tsx";
import { Spinner } from "#/components/ui/spinner.tsx";
import { noResultOf } from "#/lib/problem-text.ts";
import {
  breaksSkillNameRule,
  isSkillName,
  SKILL_NAME_RULE,
  typedSkillName,
} from "#/lib/skill-name.ts";
import { openSkill } from "#/screens/skills/open.ts";
import { shortSource } from "#/screens/skills/projection.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import { directChangesDeclined } from "#/screens/skills/publish.ts";
import { renameArgs, renameHint } from "#/screens/skills/rename.ts";
import { agentx, stopOnClose, usePending } from "#/store/runner.ts";
import type { Outcome } from "#/store/runner.ts";
import type { Problem } from "#/store/store.ts";

/** The label of the Rename control for `row`: the runner's name for it. */
export const renameLabel = (row: SkillRow) => `rename ${row.key}`;

interface RenameState {
  /** The skill the Rename dialog is open for. */
  renaming?: SkillRow;
  /** False while the dialog closes: it keeps its skill until its close animation ends. */
  open: boolean;
}

const useRenameStore = create<RenameState>()(() => ({ open: false }));

/** Opens the Rename dialog for `row`. */
export const openRename = (row: SkillRow) => {
  useRenameStore.setState({ open: true, renaming: row });
};

const closeRename = () => {
  useRenameStore.setState({ open: false });
};

/** What the CLI said when it refused a rename: its message, and its hint in the dialog's words. */
const refusalOf = (outcome: Outcome): Problem => {
  const error = outcome.events.find((e) => e.type === "error");
  const message =
    error?.message ??
    noResultOf(outcome) ??
    `agentx skill rename exited with code ${outcome.exitCode ?? "none"}`;
  const hint = error === undefined ? undefined : renameHint(error);
  return hint === undefined ? { message } : { hint, message };
};

/** Rename, a secondary button in the detail pane's action row. */
export const RenameButton = ({ row }: { row: SkillRow }) => {
  const pending = usePending(renameLabel(row));
  return (
    <MorphButton
      morph={pending}
      track="skill-detail.rename"
      variant="secondary"
      size="sm"
      disabled={pending}
      aria-busy={pending ? true : undefined}
      onClick={() => {
        openRename(row);
      }}
    >
      {pending && <Spinner />}
      Rename
    </MorphButton>
  );
};

/** The Rename dialog's form, mounted while it is open for `row`, so it opens clean each time. */
const RenameForm = ({ row }: { row: SkillRow }) => {
  const [name, setName] = useState(row.name);
  const [refusal, setRefusal] = useState<Problem | undefined>();
  // Pending until the inventory that follows the command has arrived, refusal or not.
  const pending = usePending(renameLabel(row));
  const nameRef = useRef<HTMLInputElement>(null);
  const ruleId = useId();
  const ready = isSkillName(name) && name !== row.name;

  // The name is selected as the dialog opens, so typing replaces it.
  useEffect(() => {
    nameRef.current?.select();
  }, []);

  // Renames to `to`.
  const rename = async (to: string) => {
    const place = window.location.hash;
    const outcome = await agentx(renameArgs(row.name, to), {
      keep: [row.name, to],
      label: renameLabel(row),
      ownFailure: true,
      success: `Renamed ${row.name} skill to ${to}`,
    });
    if (outcome.exitCode === EXIT_CODES.ok) {
      closeRename();
      openSkill(to, { replace: window.location.hash === place });
      return;
    }
    // Exit 4 opens the skill whose merge is pending (src/store/runner.ts).
    if (outcome.exitCode === EXIT_CODES.pending_merge) {
      closeRename();
      return;
    }
    if (outcome.cancelled) {
      return;
    }
    setRefusal(directChangesDeclined(outcome) ?? refusalOf(outcome));
    nameRef.current?.select();
  };

  const submit = () => {
    if (pending || !ready) {
      return;
    }
    setRefusal(undefined);
    void rename(name);
  };

  return (
    <form
      className="gap-dialog flex flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="gap-input-label flex flex-col">
        <Input
          ref={nameRef}
          kind="mono"
          aria-label="Name"
          aria-invalid={breaksSkillNameRule(name) ? true : undefined}
          aria-describedby={breaksSkillNameRule(name) ? ruleId : undefined}
          value={name}
          disabled={pending}
          onChange={(e) => {
            setName(typedSkillName(e.currentTarget));
            setRefusal(undefined);
          }}
        />
        {breaksSkillNameRule(name) && (
          <p id={ruleId} className="type-secondary text-text-hint m-0">
            {`Use ${SKILL_NAME_RULE}`}
          </p>
        )}
        {refusal !== undefined && (
          <ProblemText problem={refusal} keep={[row.name, name]} />
        )}
      </div>
      <DialogFooter>
        <DialogClose asChild>
          <Button track="rename-dialog.cancel" variant="ghost">
            Cancel
          </Button>
        </DialogClose>
        <MorphButton
          morph={pending}
          track="rename-dialog.confirm"
          type="submit"
          variant="primary"
          disabled={pending || !ready}
          aria-busy={pending ? true : undefined}
        >
          {pending && <Spinner />}
          Rename
        </MorphButton>
      </DialogFooter>
    </form>
  );
};

/** "Rename {skill}?": the Name field, Cancel · Rename. */
const RenameDialog = ({ row, open }: { row: SkillRow; open: boolean }) => (
  <Dialog
    open={open}
    onOpenChange={stopOnClose([renameLabel(row)], (next) => {
      if (!next) {
        closeRename();
      }
    })}
  >
    <DialogContent>
      <DialogHeader showCloseButton={false}>
        <DialogTitle>{`Rename ${row.name}?`}</DialogTitle>
        <DialogDescription>
          {row.kind === "source"
            ? `It is renamed in ${shortSource(row.entry?.source ?? "")} too, and your agents will see it under the new name.`
            : "Your agents will see it under the new name."}
        </DialogDescription>
      </DialogHeader>
      <RenameForm row={row} />
    </DialogContent>
  </Dialog>
);

/** The Rename dialog while one is open, and while it closes. */
export const RenameDialogs = () => {
  const renaming = useRenameStore((s) => s.renaming);
  const open = useRenameStore((s) => s.open);
  return renaming === undefined ? null : (
    <RenameDialog key={renaming.key} row={renaming} open={open} />
  );
};
