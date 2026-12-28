// The editors of an option's value that take text: a field in the row, saved on Enter or as it is
// left, and a text area under the row for what takes more than a line, saved by its button. What is
// typed is a draft (`drafts.ts`) until it is saved.
import { useEffect, useRef } from "react";

import type { AgentOptionValue } from "#/cli/events.gen.ts";
import { ProblemText } from "#/components/problem-text.tsx";
import { Button } from "#/components/ui/button.tsx";
import { Input } from "#/components/ui/input.tsx";
import { Textarea } from "#/components/ui/textarea.tsx";
import { ChangedSince } from "#/screens/agents/changed-since.tsx";
import {
  draftKey,
  dropDraft,
  draftOf,
  setDraft,
  useDraft,
} from "#/screens/agents/drafts.ts";
import type { Draft } from "#/screens/agents/drafts.ts";
import { optionLabel, saveOptionDraft } from "#/screens/agents/edit.ts";
import { baseOf, editText, HIDDEN } from "#/screens/agents/options.ts";
import type { EditorKind } from "#/screens/agents/options.ts";
import { usePending } from "#/store/runner.ts";

interface EditorProps {
  agent: string;
  option: AgentOptionValue;
}

export const FieldValue = ({
  agent,
  option,
  number,
  placeholder,
}: EditorProps & { number: boolean; placeholder: string }) => {
  const key = draftKey(agent, "option", option.key);
  const draft = useDraft(key);
  const pending = usePending(optionLabel(agent, option.key));
  const hidden = option.value === HIDDEN;
  return (
    <span className="-ml-2 flex min-w-0 flex-col gap-1">
      <Input
        kind="inline"
        type={hidden ? "password" : "text"}
        inputMode={number ? "decimal" : "text"}
        aria-label={option.key}
        aria-busy={pending}
        aria-invalid={draft?.problem !== undefined}
        readOnly={pending}
        placeholder={hidden ? "Hidden" : placeholder}
        value={draft?.text ?? editText(option)}
        onChange={(e) => {
          setDraft(key, { text: e.target.value });
        }}
        onBlur={(e) => {
          // The window losing the focus is not the field being left.
          if (document.activeElement !== e.target) {
            void saveOptionDraft(agent, option);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            void saveOptionDraft(agent, option);
          } else if (e.key === "Escape") {
            if (draftOf(key) === undefined) {
              e.currentTarget.blur();
            } else if (!pending) {
              dropDraft(key);
            }
          }
        }}
      />
      {draft?.problem !== undefined && (
        <span className="px-2">
          <ProblemText problem={draft.problem} keep={[option.key]} />
        </span>
      )}
    </span>
  );
};

const hints: Partial<Record<EditorKind, string>> = {
  json: "JSON",
  lines: "One entry per line",
};

/** The rows an editor starts with, and the most it grows to before it scrolls. */
const MIN_ROWS = 3;
const MAX_ROWS = 14;

export const OptionEditor = ({
  agent,
  option,
  draft,
  kind,
  focus,
}: EditorProps & {
  draft: Draft;
  kind: EditorKind;
  /** Whether it takes the focus as it opens. */
  focus: boolean;
}) => {
  const editor = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (focus) {
      area.current?.focus({ preventScroll: true });
      editor.current?.scrollIntoView({ block: "nearest" });
    }
  }, [focus]);
  const key = draftKey(agent, "option", option.key);
  const pending = usePending(optionLabel(agent, option.key));
  const base = baseOf(option);
  const changed = draft.base !== undefined && draft.base !== base;
  const hint = [
    hints[kind],
    option.hidden === true
      ? `${HIDDEN} keeps the value the file has`
      : undefined,
  ]
    .filter((part) => part !== undefined)
    .join(". ");
  return (
    <div ref={editor} className="col-span-full flex flex-col gap-2 py-1">
      {changed && !pending && (
        <ChangedSince
          name={option.key}
          draft={draft}
          now={{ base, text: editText(option) }}
          onDraft={(next) => {
            setDraft(key, next);
          }}
        />
      )}
      <Textarea
        ref={area}
        aria-label={option.key}
        aria-invalid={draft.problem !== undefined}
        readOnly={pending}
        rows={Math.min(
          MAX_ROWS,
          Math.max(MIN_ROWS, draft.text.split("\n").length + 1)
        )}
        value={draft.text}
        onChange={(e) => {
          setDraft(key, { base: draft.base ?? base, text: e.target.value });
        }}
      />
      <div className="flex items-center gap-2">
        <span className="type-secondary text-text-hint min-w-0 flex-1">
          {draft.problem === undefined ? (
            hint
          ) : (
            <ProblemText problem={draft.problem} keep={[option.key]} />
          )}
        </span>
        <Button
          variant="ghost"
          size="sm"
          track="agents.option-cancel"
          disabled={pending}
          onClick={() => {
            dropDraft(key);
          }}
        >
          Cancel
        </Button>
        <Button
          variant="primary"
          size="sm"
          track="agents.option-save"
          disabled={pending || changed || draft.text === editText(option)}
          aria-busy={pending}
          onClick={() => {
            void saveOptionDraft(agent, option);
          }}
        >
          Save
        </Button>
      </div>
    </div>
  );
};
