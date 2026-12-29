// An agent beside the table (DESIGN.md §6 "Sheet (agent)"): its options, its instructions, what
// changed in both, and the skills, MCP servers and plugins it has. The sheet covers no part of the
// page with a scrim, so the table stays readable and a click on a row, or an arrow key, goes to
// another agent.
import { useEffect, useState } from "react";

import type { Configuration, InventoryEvent } from "#/cli/events.gen.ts";
import { AgentLogo } from "#/components/agent-logo.tsx";
import { ChevronIcon } from "#/components/icons/chevron.tsx";
import { ProblemText } from "#/components/problem-text.tsx";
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
import { useScreenShown } from "#/lib/screen-shown.ts";
import { cn } from "#/lib/utils.ts";
import { ConfigTab } from "#/screens/agents/config-tab.tsx";
import {
  PluginsTab,
  ServersTab,
  SkillsTab,
} from "#/screens/agents/contents-tabs.tsx";
import { countsOf } from "#/screens/agents/counts.ts";
import { EmptyTab } from "#/screens/agents/empty-tab.tsx";
import { HistoryTab } from "#/screens/agents/history-tab.tsx";
import { InstructionsTab } from "#/screens/agents/instructions-tab.tsx";
import { besideAgent, closeAgent, stepAgent } from "#/screens/agents/open.ts";
import type { AgentTab } from "#/screens/agents/open.ts";
import { RemoveButton } from "#/screens/agents/remove.tsx";
import type { SkillRow } from "#/screens/skills/projection.ts";
import { UNIVERSAL } from "#/screens/skills/sightings.ts";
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
const onArrowKey = (order: string[]) => (event: KeyboardEvent) => {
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
  stepAgent(order, by);
};

const stepButtons = [
  { by: -1, key: "←", label: "Previous agent", track: "agents.previous" },
  { by: 1, key: "→", label: "Next agent", track: "agents.next" },
] as const;

const Steps = ({ id, order }: { id: string; order: string[] }) =>
  stepButtons.map(({ by, key, label, track }) => (
    <Tooltip key={label}>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          track={track}
          aria-label={label}
          disabled={besideAgent(order, id, by) === undefined}
          onClick={() => {
            stepAgent(order, by);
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

const agentTabs = [
  "skills",
  "servers",
  "plugins",
  "instructions",
  "config",
  "history",
] as const satisfies AgentTab[];

/** Universal is a folder of skills and one file of instructions, and has nothing else. */
const universalTabs: AgentTab[] = ["skills", "instructions", "history"];

const tabNames = {
  config: "Config",
  history: "History",
  instructions: "Instructions",
  plugins: "Plugins",
  servers: "MCPs",
  skills: "Skills",
} satisfies Record<AgentTab, string>;

/** What the agent's own files hold: its options, its instructions or what changed in them. */
const FilesTab = ({
  id,
  now,
  tab,
}: {
  id: string;
  now: number;
  tab: "config" | "history" | "instructions";
}) => {
  const event = useAppStore((s) => s.agentReads[id]?.event);
  if (event === undefined) {
    return <Unread id={id} />;
  }
  if (!event.known) {
    return (
      <EmptyTab
        tab={tab}
        title={`agentx does not know where ${event.name} keeps its options and instructions`}
      />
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

interface AgentProps {
  c: Configuration;
  inventory: InventoryEvent;
  skills: SkillRow[];
}

const TabBody = ({
  now,
  tab,
  ...agent
}: AgentProps & { now: number; tab: AgentTab }) => {
  if (tab === "skills") {
    return <SkillsTab c={agent.c} skills={agent.skills} />;
  }
  if (tab === "servers") {
    return <ServersTab c={agent.c} inventory={agent.inventory} />;
  }
  return tab === "plugins" ? (
    <PluginsTab c={agent.c} inventory={agent.inventory} />
  ) : (
    <FilesTab id={agent.c.id} now={now} tab={tab} />
  );
};

const Agent = ({
  c,
  order,
  inventory,
  skills,
  now,
  tab,
  onTab,
}: AgentProps & {
  order: string[];
  now: number;
  tab: AgentTab;
  onTab: (tab: AgentTab) => void;
}) => {
  const universal = c.id === UNIVERSAL;
  const tabs: AgentTab[] = universal ? universalTabs : agentTabs;
  const counts: Partial<Record<AgentTab, number>> = countsOf(
    inventory,
    skills,
    c
  );
  return (
    <>
      <SheetHeader
        actions={
          <div className="flex gap-1">
            <Steps id={c.id} order={order} />
          </div>
        }
      >
        <div className="flex items-center gap-4">
          <AgentLogo client={c} size={44} tooltip={false} decorative />
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <SheetTitle>{c.name}</SheetTitle>
            {!universal && <RemoveButton c={c} size="sm" />}
          </div>
        </div>
      </SheetHeader>
      <Tabs
        fill
        value={tabs.includes(tab) ? tab : tabs[0]}
        onValueChange={(value) => {
          const to = tabs.find((t) => t === value);
          if (to !== undefined) {
            onTab(to);
          }
        }}
      >
        <TabsList>
          {tabs.map((t) => (
            <TabsTrigger key={t} value={t} track={`agents.tab-${t}`}>
              {tabNames[t]}
              {counts[t] !== undefined && (
                <span className="type-technical-sm text-text-hint">
                  {counts[t]}
                </span>
              )}
            </TabsTrigger>
          ))}
        </TabsList>
        {tabs.map((t) => (
          <TabsContent key={t} fill value={t}>
            <TabBody
              c={c}
              inventory={inventory}
              skills={skills}
              now={now}
              tab={t}
            />
          </TabsContent>
        ))}
      </Tabs>
    </>
  );
};

interface AgentSheetProps {
  c: Configuration | undefined;
  /** The ids of the agents, as the table has them. */
  order: string[];
  inventory: InventoryEvent | undefined;
  skills: SkillRow[];
  now: number;
  tab: AgentTab;
  onTab: (tab: AgentTab) => void;
}

const ShownSheet = ({ c, order, inventory, ...tabs }: AgentSheetProps) => {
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
  // An agent that is open as the page comes back is in its place at once.
  const [still, setStill] = useState(open);
  if (still && !open) {
    setStill(false);
  }
  useEffect(() => {
    const onKeyDown = onArrowKey(order);
    if (open) {
      window.addEventListener("keydown", onKeyDown);
    }
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, order]);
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
        still={still}
        aria-describedby={undefined}
        onPointerDownOutside={(event) => {
          const { target } = event.detail.originalEvent;
          if (
            target instanceof Element &&
            target.closest("[data-agent], thead") !== null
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
          <Agent c={kept} order={order} inventory={inventory} {...tabs} />
        )}
      </SheetContent>
    </Sheet>
  );
};

/** The agent `c` beside the table while the page shows; closed while there is none. */
export const AgentSheet = (props: AgentSheetProps) =>
  useScreenShown() && <ShownSheet {...props} />;
