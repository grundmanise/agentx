// Moving a skill of a writable source to another writable source: the menu at the end of the detail
// pane's action row and the Move dialog it opens. Move runs `skill move <name> --to <source>`. A
// refusal, such as a skill of that name in the other source, keeps the dialog open with the CLI's
// message and its hint in the dialog's own words; picking another source clears it.
import { useState } from "react";

import { EXIT_CODES } from "#/cli/events.gen.ts";
import type { Source } from "#/cli/events.gen.ts";
import { MoreIcon } from "#/components/icons/more.tsx";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu.tsx";
import { Spinner } from "#/components/ui/spinner.tsx";
import { againRule, doctorRule, withAppHint } from "#/lib/app-hint.ts";
import { shortSource } from "#/screens/skills/projection.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import { directChangesDeclined } from "#/screens/skills/publish.ts";
import { SourceChoice } from "#/screens/skills/source-choice.tsx";
import { agentx, problemOf, stopOnClose, usePending } from "#/store/runner.ts";
import type { Problem } from "#/store/store.ts";

/** The label of the move of `name`, for its pending state. */
const moveLabel = (name: string) => `move ${name}`;

/** `skill move <name> --to <source>`, the source by its id. */
const moveArgs = (name: string, to: string) => [
  "skill",
  "move",
  name,
  "--to",
  to,
];

/** The hints of `skill move` that name a command, in the dialog's words. */
const moveHintRules = [doctorRule, againRule("move again")];

/** The dialog's form, mounted while it is open, so that it opens clean each time. */
const MoveForm = ({
  row,
  targets,
  onClose,
}: {
  row: SkillRow;
  targets: Source[];
  onClose: () => void;
}) => {
  const { name } = row;
  const [to, setTo] = useState(
    targets.length === 1 ? targets[0]?.id : undefined
  );
  const [refusal, setRefusal] = useState<Problem | undefined>();
  const pending = usePending(moveLabel(name));

  const move = async () => {
    const target = targets.find((s) => s.id === to);
    if (pending || target === undefined) {
      return;
    }
    setRefusal(undefined);
    const args = moveArgs(name, target.id);
    const outcome = await agentx(args, {
      keep: [name],
      label: moveLabel(name),
      ownFailure: true,
      success: `Moved ${name} skill to ${shortSource(target.url)}`,
    });
    // Exit 4 opens the skill whose merge is pending (src/store/runner.ts).
    if (
      outcome.exitCode === EXIT_CODES.ok ||
      outcome.exitCode === EXIT_CODES.pending_merge
    ) {
      onClose();
    } else if (!outcome.cancelled) {
      setRefusal(
        directChangesDeclined(outcome) ??
          withAppHint(problemOf(args, outcome), moveHintRules)
      );
    }
  };

  return (
    <form
      className="gap-dialog flex flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        void move();
      }}
    >
      <div className="gap-input-label flex flex-col">
        <SourceChoice
          label="Move to"
          sources={targets}
          value={to}
          disabled={pending}
          track="move-dialog.pick-source"
          onPick={(id) => {
            setTo(id);
            setRefusal(undefined);
          }}
        />
        {refusal !== undefined && (
          <ProblemText problem={refusal} keep={[name]} />
        )}
      </div>
      <DialogFooter>
        <DialogClose asChild>
          <Button track="move-dialog.cancel" variant="ghost">
            Cancel
          </Button>
        </DialogClose>
        <MorphButton
          morph={pending}
          track="move-dialog.confirm"
          type="submit"
          variant="primary"
          disabled={pending || to === undefined}
          aria-busy={pending ? true : undefined}
        >
          {pending && <Spinner />}
          Move
        </MorphButton>
      </DialogFooter>
    </form>
  );
};

/** The menu of `row`, whose item opens the Move dialog; `targets` are the sources it can move to. */
export const MoveMenu = ({
  row,
  targets,
}: {
  row: SkillRow;
  targets: Source[];
}) => {
  const [open, setOpen] = useState(false);
  const pending = usePending(moveLabel(row.name));
  const close = stopOnClose([moveLabel(row.name)], setOpen);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            track="skill-detail.menu"
            aria-label="More actions"
            disabled={pending}
            aria-busy={pending ? true : undefined}
          >
            {pending ? <Spinner /> : <MoreIcon />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem
            track="skill-detail.move"
            onSelect={() => {
              setOpen(true);
            }}
          >
            <span className="type-body text-text-primary">
              Move to another source
            </span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={open} onOpenChange={close}>
        <DialogContent>
          <DialogHeader showCloseButton={false}>
            <DialogTitle>{`Move ${row.name}?`}</DialogTitle>
            <DialogDescription>
              {`It leaves ${shortSource(row.entry?.source ?? "")}, and people who installed it from there keep their copy without updates.`}
            </DialogDescription>
          </DialogHeader>
          <MoveForm
            row={row}
            targets={targets}
            onClose={() => {
              close(false);
            }}
          />
        </DialogContent>
      </Dialog>
    </>
  );
};
