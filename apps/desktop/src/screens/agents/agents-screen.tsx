// The Agents page (DESIGN.md §6 "Agent client card" and "Universal card"): every agent
// configuration the scan detected, with its counts. A card's switch decides only where later
// installs and creations go when no agent is named: `config enable <id>` and `config disable
// <id>`. Universal leads its own card, with the clients that read its skills folder beside it in
// columns with no switch: they see what is placed there whatever their setting. A card's
// Placement control decides how later placements there are made, as a symlink to the library or as
// a copy (`config placement <id> symlink|copy`); skills already placed keep their kind, unless
// Convert on the toast converts them (`--convert`). Remove, in the menu of a card and of each
// column of the Universal card, deletes the configuration's directory after one confirm dialog
// (`config remove <id> --yes`): the user decides what goes, and the cards follow the inventory
// that comes after the command. A click on a card, or a column of the Universal card, selects it;
// the floating bar then enables, disables or removes every selected agent at once.
import { useId, useState } from "react";

import type { Configuration, InventoryEvent } from "#/cli/events.gen.ts";
import { AgentLogo, LogoStack } from "#/components/agent-logo.tsx";
import { Segmented } from "#/components/filter-controls.tsx";
import { MoreIcon } from "#/components/icons/more.tsx";
import { SelectableLink } from "#/components/selectable-link.tsx";
import { Button } from "#/components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu.tsx";
import { Spinner } from "#/components/ui/spinner.tsx";
import { Switch } from "#/components/ui/switch.tsx";
import { Toggle } from "#/components/ui/toggle.tsx";
import { openForAgent } from "#/lib/agent-route.ts";
import { plural } from "#/lib/plural.ts";
import { revealInFinder } from "#/lib/reveal.ts";
import { BulkBar } from "#/screens/agents/bulk-bar.tsx";
import { countsOf, placedAsCount } from "#/screens/agents/counts.ts";
import { removedText, removeFailure } from "#/screens/agents/remove.ts";
import { Confirm } from "#/screens/settings/confirm.tsx";
import { convertedText } from "#/screens/skills/placements.ts";
import { seesUniversal, UNIVERSAL } from "#/screens/skills/sightings.ts";
import { agentx, usePending } from "#/store/runner.ts";
import { useAppStore } from "#/store/store.ts";

/**
 * "{n} skills", the number in `text.primary`; the whole reads as one text. Unless it is 0, it is a
 * link to the screen at `path` filtered to `agent`.
 */
const Count = ({
  n,
  noun,
  path,
  agent,
}: {
  n: number;
  noun: string;
  path: string;
  /** A configuration id, or the Skills screen's Universal. */
  agent: string;
}) => {
  const text = (
    <>
      <span className="text-text-primary font-medium">{n}</span>
      {plural(n, noun).slice(String(n).length)}
    </>
  );
  if (n === 0) {
    return <span>{text}</span>;
  }
  return (
    <span className="relative">
      <SelectableLink
        track={`agents.open-${noun}s`}
        href={`#${path}`}
        tone="inherit"
        onOpen={() => {
          openForAgent(path, agent);
        }}
      >
        {text}
      </SelectableLink>
    </span>
  );
};

/** The label of a configuration's switch: the runner's name for it. */
const switchLabel = (c: Configuration) => `enable ${c.id}`;

/** The label of a configuration's Placement control: the runner's name for it. */
const placementLabel = (c: Configuration) => `placement ${c.id}`;

type Placement = "symlink" | "copy";

const placements: { value: Placement; label: string }[] = [
  { label: "Symlink", value: "symlink" },
  { label: "Copy", value: "copy" },
];

/** What a card's Placement control decides, on hover. */
const placementTitle = (c: Configuration) =>
  `How new skills reach ${c.name}. Symlink: ${c.name} reads them from your library, so updates show at once. Copy: ${c.name} gets its own copy, for an agent client that doesn't follow symlinks. Skills already there stay as they are until you convert them.`;

/**
 * Converts the skills already in `c` to `mode`: `config placement <id> <mode> --convert`. The CLI
 * keeps a copy edited in place, and the toast says how many it kept.
 */
const convert = (c: Configuration, mode: Placement) => {
  void agentx(["config", "placement", c.id, mode, "--convert"], {
    label: placementLabel(c),
    success: (events) => convertedText(events, c.name, mode),
  });
};

/**
 * How later placements in the configuration are made: a symlink to the library (the default) or
 * a copy. The control shows the inventory's `placement` and is pending until the inventory that
 * follows the command arrives.
 */
const PlacementControl = ({
  c,
  inventory,
  disabled,
}: {
  c: Configuration;
  inventory: InventoryEvent;
  disabled: boolean;
}) => {
  const id = useId();
  const pending = usePending(placementLabel(c));
  const value: Placement = c.placement === "copy" ? "copy" : "symlink";
  const onChange = (mode: Placement) => {
    // The skills already there as the other kind, which the toast offers to convert.
    const n = placedAsCount(inventory, c.id, value);
    void agentx(["config", "placement", c.id, mode], {
      action:
        n > 0
          ? {
              label: "Convert existing",
              onClick: () => {
                convert(c, mode);
              },
              track: "placement-toast.convert",
            }
          : undefined,
      label: placementLabel(c),
      success:
        mode === "copy"
          ? `${c.name} now gets copies of new skills`
          : `${c.name} now gets symlinks to new skills`,
    });
  };
  return (
    <div className="relative mt-auto flex flex-col gap-2">
      <span className="flex items-center justify-between gap-2">
        <span id={id} className="type-caption text-text-caption">
          Placement
        </span>
        {pending && (
          <span className="text-text-hint flex">
            <Spinner />
          </span>
        )}
      </span>
      <Segmented
        track="agents.card-placement"
        options={placements}
        value={value}
        onChange={onChange}
        labelledBy={id}
        title={placementTitle(c)}
        surface="card"
        disabled={disabled}
        busy={pending}
      />
    </div>
  );
};

/** The label of a configuration's Remove: the runner's name for it. */
const removeLabel = (c: Configuration) => `remove ${c.id}`;

const remove = (c: Configuration) => {
  void agentx(["config", "remove", c.id, "--yes"], {
    failure: removeFailure,
    label: removeLabel(c),
    success: removedText,
  });
};

/**
 * The menu of a configuration's other actions: Remove, behind a dialog that names the directory
 * that is deleted.
 */
const AgentMenu = ({ c }: { c: Configuration }) => {
  const [confirming, setConfirming] = useState(false);
  const pending = usePending(removeLabel(c));
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            track="agents.card-menu"
            aria-label={`More actions for ${c.name}`}
            disabled={pending}
          >
            <MoreIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem
            track="agents.card-remove"
            onSelect={() => {
              setConfirming(true);
            }}
          >
            <span className="type-body text-text-primary">Remove</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Confirm
        open={confirming}
        onOpenChange={setConfirming}
        title={`Remove ${c.name}?`}
        description="Its configuration directory is deleted from this machine, with everything in it."
        detail={c.path}
        action="Remove"
        track="remove-agent-dialog.confirm"
        cancelTrack="remove-agent-dialog.cancel"
        onConfirm={() => {
          setConfirming(false);
          remove(c);
        }}
      />
    </>
  );
};

/** How an agent is selected: by a click on its card, the hit area of a toggle with no mark. */
interface Selectable {
  selected: boolean;
  onToggleSelect: () => void;
}

/** An agent's directory, a link over the card's selection that shows it in Finder. */
const AgentPath = ({ path }: { path: string }) => (
  <span className="type-technical relative max-w-full self-start truncate">
    <SelectableLink
      track="agents.path-reveal"
      href={`file://${path}`}
      title={path}
      tone="caption"
      onOpen={() => {
        void revealInFinder(path);
      }}
    >
      {path}
    </SelectableLink>
  </span>
);

/** Turns `c` on or off: `config enable <id>` or `config disable <id>`. */
const setEnabled = (c: Configuration, checked: boolean) => {
  if (checked) {
    void agentx(["config", "enable", c.id], {
      label: switchLabel(c),
      success: `${c.name} enabled`,
    });
  } else {
    void agentx(["config", "disable", c.id], {
      label: switchLabel(c),
      success: `${c.name} disabled. New skills won't go there by default.`,
    });
  }
};

/** The Enabled switch of a card, after a spinner while its command runs, then the card's menu. */
const CardControls = ({
  c,
  pending,
}: {
  c: Configuration;
  pending: boolean;
}) => (
  <span className="relative flex items-center gap-2">
    {pending && (
      <span className="text-text-hint flex">
        <Spinner />
      </span>
    )}
    <Switch
      track="agents.card-enable"
      aria-label="Enabled"
      title={
        c.enabled
          ? "Enabled · new skills go here by default"
          : "Disabled · skipped by default"
      }
      checked={c.enabled}
      disabled={pending}
      aria-busy={pending ? true : undefined}
      onCheckedChange={(checked) => {
        setEnabled(c, checked);
      }}
    />
    <AgentMenu c={c} />
  </span>
);

const AgentCard = ({
  c,
  inventory,
  ...selection
}: Selectable & {
  c: Configuration;
  inventory: InventoryEvent;
}) => {
  const counts = countsOf(inventory, c);
  const pending = usePending(switchLabel(c));
  return (
    <article
      aria-label={c.name}
      data-selected={selection.selected ? "" : undefined}
      className="rounded-agent-card border-card-border bg-card-bg p-agent-card hover:border-agent-card-hover-border data-selected:border-agent-card-selected-border data-selected:bg-agent-card-selected-bg relative flex min-w-0 flex-col gap-4 border"
    >
      <Toggle
        kind="agent-card"
        track="agents.card-select"
        pressed={selection.selected}
        onPressedChange={() => {
          selection.onToggleSelect();
        }}
        aria-label={`Select ${c.name}`}
      />
      <div className="flex items-start justify-between gap-3">
        <AgentLogo client={c} size={44} decorative />
        <CardControls c={c} pending={pending} />
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <h2 className="type-agent-card-name text-card-title m-0">{c.name}</h2>
        <AgentPath path={c.path} />
      </div>
      <p className="type-secondary text-card-text m-0">
        <Count n={counts.skills} noun="skill" path="/skills" agent={c.id} />
        {" · "}
        <Count n={counts.servers} noun="server" path="/servers" agent={c.id} />
        {" · "}
        <Count n={counts.plugins} noun="plugin" path="/plugins" agent={c.id} />
      </p>
      <PlacementControl c={c} inventory={inventory} disabled={pending} />
    </article>
  );
};

/** The Universal card's logo stack shows this many logos, then "+n". */
const STACK_MAX = 5;

const UniversalCard = ({
  agent,
  universal,
  inventory,
  selected,
  onToggleSelect,
}: {
  /** The Universal configuration. */
  agent: Configuration;
  /** The configurations that read Universal's folder. */
  universal: Configuration[];
  inventory: InventoryEvent;
  /** The ids of the selected agents. */
  selected: ReadonlySet<string>;
  onToggleSelect: (c: Configuration) => void;
}) => {
  const pending = usePending(switchLabel(agent));
  return (
    <article
      aria-label="Universal"
      className="rounded-agent-card border-card-border bg-card-bg p-agent-card flex border"
    >
      <section
        aria-label={agent.name}
        className="w-universal-lead relative flex flex-none flex-col gap-4"
      >
        <Toggle
          kind="agent-lead"
          track="agents.card-select"
          pressed={selected.has(agent.id)}
          onPressedChange={() => {
            onToggleSelect(agent);
          }}
          aria-label={`Select ${agent.name}`}
        />
        <div className="flex items-start justify-between gap-3">
          <LogoStack
            clients={universal.slice(0, STACK_MAX)}
            hidden={universal.slice(STACK_MAX)}
            size={44}
            surface="card"
            decorative
          />
          <CardControls c={agent} pending={pending} />
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="type-agent-card-name text-card-title m-0">
            {agent.name}
          </h2>
          <AgentPath path={agent.path} />
          <span className="type-secondary text-card-text">
            A skills folder other agents read
          </span>
        </div>
        <p className="type-secondary text-card-text m-0">
          <Count
            n={countsOf(inventory, agent).skills}
            noun="skill"
            path="/skills"
            agent={UNIVERSAL}
          />
        </p>
        <PlacementControl c={agent} inventory={inventory} disabled={pending} />
      </section>
      <div className="grid-cols-universal grid min-w-0 flex-1 gap-y-5">
        {universal.map((c) => {
          const counts = countsOf(inventory, c);
          return (
            <section
              key={c.id}
              aria-label={c.name}
              className="border-shell-divider relative ml-5 flex min-w-0 flex-col gap-1 border-l pl-5"
            >
              <Toggle
                kind="agent-column"
                track="agents.card-select"
                pressed={selected.has(c.id)}
                onPressedChange={() => {
                  onToggleSelect(c);
                }}
                aria-label={`Select ${c.name}`}
              />
              <div className="flex items-center justify-between gap-3">
                <h3 className="type-agent-card-name text-card-title m-0">
                  {c.name}
                </h3>
                <span className="relative flex">
                  <AgentMenu c={c} />
                </span>
              </div>
              <AgentPath path={c.path} />
              <p className="type-secondary text-card-text m-0 pt-1">
                <Count
                  n={counts.skills}
                  noun="skill"
                  path="/skills"
                  agent={UNIVERSAL}
                />
                {" · "}
                <Count
                  n={counts.servers}
                  noun="server"
                  path="/servers"
                  agent={c.id}
                />
              </p>
            </section>
          );
        })}
      </div>
    </article>
  );
};

const noIds: ReadonlySet<string> = new Set();

export const AgentsScreen = () => {
  const inventory = useAppStore((s) => s.inventory);
  const [ids, setIds] = useState(noIds);
  const configurations = inventory?.configurations ?? [];
  const direct = configurations.filter(
    (c) => c.id !== UNIVERSAL && !seesUniversal(c)
  );
  const agent = configurations.find((c) => c.id === UNIVERSAL);
  const universal = configurations.filter(seesUniversal);
  // An agent the inventory no longer holds, once removed, is no longer selected.
  const chosen = configurations.filter((c) => ids.has(c.id));
  const selected = new Set(chosen.map((c) => c.id));
  const toggle = (c: Configuration) => {
    const next = new Set(selected);
    if (!next.delete(c.id)) {
      next.add(c.id);
    }
    setIds(next);
  };
  const clear = () => {
    setIds(noIds);
  };
  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <div className="pt-page-top px-page pb-page gap-page-title flex min-h-0 flex-1 flex-col overflow-auto">
        <h1 className="type-page-title text-text-primary m-0">Agents</h1>
        {inventory !== undefined && (
          <div className="flex flex-col gap-7">
            {agent !== undefined && (
              <UniversalCard
                agent={agent}
                universal={universal}
                inventory={inventory}
                selected={selected}
                onToggleSelect={toggle}
              />
            )}
            {direct.length > 0 && (
              <section
                aria-label="Direct agents"
                className="gap-agent-card grid grid-cols-4"
              >
                {direct.map((c) => (
                  <AgentCard
                    key={c.id}
                    c={c}
                    inventory={inventory}
                    selected={selected.has(c.id)}
                    onToggleSelect={() => {
                      toggle(c);
                    }}
                  />
                ))}
              </section>
            )}
            {configurations.length === 0 && (
              <p className="type-secondary text-text-hint m-0">
                No agent configurations detected on this machine
              </p>
            )}
          </div>
        )}
        {/* Room for the floating bar over the last row of cards. */}
        {chosen.length > 0 && <div className="h-floating-bar flex-none" />}
      </div>
      <BulkBar chosen={chosen} onClear={clear} />
    </div>
  );
};
