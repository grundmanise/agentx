// The Instructions tab: the texts an agent reads before every session. Universal's is one file,
// which every agent can be made to read; another agent's are the files of its own. The files show
// as a skill's do (`skills/files.tsx`), and their paths open them in the editor.
import { useState } from "react";

import type {
  AgentEvent,
  InstructionFile,
  UniversalInstructions,
} from "#/cli/events.gen.ts";
import { AgentLogo } from "#/components/agent-logo.tsx";
import { CodePane } from "#/components/code-pane.tsx";
import { MorphButton } from "#/components/morph-button.tsx";
import { ProblemText } from "#/components/problem-text.tsx";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "#/components/ui/accordion.tsx";
import { Button } from "#/components/ui/button.tsx";
import { Spinner } from "#/components/ui/spinner.tsx";
import { Switch } from "#/components/ui/switch.tsx";
import { problemSentence } from "#/lib/problem-text.ts";
import {
  createFile,
  fileLabel,
  setUniversal,
  universalLabel,
} from "#/screens/agents/edit.ts";
import { EmptyTab } from "#/screens/agents/empty-tab.tsx";
import { FileLink } from "#/screens/agents/file-link.tsx";
import { openAgent } from "#/screens/agents/open.ts";
import { Pane } from "#/screens/agents/pane.tsx";
import { fileName, useShownPath } from "#/screens/agents/paths.ts";
import { UniversalPrompt } from "#/screens/agents/universal-prompt.tsx";
import { When } from "#/screens/agents/who.tsx";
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

/** What a file's row opens: its lines, as a file of a skill shows them, or why they can't be read. */
const FileBody = ({ file }: { file: InstructionFile }) =>
  file.error === undefined ? (
    <CodePane
      path={file.path}
      label={`Content of ${fileName(file.path)}`}
      content={file.text}
    />
  ) : (
    <div className="bg-code-bg p-file-row">
      <ProblemText problem={{ message: file.error }} />
    </div>
  );

const FileItem = ({
  event,
  file,
  open,
  now,
}: {
  event: AgentEvent;
  file: InstructionFile;
  open: boolean;
  now: number;
}) => {
  const last = event.history.changes.find((c) => c.file === file.path);
  return (
    <AccordionItem value={file.path}>
      <AccordionTrigger
        variant="list"
        track="agents.file-toggle"
        label={fileName(file.path)}
        open={open}
        action={
          last === undefined ? undefined : (
            <span className="type-secondary flex">
              <When at={last.at} now={now} />
            </span>
          )
        }
      >
        <span className="pointer-events-auto flex min-w-0">
          <FileLink agent={event.id} path={file.path} />
        </span>
        <FileNote file={file} />
      </AccordionTrigger>
      <AccordionContent>
        <FileBody file={file} />
      </AccordionContent>
    </AccordionItem>
  );
};

/** The place of a file that is not there, and the button that makes it and opens it in the editor. */
const NoFile = ({ agent, file }: { agent: string; file: InstructionFile }) => {
  const shown = useShownPath();
  const pending = usePending(fileLabel(agent, file.path));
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
      <MorphButton
        morph={pending}
        variant="secondary"
        size="sm"
        track="agents.file-create"
        disabled={pending}
        aria-busy={pending ? true : undefined}
        onClick={() => {
          void createFile(agent, file);
        }}
      >
        {pending && <Spinner />}
        Create file
      </MorphButton>
    </article>
  );
};

/** The files in one card, a row each, open until the user closes them. */
const Files = ({
  event,
  files,
  now,
}: {
  event: AgentEvent;
  files: InstructionFile[];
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
  const { account_instructions, instructions, universal } = event;
  const files = instructions.filter((f) => !isUniversal(f, universal));
  const shown = files.filter((f) => f.exists);
  const missing = files.filter((f) => !f.exists);
  const account =
    account_instructions === undefined
      ? undefined
      : `Your ${account_instructions} are in your ${event.name} account`;
  if (account !== undefined && files.length === 0 && universal === null) {
    return <EmptyTab tab="instructions" title={account} />;
  }
  return (
    <Pane>
      <div className="divide-shell-divider flex flex-col divide-y px-3 [&>*]:py-6 [&>*]:first:pt-1">
        {universal !== null && (
          <ReadsUniversal event={event} universal={universal} />
        )}
        {files.length > 0 && (
          <div className="flex flex-col gap-3">
            {shown.length > 0 && (
              <Files event={event} files={shown} now={now} />
            )}
            {missing.map((file) => (
              <NoFile key={file.path} agent={event.id} file={file} />
            ))}
            {account !== undefined && (
              <p className="type-secondary text-text-hint m-0">{account}</p>
            )}
          </div>
        )}
        {event.id === UNIVERSAL && <Readers event={event} />}
      </div>
    </Pane>
  );
};
