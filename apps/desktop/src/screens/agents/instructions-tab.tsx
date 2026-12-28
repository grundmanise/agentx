// The Instructions tab: the texts an agent reads before every session. Universal's is one file,
// which every agent can be made to read; another agent's are the files of its own. A file shows as
// it reads and is edited as the Markdown it is. A text being edited is a draft (`drafts.ts`), and a
// save says which text it was written from, so a file that changed meanwhile is never overwritten.
import { useEffect, useRef, useState } from "react";

import type {
  AgentEvent,
  InstructionFile,
  UniversalInstructions,
} from "#/cli/events.gen.ts";
import { AgentLogo } from "#/components/agent-logo.tsx";
import { Markdown } from "#/components/markdown.tsx";
import { ProblemText } from "#/components/problem-text.tsx";
import { Button } from "#/components/ui/button.tsx";
import { Switch } from "#/components/ui/switch.tsx";
import { Textarea } from "#/components/ui/textarea.tsx";
import { openInEditor } from "#/lib/editor.ts";
import { problemSentence } from "#/lib/problem-text.ts";
import { ChangedSince } from "#/screens/agents/changed-since.tsx";
import {
  draftKey,
  dropDraft,
  setDraft,
  useDraft,
  useDraftNames,
} from "#/screens/agents/drafts.ts";
import type { Draft } from "#/screens/agents/drafts.ts";
import {
  ABSENT,
  fileLabel,
  saveFileDraft,
  setUniversal,
  universalLabel,
} from "#/screens/agents/edit.ts";
import { FileLink } from "#/screens/agents/file-link.tsx";
import { openAgent } from "#/screens/agents/open.ts";
import { Pane } from "#/screens/agents/pane.tsx";
import { fileName, useShownPath } from "#/screens/agents/paths.ts";
import { UniversalPrompt } from "#/screens/agents/universal-prompt.tsx";
import { When, Who } from "#/screens/agents/who.tsx";
import { Confirm } from "#/screens/settings/confirm.tsx";
import { UNIVERSAL } from "#/screens/skills/sightings.ts";
import { usePending } from "#/store/runner.ts";
import { useAppStore } from "#/store/store.ts";

/**
 * What makes the agent read the universal instructions, the file it reads until they replace it, or
 * why the app can't change that.
 */
const readingText = (
  u: UniversalInstructions,
  shown: (path: string) => string
) => {
  if (u.how === "always") {
    return "Not configurable";
  }
  if (u.reason !== undefined) {
    return problemSentence({ message: u.reason }).replace(/\.$/u, "");
  }
  if (u.replaces === true) {
    return `Already reads ${shown(u.file ?? "")}`;
  }
  const file = fileName(u.file ?? "");
  if (u.how === "link") {
    return `Symlinks ${file} to it`;
  }
  const line =
    u.how === "import" ? "@~/.agents/AGENTS.md" : "~/.agents/AGENTS.md";
  return `Adds a reference to ${file}: "${line}"`;
};

const UniversalSwitch = ({
  agent,
  universal,
  label,
}: {
  agent: Pick<AgentEvent, "id" | "name">;
  universal: UniversalInstructions;
  label: string;
}) => {
  const pending = usePending(universalLabel(agent.id));
  const shown = useShownPath();
  const [asking, setAsking] = useState(false);
  const file = universal.file ?? "";
  return (
    <>
      <Switch
        aria-label={label}
        track="agents.universal-switch"
        checked={universal.reads}
        disabled={pending || !universal.changeable}
        aria-busy={pending}
        onCheckedChange={(on) => {
          if (universal.replaces === true) {
            setAsking(true);
          } else {
            void setUniversal(agent, on);
          }
        }}
      />
      <Confirm
        open={asking}
        onOpenChange={setAsking}
        title={`Replace ${fileName(file)}?`}
        description={`${agent.name} will read the universal instructions instead. Replacing it will overwrite the current content.`}
        detail={shown(file)}
        action="Replace"
        track="agents.universal-replace"
        cancelTrack="agents.universal-replace-cancel"
        onConfirm={() => {
          setAsking(false);
          void setUniversal(agent, true, { replace: true });
        }}
      />
    </>
  );
};

/** The rows of a file's editor: as many as its text, but no more than fit the sheet. */
const MIN_ROWS = 8;
const MAX_ROWS = 24;

const FileEditor = ({
  agent,
  file,
  draft,
  focus,
}: {
  agent: string;
  file: InstructionFile;
  draft: Draft;
  /** Whether it takes the focus as it opens. */
  focus: boolean;
}) => {
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (focus) {
      area.current?.focus();
    }
  }, [focus]);
  const key = draftKey(agent, "file", file.path);
  const pending = usePending(fileLabel(agent, file.path));
  const changed = draft.base !== file.hash;
  return (
    <div className="flex flex-col gap-3">
      {changed && !pending && (
        <ChangedSince
          name={fileName(file.path)}
          draft={draft}
          now={{ base: file.hash, text: file.text }}
          onDraft={(next) => {
            setDraft(key, next);
          }}
        />
      )}
      <Textarea
        ref={area}
        aria-label={fileName(file.path)}
        readOnly={pending}
        rows={Math.min(
          MAX_ROWS,
          Math.max(MIN_ROWS, draft.text.split("\n").length + 1)
        )}
        value={draft.text}
        onChange={(e) => {
          setDraft(key, {
            base: draft.base ?? file.hash,
            text: e.target.value,
          });
        }}
      />
      <div className="flex items-start gap-2">
        <span className="min-w-0 flex-1">
          {!changed && draft.problem !== undefined && (
            <ProblemText problem={draft.problem} />
          )}
        </span>
        <Button
          variant="ghost"
          size="sm"
          track="agents.file-cancel"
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
          track="agents.file-save"
          disabled={pending || changed || draft.text === file.text}
          aria-busy={pending}
          onClick={() => {
            void saveFileDraft(agent, file);
          }}
        >
          Save
        </Button>
      </div>
    </div>
  );
};

/** What a file says of itself beside its path: that the agent skips it, or where it leads. */
const FileNote = ({ file }: { file: InstructionFile }) => {
  const shown = useShownPath();
  const notes = [
    file.unused === true ? "Not read" : undefined,
    file.link_to === undefined
      ? undefined
      : `Symlink to ${shown(file.link_to)}`,
  ].filter((note) => note !== undefined);
  return (
    notes.length > 0 && (
      <span className="type-secondary text-text-caption truncate">
        {notes.join(". ")}
      </span>
    )
  );
};

const FileBody = ({ file }: { file: InstructionFile }) => {
  if (file.error !== undefined) {
    return <ProblemText problem={{ message: file.error }} />;
  }
  return file.text.trim() === "" ? (
    <p className="type-secondary text-text-hint m-0">This file is empty</p>
  ) : (
    <Markdown text={file.text} />
  );
};

const FileBlock = ({
  event,
  file,
  now,
}: {
  event: AgentEvent;
  file: InstructionFile;
  now: number;
}) => {
  const key = draftKey(event.id, "file", file.path);
  const draft = useDraft(key);
  const [opened, setOpened] = useState(false);
  const shown = useShownPath();
  const edit = () => {
    setOpened(true);
    setDraft(key, { base: file.hash, text: file.text });
  };
  const last = event.history.changes.find((c) => c.file === file.path);
  if (!file.exists && draft === undefined) {
    return (
      <article className="flex items-center gap-3">
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="type-row-name text-text-primary">
            {event.id === UNIVERSAL
              ? "No universal instructions yet"
              : "No instructions yet"}
          </span>
          <span className="type-technical-sm text-text-caption truncate">
            {shown(file.path)}
          </span>
        </span>
        <Button
          variant="secondary"
          size="sm"
          track="agents.file-create"
          onClick={edit}
        >
          Create file
        </Button>
      </article>
    );
  }
  return (
    <article aria-label={fileName(file.path)} className="flex flex-col gap-3">
      <div className="flex min-h-8.5 items-center gap-3">
        {file.exists ? (
          <FileLink agent={event.id} path={file.path} />
        ) : (
          <span className="type-technical-sm text-text-caption truncate">
            {shown(file.path)}
          </span>
        )}
        <FileNote file={file} />
        <span className="flex-1" />
        {last !== undefined && file.exists && (
          <span className="type-secondary flex min-w-0 items-center gap-1.5">
            <Who change={last} />
            <When at={last.at} now={now} />
          </span>
        )}
        {file.error !== undefined && (
          <Button
            variant="ghost"
            size="sm"
            track="agents.file-open"
            onClick={() => {
              void openInEditor(file.path, event.id);
            }}
          >
            Open in editor
          </Button>
        )}
        {file.error === undefined && draft === undefined && (
          <Button
            variant="ghost"
            size="sm"
            track="agents.file-edit"
            aria-label={`Edit ${fileName(file.path)}`}
            onClick={edit}
          >
            Edit
          </Button>
        )}
      </div>
      {file.error !== undefined && <FileBody file={file} />}
      {draft === undefined ? (
        file.error === undefined && <FileBody file={file} />
      ) : (
        <FileEditor agent={event.id} file={file} draft={draft} focus={opened} />
      )}
    </article>
  );
};

/** For another agent: whether it reads the universal instructions with its own. */
const ReadsUniversal = ({
  event,
  universal,
}: {
  event: AgentEvent;
  universal: UniversalInstructions;
}) => {
  const shown = useShownPath();
  const known = useAppStore((s) =>
    s.inventory?.configurations.some((c) => c.id === UNIVERSAL)
  );
  return (
    <div className="flex items-center gap-3">
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="type-row-name text-text-primary">
          Read the universal instructions
        </span>
        <span className="type-secondary text-text-hint">
          {readingText(universal, shown)}
        </span>
      </span>
      {known === true && (
        <Button
          variant="ghost"
          size="sm"
          track="agents.universal-open"
          aria-label="Open the universal instructions"
          onClick={() => {
            openAgent(UNIVERSAL);
          }}
        >
          Open
        </Button>
      )}
      <UniversalSwitch
        agent={event}
        universal={universal}
        label="Read the universal instructions"
      />
    </div>
  );
};

/** For Universal: every other agent, whether it reads the file, and a prompt for the rest. */
const Readers = ({ event }: { event: AgentEvent }) => {
  const configurations = useAppStore((s) => s.inventory?.configurations);
  const shown = useShownPath();
  return (
    <section className="flex flex-col gap-4" aria-label="Agents that read it">
      {event.readers.length > 0 && (
        <>
          <h3 className="type-row-name text-text-primary m-0">
            Agents that read it
          </h3>
          <ul className="divide-shell-divider m-0 flex list-none flex-col divide-y p-0">
            {event.readers.map(({ id, name, universal }) => (
              <li
                key={id}
                className="type-secondary flex min-h-11 items-center gap-3 py-1.5"
              >
                <AgentLogo
                  client={
                    configurations?.find((c) => c.id === id) ?? {
                      client: id,
                      name,
                    }
                  }
                  size={20}
                  tooltip={false}
                  decorative
                />
                <span className="w-agent-name text-text-primary flex-none truncate">
                  {name}
                </span>
                <span className="text-text-hint min-w-0 flex-1 truncate">
                  {readingText(universal, shown)}
                </span>
                <UniversalSwitch
                  agent={{ id, name }}
                  universal={universal}
                  label={name}
                />
              </li>
            ))}
          </ul>
        </>
      )}
      <UniversalPrompt />
    </section>
  );
};

/** Whether `file` is not the agent's own but the universal instructions, in its place. */
const isUniversal = (
  file: InstructionFile,
  universal: UniversalInstructions | null
) =>
  universal !== null &&
  (file.link_to === universal.path ||
    (universal.how === "link" &&
      universal.reads &&
      universal.file === file.path));

export const InstructionsTab = ({
  event,
  now,
}: {
  event: AgentEvent;
  now: number;
}) => {
  const { instructions, universal } = event;
  const drafts = useDraftNames(event.id, "file");
  // A file that went away while its text was edited keeps its place for that text.
  const gone = drafts
    .filter((path) => !instructions.some((f) => f.path === path))
    .map((path) => ({ exists: false, hash: ABSENT, path, text: "" }));
  const files = [
    ...instructions.filter(
      (f) => !isUniversal(f, universal) || drafts.includes(f.path)
    ),
    ...gone,
  ];
  return (
    <Pane>
      <div className="max-w-markdown divide-shell-divider flex flex-col divide-y px-3 [&>*]:py-6 [&>*]:first:pt-1">
        {universal !== null && (
          <ReadsUniversal event={event} universal={universal} />
        )}
        {files.map((file) => (
          <FileBlock key={file.path} event={event} file={file} now={now} />
        ))}
        {event.id === UNIVERSAL && <Readers event={event} />}
      </div>
    </Pane>
  );
};
