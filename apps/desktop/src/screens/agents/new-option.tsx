// The last row of an agent's options: an option the user adds by its name, whether agentx knows it
// or not. Its value goes to the file as it was typed, as a text or as a number.
import type { KeyboardEvent } from "react";

import type { AgentOptionValue } from "#/cli/events.gen.ts";
import { AddIcon } from "#/components/icons/add.tsx";
import { ChevronIcon } from "#/components/icons/chevron.tsx";
import { ProblemText } from "#/components/problem-text.tsx";
import { RowButton } from "#/components/row-button.tsx";
import { Button } from "#/components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu.tsx";
import { Input } from "#/components/ui/input.tsx";
import { cn } from "#/lib/utils.ts";
import { setDraft, useDraft } from "#/screens/agents/drafts.ts";
import {
  addOption,
  dropNewOption,
  newOption,
  optionLabel,
} from "#/screens/agents/edit.ts";
import { Indent } from "#/screens/agents/option-name.tsx";
import { usePending } from "#/store/runner.ts";

const types = { group: "Group", number: "Number", text: "Text" } as const;

/** Whether it is a text, a number or a group, chosen from a menu. */
const TypeMenu = ({
  type,
  disabled,
  onChange,
}: {
  type: keyof typeof types;
  disabled: boolean;
  onChange: (type: keyof typeof types) => void;
}) => (
  <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button
        variant="value"
        size="value"
        track="agents.option-add-types"
        aria-label={`Type of the value: ${types[type]}`}
        disabled={disabled}
      >
        {types[type]}
        <span className="text-text-caption flex rotate-90">
          <ChevronIcon size="2xs" />
        </span>
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent placement="below-start">
      {(["text", "number", "group"] as const).map((to) => (
        <DropdownMenuItem
          key={to}
          track="agents.option-add-type"
          onSelect={() => {
            onChange(to);
          }}
        >
          <span className="type-body text-text-primary">{types[to]}</span>
        </DropdownMenuItem>
      ))}
    </DropdownMenuContent>
  </DropdownMenu>
);

/** The row of the options in no group stays in view under those that scroll. */
const rowClass = (group: readonly string[]) =>
  cn(
    "group/add",
    group.length > 0 && "relative",
    group.length === 0 &&
      "border-shell-divider bg-sheet-bg sticky bottom-0 z-10 border-t"
  );

/**
 * The row that adds an option: a click on it turns it into fields in the columns of the table, for
 * the option's name, its value's type and its value. Enter adds it, and Escape takes the fields
 * back.
 */
export const NewOption = ({
  agent,
  group,
  options,
  onGroup,
}: {
  agent: string;
  /** The names on the way to the group it adds to, none for the top of the file. */
  group: readonly string[];
  options: AgentOptionValue[];
  /** Called with the path of a group it added. */
  onGroup: (path: string[]) => void;
}) => {
  const fields = newOption(agent, group);
  const name = useDraft(fields.name);
  const value = useDraft(fields.value);
  const chosen = useDraft(fields.type)?.text;
  const type = chosen === "number" || chosen === "group" ? chosen : "text";
  const key = name?.text ?? "";
  const pending = usePending(optionLabel(agent, [...group, key]));
  const Row = group.length === 0 ? "div" : "li";
  if (name === undefined) {
    return (
      <Row className={rowClass(group)}>
        <span className="group-hover/add:bg-table-row-hover text-text-hint relative flex px-3 py-3">
          <Indent group={group} />
          <span className="flex items-center gap-2">
            <AddIcon size="xs" />
            <RowButton
              kind={group.length === 0 ? "name" : "quiet"}
              name="Add option"
              current={false}
              ring
              track="agents.option-add"
              onClick={() => {
                setDraft(fields.name, { text: "" });
              }}
            />
          </span>
        </span>
      </Row>
    );
  }
  const add = async () => {
    const added = await addOption(agent, group, options);
    if (added !== undefined) {
      onGroup(added);
    }
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && !pending) {
      dropNewOption(agent, group);
    }
  };
  return (
    <form
      aria-label="New option"
      className={cn(
        "grid-cols-agent-option grid items-center gap-x-5 gap-y-1 px-3 py-2.5",
        rowClass(group)
      )}
      onSubmit={(e) => {
        e.preventDefault();
        if (key !== "" && !pending) {
          void add();
        }
      }}
    >
      <span className="flex min-w-0">
        <Indent group={group} />
        <span className="-ml-2 flex min-w-0 flex-1">
          <Input
            kind="inline"
            autoFocus={name.text === ""}
            aria-label="Option"
            placeholder="Option"
            readOnly={pending}
            value={name.text}
            onChange={(e) => {
              setDraft(fields.name, { text: e.target.value });
            }}
            onKeyDown={onKeyDown}
          />
        </span>
      </span>
      <span className="-ml-2 flex min-w-0 items-center gap-1">
        <TypeMenu
          type={type}
          disabled={pending}
          onChange={(text) => {
            setDraft(fields.type, { text });
          }}
        />
        {type !== "group" && (
          <Input
            kind="inline"
            aria-label="Value"
            placeholder="Value"
            aria-invalid={value?.problem !== undefined}
            readOnly={pending}
            value={value?.text ?? ""}
            onChange={(e) => {
              setDraft(fields.value, { text: e.target.value });
            }}
            onKeyDown={onKeyDown}
          />
        )}
      </span>
      <span className="col-span-2 flex items-center justify-end gap-1">
        <Button
          variant="ghost"
          size="target"
          track="agents.option-add-cancel"
          disabled={pending}
          onClick={() => {
            dropNewOption(agent, group);
          }}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          variant="ghost"
          size="target"
          track="agents.option-add-save"
          disabled={key === "" || pending}
          aria-busy={pending}
        >
          Add
        </Button>
      </span>
      {value?.problem !== undefined && (
        <span className="type-secondary col-span-full">
          <ProblemText problem={value.problem} keep={[key]} />
        </span>
      )}
    </form>
  );
};
