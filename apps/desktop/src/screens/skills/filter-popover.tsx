import { useState } from "react";
import type { ReactNode } from "react";

import type { Configuration } from "#/cli/events.gen.ts";
import { AgentLogo, LogoStack } from "#/components/agent-logo.tsx";
import {
  CheckOption,
  ChoiceGroup,
  ChoicePills,
  FilterButton,
} from "#/components/filter-controls.tsx";
import { Button } from "#/components/ui/button.tsx";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "#/components/ui/popover.tsx";
import {
  filterCount,
  GROUP_BUILT_IN,
  GROUP_DISK,
  GROUP_PLUGINS,
  GROUP_MACHINE,
  groupName,
  noFilters,
  showCounts,
} from "#/screens/skills/projection.ts";
import type { Filters, Show, SkillRow } from "#/screens/skills/projection.ts";
import { useSets } from "#/screens/skills/sets.ts";
import { seesUniversal, UNIVERSAL } from "#/screens/skills/sightings.ts";

const shows: { value: Show; label: string }[] = [
  { label: groupName(GROUP_MACHINE), value: "machine" },
  { label: groupName(GROUP_PLUGINS), value: "plugins" },
  { label: groupName(GROUP_DISK), value: "unmanaged" },
  { label: groupName(GROUP_BUILT_IN), value: "built-in" },
  { label: "Updates", value: "updates" },
];

const notInSet: { value: Show; label: string } = {
  label: "Not in a set",
  value: "no-set",
};

/** The names of the clients that read Universal, for the Universal choice. */
export const universalNames = (universal: Configuration[]) =>
  universal.map((c) => c.name).join(", ");

/** The agent choices AGENTS shows before the rest is asked for. */
const AGENTS_SHOWN = 6;

/** How many logos the Universal choice shows before "+n". */
const UNIVERSAL_LOGOS = 3;

/**
 * The choices of AGENTS: Universal, then every other agent by name. A machine can have dozens of
 * configurations, so the list shows the first few and every choice that is checked, or was since
 * the popover opened, and a button shows the rest. With `universal` off, as on the Plugins
 * screen, every configuration is a choice of its own and there is no Universal.
 */
export const AgentChoices = ({
  configurations,
  checked,
  onToggle,
  universal: withUniversal = true,
}: {
  configurations: Configuration[];
  /** Whether Universal and the clients that read it are one Universal choice. */
  universal?: boolean;
  /** The agents of the filters: configuration ids, and UNIVERSAL. */
  checked: string[];
  onToggle: (agent: string, checked: boolean) => void;
}) => {
  const universal = withUniversal ? configurations.filter(seesUniversal) : [];
  const choices: {
    id: string;
    name: string;
    label: ReactNode;
  }[] = configurations
    .filter(
      (c) => !universal.includes(c) && !(withUniversal && c.id === UNIVERSAL)
    )
    .map((c) => ({
      id: c.id,
      label: (
        <>
          <AgentLogo client={c} size={20} decorative />
          <span className="type-secondary text-text-primary truncate">
            {c.name}
          </span>
        </>
      ),
      name: c.name,
    }));
  choices.sort((a, b) => a.name.localeCompare(b.name));
  if (universal.length > 0) {
    choices.unshift({
      id: UNIVERSAL,
      label: (
        <>
          <span className="shrink-0">
            <LogoStack
              clients={universal.slice(0, UNIVERSAL_LOGOS)}
              hidden={universal.slice(UNIVERSAL_LOGOS)}
              size={20}
              decorative
            />
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="type-secondary text-text-primary">Universal</span>
            <span className="type-row-desc text-text-hint truncate">
              {universalNames(universal)}
            </span>
          </span>
        </>
      ),
      name: "Universal",
    });
  }

  // A choice checked since the popover opened stays in view, so unchecking it does not hide it.
  const [kept, setKept] = useState(() => new Set(checked));
  if (checked.some((id) => !kept.has(id))) {
    setKept(new Set([...kept, ...checked]));
  }

  const [expanded, setExpanded] = useState(false);
  // A button that would show one more row takes the room of that row: show the row instead.
  const short = choices.length <= AGENTS_SHOWN + 1;
  const shown = choices.filter(
    (c, i) => short || expanded || i < AGENTS_SHOWN || kept.has(c.id)
  );
  const hidden = choices.length - shown.length;

  return (
    <div className="flex flex-col">
      {shown.map((c) => (
        <CheckOption
          track="skills-filter.toggle-agent"
          key={c.id}
          checked={checked.includes(c.id)}
          onChange={(on) => {
            onToggle(c.id, on);
          }}
        >
          {c.label}
        </CheckOption>
      ))}
      {(expanded || hidden > 0) && !short && (
        <div className="flex pt-1">
          <Button
            track="skills-filter.show-more"
            variant="ghost"
            size="sm"
            aria-expanded={expanded}
            onClick={() => {
              setExpanded(!expanded);
            }}
          >
            {expanded ? "Show fewer" : `Show ${hidden} more`}
          </Button>
        </div>
      )}
    </div>
  );
};

/**
 * The Filter button and its popover: SHOW (every skill, or any of the fixed groups and the skills
 * with an update), AGENTS (any of, Universal standing for itself and every client that reads it),
 * and Reset filters while any is applied. SHOW has the skills in no set too, among every skill once
 * there is a set. It scrolls when the window has no room for all of it.
 */
export const FilterPopover = ({
  rows,
  configurations,
  filters,
  inSet,
  onChange,
}: {
  /** Every row, before the filters: the SHOW counts come from them. */
  rows: SkillRow[];
  configurations: Configuration[];
  filters: Filters;
  /** Whether the list is an open set's. */
  inSet: boolean;
  onChange: (filters: Filters) => void;
}) => {
  const [open, setOpen] = useState(false);
  const counts = showCounts(rows, filters, inSet);
  const count = filterCount(filters);
  // It stays while it is on, so that it can be turned off once the last set is gone.
  const hasSets = useSets().length > 0 || filters.show.includes("no-set");
  const choices = hasSets && !inSet ? [...shows, notInSet] : shows;

  const toggleAgent = (agent: string, checked: boolean) => {
    onChange({
      ...filters,
      agents: checked
        ? [...filters.agents, agent]
        : filters.agents.filter((a) => a !== agent),
    });
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FilterButton track="skills.filter" count={count} />
      </PopoverTrigger>
      <PopoverContent aria-label="Filters">
        <ChoiceGroup caption="Show">
          <ChoicePills
            track="skills-filter.show"
            all={{ count: counts.all, label: "All skills" }}
            options={choices.map((s) => ({ ...s, count: counts[s.value] }))}
            values={filters.show}
            onChange={(show) => {
              onChange({ ...filters, show });
            }}
          />
        </ChoiceGroup>
        <ChoiceGroup caption="Agents">
          <AgentChoices
            configurations={configurations}
            checked={filters.agents}
            onToggle={toggleAgent}
          />
        </ChoiceGroup>
        {count > 0 && (
          <div className="flex">
            <Button
              track="skills-filter.reset"
              variant="ghost"
              size="sm"
              onClick={() => {
                onChange({ ...noFilters, name: filters.name });
              }}
            >
              Reset filters
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
};
