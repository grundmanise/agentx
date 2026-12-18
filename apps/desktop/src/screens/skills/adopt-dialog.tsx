// The import dialog: the unmanaged skills one run imports, then how the run went (`adopt.ts`). It
// changes only between three phases, over one list: the skills grouped by where they come from,
// open, then the ones `skill import` cannot take. While the run goes, the list stays as it is and
// the footer's left side counts the skills over a bar. Once it ended, each group counts what it
// imported and its mark says whether all, none or some of its skills were imported; each skill
// is marked imported or not, with why under the ones that failed. A group keeps the open state it
// had. The dialog keeps its size through the three phases, and its one button its width. Nothing
// closes it while the run goes; Done closes it after.
//
// Folders dropped on the window open the same dialog on what adding them would do
// (`DropImportDialog`): the dropped folders while the CLI reads them, then the skills Add would
// add, grouped by what becomes of their folders, and the folders it would not add, with why.
// Cancel forgets them; Add runs the import, which the dialog follows from its second phase.
import { useRef, useState } from "react";
import type { ReactNode } from "react";

import type { FolderImportAction } from "#/cli/events.gen.ts";
import { AlertTriangleIcon } from "#/components/icons/alert-triangle.tsx";
import { CheckIcon } from "#/components/icons/check.tsx";
import { CloseIcon } from "#/components/icons/close.tsx";
import { InfoIcon } from "#/components/icons/info.tsx";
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
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogStatus,
  DialogTitle,
} from "#/components/ui/dialog.tsx";
import { Progress } from "#/components/ui/progress.tsx";
import { Spinner } from "#/components/ui/spinner.tsx";
import { escapeControls } from "#/lib/control-chars.ts";
import { plural } from "#/lib/plural.ts";
import { problemSentence } from "#/lib/problem-text.ts";
import {
  addFolders,
  dismissAdoptRun,
  doneShare,
  importAll,
  progressText,
  stopAdoptRun,
  summaryText,
  useAdoptRun,
} from "#/screens/skills/adopt.ts";
import type { ImportRun } from "#/screens/skills/adopt.ts";
import {
  ORIGINS,
  importPlan,
  originName,
} from "#/screens/skills/import-plan.ts";
import type {
  Failed,
  ImportPlan,
  ImportSkill,
} from "#/screens/skills/import-plan.ts";
import { useSkillRows } from "#/screens/skills/rows.ts";
import { useAppStore } from "#/store/store.ts";

const ROW = `pl-subgroup-indent relative flex min-w-0 py-1.5 pr-2 ${LIST_GUIDE}`;
const FLAT_ROW = "flex min-w-0 py-1.5 pr-2";

const Imported = ({ label = "Imported" }: { label?: string }) => (
  <span aria-label={label} title={label} className="text-tone-primary-fg flex">
    <CheckIcon size="sm" />
  </span>
);

const NotImported = ({ label = "Not imported" }: { label?: string }) => (
  <span aria-label={label} title={label} className="text-tone-danger-fg flex">
    <CloseIcon size="sm" />
  </span>
);

const SomeImported = () => (
  <span
    aria-label="Some not imported"
    title="Some not imported"
    className="text-tone-attention-fg flex"
  >
    <AlertTriangleIcon size="sm" />
  </span>
);

/** Why a skill was not imported. The row shows its source, so the words leave it out. */
const whyOf = (failed: Failed) => {
  if (failed.kind === "removed") {
    return "No longer in source";
  }
  if (failed.kind === "source") {
    return "Couldn't reach source";
  }
  return failed.reason;
};

/** The note under a skill the import names after its SKILL.md: before it, or once it imported it. */
const renameNote = (as: string, done: boolean) =>
  `Skill folder ${done ? "renamed" : "will be renamed"} to "${escapeControls(as)}" to match its SKILL.md name`;

/** The note under a skill whose SKILL.md gives a name another skill has. */
const takenNote = (taken: string) =>
  `Keeps its folder name: "${escapeControls(taken)}" is already taken`;

/** The note under a skill whose folder moves into `to`: before it, or once it moved. */
const moveNote = (to: string, done: boolean) =>
  `Skill folder ${done ? "moved" : "will be moved"} to ${escapeControls(to)}`;

/** The notes under a skill about its folder and its name, once the run imported it, or before. */
const folderNotes = (skill: ImportSkill, done: boolean) => [
  ...(skill.movesTo === undefined ? [] : [moveNote(skill.movesTo, done)]),
  ...(skill.as === undefined ? [] : [renameNote(skill.as, done)]),
  ...(skill.as === undefined && skill.taken !== undefined
    ? [takenNote(skill.taken)]
    : []),
];

/** What a row says under its name before the run ends: where it installs from, its folder and name. */
const plannedDetails = (skill: ImportSkill) => [
  ...(skill.how === undefined ? [] : [skill.how]),
  ...folderNotes(skill, false),
];

/**
 * One skill: its mark once the run ended, its name, where it is from at the right end, and under
 * them why it failed, or the lines of `details`: where a dropped folder goes, and the name the
 * import gives it.
 */
const Row = ({
  skill,
  mark,
  why,
  details,
  flat = false,
}: {
  skill: ImportSkill;
  mark?: ReactNode;
  why?: string;
  details?: string[];
  /** In no group, so with no indent or guide line. */
  flat?: boolean;
}) => (
  <li className={flat ? FLAT_ROW : ROW}>
    <span className="pl-row-left flex min-w-0 flex-1 items-start gap-2">
      {mark !== undefined && (
        <span className="flex h-6 flex-none items-center">{mark}</span>
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        {/* As tall as the mark, so a row keeps its height when the run marks it. */}
        <span className="flex min-h-6 min-w-0 items-center gap-3">
          <span className="type-body text-text-primary min-w-0 flex-1 truncate">
            {escapeControls(skill.name)}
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
        {why === undefined &&
          details?.map((line) => (
            <span key={line} className="type-secondary text-text-hint truncate">
              {line}
            </span>
          ))}
      </span>
    </span>
  </li>
);

/** A group of the list, open as it starts, with a mark before its caption. */
const Group = ({
  label,
  count,
  icon,
  children,
}: {
  label: string;
  count: number | string;
  icon?: ReactNode;
  children: ReactNode;
}) => {
  const [open, setOpen] = useState(true);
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

/** The mark of a group once the run ended: all of its skills imported, none, or some. */
const groupMark = (imported: number, total: number) => {
  if (imported === total) {
    return <Imported label="All imported" />;
  }
  return imported === 0 ? (
    <NotImported label="None imported" />
  ) : (
    <SomeImported />
  );
};

/** One group of the list: its skills, under a caption. */
interface ListGroup {
  key: string;
  /** None for the skills nothing special happens to, listed first with no header. */
  label?: string;
  skills: ImportSkill[];
  /** The group's first row says that custom edits to its skills will be lost. */
  editsLost?: boolean;
}

/** What adding dropped folders does with them, each a group, in this order: the first, no header. */
const ACTIONS: [FolderImportAction[], string | undefined][] = [
  [["keep", "move"], undefined],
  [["install"], "Install from source"],
  [["place"], "Replace with installed skill"],
];

/**
 * The groups of the list: the skills by where they come from; for dropped folders, the folders
 * while the CLI reads them, then the skills by what becomes of their folders.
 */
const groupsOf = (plan: ImportPlan, dropped: boolean): ListGroup[] => {
  if (!dropped) {
    return ORIGINS.map((origin) => ({
      editsLost: origin === "vercel" || origin === "skillshare",
      key: origin,
      label: originName(origin),
      skills: plan.skills.filter((s) => s.origin === origin),
    }));
  }
  if (plan.skills.some((s) => s.action === undefined)) {
    return [{ key: "folders", skills: plan.skills }];
  }
  return ACTIONS.map(([actions, label]) => ({
    key: actions.join(","),
    skills: plan.skills.filter(
      (s) => s.action !== undefined && actions.includes(s.action)
    ),
    ...(label === undefined ? {} : { label }),
  }));
};

/** A row's key: a dropped folder's path, as two folders may share a name. */
const keyOf = (skill: ImportSkill) => skill.folder ?? skill.name;

/**
 * The skills in their groups, then the ones `skill import` cannot take, each with why.
 * Once the run ended, each skill and group is marked, and every skill left out failed.
 */
const Skills = ({
  plan,
  run,
  dropped,
}: {
  plan: ImportPlan;
  run?: ImportRun;
  dropped: boolean;
}) => {
  const results = run?.phase === "ended" ? run.results : undefined;
  return (
    <>
      {groupsOf(plan, dropped).map(({ key, label, skills, editsLost }) => {
        if (skills.length === 0) {
          return null;
        }
        const flat = label === undefined;
        const imported = new Map(results?.imported.map((s) => [s.name, s]));
        const failed = new Map(results?.failed.map((f) => [f.name, f]));
        const rows = skills.map((skill) => {
          if (results === undefined) {
            return (
              <Row
                key={keyOf(skill)}
                skill={skill}
                flat={flat}
                details={plannedDetails(skill)}
              />
            );
          }
          const failure = failed.get(skill.name);
          if (failure !== undefined) {
            return (
              <Row
                key={keyOf(skill)}
                skill={skill}
                flat={flat}
                mark={<NotImported />}
                why={whyOf(failure)}
              />
            );
          }
          const landed = imported.get(skill.name);
          return (
            <Row
              key={keyOf(skill)}
              skill={skill}
              flat={flat}
              mark={landed === undefined ? undefined : <Imported />}
              {...(landed === undefined
                ? {}
                : { details: folderNotes(landed, true) })}
            />
          );
        });
        if (flat) {
          return (
            <ul key={key} className="m-0 flex list-none flex-col p-0">
              {rows}
            </ul>
          );
        }
        if (results === undefined) {
          return (
            <Group key={key} label={label} count={skills.length}>
              {editsLost === true && (
                <li className={ROW}>
                  <span className="type-secondary text-text-hint pl-row-left flex items-center gap-2">
                    <InfoIcon size="sm" />
                    Custom edits to these skills will be lost.
                  </span>
                </li>
              )}
              {rows}
            </Group>
          );
        }
        const done = skills.filter((s) => imported.has(s.name)).length;
        return (
          <Group
            key={key}
            label={label}
            count={`${done} of ${skills.length}`}
            icon={groupMark(done, skills.length)}
          >
            {rows}
          </Group>
        );
      })}
      {plan.leftOut.length > 0 && (
        <Group
          label={dropped ? "Can't be added" : "Can't be imported"}
          count={plan.leftOut.length}
        >
          {plan.leftOut.map((skill) => (
            <Row key={keyOf(skill)} skill={skill} why={skill.why} />
          ))}
        </Group>
      )}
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
          step={total === 0 ? 0 : 1 / total}
          {...(ended
            ? {
                succeeded:
                  total === 0 ? 0 : (run.results?.imported.length ?? 0) / total,
              }
            : {})}
        />
      </span>
    </DialogStatus>
  );
};

/** The label of the button of the dialog of dropped folders, see `DropFooter`. */
const dropButtonOf = (run: ImportRun, nothing: boolean) => {
  if (nothing) {
    return "Close";
  }
  if (run.phase === "previewing") {
    return "Add";
  }
  return run.phase === "previewed" || run.phase === "running"
    ? `Add ${plural(run.plan.skills.length, "skill")}`
    : "Done";
};

/**
 * The footer of the dialog of dropped folders. While the CLI reads them: Cancel, and Add waiting
 * on it. Then Cancel and Add with the count of skills it adds, or Close alone when it adds none.
 * While Add runs, its count and bar, and Add waiting on it; once it ended, Done. The one button
 * morphs from each label to the next.
 */
const DropFooter = ({ run, close }: { run: ImportRun; close: () => void }) => {
  const { phase } = run;
  const nothing =
    phase === "previewed" &&
    (run.plan.skills.length === 0 || run.failure !== undefined);
  const busy = phase === "previewing" || phase === "running";
  const asking = phase === "previewing" || (phase === "previewed" && !nothing);
  const label = dropButtonOf(run, nothing);
  return (
    <DialogFooter>
      {phase === "previewing" && <DialogStatus>Collecting skills</DialogStatus>}
      {(phase === "running" || phase === "ended") && <RunStatus run={run} />}
      {asking && (
        <Button
          track="adopt-dialog.cancel"
          variant="ghost"
          onClick={() => {
            stopAdoptRun();
            close();
          }}
        >
          Cancel
        </Button>
      )}
      <MorphButton
        morph={label}
        track={asking ? "adopt-dialog.add" : "adopt-dialog.done"}
        variant={nothing ? "secondary" : "primary"}
        size="dialog-cta"
        disabled={busy}
        aria-busy={busy ? true : undefined}
        onClick={() => {
          if (asking) {
            void addFolders();
          } else {
            close();
          }
        }}
      >
        {busy && <Spinner />}
        {label}
      </MorphButton>
    </DialogFooter>
  );
};

/** The footer of the import dialog over every unmanaged skill: its run's status, then Import or Done. */
const ImportFooter = ({
  run,
  plan,
  close,
}: {
  run: ImportRun | undefined;
  plan: ImportPlan;
  close: () => void;
}) => {
  const running = run?.phase === "running";
  return (
    <DialogFooter>
      {run !== undefined && run.phase !== "failed" && <RunStatus run={run} />}
      <Button
        track={
          run === undefined || running
            ? "adopt-dialog.import"
            : "adopt-dialog.done"
        }
        variant="primary"
        size="dialog-cta"
        disabled={running || (run === undefined && plan.skills.length === 0)}
        aria-busy={running ? true : undefined}
        onClick={() => {
          if (run === undefined) {
            void importAll(plan);
          } else {
            close();
          }
        }}
      >
        {running && <Spinner />}
        {run === undefined || running ? "Import" : "Done"}
      </Button>
    </DialogFooter>
  );
};

/** "Import 38 skills", or for dropped folders "Add to hub". */
const titleOf = (skills: number, dropped: boolean) =>
  dropped ? "Add to hub" : `Import ${plural(skills, "skill")}`;

/**
 * The import dialog over every unmanaged skill. Before the run it shows the inventory's skills;
 * from Import on, the run's, as they were then. With `dropped`, it is the dialog of a run of
 * folders dropped on the window, which starts at the run.
 */
export const AdoptDialog = ({
  open,
  onOpenChange,
  dropped = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dropped?: boolean;
}) => {
  const inventory = useAppStore((s) => s.inventory);
  const rows = useSkillRows();
  const any = useAdoptRun((s) => s.run);
  // A run of dropped folders is the drop dialog's, any other one this dialog's.
  const run = (any?.folders !== undefined) === dropped ? any : undefined;
  const plan = run?.plan ?? importPlan(rows, inventory);
  const running = run?.phase === "running";
  const title = titleOf(plan.skills.length, dropped);
  const content = useRef<HTMLDivElement>(null);
  const forget = () => {
    if (run !== undefined) {
      dismissAdoptRun();
    }
  };
  const close = () => {
    if (running) {
      return;
    }
    forget();
    onOpenChange(false);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          if (run !== undefined) {
            stopAdoptRun();
          }
          forget();
          onOpenChange(false);
        }
      }}
    >
      <DialogContent
        ref={content}
        overlay={dropped ? "drop" : "scrim"}
        aria-describedby={undefined}
        onOpenAutoFocus={(e) => {
          // A drop opens the dialog while the CLI reads the folders: the dialog takes the focus.
          if (dropped) {
            e.preventDefault();
            content.current?.focus();
          }
        }}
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
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <section
          aria-label="Skills"
          className="max-h-adopt-list -mx-3 flex min-h-0 flex-col gap-2 overflow-auto"
        >
          <Skills plan={plan} run={run} dropped={dropped} />
        </section>
        {run?.failure !== undefined && <ProblemText problem={run.failure} />}
        {dropped && run !== undefined ? (
          <DropFooter run={run} close={close} />
        ) : (
          <ImportFooter run={run} plan={plan} close={close} />
        )}
      </DialogContent>
    </Dialog>
  );
};

/** The dialog of folders dropped on the window: open from the drop until Cancel, Close or Done. */
export const DropImportDialog = () => {
  const open = useAdoptRun((s) => s.run?.folders !== undefined);
  return (
    <AdoptDialog
      dropped
      open={open}
      onOpenChange={() => {
        // Closing forgets the run, which closes the dialog.
      }}
    />
  );
};
