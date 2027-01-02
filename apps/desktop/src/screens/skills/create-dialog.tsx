// The Create skill dialog: a name and a one-line description, which `skill new` turns into a
// skill of this machine, placed in every agent (docs/help-center/cli/fork.mdx), and, once there is a set, the
// sets it goes into, the open one picked. The Skills header and the palette open it. Its Create selects the new skill once the inventory that follows
// lists it. With Open editor after creating a skill on (Settings, Editor), it then opens its
// SKILL.md in the editor the user chose; off, the Created toast offers Open editor. A name the CLI
// refuses (exit 6: taken, or outside the grammar) shows its message under Name.
import { useId, useState } from "react";

import { EXIT_CODES } from "#/cli/events.gen.ts";
import type { CliEvent } from "#/cli/events.gen.ts";
import { MorphButton } from "#/components/morph-button.tsx";
import { ProblemText } from "#/components/problem-text.tsx";
import { SetDot } from "#/components/set-tag.tsx";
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
import { Toggle } from "#/components/ui/toggle.tsx";
import { doctorRule, rewriteHint } from "#/lib/app-hint.ts";
import { useAppSettings } from "#/lib/app-settings.ts";
import { openInEditor } from "#/lib/editor.ts";
import { noResultOf } from "#/lib/problem-text.ts";
import {
  breaksSkillNameRule,
  isSkillName,
  SKILL_NAME_RULE,
  typedSkillName,
} from "#/lib/skill-name.ts";
import { cn } from "#/lib/utils.ts";
import { openSkill } from "#/screens/skills/open.ts";
import { useOpenSet, useSets } from "#/screens/skills/sets.ts";
import { asOneUpdate, withUpdate } from "#/store/feed.ts";
import type { Outcome } from "#/store/runner.ts";
import { agentx, stopOnClose, usePending } from "#/store/runner.ts";
import type { Problem } from "#/store/store.ts";
import { useAppStore } from "#/store/store.ts";

/** The pending label of `skill new` from this dialog. */
export const CREATE_SKILL_LABEL = "create skill";

/**
 * The longest description `skill new` takes. The Agent Skills specification gives a description
 * 1 to 1024 characters; the CLI takes one line of at most 1024 bytes and has the last word.
 */
export const DESCRIPTION_LIMIT = 1024;

/** What a description says, as the field states it under itself. */
export const DESCRIPTION_HINT = `What it does and when to use it, in one or two sentences. Up to ${DESCRIPTION_LIMIT} characters.`;

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Whether a description is longer than the limit, counted in characters as people see them, not bytes. */
const overDescriptionLimit = (description: string) => {
  let count = 0;
  for (const _ of graphemes.segment(description.trim())) {
    count += 1;
    if (count > DESCRIPTION_LIMIT) {
      return true;
    }
  }
  return false;
};

/** Where a refusal shows: a refused name under Name, anything else under the fields. */
interface Refusal {
  field: "name" | "form";
  problem: Problem;
  /** The name typed when it was refused: it keeps its case when it starts the CLI's words. */
  name: string;
}

/** The `skill new` command line: the description only when one is given. */
const createArgs = (name: string, description: string) =>
  description === ""
    ? ["skill", "new", name]
    : ["skill", "new", name, "--description", description];

/**
 * What went wrong with the skill `name`, in the CLI's words, a hint that names a command put in
 * the app's words.
 */
const refusalOf = (outcome: Outcome, name: string): Refusal => {
  const error = outcome.events.find((e) => e.type === "error");
  const message =
    error?.message ??
    noResultOf(outcome) ??
    `agentx skill new exited with code ${outcome.exitCode ?? "none"}`;
  const hint = rewriteHint(error?.hint, [doctorRule]);
  return {
    field: outcome.exitCode === EXIT_CODES.refused ? "name" : "form",
    name,
    problem: hint === undefined ? { message } : { hint, message },
  };
};

/** The name of the skill `skill new` created, as its events say, else the name typed. */
const createdName = (events: CliEvent[], typed: string) =>
  events.find((e) => e.type === "library_skill")?.name ?? typed;

/** Opens the skill's SKILL.md in the editor the user chose, where the library says it is. */
const editSkill = (name: string) => {
  const library = useAppStore.getState().inventory?.machine.library;
  if (library !== undefined) {
    void openInEditor(`${library}/${name}/SKILL.md`);
  }
};

/** The sets there are, each a pill that is on while the new skill goes into it. */
const SetChoices = ({
  picked,
  onChange,
}: {
  picked: string[];
  onChange: (picked: string[]) => void;
}) => {
  const sets = useSets();
  return sets.length === 0 ? null : (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className="type-secondary text-text-secondary mb-2 p-0">
        Sets
      </legend>
      <div className="max-h-set-choices flex flex-wrap gap-1 overflow-y-auto">
        {sets.map(({ color, disabled, name }) => (
          <Toggle
            key={name}
            kind="choice-pill"
            track="create-dialog.set"
            title={name}
            pressed={picked.includes(name)}
            onPressedChange={(on) => {
              onChange(
                on ? [...picked, name] : picked.filter((s) => s !== name)
              );
            }}
          >
            <SetDot color={color} off={disabled} size="md" />
            <span
              className={cn(
                "max-w-set-choice truncate",
                disabled === true && "text-text-disabled"
              )}
            >
              {name}
            </span>
          </Toggle>
        ))}
      </div>
    </fieldset>
  );
};

/** The fields, what went wrong under them, and the buttons. Mounted while the dialog is open. */
const CreateSkillForm = ({ onClose }: { onClose: () => void }) => {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [refusal, setRefusal] = useState<Refusal | undefined>();
  const openSet = useOpenSet();
  const [picked, setPicked] = useState(
    openSet === undefined ? [] : [openSet.name]
  );
  const opens = useAppSettings((s) => s.preferences.open_after_create) ?? false;
  const pending = usePending(CREATE_SKILL_LABEL);
  const nameId = useId();
  const nameHintId = useId();
  const descriptionId = useId();
  const descriptionHintId = useId();
  const tooLong = overDescriptionLimit(description);
  const broken = breaksSkillNameRule(name);
  const nameRefused = refusal?.field === "name";

  const submit = async () => {
    if (
      pending ||
      !isSkillName(name) ||
      tooLong ||
      CREATE_SKILL_LABEL in useAppStore.getState().pending
    ) {
      return;
    }
    setRefusal(undefined);
    await asOneUpdate(async () => {
      const outcome = await agentx(createArgs(name, description.trim()), {
        action: opens
          ? undefined
          : (events) => ({
              label: "Open editor",
              onClick: () => {
                editSkill(createdName(events, name));
              },
              track: "toast.open-editor",
            }),
        label: CREATE_SKILL_LABEL,
        ownFailure: true,
        success: (events) => `Created ${createdName(events, name)} skill`,
      });
      if (outcome.exitCode !== EXIT_CODES.ok) {
        if (!outcome.cancelled) {
          withUpdate(() => {
            setRefusal(refusalOf(outcome, name));
          });
        }
        return;
      }
      const created = createdName(outcome.events, name);
      for (const set of picked) {
        // oxlint-disable-next-line no-await-in-loop -- one command at a time, in order
        await agentx(["set", "add", "--", set, created], {
          label: CREATE_SKILL_LABEL,
        });
      }
      withUpdate(() => {
        onClose();
        openSkill(created);
        if (opens) {
          editSkill(created);
        }
      });
    });
  };

  return (
    <form
      className="gap-dialog flex flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="gap-input-label flex flex-col">
        <label htmlFor={nameId} className="type-secondary text-text-secondary">
          Name
        </label>
        <Input
          id={nameId}
          autoFocus
          kind="mono"
          placeholder="my-skill"
          aria-describedby={nameHintId}
          aria-required
          aria-invalid={broken || nameRefused ? true : undefined}
          value={name}
          onChange={(e) => {
            setName(typedSkillName(e.currentTarget));
            if (nameRefused) {
              setRefusal(undefined);
            }
          }}
        />
        <div id={nameHintId}>
          {nameRefused ? (
            <ProblemText problem={refusal.problem} keep={[refusal.name]} />
          ) : (
            <p
              className={
                broken
                  ? "type-secondary text-tone-danger-fg m-0"
                  : "type-secondary text-text-hint m-0"
              }
            >
              {SKILL_NAME_RULE}
            </p>
          )}
        </div>
      </div>
      <div className="gap-input-label flex flex-col">
        <label
          htmlFor={descriptionId}
          className="type-secondary text-text-secondary"
        >
          Description
        </label>
        <Input
          id={descriptionId}
          placeholder="What the skill is for, in one line"
          aria-describedby={descriptionHintId}
          aria-invalid={tooLong ? true : undefined}
          value={description}
          onChange={(e) => {
            setDescription(e.target.value);
          }}
        />
        <p
          id={descriptionHintId}
          className={
            tooLong
              ? "type-secondary text-tone-danger-fg m-0"
              : "type-secondary text-text-hint m-0"
          }
        >
          {DESCRIPTION_HINT}
        </p>
        {refusal?.field === "form" && (
          <ProblemText problem={refusal.problem} keep={[refusal.name]} />
        )}
      </div>
      <SetChoices picked={picked} onChange={setPicked} />
      <DialogFooter>
        <DialogClose asChild>
          <Button track="create-dialog.cancel" variant="ghost">
            Cancel
          </Button>
        </DialogClose>
        <MorphButton
          morph={pending}
          track="create-dialog.create"
          type="submit"
          variant="primary"
          disabled={!isSkillName(name) || tooLong}
          aria-busy={pending ? true : undefined}
        >
          {pending && <Spinner />}
          Create
        </MorphButton>
      </DialogFooter>
    </form>
  );
};

/**
 * The Create skill dialog. The form is mounted while the dialog is open, so it opens clean each
 * time, with the Name field focused.
 */
export const CreateSkillDialog = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => (
  <Dialog
    open={open}
    onOpenChange={stopOnClose([CREATE_SKILL_LABEL], onOpenChange)}
  >
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Create skill</DialogTitle>
        <DialogDescription>Add a new skill to your agents</DialogDescription>
      </DialogHeader>
      <CreateSkillForm
        onClose={() => {
          onOpenChange(false);
        }}
      />
    </DialogContent>
  </Dialog>
);
