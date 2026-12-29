// The History tab: every change of an agent's options and instructions that agentx knows of, newest
// first, with who made a change of an option. A change of an instructions file opens the lines it changed in place.
import { useMemo, useState } from "react";
import type { ReactNode } from "react";

import type {
  AgentChange,
  AgentEvent,
  AgentFileChange,
  InstructionFile,
} from "#/cli/events.gen.ts";
import {
  CodePane,
  lineChanges,
  linesOf,
  textPatch,
} from "#/components/code-pane.tsx";
import { FilterHead } from "#/components/filter-head.tsx";
import { ChevronIcon } from "#/components/icons/chevron.tsx";
import { SortHead } from "#/components/sort-head.tsx";
import { Button } from "#/components/ui/button.tsx";
import { sortRows, useTableSort } from "#/lib/table-sort.ts";
import type { Column } from "#/lib/table-sort.ts";
import { cn } from "#/lib/utils.ts";
import {
  ABSENT,
  AS_UNIVERSAL,
  fileLabel,
  optionLabel,
  saveOption,
  setUniversal,
  universalLabel,
  writeFile,
} from "#/screens/agents/edit.ts";
import { EmptyTab } from "#/screens/agents/empty-tab.tsx";
import { fileEdit } from "#/screens/agents/file-edit.ts";
import { nameOf, sameValue, valueAt } from "#/screens/agents/options.ts";
import { Nothing, Pane } from "#/screens/agents/pane.tsx";
import { fileName, useShownPath } from "#/screens/agents/paths.ts";
import { byText, ChangedValue, When, Who } from "#/screens/agents/who.tsx";
import { usePending } from "#/store/runner.ts";

type By = NonNullable<AgentChange["by"]>;

const filters: { label: string; value: By }[] = [
  { label: "You", value: "you" },
  { label: "Outside agentx", value: "outside" },
];

/** What a change of an instructions file did to it, in words. */
const fileChangeText = ({ old_text: old, new_text: now }: AgentFileChange) => {
  if (now === AS_UNIVERSAL) {
    return "Now leads to the universal instructions";
  }
  if (old === AS_UNIVERSAL) {
    return "No longer leads to the universal instructions";
  }
  if (old === ABSENT) {
    return "Created";
  }
  return now === ABSENT ? "Deleted" : "Edited";
};

/** What a change changed: an option, or a file as a whole. */
const whatOf = ({ file, option }: AgentFileChange) =>
  option === undefined ? fileName(file) : nameOf(option);

/** The text a change names; undefined when the history no longer has it. */
const textOf = (event: AgentEvent, name: string | undefined) => {
  if (name === undefined || name === ABSENT || name === AS_UNIVERSAL) {
    return "";
  }
  return event.history.texts[name];
};

/** How many of the sections an edit touched its row names. */
const SHOWN_SECTIONS = 3;

const editOf = (old: string, now: string) => {
  const [before, after] = [linesOf(old), linesOf(now)];
  return fileEdit(before, after, lineChanges(before, after));
};

/** What a change did to a file: how many lines came and went, over the sections they are in. */
const FileChange = ({
  event,
  change,
  name,
}: {
  event: AgentEvent;
  change: AgentFileChange;
  /** The file, with the mark that it opens. */
  name: ReactNode;
}) => {
  const old = textOf(event, change.old_text);
  const now = textOf(event, change.new_text);
  const edit = useMemo(
    () =>
      old === undefined || now === undefined ? undefined : editOf(old, now),
    [old, now]
  );
  const did = fileChangeText(change);
  const sections = edit?.sections ?? [];
  const more = sections.length - SHOWN_SECTIONS;
  return (
    <span className="flex max-w-full min-w-0 flex-col items-start gap-1">
      <span className="flex max-w-full items-center gap-2">
        {name}
        {edit !== undefined && (
          <span className="type-technical-sm flex flex-none gap-1.5">
            {edit.added > 0 && (
              <span className="text-tone-primary-fg">{`+${edit.added}`}</span>
            )}
            {edit.removed > 0 && (
              <span className="text-tone-danger-fg">{`−${edit.removed}`}</span>
            )}
          </span>
        )}
      </span>
      {(did !== "Edited" || edit === undefined || sections.length > 0) && (
        <span className="type-secondary text-text-hint max-w-full truncate">
          {did === "Edited" && sections.length > 0
            ? `${sections.slice(0, SHOWN_SECTIONS).join(", ")}${more > 0 ? ` and ${more} more` : ""}`
            : did}
        </span>
      )}
    </span>
  );
};

/** The lines a change of a file changed. */
const FileDiff = ({
  event,
  change,
}: {
  event: AgentEvent;
  change: AgentFileChange;
}) => {
  const old = textOf(event, change.old_text);
  const now = textOf(event, change.new_text);
  if (old === undefined || now === undefined) {
    return (
      <p className="text-text-hint m-0 px-3.5 py-3">
        agentx no longer keeps this text
      </p>
    );
  }
  const patch = textPatch(old, now);
  const name = fileName(change.file);
  return patch === "" ? (
    <p className="text-text-hint m-0 px-3.5 py-3">No lines changed</p>
  ) : (
    <CodePane path={name} label={`Changes of ${name}`} patch={patch} />
  );
};

/** The way back a change offers. */
interface Way {
  /** The label of the control the command belongs to. */
  label: string;
  /** "Undo" while the change is the last word, "Restore" once a later one followed it. */
  name: "Restore" | "Undo";
  title: string;
  run: () => Promise<unknown>;
}

const words = (latest: boolean, what: "text" | "value") =>
  latest
    ? ({
        name: "Undo",
        title: `Put back the ${what} from before this change`,
      } as const)
    : ({
        name: "Restore",
        title: `Go back to the ${what} this change brought`,
      } as const);

const optionWay = (
  event: AgentEvent,
  { old, new: brought }: AgentFileChange,
  path: string[]
): Way | undefined => {
  const option = { path, value: valueAt(event.config?.options ?? [], path) };
  const latest = sameValue(brought, option.value);
  const value = latest ? old : brought;
  return event.config === null ||
    event.config.error !== undefined ||
    sameValue(value, option.value)
    ? undefined
    : {
        ...words(latest, "value"),
        label: optionLabel(event.id, path),
        run: async () => await saveOption(event.id, option, value),
      };
};

const universalWay = (event: AgentEvent, on: boolean): Way | undefined =>
  event.universal?.changeable === true &&
  event.universal.replaces !== true &&
  event.universal.reads !== on
    ? {
        label: universalLabel(event.id),
        name: "Undo",
        run: async () => await setUniversal(event, on),
        title: on
          ? "Read the universal instructions again"
          : "Stop reading the universal instructions",
      }
    : undefined;

/**
 * How to take back a change that nothing followed, or to go back to one that a later one replaced,
 * so that neither drops a later change unsaid. Undefined when the app does not know what was there,
 * or it is there now.
 */
const wayOf = (
  event: AgentEvent,
  change: AgentFileChange,
  file: InstructionFile | undefined
): Way | undefined => {
  if (change.option !== undefined) {
    return optionWay(event, change, change.option);
  }
  const { new_text: now = ABSENT, old_text: old = ABSENT } = change;
  if (now === AS_UNIVERSAL || old === AS_UNIVERSAL) {
    const replaced = now === AS_UNIVERSAL && old !== ABSENT;
    return replaced ? undefined : universalWay(event, old === AS_UNIVERSAL);
  }
  const latest = now === file?.hash;
  const wanted = latest ? old : now;
  const text = event.history.texts[wanted];
  if (
    file === undefined ||
    file.error !== undefined ||
    text === undefined ||
    wanted === file.hash
  ) {
    return undefined;
  }
  return {
    ...words(latest, "text"),
    label: fileLabel(event.id, change.file),
    run: async () => await writeFile(event.id, file, text),
  };
};

const WayButton = ({ way }: { way: Way }) => {
  const pending = usePending(way.label);
  return (
    <Button
      variant="ghost"
      size="target"
      track={
        way.name === "Undo" ? "agents.change-undo" : "agents.change-restore"
      }
      title={way.title}
      disabled={pending}
      onClick={() => {
        void way.run();
      }}
    >
      {way.name}
    </Button>
  );
};

const ChangeRow = ({
  event,
  change,
  now,
}: {
  event: AgentEvent;
  change: AgentFileChange;
  now: number;
}) => {
  const [open, setOpen] = useState(false);
  const shown = useShownPath();
  const way = wayOf(
    event,
    change,
    event.instructions.find((f) => f.path === change.file)
  );
  const name = (
    <span
      title={
        change.option === undefined
          ? shown(change.file)
          : `${nameOf(change.option)} in ${shown(change.file)}`
      }
      className="type-technical text-text-primary max-w-full truncate"
    >
      {whatOf(change)}
    </span>
  );
  return (
    <li className="group/row grid-cols-agent-change type-secondary hover:bg-table-row-hover grid min-h-12 items-start gap-x-5 gap-y-2 px-3 py-2.5">
      {change.option === undefined ? (
        <Button
          variant="plain"
          size="cell"
          track="agents.change-open"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
          }}
        >
          <FileChange
            event={event}
            change={change}
            name={
              <span className="text-text-primary flex min-w-0 items-center gap-1.5">
                {name}
                <span className={cn("flex", open ? "-rotate-90" : "rotate-90")}>
                  <ChevronIcon size="2xs" />
                </span>
              </span>
            }
          />
        </Button>
      ) : (
        <span className="flex min-w-0 flex-col items-start gap-1">
          {name}
          <ChangedValue change={change} />
        </span>
      )}
      <span className="flex min-w-0">
        <Who change={change} />
      </span>
      <When at={change.at} now={now} />
      <span className="flex justify-end opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100">
        {way !== undefined && <WayButton way={way} />}
      </span>
      {open && (
        <div className="border-code-border rounded-textarea col-span-full min-w-0 overflow-hidden border">
          <FileDiff event={event} change={change} />
        </div>
      )}
    </li>
  );
};

const columns: Column<AgentFileChange>[] = [
  { by: whatOf, title: "Change" },
  { by: byText, title: "Who" },
  { by: ({ at }) => Date.parse(at), down: true, title: "When" },
];

export const HistoryTab = ({
  event,
  now,
}: {
  event: AgentEvent;
  now: number;
}) => {
  const [by, setBy] = useState<By[]>(["you", "outside"]);
  const { sort, onSort } = useTableSort("agent history", {
    column: "When",
    down: true,
  });
  const changes = event.history.changes.filter(
    (c) =>
      by.length === filters.length || (c.by !== undefined && by.includes(c.by))
  );
  if (event.history.changes.length === 0) {
    return <EmptyTab tab="history" title="No changes yet" />;
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="grid-cols-agent-change border-shell-divider -mx-3 grid flex-none gap-x-5 border-b px-3 py-2">
        {columns.map((column) => (
          <span key={column.title} className="flex min-w-0 items-center gap-2">
            <SortHead
              column={column}
              sort={sort}
              onSort={onSort}
              track="agents.sort-history"
            />
            {column.title === "Who" && (
              <FilterHead<By>
                title={column.title}
                options={filters}
                checked={by}
                onChange={setBy}
                track="agents.history-by"
              />
            )}
          </span>
        ))}
      </div>
      <Pane>
        {changes.length === 0 ? (
          <Nothing>No changes</Nothing>
        ) : (
          <ul className="divide-shell-divider m-0 flex list-none flex-col divide-y p-0">
            {sortRows(changes, columns, sort).map((change) => (
              <ChangeRow
                key={change.id}
                event={event}
                change={change}
                now={now}
              />
            ))}
          </ul>
        )}
      </Pane>
    </div>
  );
};
