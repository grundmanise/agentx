import { useState } from "react";

import type { AgentFileChange, AgentOptionValue } from "#/cli/events.gen.ts";
import { ChevronIcon } from "#/components/icons/chevron.tsx";
import { MoreIcon } from "#/components/icons/more.tsx";
import { RevealButton } from "#/components/reveal-button.tsx";
import { RowButton } from "#/components/row-button.tsx";
import { Button } from "#/components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu.tsx";
import { Switch } from "#/components/ui/switch.tsx";
import { useCovered } from "#/lib/hide-sensitive.ts";
import { cn } from "#/lib/utils.ts";
import {
  draftKey,
  draftOf,
  dropDraft,
  setDraft,
  useDraft,
} from "#/screens/agents/drafts.ts";
import { optionLabel, saveOption } from "#/screens/agents/edit.ts";
import { FieldValue, OptionEditor } from "#/screens/agents/option-editor.tsx";
import {
  OptionName,
  rowLine,
  UnderOption,
} from "#/screens/agents/option-name.tsx";
import {
  baseOf,
  editorOf,
  editText,
  nameOf,
  pathKey,
  sameValue,
  sizeText,
  valueText,
} from "#/screens/agents/options.ts";
import { ChangedValue, LastChange, When, Who } from "#/screens/agents/who.tsx";
import { usePending } from "#/store/runner.ts";

interface OptionProps {
  agent: string;
  option: AgentOptionValue;
}

/** What an option that its file does not set says: the agent's own default, when it is known. */
const unsetText = ({ default: standard }: AgentOptionValue) =>
  standard === undefined ? "Not set" : valueText(standard);

const SwitchValue = ({ agent, option }: OptionProps) => {
  const pending = usePending(optionLabel(agent, option.path));
  const { set } = option;
  return (
    <span className="flex items-center gap-2.5">
      <span className={cn("flex", !set && "opacity-50")}>
        <Switch
          aria-label={nameOf(option.path)}
          track="agents.option-switch"
          checked={set ? option.value === true : option.default === true}
          disabled={pending}
          aria-busy={pending}
          onCheckedChange={(on) => {
            void saveOption(agent, option, on);
          }}
        />
      </span>
      {!set && (
        <span className="text-text-caption">
          {option.default === undefined ? "Not set" : "Default"}
        </span>
      )}
    </span>
  );
};

/** The chevron of a value that opens something under it. */
const Opens = ({ open = false }: { open?: boolean }) => (
  <span
    className={cn("text-text-caption flex", open ? "-rotate-90" : "rotate-90")}
  >
    <ChevronIcon size="2xs" />
  </span>
);

const ValueText = ({
  option,
  text,
  covered = false,
}: {
  option: AgentOptionValue;
  text: string;
  covered?: boolean;
}) => (
  <span
    className={cn(
      "truncate",
      !option.set && "text-text-caption",
      covered && "text-covered"
    )}
  >
    {text}
  </span>
);

const ChoiceValue = ({ agent, option }: OptionProps) => {
  const pending = usePending(optionLabel(agent, option.path));
  return (
    <span className="-ml-2 flex min-w-0">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="value"
            size="value"
            track="agents.option-choices"
            aria-label={`${nameOf(option.path)}: ${option.set ? valueText(option.value) : unsetText(option)}`}
            disabled={pending}
            aria-busy={pending}
          >
            <ValueText
              option={option}
              text={option.set ? valueText(option.value) : unsetText(option)}
            />
            <Opens />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent placement="below-start">
          {(option.choices ?? []).map((choice) => (
            <DropdownMenuItem
              key={choice}
              track="agents.option-choose"
              onSelect={() => {
                if (choice !== option.value) {
                  void saveOption(agent, option, choice);
                }
              }}
            >
              <span
                className={cn(
                  "type-technical",
                  choice === option.value
                    ? "text-accent-primary"
                    : "text-text-primary"
                )}
              >
                {choice}
              </span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  );
};

/** A list, an object or a long text: its size, which opens its editor under the row. */
const LargeValue = ({
  agent,
  option,
  onOpen,
}: OptionProps & { onOpen: () => void }) => {
  const key = draftKey(agent, "option", pathKey(option.path));
  const open = useDraft(key) !== undefined;
  const { set } = option;
  const { covered, reveal } = useCovered(
    option.secret === true && typeof option.value === "string"
  );
  return (
    <span className="group/covered -ml-2 flex min-w-0 items-center">
      <Button
        variant="value"
        size="value"
        track="agents.option-edit"
        aria-label={`${nameOf(option.path)}: ${set ? sizeText(option.value) : "Not set"}`}
        aria-expanded={open}
        onClick={() => {
          if (!open) {
            setDraft(key, { base: baseOf(option), text: editText(option) });
            onOpen();
          } else if (draftOf(key)?.text === editText(option)) {
            dropDraft(key);
          }
        }}
      >
        <ValueText
          option={option}
          text={set ? sizeText(option.value) : "Not set"}
          covered={covered}
        />
        <Opens open={open} />
      </Button>
      {reveal !== undefined && (
        <RevealButton name={nameOf(option.path)} {...reveal} />
      )}
    </span>
  );
};

/** One option's changes under its row, newest first, each with a way back to its value. */
const OptionChanges = ({
  agent,
  option,
  changes,
  now,
}: OptionProps & { changes: AgentFileChange[]; now: number }) => {
  const pending = usePending(optionLabel(agent, option.path));
  return (
    <ul className="border-shell-divider divide-shell-divider rounded-textarea m-0 flex list-none flex-col divide-y border p-0">
      {changes.length === 0 && (
        <li className="text-text-hint px-3.5 py-3">
          No changes since agentx first read this file
        </li>
      )}
      {changes.map((change, i) => {
        // The newest one is taken back; an older one is gone back to.
        const latest = i === 0;
        const value = latest ? change.old : change.new;
        return (
          <li
            key={change.id}
            className="grid-cols-agent-option-change grid min-h-12 items-center gap-x-5 px-3.5 py-2"
          >
            <ChangedValue change={change} />
            <span className="flex min-w-0">
              <Who change={change} />
            </span>
            <When at={change.at} now={now} />
            {!sameValue(value, option.value) && (
              <Button
                variant="ghost"
                size="target"
                track={latest ? "agents.option-undo" : "agents.option-restore"}
                disabled={pending}
                onClick={() => {
                  void saveOption(agent, option, value);
                }}
              >
                {latest ? "Undo" : "Restore"}
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
};

const RowMenu = ({
  agent,
  option,
  value,
  onHistory,
}: OptionProps & {
  /** What the file has there, which Undo puts back. */
  value: unknown;
  onHistory?: () => void;
}) => (
  <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button
        variant="ghost"
        size="icon"
        track="agents.option-menu"
        aria-label={`More actions for ${nameOf(option.path)}`}
      >
        <MoreIcon />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent>
      {onHistory !== undefined && (
        <DropdownMenuItem track="agents.option-history" onSelect={onHistory}>
          <span className="type-body text-text-primary">History</span>
        </DropdownMenuItem>
      )}
      <DropdownMenuItem
        track="agents.option-reset"
        onSelect={() => {
          dropDraft(draftKey(agent, "option", pathKey(option.path)));
          void saveOption(agent, { path: option.path, value });
        }}
      >
        <span className="type-body text-text-primary">
          {option.listed ? "Reset to default" : "Remove"}
        </span>
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
);

/**
 * A group of options: its name, which opens and closes it, how many options are in it, and who
 * changed one of them last.
 */
export const GroupRow = ({
  agent,
  option,
  value,
  count,
  last,
  open,
  warns,
  now,
  onToggle,
}: OptionProps & {
  /** The group as the file has it. */
  value: unknown;
  /** How many options are in it, in words. */
  count: string;
  last?: AgentFileChange;
  open: boolean;
  /** Whether it, or while it is closed anything in it, goes against the schema. */
  warns: boolean;
  now: number;
  onToggle: () => void;
}) => (
  <li
    className={cn(
      "group/row grid-cols-agent-option type-secondary hover:bg-table-row-hover relative grid items-center gap-x-5 px-3 py-2.5",
      rowLine(option.path)
    )}
  >
    <OptionName option={option} warns={warns}>
      <RowButton
        kind="technical"
        name={option.path.at(-1) ?? ""}
        current={false}
        expanded={open}
        ring
        track="agents.option-group"
        onClick={onToggle}
      />
    </OptionName>
    <span className="text-text-caption flex min-w-0 items-center gap-1.5">
      <span className="truncate">{count}</span>
      <Opens open={open} />
    </span>
    {last === undefined ? <span /> : <LastChange change={last} now={now} />}
    <span className="relative flex justify-end opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 has-data-[state=open]:opacity-100">
      {option.set && <RowMenu agent={agent} option={option} value={value} />}
    </span>
  </li>
);

const noChanges: AgentFileChange[] = [];

/**
 * One option (DESIGN.md §6 "Sheet (agent)"): its key and what it does, its value in the editor that
 * fits it, and who changed it last. Its changes, and the editor of a large value, open under it.
 */
export const OptionRow = ({
  agent,
  option,
  changes = noChanges,
  now,
}: OptionProps & { changes?: AgentFileChange[]; now: number }) => {
  const [history, setHistory] = useState(false);
  // An editor the user just opened takes the focus; one that shows a draft again does not.
  const [opened, setOpened] = useState(false);
  const draft = useDraft(draftKey(agent, "option", pathKey(option.path)));
  const kind = editorOf(option);
  const large = kind === "area" || kind === "json" || kind === "lines";
  const [last] = changes;
  const toggleHistory = () => {
    setHistory(!history);
  };
  return (
    <li
      className={cn(
        "group/row grid-cols-agent-option type-secondary hover:bg-table-row-hover relative grid items-center gap-x-5 gap-y-2 px-3 py-2.5",
        rowLine(option.path)
      )}
    >
      <OptionName option={option} warns={option.warning !== undefined}>
        <span
          className={cn(
            "type-technical wrap-anywhere",
            option.set ? "text-text-primary" : "text-text-secondary"
          )}
        >
          {option.path.at(-1)}
        </span>
      </OptionName>
      {kind === "switch" && <SwitchValue agent={agent} option={option} />}
      {kind === "choice" && <ChoiceValue agent={agent} option={option} />}
      {(kind === "text" || kind === "number") && (
        <FieldValue
          agent={agent}
          option={option}
          number={kind === "number"}
          placeholder={option.set ? "Empty" : unsetText(option)}
        />
      )}
      {large && (
        <LargeValue
          agent={agent}
          option={option}
          onOpen={() => {
            setOpened(true);
          }}
        />
      )}
      {last === undefined ? (
        <span />
      ) : (
        <span className="flex min-w-0">
          <Button
            variant="plain"
            size="cell"
            track="agents.option-changes"
            title={history ? "Hide history" : "Show history"}
            aria-expanded={history}
            onClick={toggleHistory}
          >
            <LastChange change={last} now={now} />
          </Button>
        </span>
      )}
      <span className="flex justify-end opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 has-data-[state=open]:opacity-100">
        {option.set && (
          <RowMenu
            agent={agent}
            option={option}
            value={option.value}
            onHistory={() => {
              setHistory(true);
            }}
          />
        )}
      </span>
      {large && draft !== undefined && (
        <UnderOption option={option}>
          <OptionEditor
            agent={agent}
            option={option}
            draft={draft}
            kind={kind}
            focus={opened}
          />
        </UnderOption>
      )}
      {history && (
        <UnderOption option={option}>
          <OptionChanges
            agent={agent}
            option={option}
            changes={changes}
            now={now}
          />
        </UnderOption>
      )}
    </li>
  );
};
