// Publishing a skill (docs/help-center/cli/skill.mdx, "Publish a skill"): the Publish dialog, the
// banner button that opens it, and the toast each outcome of `skill publish` gives. A skill of this
// machine picks the writable source to publish to, the Default first, which the dialog can also set
// when there is none; with no writable source it offers Add source. A skill of a source goes to its
// source. The dialog shows the changed files from the detail pane's read of the skill (`skill
// show`), so it opens filled: the skill's edits, or, for a skill of this machine, every file but
// those git ignores, since the publish sends them all. Publish runs `skill publish <name>`, with
// `--to <source>` for a first publish and `--message <text>` with what What changed shows, if
// anything; the run's progress shows until it ends. The toast follows the `publish` event's outcome
// and the exit code; a failure the toast does not name keeps the runner's error toast, the CLI's
// message then its hint as one sentence-cased paragraph, the skill's name keeping its case, and the
// hint in the app's words where the CLI's names a command (`publishFailure` in publish.ts). The title
// bar's popover opens the same dialog to edit one of the skills it lists: Done in place of Publish
// keeps the source and the message for the publish of the popover, and runs nothing.
import { useEffect, useId, useState } from "react";

import { EXIT_CODES } from "#/cli/events.gen.ts";
import type { DiffEvent, ProgressEvent, Source } from "#/cli/events.gen.ts";
import { MorphButton } from "#/components/morph-button.tsx";
import { notify, notifySuccess } from "#/components/toast.tsx";
import { Button } from "#/components/ui/button.tsx";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogStatus,
  DialogTitle,
} from "#/components/ui/dialog.tsx";
import { Input } from "#/components/ui/input.tsx";
import { Spinner } from "#/components/ui/spinner.tsx";
import { Switch } from "#/components/ui/switch.tsx";
import { fileStatusLabels } from "#/screens/skills/files.tsx";
import { readVersionOf, shortSource } from "#/screens/skills/projection.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import {
  alreadyPublished,
  changedElsewhere,
  choosePublish,
  forgetPublishChoice,
  publishArgs,
  publishFailure,
} from "#/screens/skills/publish.ts";
import { SourceChoice } from "#/screens/skills/source-choice.tsx";
import {
  defaultSource,
  firstTarget,
  writableSources,
} from "#/screens/skills/writable.ts";
import type { PublishItem } from "#/screens/skills/writable.ts";
import { AddSourceDialog } from "#/screens/sources/add-source-dialog.tsx";
import { addSource } from "#/screens/sources/add-source.ts";
import { defaultArgs, defaultLabel } from "#/screens/sources/default.ts";
import { asOneUpdate } from "#/store/feed.ts";
import { loadSkill } from "#/store/loaders.ts";
import { agentx, stopOnClose, usePending } from "#/store/runner.ts";
import type { Outcome } from "#/store/runner.ts";
import { sourcesOf, useAppStore } from "#/store/store.ts";
import type { SkillRead } from "#/store/store.ts";

/** The label of the publish of `name`, for its pending state. */
export const publishLabel = (name: string) => `publish ${name}`;

const updateLabel = (name: string) => `update ${name}`;

/** Update: `skill update <name>`, which takes in what changed somewhere else. */
const update = (name: string) => {
  void agentx(["skill", "update", name], {
    label: updateLabel(name),
    success: `Updated ${name} skill`,
  });
};

/** What What changed says a publish does to a file, by its status in the `diff` event of the edit. */
const summaryVerbs: Record<DiffEvent["status"], string> = {
  added: "add",
  deleted: "delete",
  modified: "edit",
};

/** The file agentx writes in a published fork to name the skill it was forked from. */
const ORIGIN_FILE = ".agentx-origin.json";

/**
 * What What changed starts with, which the source's log shows among other skills' commits: "Add
 * {skill}" for a first publish, else the skill, what the commit does to its first two files, and how
 * many more it changes ("release-notes: edit SKILL.md, add examples.md and 3 more files").
 * It leaves out the file agentx writes in a fork. For a skill of a source it is empty while the
 * files are unread or none changed.
 */
export const changeSummary = ({ kind, name }: SkillRow, files: FilesState) => {
  if (kind === "machine") {
    return `Add ${name}`;
  }
  const diffs =
    files.kind === "read"
      ? files.diffs.filter((d) => d.path !== ORIGIN_FILE)
      : [];
  if (diffs.length === 0) {
    return "";
  }
  const said = diffs
    .slice(0, 2)
    .map((d) => `${summaryVerbs[d.status]} ${d.path}`);
  const more = diffs.length - 2;
  const text =
    more > 0
      ? `${said.join(", ")} and ${more === 1 ? "1 more file" : `${more} more files`}`
      : said.join(" and ");
  return `${name}: ${text}`;
};

/**
 * The toast of a publish that ended, when the outcome has one of its own. A failure with none
 * keeps the toast the runner showed.
 */
const reportPublish = (name: string, outcome: Outcome) => {
  const event = outcome.events.find(
    (e) => e.type === "publish" && e.name === name
  );
  const result = event?.type === "publish" ? event.outcome : undefined;
  if (event?.type === "publish" && result === "moved") {
    notify(
      changedElsewhere(name, event.source),
      {
        label: "Update",
        onClick: () => {
          update(name);
        },
        track: "publish-toast.update",
      },
      { kind: "warning" }
    );
    return;
  }
  // Nothing was sent: the skill already matches the published version, which is not a success.
  if (outcome.exitCode === EXIT_CODES.ok && result === "up to date") {
    notify(alreadyPublished(name));
    return;
  }
  if (outcome.exitCode === EXIT_CODES.ok) {
    notifySuccess(`Published ${name} skill`);
  }
};

/** What the run is doing, from its last `progress` event. */
const progressText = (name: string, progress: ProgressEvent | undefined) => {
  if (progress?.phase === "fetch" && progress.subject !== undefined) {
    return `Fetching ${shortSource(progress.subject)}…`;
  }
  return `Publishing ${name}…`;
};

/**
 * The files a publish sends, from the detail pane's read of the skill: its edits, or, with
 * `fresh`, every file of a skill of this machine, each new to the source. `reading` until the
 * read of this version of the skill is in.
 */
export type FilesState =
  | { kind: "reading" }
  | { kind: "read"; diffs: DiffEvent[]; fresh?: boolean }
  | { kind: "failed" };

const ChangedFiles = ({ files }: { files: FilesState }) => {
  if (files.kind === "reading") {
    return (
      <p className="type-secondary text-text-hint m-0">Reading the files…</p>
    );
  }
  if (files.kind === "failed") {
    return (
      <p className="type-secondary text-text-hint m-0">
        The changed files could not be read
      </p>
    );
  }
  if (files.diffs.length === 0) {
    return (
      <p className="type-secondary text-text-hint m-0">No changed files</p>
    );
  }
  return (
    <ul
      aria-label="Changed files"
      className="m-0 flex list-none flex-col gap-1.5 p-0"
    >
      {files.diffs.map((diff) => (
        <li key={diff.path} className="flex items-baseline gap-3">
          <span className="type-technical text-text-secondary min-w-0 flex-1 truncate">
            {diff.path}
          </span>
          <span className="type-technical-sm text-file-row-edited-label flex-none">
            {files.fresh === true ? "new" : fileStatusLabels[diff.status]}
          </span>
        </li>
      ))}
    </ul>
  );
};

/**
 * The files a publish of `row` would record, from `read`, the detail pane's read of it. The edits
 * of a skill of this machine compare it with the commit that created it, so a fresh fork reads as
 * unchanged: such a skill sends every file but those git ignores, each added.
 */
const changedOf = (row: SkillRow, read: SkillRead | undefined): FilesState => {
  if (read === undefined || read.version !== readVersionOf(row)) {
    return { kind: "reading" };
  }
  if (read.failed === true) {
    return { kind: "failed" };
  }
  if (row.kind !== "machine") {
    return { diffs: read.edits, kind: "read" };
  }
  const diffs = read.files.flatMap((file): DiffEvent[] =>
    file.ignored === true
      ? []
      : [
          {
            name: row.name,
            patch: "",
            path: file.path,
            schema_version: file.schema_version,
            status: "added",
            type: "diff",
          },
        ]
  );
  diffs.sort((a, b) => (a.path < b.path ? -1 : 1));
  return { diffs, fresh: true, kind: "read" };
};

/** The dialog's body, mounted while it is open, so that it starts clean each time. */
const PublishForm = ({
  row,
  files,
  sources,
  item,
  onClose,
}: {
  row: SkillRow;
  files: FilesState;
  /** The sources a first publish can go to; undefined for a skill that has its source. */
  sources: Source[] | undefined;
  /** What is set for the skill in the popover, when the form edits that. */
  item?: PublishItem;
  onClose: () => void;
}) => {
  const { name } = row;
  const fieldId = useId();
  const defaultId = useId();
  // Undefined until the user types: the field then shows the summary.
  const [typed, setTyped] = useState(
    item === undefined || item.message === "" ? undefined : item.message
  );
  const message = typed ?? changeSummary(row, files);
  const [progress, setProgress] = useState<ProgressEvent | undefined>();
  const pending = usePending(publishLabel(name));
  const [running, setRunning] = useState(false);
  const [to, setTo] = useState(
    sources === undefined
      ? undefined
      : (item?.target ?? firstTarget(sources))?.id
  );
  const [asDefault, setAsDefault] = useState(false);
  const noTarget = sources !== undefined && to === undefined;

  const publish = async () => {
    if (running || pending || noTarget) {
      return;
    }
    setRunning(true);
    setProgress(undefined);
    const outcome = await asOneUpdate(async () => {
      const ended = await agentx(publishArgs(name, { message, to }), {
        failure: (failed) => publishFailure(failed, row),
        keep: [name],
        label: publishLabel(name),
        onProgress: setProgress,
      });
      if (asDefault && to !== undefined && ended.exitCode === EXIT_CODES.ok) {
        const set = await agentx(defaultArgs(to), { label: defaultLabel(to) });
        return set.exitCode === EXIT_CODES.ok ? ended : undefined;
      }
      return ended;
    });
    // A toast replaces the one before it: this one the runner's own, and none the runner's when
    // only the default could not be set.
    if (outcome !== undefined) {
      reportPublish(name, outcome);
    }
    if (outcome?.exitCode === EXIT_CODES.ok) {
      forgetPublishChoice(name);
    }
    onClose();
  };

  const submit = () => {
    if (item === undefined) {
      void publish();
    } else if (!noTarget) {
      choosePublish(name, { checked: true, message, to });
      onClose();
    }
  };

  return (
    <form
      className="gap-dialog flex flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {sources !== undefined && (
        <div className="flex flex-col gap-3">
          <SourceChoice
            label="Publish to"
            sources={sources}
            value={to}
            disabled={running}
            track="publish-dialog.pick-source"
            onPick={setTo}
          />
          {item === undefined && defaultSource(sources) === undefined && (
            <label htmlFor={defaultId} className="flex items-center gap-3">
              <span className="type-body text-text-primary min-w-0 flex-1">
                Make this the default
              </span>
              <Switch
                track="publish-dialog.toggle-default"
                id={defaultId}
                aria-label="Make this the default"
                checked={asDefault}
                disabled={running}
                onCheckedChange={setAsDefault}
              />
            </label>
          )}
        </div>
      )}
      <div className="gap-input-label flex flex-col">
        <label htmlFor={fieldId} className="type-secondary text-text-secondary">
          What changed
        </label>
        <Input
          id={fieldId}
          autoFocus
          placeholder="Describe your changes"
          value={message}
          disabled={running}
          onChange={(e) => {
            setTyped(e.target.value);
          }}
        />
      </div>
      <section aria-label="Files" className="flex flex-col gap-2.5">
        <h3 className="type-caption text-text-primary m-0">Files</h3>
        <ChangedFiles files={files} />
      </section>
      <DialogFooter>
        {running && <DialogStatus>{progressText(name, progress)}</DialogStatus>}
        <DialogClose asChild>
          <Button track="publish-dialog.cancel" variant="ghost">
            Cancel
          </Button>
        </DialogClose>
        <MorphButton
          morph={running}
          track="publish-dialog.confirm"
          type="submit"
          variant="primary"
          disabled={running || noTarget}
          aria-busy={running ? true : undefined}
        >
          {running && <Spinner />}
          {item === undefined ? "Publish" : "Done"}
        </MorphButton>
      </DialogFooter>
    </form>
  );
};

/**
 * The Publish dialog. A skill of a source: "Publish changes" and the source they go to. A skill of
 * this machine: "Publish {skill}" and the sources to pick from, or, with none this machine can
 * write to, that and Add source. Then What changed, the files, Cancel · Publish.
 */
const PublishDialog = ({
  row,
  files,
  item,
  open,
  onOpenChange,
  onAddSource,
}: {
  row: SkillRow;
  files: FilesState;
  /** What is set for the skill in the popover, when the dialog edits that. */
  item?: PublishItem;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAddSource?: () => void;
}) => {
  const all = useAppStore(sourcesOf);
  const sources = row.kind === "machine" ? writableSources(all) : undefined;
  const close = stopOnClose([publishLabel(row.name)], onOpenChange);
  if (sources?.length === 0) {
    return (
      <Dialog open={open} onOpenChange={close}>
        <DialogContent>
          <DialogHeader showCloseButton={false}>
            <DialogTitle>{`Publish ${row.name}`}</DialogTitle>
            <DialogDescription>
              You have no source to publish to. Add one you can push to.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button track="publish-dialog.cancel" variant="ghost">
                Cancel
              </Button>
            </DialogClose>
            <Button
              track="publish-dialog.add-source"
              variant="primary"
              onClick={onAddSource}
            >
              Add source
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        {...(sources === undefined ? {} : { "aria-describedby": undefined })}
      >
        <DialogHeader showCloseButton={false}>
          <DialogTitle>
            {sources === undefined ? "Publish changes" : `Publish ${row.name}`}
          </DialogTitle>
          {sources === undefined && (
            <DialogDescription>
              {`The ${row.name} skill will be published to ${shortSource(row.entry?.source ?? "")}.`}
            </DialogDescription>
          )}
        </DialogHeader>
        <PublishForm
          row={row}
          files={files}
          sources={sources}
          item={item}
          onClose={() => {
            close(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
};

/**
 * The Publish dialog of a skill in the title bar's popover, open while it is mounted: Done keeps
 * what it holds for the popover's publish, and checks the skill.
 */
export const EditPublishDialog = ({
  item,
  onClose,
}: {
  item: PublishItem;
  onClose: () => void;
}) => {
  const { row } = item;
  const read = useAppStore((s) => s.skillReads[row.key]);
  const version = readVersionOf(row);
  useEffect(() => {
    void loadSkill(row.key, [row.name], version);
  }, [row.key, row.name, version]);
  return (
    <PublishDialog
      row={row}
      files={changedOf(row, read)}
      item={item}
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    />
  );
};

/**
 * A banner's Publish, which opens the Publish dialog. A source added from the dialog opens it again
 * once it is there.
 */
export const PublishButton = ({ row }: { row: SkillRow }) => {
  const [open, setOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const read = useAppStore((s) => s.skillReads[row.key]);
  const pending = usePending(publishLabel(row.name)) || adding;
  const add = async (typed: string) => {
    setAdding(true);
    const added = await addSource(typed);
    setAdding(false);
    if (added !== undefined) {
      setOpen(true);
    }
  };
  return (
    <>
      <MorphButton
        morph={pending}
        track="skill-banner.publish"
        variant="ghost"
        size="sm"
        disabled={pending}
        aria-busy={pending ? true : undefined}
        onClick={() => {
          setOpen(true);
        }}
      >
        {pending && <Spinner />}
        Publish
      </MorphButton>
      <PublishDialog
        row={row}
        files={changedOf(row, read)}
        open={open}
        onOpenChange={setOpen}
        onAddSource={() => {
          setOpen(false);
          setAddOpen(true);
        }}
      />
      <AddSourceDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        onAdd={(typed) => {
          void add(typed);
        }}
      />
    </>
  );
};
