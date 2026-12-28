// The History tab: every change of an agent's options and instructions that agentx knows of, newest
// first, with who made it. A change of an instructions file opens the lines it changed in place.
import { useId, useState } from "react";

import type {
  AgentChange,
  AgentEvent,
  AgentFileChange,
  AgentOptionValue,
  InstructionFile,
} from "#/cli/events.gen.ts";
import { CodePane, textPatch } from "#/components/code-pane.tsx";
import { Segmented } from "#/components/filter-controls.tsx";
import { ChevronIcon } from "#/components/icons/chevron.tsx";
import { Button } from "#/components/ui/button.tsx";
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
import { sameValue } from "#/screens/agents/options.ts";
import { Nothing, Pane } from "#/screens/agents/pane.tsx";
import { fileName, useShownPath } from "#/screens/agents/paths.ts";
import { ChangedValue, When, Who } from "#/screens/agents/who.tsx";
import { usePending } from "#/store/runner.ts";

type By = "everyone" | AgentChange["by"];

const filters: { label: string; value: By }[] = [
  { label: "Everyone", value: "everyone" },
  { label: "You", value: "you" },
  { label: "Outside", value: "outside" },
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

/** The text a change names; undefined when the history no longer has it. */
const textOf = (event: AgentEvent, name: string | undefined) => {
  if (name === undefined || name === ABSENT || name === AS_UNIVERSAL) {
    return "";
  }
  return event.history.texts[name];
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

/** The option a change is of, as it is now: one the file no longer has can still be put back. */
const optionOf = (event: AgentEvent, key: string): AgentOptionValue =>
  event.config?.options.find((o) => o.key === key) ?? {
    key,
    listed: false,
    type: "any",
  };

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
  key: string
): Way | undefined => {
  const option = optionOf(event, key);
  const latest = sameValue(brought, option.value);
  const value = latest ? old : brought;
  return event.config === null ||
    event.config.error !== undefined ||
    sameValue(value, option.value)
    ? undefined
    : {
        ...words(latest, "value"),
        label: optionLabel(event.id, key),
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
  return (
    <li className="group/row grid-cols-agent-change type-secondary hover:bg-table-row-hover grid min-h-12 items-center gap-x-5 gap-y-2 px-3 py-2">
      <When at={change.at} now={now} />
      <span className="flex min-w-0">
        <Who change={change} />
      </span>
      <span
        title={
          change.option === undefined
            ? shown(change.file)
            : `${change.option} in ${shown(change.file)}`
        }
        className="type-technical text-text-primary truncate"
      >
        {change.option ?? fileName(change.file)}
      </span>
      {change.option === undefined ? (
        <span className="flex min-w-0">
          <Button
            variant="plain"
            size="cell"
            track="agents.change-open"
            aria-expanded={open}
            onClick={() => {
              setOpen(!open);
            }}
          >
            <span className="type-secondary truncate">
              {fileChangeText(change)}
            </span>
            <span className={cn("flex", open ? "-rotate-90" : "rotate-90")}>
              <ChevronIcon size="2xs" />
            </span>
          </Button>
        </span>
      ) : (
        <ChangedValue change={change} />
      )}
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

const columns = ["When", "Who", "Option or file", "Change"];

export const HistoryTab = ({
  event,
  now,
}: {
  event: AgentEvent;
  now: number;
}) => {
  const label = useId();
  const [by, setBy] = useState<By>("everyone");
  const changes = event.history.changes.filter(
    (c) => by === "everyone" || c.by === by
  );
  if (event.history.changes.length === 0) {
    return <EmptyTab tab="history" title="No changes yet" />;
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="w-agent-filter">
        <span id={label} className="sr-only">
          Changes by
        </span>
        <Segmented<By>
          track="agents.history-by"
          labelledBy={label}
          options={filters}
          value={by}
          onChange={setBy}
        />
      </div>
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="grid-cols-agent-change border-shell-divider type-table-header text-table-header-text -mx-3 grid flex-none gap-x-5 border-b px-3 py-2">
          {columns.map((column) => (
            <span key={column}>{column}</span>
          ))}
        </div>
        <Pane>
          {changes.length === 0 ? (
            <Nothing>No changes</Nothing>
          ) : (
            <ul className="divide-shell-divider m-0 flex list-none flex-col divide-y p-0">
              {changes.map((change) => (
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
    </div>
  );
};
