// The Config tab: every option the agent has, with the value its configuration file holds, edited
// in place. The options its file sets show first; the hundreds it does not are a click away, by
// section, and the search looks through all of them.
import { useDeferredValue, useId, useState } from "react";
import type { ReactNode } from "react";

import type {
  AgentConfig,
  AgentEvent,
  AgentFileChange,
  AgentOptionValue,
} from "#/cli/events.gen.ts";
import { Segmented } from "#/components/filter-controls.tsx";
import { SearchIcon } from "#/components/icons/search.tsx";
import { SectionToggle } from "#/components/section-toggle.tsx";
import {
  Alert,
  AlertAction,
  AlertContent,
  AlertDescription,
  AlertTile,
  AlertTitle,
} from "#/components/ui/alert.tsx";
import { Button } from "#/components/ui/button.tsx";
import {
  Collapsible,
  CollapsibleContent,
} from "#/components/ui/collapsible.tsx";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "#/components/ui/input-group.tsx";
import { openInEditor } from "#/lib/editor.ts";
import { problemSentence } from "#/lib/problem-text.ts";
import { useDraftNames } from "#/screens/agents/drafts.ts";
import { FileLink } from "#/screens/agents/file-link.tsx";
import { AddOptionButton, NewOption } from "#/screens/agents/new-option.tsx";
import { OptionRow } from "#/screens/agents/option-row.tsx";
import {
  GENERAL,
  isSet,
  searchOptions,
  sectionsOf,
} from "#/screens/agents/options.ts";
import { Nothing, Pane } from "#/screens/agents/pane.tsx";
import { fileName } from "#/screens/agents/paths.ts";

/** A configuration file that agentx cannot read: why, and the way to mend it. */
const Broken = ({ agent, config }: { agent: string; config: AgentConfig }) => (
  <Alert tone="attention">
    <AlertTile tone="attention" />
    <AlertContent>
      <AlertTitle>{`agentx can't edit ${fileName(config.path)}`}</AlertTitle>
      <AlertDescription>
        {problemSentence({ message: config.error ?? "" })}
      </AlertDescription>
    </AlertContent>
    <AlertAction>
      <Button
        variant="secondary"
        size="sm"
        track="agents.config-open"
        onClick={() => {
          void openInEditor(config.path, agent);
        }}
      >
        Open in editor
      </Button>
    </AlertAction>
  </Alert>
);

type View = "all" | "changed";

const openAtFirst: ReadonlySet<string> = new Set([GENERAL]);

/** The options as they are listed: the set ones, the ones that match, or all of them by section. */
const Options = ({
  options,
  row,
  sections,
}: {
  options: AgentOptionValue[];
  row: (option: AgentOptionValue) => ReactNode;
  /** Whether they are in sections that open and close. */
  sections: boolean;
}) => {
  const [open, setOpen] = useState(openAtFirst);
  if (!sections) {
    return (
      <ul className="divide-shell-divider m-0 flex list-none flex-col divide-y p-0">
        {options.map(row)}
      </ul>
    );
  }
  return sectionsOf(options).map(({ name, options: held }) => {
    const set = held.filter(isSet).length;
    return (
      <Collapsible
        key={name}
        open={open.has(name)}
        onOpenChange={(on) => {
          const next = new Set(open);
          if (on) {
            next.add(name);
          } else {
            next.delete(name);
          }
          setOpen(next);
        }}
      >
        <div className="border-shell-divider border-b py-1">
          <SectionToggle
            label={name}
            count={set === 0 ? held.length : `${held.length} · ${set} changed`}
            track="agents.options-section"
          />
        </div>
        <CollapsibleContent asChild>
          <ul className="border-shell-divider divide-shell-divider m-0 flex list-none flex-col divide-y border-b p-0">
            {held.map(row)}
          </ul>
        </CollapsibleContent>
      </Collapsible>
    );
  });
};

const columns = ["Option", "Value", "Last change"];

export const ConfigTab = ({
  event,
  now,
}: {
  event: AgentEvent;
  now: number;
}) => {
  const viewLabel = useId();
  const [view, setView] = useState<View>("changed");
  const [query, setQuery] = useState("");
  const wanted = useDeferredValue(query.trim());
  const drafts = useDraftNames(event.id, "option");
  const { config } = event;
  if (config === null) {
    return (
      <p className="type-secondary text-text-hint m-0">
        {`${event.name} has no configuration file.`}
      </p>
    );
  }
  if (config.error !== undefined) {
    return <Broken agent={event.id} config={config} />;
  }
  const { options } = config;
  const listed = options.some((o) => o.listed);
  const searching = wanted !== "";
  const set = options.filter(isSet);
  const shown = searching
    ? searchOptions(options, wanted)
    : options.filter((o) => isSet(o) || drafts.includes(o.key));
  const everything = view === "all" && listed && !searching;
  const changes = new Map<string, AgentFileChange[]>();
  for (const change of event.history.changes) {
    if (change.option !== undefined && change.file === config.path) {
      const held = changes.get(change.option);
      if (held === undefined) {
        changes.set(change.option, [change]);
      } else {
        held.push(change);
      }
    }
  }
  const row = (option: AgentOptionValue) => (
    <OptionRow
      key={option.key}
      agent={event.id}
      option={option}
      changes={changes.get(option.key)}
      now={now}
    />
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-agent-search">
          <InputGroup>
            <InputGroupAddon>
              <SearchIcon size="xs" />
            </InputGroupAddon>
            <InputGroupInput
              kind="list-search"
              placeholder="Search options"
              aria-label="Search options"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
              }}
            />
          </InputGroup>
        </div>
        {listed && (
          <div className="w-agent-view">
            <span id={viewLabel} className="sr-only">
              Options shown
            </span>
            <Segmented<View>
              labelledBy={viewLabel}
              track="agents.options-view"
              options={[
                { label: `Changed ${set.length}`, value: "changed" },
                { label: `All ${options.length}`, value: "all" },
              ]}
              value={view}
              onChange={setView}
            />
          </div>
        )}
        <span className="flex-1" />
        {config.exists && <FileLink agent={event.id} path={config.path} />}
        <AddOptionButton agent={event.id} />
      </div>
      <NewOption agent={event.id} options={options} />
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="grid-cols-agent-option border-shell-divider type-secondary text-table-header-text -mx-3 grid flex-none gap-x-5 border-b px-3 py-2">
          {columns.map((column) => (
            <span key={column}>{column}</span>
          ))}
        </div>
        <Pane>
          {everything || shown.length > 0 ? (
            <Options
              options={everything ? options : shown}
              row={row}
              sections={everything}
            />
          ) : (
            <Nothing>
              {searching ? "No options match" : "No options changed"}
            </Nothing>
          )}
        </Pane>
      </div>
    </div>
  );
};
