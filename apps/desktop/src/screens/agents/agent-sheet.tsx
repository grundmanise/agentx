// An agent beside the table (DESIGN.md §6 "Sheet (agent)"): its options, its instructions and what
// changed in both. The sheet covers no part of the page with a scrim, so the table stays readable
// and a click on a row, or an arrow key, goes to another agent.
import { useEffect, useState } from "react";

import type {
  AgentEvent,
  Configuration,
  InventoryEvent,
} from "#/cli/events.gen.ts";
import { AgentLogo } from "#/components/agent-logo.tsx";
import { ChevronIcon } from "#/components/icons/chevron.tsx";
import { ProblemText } from "#/components/problem-text.tsx";
import { SelectableLink } from "#/components/selectable-link.tsx";
import { Button } from "#/components/ui/button.tsx";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "#/components/ui/sheet.tsx";
import { Spinner } from "#/components/ui/spinner.tsx";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "#/components/ui/tabs.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "#/components/ui/tooltip.tsx";
import { revealInFinder, showInLabel } from "#/lib/reveal.ts";
import { useScreenShown } from "#/lib/screen-shown.ts";
import { cn } from "#/lib/utils.ts";
import { CountLink, countKinds } from "#/screens/agents/agent-row.tsx";
import { ConfigTab } from "#/screens/agents/config-tab.tsx";
import { countsOf } from "#/screens/agents/counts.ts";
import { HistoryTab } from "#/screens/agents/history-tab.tsx";
import { InstructionsTab } from "#/screens/agents/instructions-tab.tsx";
import { besideAgent, closeAgent, stepAgent } from "#/screens/agents/open.ts";
import type { AgentTab } from "#/screens/agents/open.ts";
import { useShownPath } from "#/screens/agents/paths.ts";
import { PlacementControl } from "#/screens/agents/placement-control.tsx";
import { RemoveButton } from "#/screens/agents/remove.tsx";
import { seesUniversal, UNIVERSAL } from "#/screens/skills/sightings.ts";
import { useStartup } from "#/startup/startup.ts";
import { loadAgent } from "#/store/loaders.ts";
import { useAppStore } from "#/store/store.ts";

const steps: Partial<Record<string, -1 | 1>> = {
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -1,
};

/** What keeps the arrow keys for itself while it holds the focus. */
const KEEPS_ARROWS =
  "input, textarea, [contenteditable=true], [role=tablist], [role=radiogroup], [role=listbox], [role=combobox], section[tabindex]";

/** What takes the keyboard while it is open, over the sheet. */
const ON_TOP =
  "[role=menu], [role=alertdialog], [role=dialog]:not([data-slot=sheet-content]), [data-slot=sheet-overlay]";

/** An arrow key goes to the agent above or below in the table, unless something else takes it. */
const onArrowKey = (event: KeyboardEvent) => {
  const by = steps[event.key];
  if (
    by === undefined ||
    event.defaultPrevented ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    !useStartup.getState().ready ||
    (event.target instanceof Element &&
      event.target.closest(KEEPS_ARROWS) !== null) ||
    document.querySelector(ON_TOP) !== null
  ) {
    return;
  }
  event.preventDefault();
  stepAgent(by);
};

const stepButtons = [
  { by: -1, key: "←", label: "Previous agent", track: "agents.previous" },
  { by: 1, key: "→", label: "Next agent", track: "agents.next" },
] as const;

const Steps = ({ id, inventory }: { id: string; inventory: InventoryEvent }) =>
  stepButtons.map(({ by, key, label, track }) => (
    <Tooltip key={label}>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          track={track}
          aria-label={label}
          disabled={besideAgent(inventory.configurations, id, by) === undefined}
          onClick={() => {
            stepAgent(by);
          }}
        >
          <span className={cn("flex", by === -1 && "rotate-180")}>
            <ChevronIcon size="sm" />
          </span>
        </Button>
      </TooltipTrigger>
      <TooltipContent>{`${label} ${key}`}</TooltipContent>
    </Tooltip>
  ));

/** The agent's folder and its counts, each a link. */
const Facts = ({
  c,
  inventory,
}: {
  c: Configuration;
  inventory: InventoryEvent;
}) => {
  const shown = useShownPath();
  const counts = countsOf(inventory, c);
  return (
    <span className="type-secondary text-text-hint flex min-w-0 flex-wrap items-center gap-x-2">
      <span className="type-technical-sm min-w-0 truncate">
        <SelectableLink
          track="agents.path-reveal"
          href={`file://${c.path}`}
          title={`${showInLabel()}: ${c.path}`}
          tone="caption"
          onOpen={() => {
            void revealInFinder(c.path);
          }}
        >
          {shown(c.path)}
        </SelectableLink>
      </span>
      {countKinds.map((kind) => {
        const n = counts[kind.kind];
        return (
          n !== undefined && (
            <span key={kind.kind} className="flex gap-2">
              <span aria-hidden>·</span>
              <CountLink c={c} n={n} kind={kind} words />
            </span>
          )
        );
      })}
    </span>
  );
};

/** What a tab shows until the agent was read, or when it cannot be. */
const Unread = ({ id }: { id: string }) => {
  const problem = useAppStore((s) => s.agentReads[id]?.problem);
  if (problem === undefined) {
    return (
      <span className="text-text-hint flex justify-center py-8">
        <Spinner />
      </span>
    );
  }
  return (
    <div className="flex flex-col items-start gap-3">
      <ProblemText problem={problem} />
      <Button
        variant="ghost"
        size="sm"
        track="agents.read-again"
        onClick={() => {
          void loadAgent(id);
        }}
      >
        Try again
      </Button>
    </div>
  );
};

const tabNames = {
  config: "Config",
  history: "History",
  instructions: "Instructions",
} satisfies Record<AgentTab, string>;

const TabBody = ({
  event,
  now,
  tab,
}: {
  event: AgentEvent;
  now: number;
  tab: AgentTab;
}) => {
  if (!event.known) {
    return (
      <p className="type-secondary text-text-hint m-0">
        {`agentx does not know the files ${event.name} keeps its options and instructions in.`}
      </p>
    );
  }
  if (tab === "config") {
    return <ConfigTab key={event.id} event={event} now={now} />;
  }
  return tab === "instructions" ? (
    <InstructionsTab key={event.id} event={event} now={now} />
  ) : (
    <HistoryTab key={event.id} event={event} now={now} />
  );
};

const Agent = ({
  c,
  inventory,
  now,
  tab,
  onTab,
}: {
  c: Configuration;
  inventory: InventoryEvent;
  now: number;
  tab: AgentTab;
  onTab: (tab: AgentTab) => void;
}) => {
  const event = useAppStore((s) => s.agentReads[c.id]?.event);
  const universal = c.id === UNIVERSAL;
  const tabs: AgentTab[] = universal
    ? ["instructions", "history"]
    : ["config", "instructions", "history"];
  return (
    <>
      <SheetHeader actions={<Steps id={c.id} inventory={inventory} />}>
        <div className="flex items-start gap-4">
          <AgentLogo client={c} size={44} tooltip={false} decorative />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex items-center gap-3">
              <SheetTitle>{c.name}</SheetTitle>
              {!universal && <RemoveButton c={c} size="sm" />}
            </div>
            <Facts c={c} inventory={inventory} />
          </div>
        </div>
      </SheetHeader>
      <Tabs
        fill
        value={universal && tab === "config" ? "instructions" : tab}
        onValueChange={(value) => {
          const to = tabs.find((t) => t === value);
          if (to !== undefined) {
            onTab(to);
          }
        }}
      >
        <div className="flex flex-wrap items-center gap-4">
          <TabsList>
            {tabs.map((t) => (
              <TabsTrigger key={t} value={t} track={`agents.tab-${t}`}>
                {tabNames[t]}
              </TabsTrigger>
            ))}
          </TabsList>
          <span className="flex-1" />
          {!seesUniversal(c) && <PlacementControl c={c} />}
        </div>
        {tabs.map((t) => (
          <TabsContent key={t} fill value={t}>
            {event === undefined ? (
              <Unread id={c.id} />
            ) : (
              <TabBody event={event} now={now} tab={t} />
            )}
          </TabsContent>
        ))}
      </Tabs>
    </>
  );
};

/** The agent `c` beside the table; closed while there is none. */
export const AgentSheet = ({
  c,
  inventory,
  ...tabs
}: {
  c: Configuration | undefined;
  inventory: InventoryEvent | undefined;
  now: number;
  tab: AgentTab;
  onTab: (tab: AgentTab) => void;
}) => {
  const shown = useScreenShown();
  // The sheet shows the agent until it is closed for good, after its way out.
  const [kept, setKept] = useState(c);
  if (c !== undefined && c !== kept) {
    setKept(c);
  }
  const id = c?.id;
  // A new inventory follows every change of an agent's files, whoever made it.
  useEffect(() => {
    if (id !== undefined && inventory !== undefined) {
      void loadAgent(id);
    }
  }, [id, inventory]);
  const open = id !== undefined;
  useEffect(() => {
    if (open) {
      window.addEventListener("keydown", onArrowKey);
    }
    return () => {
      window.removeEventListener("keydown", onArrowKey);
    };
  }, [open]);
  if (!shown) {
    return null;
  }
  return (
    <Sheet
      kind="beside"
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          closeAgent();
        }
      }}
    >
      <SheetContent
        name="agent"
        aria-describedby={undefined}
        onPointerDownOutside={(event) => {
          const { target } = event.detail.originalEvent;
          if (
            target instanceof Element &&
            target.closest("[data-agent]") !== null
          ) {
            event.preventDefault();
          }
        }}
        onCloseAutoFocus={(event) => {
          if (
            kept !== undefined &&
            (document.activeElement ?? document.body) === document.body
          ) {
            event.preventDefault();
            document
              .querySelector<HTMLElement>(
                `[data-agent="${CSS.escape(kept.id)}"] button`
              )
              ?.focus({ preventScroll: true });
          }
        }}
      >
        {kept !== undefined && inventory !== undefined && (
          <Agent c={kept} inventory={inventory} {...tabs} />
        )}
      </SheetContent>
    </Sheet>
  );
};
