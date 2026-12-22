// The agent picker of the Add skills bar (DESIGN.md §6 "Agent picker"), "Where to install": a
// search over the names, then every configuration that takes a placement, Universal among them,
// by name. A row has its logo, name and path, and a checkbox that toggles the same targets as the
// bar's logos. Then Clear · Done.
import { useId, useState } from "react";
import type { ReactNode } from "react";

import type { Configuration } from "#/cli/events.gen.ts";
import { AgentLogo, LogoStack } from "#/components/agent-logo.tsx";
import { SearchIcon } from "#/components/icons/search.tsx";
import { Button } from "#/components/ui/button.tsx";
import { Checkbox } from "#/components/ui/checkbox.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "#/components/ui/dialog.tsx";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "#/components/ui/input-group.tsx";
import { UNIVERSAL } from "#/screens/skills/sightings.ts";

/**
 * A configuration that takes a placement, with the checkbox; the whole row toggles it. The agent
 * picker and the Add skill dialog's agent step list them.
 */
export const AgentRow = ({
  configuration,
  checked,
  onToggle,
  logo,
  disabled = false,
}: {
  configuration: Configuration;
  checked: boolean;
  onToggle: () => void;
  /** The row's logo, when not the client's own: Universal's is its agents' logos, stacked. */
  logo?: ReactNode;
  /** The install runs: the choice is fixed. */
  disabled?: boolean;
}) => {
  const id = useId();
  return (
    <li>
      <label
        htmlFor={id}
        className="rounded-agent-picker-row hover:bg-agent-picker-row-hover has-focus-visible:outline-shell-focus-ring flex cursor-pointer items-center gap-3 px-3 py-2 has-focus-visible:outline-2 has-focus-visible:-outline-offset-2"
      >
        {logo ?? <AgentLogo client={configuration} size={28} decorative />}
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="type-body text-text-primary truncate">
            {configuration.name}
          </span>
          <span className="type-technical-sm text-text-caption truncate">
            {configuration.path}
          </span>
        </span>
        <Checkbox
          id={id}
          track="agent-picker-dialog.row-select"
          aria-label={configuration.name}
          checked={checked}
          disabled={disabled}
          onCheckedChange={onToggle}
        />
      </label>
    </li>
  );
};

/**
 * Universal's logo in a row: the logos of the agents that read its folder, stacked, the first
 * three, and "+n", which lists the rest.
 */
export const universalLogo = (universal: Configuration[]) =>
  universal.length > 0 ? (
    <LogoStack
      clients={universal.slice(0, 3)}
      hidden={universal.slice(3)}
      size={28}
      decorative
    />
  ) : undefined;

/**
 * The configurations of `direct` that `query` finds, by name. Universal is found by the names of
 * the agents that read its folder too.
 */
export const searchAgents = (
  direct: Configuration[],
  universal: Configuration[],
  query: string
): Configuration[] => {
  const text = query.trim().toLowerCase();
  const named = (c: Configuration) => c.name.toLowerCase().includes(text);
  const found = direct.filter(
    (c) => named(c) || (c.id === UNIVERSAL && universal.some(named))
  );
  found.sort((a, b) => a.name.localeCompare(b.name));
  return found;
};

/** The agent picker: every install target, searchable by name. */
export const AgentPickerDialog = ({
  open,
  onOpenChange,
  skills,
  configurations,
  universal,
  targets,
  onToggleTarget,
  onClearTargets,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** How many skills the install adds, for the subtitle's wording. */
  skills: number;
  /** The configurations that take a placement, Universal among them. */
  configurations: Configuration[];
  /** The configurations that read Universal's folder. */
  universal: Configuration[];
  /** The ids of the chosen targets. */
  targets: string[];
  onToggleTarget: (id: string) => void;
  onClearTargets: () => void;
}) => {
  const [query, setQuery] = useState("");
  const one = skills === 1;
  const rows = searchAgents(configurations, universal, query);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setQuery("");
        }
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Where to install</DialogTitle>
          <DialogDescription>
            {`Choose agents to add the ${one ? "skill" : "skills"} to.`}
          </DialogDescription>
        </DialogHeader>
        <InputGroup>
          <InputGroupAddon>
            <SearchIcon size="xs" />
          </InputGroupAddon>
          <InputGroupInput
            autoFocus
            kind="list-search"
            type="search"
            aria-label="Search agents"
            placeholder="Search agents"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
            }}
          />
        </InputGroup>
        {rows.length === 0 ? (
          <p className="type-secondary text-text-muted m-0 py-2 text-center">
            No agents match
          </p>
        ) : (
          <ul
            aria-label="Agents"
            className="max-h-agent-picker-list m-0 flex list-none flex-col overflow-auto p-0"
          >
            {rows.map((c) => (
              <AgentRow
                key={c.id}
                configuration={c}
                logo={c.id === UNIVERSAL ? universalLogo(universal) : undefined}
                checked={targets.includes(c.id)}
                onToggle={() => {
                  onToggleTarget(c.id);
                }}
              />
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button
            variant="ghost"
            track="agent-picker-dialog.clear"
            disabled={targets.length === 0}
            onClick={onClearTargets}
          >
            Clear
          </Button>
          <Button
            variant="primary"
            track="agent-picker-dialog.done"
            onClick={() => {
              setQuery("");
              onOpenChange(false);
            }}
          >
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
