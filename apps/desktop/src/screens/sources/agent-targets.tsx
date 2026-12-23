// The install targets of a `skill add` (DESIGN.md §6 "Agent picker"): "Add to" and round logo
// toggles, at most five, the rest behind a "+n" button that opens the agent picker. Universal is
// one of them, its logo the stacked logos of agents that read its folder. The Add skills bar of
// Sources shows it; `useAgentTargets` holds the choice, also for the Add skill dialog's agent
// step. It starts as every agent but those the user left out of the last install, kept in
// localStorage.
import { useLocalStorage } from "@mantine/hooks";
import { Fragment, useId, useState } from "react";

import type { Configuration } from "#/cli/events.gen.ts";
import {
  AgentListCard,
  AgentLogo,
  LogoStack,
} from "#/components/agent-logo.tsx";
import { Button } from "#/components/ui/button.tsx";
import { Toggle } from "#/components/ui/toggle.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "#/components/ui/tooltip.tsx";
import { UNIVERSAL } from "#/screens/skills/sightings.ts";
import {
  AgentPickerDialog,
  readBy,
} from "#/screens/sources/agent-picker-dialog.tsx";
import {
  directConfigurations,
  universalConfigurations,
} from "#/screens/sources/projection.ts";
import { useAppStore } from "#/store/store.ts";

/** How many target logos show before the rest go behind the "+n" button. */
const SHOWN_TARGETS = 5;

const noConfigurations: Configuration[] = [];

const noIds: string[] = [];

/**
 * The install targets the user chose, from the inventory's configurations: every one that takes
 * a placement but those left out of the last install, until the user changes them. `direct` are
 * the configurations that take a placement, Universal among them, `universal` those that read
 * Universal's folder, `chosen` the ids of the targets in inventory order, `noneChosen` when
 * there are targets and none is chosen, which `skill add` would take as all of them. `choose`
 * sets the targets at once; `remember` keeps the choice for the next install.
 */
export const useAgentTargets = () => {
  const configurations =
    useAppStore((s) => s.inventory?.configurations) ?? noConfigurations;
  const [targets, setTargets] = useState<string[] | undefined>();
  const [leftOut, setLeftOut] = useLocalStorage<string[]>({
    defaultValue: noIds,
    getInitialValueInEffect: false,
    key: "agentx.install-left-out",
  });
  const direct = directConfigurations(configurations);
  const universal = universalConfigurations(configurations);
  const chosen = direct
    .map((c) => c.id)
    .filter((id) =>
      targets === undefined ? !leftOut.includes(id) : targets.includes(id)
    );
  const toggle = (id: string) => {
    setTargets(
      chosen.includes(id) ? chosen.filter((t) => t !== id) : [...chosen, id]
    );
  };
  const clear = () => {
    setTargets([]);
  };
  const remember = () => {
    setLeftOut(direct.map((c) => c.id).filter((id) => !chosen.includes(id)));
  };
  return {
    choose: setTargets,
    chosen,
    clear,
    direct,
    noneChosen: direct.length > 0 && chosen.length === 0,
    remember,
    toggle,
    universal,
  };
};

/** The ids of `direct`, the chosen ones first, each group with Universal first, then in inventory order. */
const targetOrder = (direct: Configuration[], targets: string[]) => {
  const ids = direct.map((c) => c.id);
  const ordered = [
    ...ids.filter((id) => id === UNIVERSAL),
    ...ids.filter((id) => id !== UNIVERSAL),
  ];
  return [
    ...ordered.filter((id) => targets.includes(id)),
    ...ordered.filter((id) => !targets.includes(id)),
  ];
};

/**
 * The configurations shown as logos, and the rest, in `order`. A configuration the order does not
 * know yet (a new inventory) goes last. When one more would fit in place of the "+n" button, all
 * of them show.
 */
const splitTargets = (direct: Configuration[], order: string[]) => {
  const rank = (c: Configuration) => {
    const i = order.indexOf(c.id);
    return i === -1 ? order.length : i;
  };
  const ordered = [...direct];
  ordered.sort((a, b) => rank(a) - rank(b));
  return ordered.length <= SHOWN_TARGETS + 1
    ? { hidden: [], shown: ordered }
    : {
        hidden: ordered.slice(SHOWN_TARGETS),
        shown: ordered.slice(0, SHOWN_TARGETS),
      };
};

/** "16 more agents", and how many of them are chosen. */
const moreLabel = (hidden: number, chosen: number) =>
  chosen === 0
    ? `${hidden} more agents`
    : `${hidden} more agents, ${chosen} chosen`;

/**
 * "Add to" and the targets as logo toggles, laid out by the parent's flex row. The order is fixed
 * when it mounts and when the agent picker closes, so a logo stays in place while it is toggled.
 */
export const AgentTargets = ({
  skills,
  direct,
  universal,
  targets,
  onToggleTarget,
  onClearTargets,
  disabled,
}: {
  /** How many skills the install adds, for the agent picker's subtitle. */
  skills: number;
  /** The configurations that take a placement, Universal among them, in inventory order. */
  direct: Configuration[];
  /** The configurations that read Universal's folder. */
  universal: Configuration[];
  /** The ids of the chosen targets. */
  targets: string[];
  onToggleTarget: (id: string) => void;
  onClearTargets: () => void;
  /** The install runs: the choice is fixed. */
  disabled: boolean;
}) => {
  const [order, setOrder] = useState(() => targetOrder(direct, targets));
  const [picking, setPicking] = useState(false);
  const readersId = useId();
  const { shown, hidden } = splitTargets(direct, order);
  const logoToggle = (c: Configuration) => {
    const stacked = c.id === UNIVERSAL && universal.length > 0;
    const toggle = (
      <Toggle
        kind="logo"
        track="agent-targets.toggle"
        pressed={targets.includes(c.id)}
        disabled={disabled}
        onPressedChange={() => {
          onToggleTarget(c.id);
        }}
        aria-label={c.name}
        aria-describedby={stacked ? readersId : undefined}
      >
        {stacked ? (
          <LogoStack
            clients={universal.slice(0, 3)}
            size={28}
            tooltip={false}
            decorative
          />
        ) : (
          <AgentLogo client={c} size={28} tooltip={false} decorative />
        )}
      </Toggle>
    );
    return stacked ? (
      <Fragment key={c.id}>
        <AgentListCard
          title={c.name}
          clients={universal}
          placement="below-start"
        >
          {toggle}
        </AgentListCard>
        <span id={readersId} hidden>
          {readBy(universal)}
        </span>
      </Fragment>
    ) : (
      <Tooltip key={c.id}>
        <TooltipTrigger asChild>{toggle}</TooltipTrigger>
        <TooltipContent>{c.name}</TooltipContent>
      </Tooltip>
    );
  };
  const hiddenChosen = hidden.filter((c) => targets.includes(c.id)).length;
  return (
    <>
      <span className="type-secondary text-text-muted whitespace-nowrap">
        Add to
      </span>
      <fieldset className="m-0 flex items-center gap-2 border-0 p-0">
        <legend className="sr-only">Add to</legend>
        {shown.map(logoToggle)}
        {hidden.length > 0 && (
          <Button
            variant={hiddenChosen > 0 ? "secondary-chosen" : "secondary"}
            size="target"
            track="agent-targets.more"
            disabled={disabled}
            aria-haspopup="dialog"
            aria-label={moreLabel(hidden.length, hiddenChosen)}
            onClick={() => {
              setPicking(true);
            }}
          >
            {`+${hiddenChosen > 0 ? hiddenChosen : hidden.length}`}
          </Button>
        )}
      </fieldset>
      <AgentPickerDialog
        open={picking}
        onOpenChange={(open) => {
          setPicking(open);
          if (!open) {
            setOrder(targetOrder(direct, targets));
          }
        }}
        skills={skills}
        configurations={direct}
        universal={universal}
        targets={targets}
        onToggleTarget={onToggleTarget}
        onClearTargets={onClearTargets}
      />
    </>
  );
};
