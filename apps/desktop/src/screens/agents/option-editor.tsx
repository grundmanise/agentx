// The editors of an option's value that take text: a field in the row, saved on Enter or as it is
// left, and a text area under the row for what takes more than a line, saved by its button. What is
// typed is a draft (`drafts.ts`) until it is saved.
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

import type { AgentOptionValue } from "#/cli/events.gen.ts";
import { ProblemText } from "#/components/problem-text.tsx";
import { RevealButton } from "#/components/reveal-button.tsx";
import { Button } from "#/components/ui/button.tsx";
import { Input } from "#/components/ui/input.tsx";
import { Textarea } from "#/components/ui/textarea.tsx";
import { useCovered } from "#/lib/hide-sensitive.ts";
import { cn } from "#/lib/utils.ts";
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
import { baseOf, editText, nameOf, pathKey } from "#/screens/agents/options.ts";
import type { EditorKind } from "#/screens/agents/options.ts";
import { usePending } from "#/store/runner.ts";

interface EditorProps {
  agent: string;
  option: AgentOptionValue;
}

/** A field as wide as its text, with the eye that shows the text right after it. */
const CoveredField = ({
  text,
  covered,
  eye,
  children,
}: {
  text: string;
  covered: boolean;
  eye: ReactNode;
  children: ReactNode;
}) => (
  <span className="group/covered flex min-w-0 items-center">
    <span className="relative flex h-7.5 min-w-0">
      <span
        aria-hidden
        className={cn(
          "type-technical-sm invisible min-w-8 overflow-hidden border border-transparent px-2 whitespace-pre",
          covered && "text-covered"
        )}
      >
        {text}
      </span>
      <span className="absolute inset-0 flex">{children}</span>
    </span>
    {eye}
  </span>
);

export const FieldValue = ({
  agent,
  option,
  number,
  placeholder,
}: EditorProps & { number: boolean; placeholder: string }) => {
  const key = draftKey(agent, "option", pathKey(option.path));
  const draft = useDraft(key);
  const pending = usePending(optionLabel(agent, option.path));
  const { covered, reveal } = useCovered(option.secret === true);
  const text = draft?.text ?? editText(option);
  const field = (
    <Input
      kind="inline"
      covered={covered}
      inputMode={number ? "decimal" : "text"}
      aria-label={nameOf(option.path)}
      aria-busy={pending}
      aria-invalid={draft?.problem !== undefined}
      readOnly={pending}
      placeholder={placeholder}
      value={text}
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
  );
  return (
    <span className="-ml-2 flex min-w-0 flex-col gap-1">
      {reveal === undefined ? (
        field
      ) : (
        <CoveredField
          text={text}
          covered={covered}
          eye={<RevealButton name={nameOf(option.path)} {...reveal} />}
        >
          {field}
        </CoveredField>
      )}
      {draft?.problem !== undefined && (
        <span className="px-2">
          <ProblemText problem={draft.problem} keep={[nameOf(option.path)]} />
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
  const { covered, reveal } = useCovered(option.secret === true);
  const editor = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (focus) {
      area.current?.focus({ preventScroll: true });
      editor.current?.scrollIntoView({ block: "nearest" });
    }
  }, [focus]);
  const key = draftKey(agent, "option", pathKey(option.path));
  const pending = usePending(optionLabel(agent, option.path));
  const base = baseOf(option);
  const changed = draft.base !== undefined && draft.base !== base;
  return (
    <div ref={editor} className="flex flex-col gap-2 py-1">
      {changed && !pending && (
        <ChangedSince
          name={nameOf(option.path)}
          draft={draft}
          now={{ base, text: editText(option) }}
          onDraft={(next) => {
            setDraft(key, next);
          }}
        />
      )}
      <div className="group/covered relative">
        <Textarea
          ref={area}
          covered={covered}
          aria-label={nameOf(option.path)}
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
        {reveal !== undefined && (
          <span className="absolute top-3 right-3 flex">
            <RevealButton name={nameOf(option.path)} {...reveal} />
          </span>
        )}
      </div>
      <div className="flex items-center gap-2">
        <span className="type-secondary text-text-hint min-w-0 flex-1">
          {draft.problem === undefined ? (
            hints[kind]
          ) : (
            <ProblemText problem={draft.problem} keep={[nameOf(option.path)]} />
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
