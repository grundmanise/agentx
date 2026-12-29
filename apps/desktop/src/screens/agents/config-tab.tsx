// The Config tab: every option the agent has, with the value its configuration file holds, edited
// in place, in the groups the file has them in. The options its file sets show first; the hundreds
// it does not are a click away, and the search looks through all of them.
import { useDeferredValue, useId, useState } from "react";
import type { ReactNode } from "react";

import type {
  AgentConfig,
  AgentEvent,
  AgentFileChange,
} from "#/cli/events.gen.ts";
import { Segmented } from "#/components/filter-controls.tsx";
import { SearchIcon } from "#/components/icons/search.tsx";
import { SortHead } from "#/components/sort-head.tsx";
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
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "#/components/ui/input-group.tsx";
import { openInEditor } from "#/lib/editor.ts";
import { plural } from "#/lib/plural.ts";
import { problemSentence } from "#/lib/problem-text.ts";
import { sortRows, useTableSort } from "#/lib/table-sort.ts";
import type { Column } from "#/lib/table-sort.ts";
import { useDraftNames } from "#/screens/agents/drafts.ts";
import { EmptyTab } from "#/screens/agents/empty-tab.tsx";
import { FileLink } from "#/screens/agents/file-link.tsx";
import { NewOption } from "#/screens/agents/new-option.tsx";
import { setGroupOpen, useOpenGroups } from "#/screens/agents/open-groups.ts";
import { GroupRow, OptionRow } from "#/screens/agents/option-row.tsx";
import {
  cellText,
  changesOf,
  lastChangeIn,
  leavesOf,
  matches,
  pathKey,
  pruned,
  treeOf,
  valueAt,
} from "#/screens/agents/options.ts";
import type { OptionNode } from "#/screens/agents/options.ts";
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

/** How many options are in a group and, where not all listed ones are set, how many of them are. */
const countOf = (options: OptionNode[], counted: boolean) => {
  const held = leavesOf(options);
  const set = held.filter((o) => o.set).length;
  const count = plural(held.length, "option");
  return counted && set > 0 ? `${count} \u00B7 ${set} changed` : count;
};

/** Whether anything in a group goes against the schema. */
const holdsWarning = (options: OptionNode[]): boolean =>
  options.some(
    ({ option, options: held }) =>
      option.warning !== undefined || holdsWarning(held)
  );

/** The columns, for a file with these changes. A group sorts among the options it is beside. */
const columnsOf = (changes: AgentFileChange[]): Column<OptionNode>[] => [
  { by: ({ option }) => option.path.at(-1), title: "Option" },
  { by: ({ option }) => cellText(option), title: "Value" },
  {
    by: ({ option }) => {
      const last =
        option.group === true
          ? lastChangeIn(changes, option.path)
          : changesOf(changes, option)[0];
      return last && Date.parse(last.at);
    },
    down: true,
    title: "Last change",
  },
];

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
  const open = useOpenGroups(event.id);
  const drafts = useDraftNames(event.id, "option");
  const { sort, onSort } = useTableSort("agent config", {
    column: "Option",
    down: false,
  });
  const { config } = event;
  if (config === null) {
    return (
      <EmptyTab
        tab="config"
        title={`${event.name} has no configuration file`}
      />
    );
  }
  if (config.error !== undefined) {
    return <Broken agent={event.id} config={config} />;
  }
  const { options } = config;
  const listed = options.some((o) => o.listed);
  const searching = wanted !== "";
  const tree = treeOf(options);
  const leaves = leavesOf(tree);
  const everything = view === "all" && listed && !searching;
  const shown = everything
    ? tree
    : pruned(tree, (o) =>
        searching
          ? matches(o, wanted)
          : o.set || drafts.includes(pathKey(o.path))
      );
  const changes = event.history.changes.filter(
    (change) => change.file === config.path
  );
  const columns = columnsOf(changes);
  const addRow = (group: readonly string[]) => (
    <NewOption
      key={`add ${pathKey(group)}`}
      agent={event.id}
      group={group}
      options={options}
      onGroup={(path) => {
        setGroupOpen(event.id, pathKey(path), true);
      }}
    />
  );
  const rows = (nodes: OptionNode[]): ReactNode[] =>
    sortRows(nodes, columns, sort).flatMap(({ option, options: held }) => {
      const key = pathKey(option.path);
      if (option.group !== true) {
        return [
          <OptionRow
            key={key}
            agent={event.id}
            option={option}
            changes={changesOf(changes, option)}
            now={now}
          />,
        ];
      }
      const opened = searching || open.includes(key);
      return [
        <GroupRow
          key={key}
          agent={event.id}
          option={option}
          value={valueAt(options, option.path)}
          count={countOf(held, everything || searching)}
          last={lastChangeIn(changes, option.path)}
          open={opened}
          warns={
            option.warning !== undefined || (!opened && holdsWarning(held))
          }
          now={now}
          onToggle={() => {
            setGroupOpen(event.id, key, !opened);
          }}
        />,
        ...(opened ? rows(held) : []),
        ...(opened && !searching ? [addRow(option.path)] : []),
      ];
    });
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
                {
                  label: `Changed ${leaves.filter((o) => o.set).length}`,
                  value: "changed",
                },
                { label: `All ${leaves.length}`, value: "all" },
              ]}
              value={view}
              onChange={setView}
            />
          </div>
        )}
        <span className="flex-1" />
        {config.exists && <FileLink agent={event.id} path={config.path} />}
      </div>
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="grid-cols-agent-option border-shell-divider -mx-3 grid flex-none gap-x-5 border-b px-3 py-2">
          {columns.map((column) => (
            <span key={column.title} className="flex min-w-0">
              <SortHead
                column={column}
                sort={sort}
                onSort={onSort}
                track="agents.sort-config"
              />
            </span>
          ))}
        </div>
        <Pane
          after={
            <>
              {addRow([])}
              {event.options_in_app === true && (
                <p className="type-secondary text-text-hint m-0 px-3 py-6">
                  {`Other options are set and kept in the ${event.name} app`}
                </p>
              )}
            </>
          }
        >
          {shown.length > 0 ? (
            <ul className="m-0 flex list-none flex-col p-0">{rows(shown)}</ul>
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
