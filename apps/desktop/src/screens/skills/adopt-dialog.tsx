// The import dialog: the unmanaged skills one run imports, then how the run went (`adopt.ts`). It
// changes only between three phases. Before the run, the skills are grouped by where they come
// from, folded, and the ones `skill import` cannot take are folded under them. While it runs, the
// list stays as it is and the footer's left side counts the skills over a bar. Once it ended, the
// imported skills come first, folded, then one open group for each reason a skill failed, and the
// bar shows how many were imported. While the run goes, only Cancel closes the dialog, and it
// stops the run; Done closes it after.
import { useState } from "react";
import type { ReactNode } from "react";

import { CheckIcon } from "#/components/icons/check.tsx";
import { CloseIcon } from "#/components/icons/close.tsx";
import { LIST_GUIDE } from "#/components/list-guide.ts";
import { MorphButton } from "#/components/morph-button.tsx";
import { ProblemText } from "#/components/problem-text.tsx";
import { SectionToggle } from "#/components/section-toggle.tsx";
import { Button } from "#/components/ui/button.tsx";
import {
  Collapsible,
  CollapsibleContent,
} from "#/components/ui/collapsible.tsx";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogStatus,
  DialogTitle,
} from "#/components/ui/dialog.tsx";
import { Progress } from "#/components/ui/progress.tsx";
import { Spinner } from "#/components/ui/spinner.tsx";
import { plural } from "#/lib/plural.ts";
import { problemSentence } from "#/lib/problem-text.ts";
import {
  FAIL_KINDS,
  ORIGINS,
  dismissAdoptRun,
  doneShare,
  importAll,
  importPlan,
  originName,
  progressText,
  stopAdoptRun,
  summaryText,
  useAdoptRun,
} from "#/screens/skills/adopt.ts";
import type {
  FailKind,
  ImportPlan,
  ImportRun,
  ImportScope,
  ImportSkill,
} from "#/screens/skills/adopt.ts";
import { useSkillRows } from "#/screens/skills/rows.ts";
import { useAppStore } from "#/store/store.ts";

/** The caption of each failure group. */
const failNames: Record<FailKind, string> = {
  other: "Couldn't import",
  removed: "No longer in source",
  source: "Couldn't reach source",
};

const ROW = `pl-subgroup-indent relative flex min-w-0 flex-col py-1 pr-2 ${LIST_GUIDE}`;

/** One skill: its name, where it is from at the right end, and why under them when it failed. */
const Row = ({ skill, why }: { skill: ImportSkill; why?: string }) => (
  <li className={ROW}>
    <span className="flex min-w-0 items-center gap-3">
      <span className="type-body text-text-primary min-w-0 flex-1 truncate">
        {skill.name}
      </span>
      <span className="type-technical-sm text-text-caption flex-none truncate">
        {skill.from}
      </span>
    </span>
    {why !== undefined && (
      <span className="type-secondary text-text-hint">
        {problemSentence({ message: why }, { keep: [skill.name] })}
      </span>
    )}
  </li>
);

/** A group of the list, folded or open as it starts, with a mark before its caption. */
const Group = ({
  label,
  count,
  icon,
  open: initial,
  children,
}: {
  label: string;
  count: number;
  icon?: ReactNode;
  open: boolean;
  children: ReactNode;
}) => {
  const [open, setOpen] = useState(initial);
  return (
    <Collapsible asChild open={open} onOpenChange={setOpen}>
      <section aria-label={label} className="flex flex-col">
        <SectionToggle
          track="adopt-dialog.toggle-group"
          label={label}
          count={count}
          icon={icon}
        />
        <CollapsibleContent asChild>
          <ul className="m-0 flex list-none flex-col p-0">{children}</ul>
        </CollapsibleContent>
      </section>
    </Collapsible>
  );
};

const Imported = () => (
  <span className="text-tone-primary-fg flex">
    <CheckIcon size="sm" />
  </span>
);

const NotImported = () => (
  <span className="text-tone-danger-fg flex">
    <CloseIcon size="sm" />
  </span>
);

/** The skills `skill import` cannot take, folded, each with why. */
const LeftOut = ({ plan }: { plan: ImportPlan }) =>
  plan.leftOut.length > 0 && (
    <Group
      label="Can't be imported"
      count={plan.leftOut.length}
      icon={<NotImported />}
      open={false}
    >
      {plan.leftOut.map((skill) => (
        <Row key={skill.name} skill={skill} why={skill.why} />
      ))}
    </Group>
  );

/** Before and while the run: the skills by where they come from, folded. */
const ByOrigin = ({ plan }: { plan: ImportPlan }) => (
  <>
    {ORIGINS.map((origin) => {
      const skills = plan.skills.filter((s) => s.origin === origin);
      return (
        skills.length > 0 && (
          <Group
            key={origin}
            label={originName(origin)}
            count={skills.length}
            open={false}
          >
            {origin !== "other" && (
              <li className={ROW}>
                <span className="type-secondary text-text-hint">
                  Custom edits to these skills will be lost.
                </span>
              </li>
            )}
            {skills.map((skill) => (
              <Row key={skill.name} skill={skill} />
            ))}
          </Group>
        )
      );
    })}
    <LeftOut plan={plan} />
  </>
);

/** Once the run ended: the imported skills, folded, then one open group for each reason. */
const Results = ({ run }: { run: ImportRun }) => {
  const imported = run.results?.imported ?? [];
  const failed = run.results?.failed ?? [];
  return (
    <>
      {imported.length > 0 && (
        <Group
          label="Imported"
          count={imported.length}
          icon={<Imported />}
          open={false}
        >
          {imported.map((skill) => (
            <Row key={skill.name} skill={skill} />
          ))}
        </Group>
      )}
      {FAIL_KINDS.map((kind) => {
        const skills = failed.filter((f) => f.kind === kind);
        return (
          skills.length > 0 && (
            <Group
              key={kind}
              label={failNames[kind]}
              count={skills.length}
              icon={<NotImported />}
              open
            >
              {skills.map((skill) => (
                <Row
                  key={skill.name}
                  skill={skill}
                  why={kind === "other" ? skill.reason : undefined}
                />
              ))}
            </Group>
          )
        );
      })}
      <LeftOut plan={run.plan} />
    </>
  );
};

/** The footer's left side once Import is pressed: the count, over the bar. */
const RunStatus = ({ run }: { run: ImportRun }) => {
  const ended = run.phase === "ended";
  const total = run.plan.skills.length;
  const text = ended ? summaryText(run) : progressText(run);
  return (
    <DialogStatus>
      <span className="flex min-w-0 flex-1 flex-col gap-2 pr-2">
        <span className="tabular-nums">{text}</span>
        <Progress
          label={text}
          value={doneShare(run)}
          {...(ended
            ? { succeeded: (run.results?.imported.length ?? 0) / total }
            : {})}
        />
      </span>
    </DialogStatus>
  );
};

/**
 * The import dialog over `scope`: every unmanaged skill, or the ones one tool recorded. Before the
 * run it shows the inventory's skills; from Import on, the run's, as they were then.
 */
export const AdoptDialog = ({
  scope,
  open,
  onOpenChange,
}: {
  scope: ImportScope;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const inventory = useAppStore((s) => s.inventory);
  const rows = useSkillRows();
  const run = useAdoptRun((s) => s.run);
  const plan = run?.plan ?? importPlan(rows, inventory, scope);
  const running = run?.phase === "running";
  const total = plan.skills.length;
  const close = () => {
    if (running) {
      return;
    }
    dismissAdoptRun();
    onOpenChange(false);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          stopAdoptRun();
          dismissAdoptRun();
          onOpenChange(false);
        }
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        onEscapeKeyDown={(e) => {
          if (running) {
            e.preventDefault();
          }
        }}
        onInteractOutside={(e) => {
          if (running) {
            e.preventDefault();
          }
        }}
      >
        <DialogHeader showCloseButton={false}>
          <DialogTitle>{`Import ${plural(total, "skill")}`}</DialogTitle>
        </DialogHeader>
        <section
          aria-label="Skills"
          className="max-h-adopt-list -mx-3 flex min-h-0 flex-col gap-1 overflow-auto"
        >
          {run?.phase === "ended" ? (
            <Results run={run} />
          ) : (
            <ByOrigin plan={plan} />
          )}
        </section>
        {run?.failure !== undefined && <ProblemText problem={run.failure} />}
        {run?.phase === "ended" &&
          run.warnings.map((warning) => (
            <p key={warning} className="type-notice text-tone-attention-fg m-0">
              {warning}
            </p>
          ))}
        <DialogFooter>
          {run !== undefined && run.phase !== "failed" && (
            <RunStatus run={run} />
          )}
          {run === undefined || running ? (
            <>
              <DialogClose asChild>
                <Button track="adopt-dialog.cancel" variant="ghost">
                  Cancel
                </Button>
              </DialogClose>
              <MorphButton
                morph={running}
                track="adopt-dialog.import"
                variant="primary"
                disabled={running || total === 0}
                aria-busy={running ? true : undefined}
                onClick={() => {
                  void importAll(scope, plan);
                }}
              >
                {running && <Spinner />}
                Import
              </MorphButton>
            </>
          ) : (
            <Button track="adopt-dialog.done" variant="primary" onClick={close}>
              Done
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
