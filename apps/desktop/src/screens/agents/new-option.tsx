// An option the user adds to an agent's configuration file by its name, whether agentx knows it or
// not: its value goes to the file as it was typed, as a text or as a number.
import { useId } from "react";
import type { KeyboardEvent } from "react";

import type { AgentOptionValue } from "#/cli/events.gen.ts";
import { Segmented } from "#/components/filter-controls.tsx";
import { ProblemText } from "#/components/problem-text.tsx";
import { Button } from "#/components/ui/button.tsx";
import { Input } from "#/components/ui/input.tsx";
import { setDraft, useDraft } from "#/screens/agents/drafts.ts";
import {
  addOption,
  dropNewOption,
  newOption,
  optionLabel,
} from "#/screens/agents/edit.ts";
import { usePending } from "#/store/runner.ts";

type ValueType = "number" | "text";

const types: { label: string; value: ValueType }[] = [
  { label: "Text", value: "text" },
  { label: "Number", value: "number" },
];

export const AddOptionButton = ({ agent }: { agent: string }) => {
  const { name } = newOption(agent);
  const open = useDraft(name) !== undefined;
  return (
    <Button
      variant="ghost"
      size="sm"
      track="agents.option-add"
      disabled={open}
      onClick={() => {
        setDraft(name, { text: "" });
      }}
    >
      Add option
    </Button>
  );
};

/** The fields of the new option; nothing until Add option opens them. */
export const NewOption = ({
  agent,
  options,
}: {
  agent: string;
  options: AgentOptionValue[];
}) => {
  const typeLabel = useId();
  const fields = newOption(agent);
  const name = useDraft(fields.name);
  const value = useDraft(fields.value);
  const type = useDraft(fields.type);
  const key = name?.text.trim() ?? "";
  const pending = usePending(optionLabel(agent, key));
  if (name === undefined) {
    return null;
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && !pending) {
      dropNewOption(agent);
    }
  };
  return (
    <form
      aria-label="New option"
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (key !== "" && !pending) {
          void addOption(agent, options);
        }
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <Input
          kind="mono"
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
        <Input
          kind="mono"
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
      </div>
      <div className="flex items-center gap-2">
        <div className="w-agent-placement">
          <span id={typeLabel} className="sr-only">
            Type of the value
          </span>
          <Segmented<ValueType>
            labelledBy={typeLabel}
            track="agents.option-add-type"
            options={types}
            value={type?.text === "number" ? "number" : "text"}
            onChange={(text) => {
              setDraft(fields.type, { text });
            }}
          />
        </div>
        <span className="type-secondary min-w-0 flex-1">
          {value?.problem !== undefined && (
            <ProblemText problem={value.problem} keep={[key]} />
          )}
        </span>
        <Button
          variant="ghost"
          size="sm"
          track="agents.option-add-cancel"
          disabled={pending}
          onClick={() => {
            dropNewOption(agent);
          }}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          variant="primary"
          size="sm"
          track="agents.option-add-save"
          disabled={key === "" || pending}
          aria-busy={pending}
        >
          Add
        </Button>
      </div>
    </form>
  );
};
