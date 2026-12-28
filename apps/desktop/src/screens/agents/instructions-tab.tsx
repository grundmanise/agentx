// The Instructions tab: the texts an agent reads before every session. Universal's is one file,
// which every agent can be made to read; another agent's are the files of its own. The files show
// as a skill's do (`skills/files.tsx`), and are edited in place. A text being edited is a draft
// (`drafts.ts`), and a save says which text it was written from, so a file that changed meanwhile is
// never overwritten.
import { useEffect, useRef, useState } from "react";

import type {
  AgentEvent,
  InstructionFile,
  UniversalInstructions,
} from "#/cli/events.gen.ts";
import { AgentLogo } from "#/components/agent-logo.tsx";
import { CodePane } from "#/components/code-pane.tsx";
import { ProblemText } from "#/components/problem-text.tsx";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "#/components/ui/accordion.tsx";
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

/** What a file's row opens: its lines, as a file of a skill shows them, or the user's text of it. */
const FileBody = ({
  agent,
  file,
  draft,
  focus,
}: {
  agent: string;
  file: InstructionFile;
  draft: Draft | undefined;
  focus: boolean;
}) => {
  if (file.error !== undefined || draft !== undefined) {
    return (
      <div className="bg-code-bg p-file-row flex flex-col gap-3">
        {file.error !== undefined && (
          <ProblemText problem={{ message: file.error }} />
        )}
        {draft !== undefined && (
          <FileEditor agent={agent} file={file} draft={draft} focus={focus} />
        )}
      </div>
    );
  }
  return (
    <CodePane
      path={file.path}
      label={`Content of ${fileName(file.path)}`}
      content={file.text}
    />
  );
};

const FileItem = ({
  event,
  file,
  open,
  focus,
  onEdit,
  now,
}: {
  event: AgentEvent;
  file: InstructionFile;
  open: boolean;
  focus: boolean;
  onEdit: () => void;
  now: number;
}) => {
  const key = draftKey(event.id, "file", file.path);
  const draft = useDraft(key);
  const shown = useShownPath();
  const last = event.history.changes.find((c) => c.file === file.path);
  return (
    <AccordionItem value={file.path}>
      <AccordionTrigger
        variant="list"
        track="agents.file-toggle"
        label={fileName(file.path)}
        open={open}
        action={
          <span className="flex items-center gap-3">
            {last !== undefined && file.exists && (
              <span className="type-secondary flex items-center gap-1.5">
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
                onClick={() => {
                  setDraft(key, { base: file.hash, text: file.text });
                  onEdit();
                }}
              >
                Edit
              </Button>
            )}
          </span>
        }
      >
        {file.exists ? (
          <span className="pointer-events-auto flex min-w-0">
            <FileLink agent={event.id} path={file.path} />
          </span>
        ) : (
          <span className="type-technical-sm text-text-caption truncate">
            {shown(file.path)}
          </span>
        )}
        <FileNote file={file} />
      </AccordionTrigger>
      <AccordionContent>
        <FileBody agent={event.id} file={file} draft={draft} focus={focus} />
      </AccordionContent>
    </AccordionItem>
  );
};

/** The place of a file that is not there, and the button that starts it. */
const NoFile = ({
  agent,
  file,
  onEdit,
}: {
  agent: string;
  file: InstructionFile;
  onEdit: () => void;
}) => {
  const shown = useShownPath();
  return (
    <article className="rounded-file-card border-card-border bg-card-bg px-file-row flex items-center gap-3 border py-3">
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="type-row-name text-text-primary">
          {agent === UNIVERSAL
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
        onClick={() => {
          setDraft(draftKey(agent, "file", file.path), {
            base: file.hash,
            text: file.text,
          });
          onEdit();
        }}
      >
        Create file
      </Button>
    </article>
  );
};

/** The files in one card, a row each, open until the user closes them. */
const Files = ({
  event,
  files,
  editing,
  onEdit,
  now,
}: {
  event: AgentEvent;
  files: InstructionFile[];
  /** The file whose text the user just began to edit, which takes the focus. */
  editing: string | null;
  onEdit: (path: string) => void;
  now: number;
}) => {
  const [closed, setClosed] = useState<string[]>([]);
  const paths = files.map((f) => f.path);
  return (
    <Accordion
      label="Instructions files"
      value={paths.filter((path) => !closed.includes(path))}
      onValueChange={(open) => {
        setClosed(paths.filter((path) => !open.includes(path)));
      }}
    >
      {files.map((file) => (
        <FileItem
          key={file.path}
          event={event}
          file={file}
          open={!closed.includes(file.path)}
          focus={editing === file.path}
          onEdit={() => {
            setClosed(closed.filter((path) => path !== file.path));
            onEdit(file.path);
          }}
          now={now}
        />
      ))}
    </Accordion>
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
  const [editing, setEditing] = useState<string | null>(null);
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
  const shown = files.filter((f) => f.exists || drafts.includes(f.path));
  const missing = files.filter((f) => !shown.includes(f));
  return (
    <Pane>
      <div className="divide-shell-divider flex flex-col divide-y px-3 [&>*]:py-6 [&>*]:first:pt-1">
        {universal !== null && (
          <ReadsUniversal event={event} universal={universal} />
        )}
        {files.length > 0 && (
          <div className="flex flex-col gap-3">
            {shown.length > 0 && (
              <Files
                event={event}
                files={shown}
                editing={editing}
                onEdit={setEditing}
                now={now}
              />
            )}
            {missing.map((file) => (
              <NoFile
                key={file.path}
                agent={event.id}
                file={file}
                onEdit={() => {
                  setEditing(file.path);
                }}
              />
            ))}
          </div>
        )}
        {event.id === UNIVERSAL && <Readers event={event} />}
      </div>
    </Pane>
  );
};
