// AGENTS in the detail pane, a section that collapses. Collapsed, its header shows the logos of
// the agent clients that see the skill: Universal's clients first, in a bordered group, then the
// rest by name, up to MAX_LOGOS and a "+n" for the others; they wrap to a second line in a narrow
// pane. Open, it lists every agent client by name, Universal first, each a row that toggles the
// skill. The order is the same for every skill, whatever is on. A row runs one command and shows
// pending until the command ends and the next inventory arrives; the inventory then says what the
// row shows. A locked row runs nothing and toasts why; the toast of an unmanaged skill offers
// Import when the CLI can import it. A displaced row runs nothing: its switch is disabled, and its
// Tooltip says why.
import { useState } from "react";
import type { ReactNode } from "react";

import type { Configuration, LogEvent } from "#/cli/events.gen.ts";
import {
  AgentListCard,
  AgentLogo,
  LogoStack,
} from "#/components/agent-logo.tsx";
import { AgentToggle } from "#/components/agent-toggle.tsx";
import { CaptionToggle } from "#/components/caption-toggle.tsx";
import { LIST_GUIDE } from "#/components/list-guide.ts";
import { notify } from "#/components/toast.tsx";
import type { ToastAction } from "#/components/toast.tsx";
import {
  Collapsible,
  CollapsibleContent,
} from "#/components/ui/collapsible.tsx";
import { cn } from "#/lib/utils.ts";
import { adopt } from "#/screens/skills/actions.tsx";
import {
  inertReason,
  lockOf,
  placedNowhere,
  toggleLabel,
  toggleStateOf,
  toggleTitle,
  universalTitle,
} from "#/screens/skills/placements.ts";
import type { Lock } from "#/screens/skills/placements.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import { agentx, usePending } from "#/store/runner.ts";

/**
 * Whether a `skill remove --from <id>` left the skill where `id` still sees it: a directory or a
 * link agentx did not place there, which the CLI leaves as it is with a warning that ends
 * `<id> still sees it` (docs/spec/cli-contract.md, "What a removal may delete").
 */
const stillSees = (logs: LogEvent[], id: string) =>
  logs.some(
    (log) =>
      log.level === "warn" && log.message.endsWith(`; ${id} still sees it`)
  );

/**
 * A warning of a placement or a removal that `id` was left out of, in the toast's shorter words:
 * the path and what it is, then "It was left as is." The CLI's own line goes on to say whether `id`
 * still sees the skill, which the toast's title already says.
 */
const shortWarning = (message: string, id: string): string => {
  const ending = [
    `; ${id} still sees it`,
    `; no placement was made for ${id}`,
  ].find((e) => message.endsWith(e));
  const left = " and was left as it is";
  const what = ending === undefined ? "" : message.slice(0, -ending.length);
  if (!what.endsWith(left)) {
    return message;
  }
  const short = what
    .slice(0, -left.length)
    .replace(" did not place there", " didn't place")
    .replace(/ is not this skill$/u, " has other files");
  return `${short}. It was left as is.`;
};

/**
 * Adds or removes the skill's placement in `c`, with an Undo that does the opposite. Off: `skill
 * place <name> --to <id>`; on: `skill remove <name> --from <id>`. A placement that was skipped,
 * or a removal that left `c` seeing the skill, says so, with the CLI's warning under it, and has no
 * Undo: there is nothing to undo.
 */
const toggle = (row: SkillRow, c: Configuration, add: boolean) => {
  const undo: ToastAction = {
    label: "Undo",
    onClick: () => {
      toggle(row, c, !add);
    },
    track: "skill-agents.undo",
  };
  void agentx(
    add
      ? ["skill", "place", row.name, "--to", c.id]
      : ["skill", "remove", row.name, "--from", c.id],
    {
      action: (events, logs) =>
        (add ? placedNowhere(events) : stillSees(logs, c.id))
          ? undefined
          : undo,
      label: toggleLabel(row, c),
      success: (events, logs) => {
        if (add) {
          return placedNowhere(events)
            ? `${row.name} skill wasn't added to ${c.name}`
            : `Added ${row.name} skill to ${c.name}`;
        }
        return stillSees(logs, c.id)
          ? `${row.name} skill wasn't removed from ${c.name}`
          : `Removed ${row.name} skill from ${c.name}`;
      },
      warnings: (logs) => logs.map((log) => shortWarning(log.message, c.id)),
    }
  );
};

/** The action of a locked row's toast: Import, which unlocks the rows of an unmanaged skill. */
const unlockAction = (row: SkillRow, lock: Lock): ToastAction | undefined =>
  lock.action === "adopt"
    ? {
        label: "Import",
        onClick: () => {
          void adopt(row);
        },
        track: "skill-agents.import",
      }
    : undefined;

/** Toasts why the rows of `row` are locked, with what unlocks them. */
const notifyLocked = (row: SkillRow, lock: Lock) => {
  notify(lock.reason, unlockAction(row, lock));
};

const DirectRow = ({ row, c }: { row: SkillRow; c: Configuration }) => {
  const state = toggleStateOf(row, c);
  const locked = lockOf(row);
  const pending = usePending(toggleLabel(row, c));
  return (
    <AgentToggle
      track="skill-agents.toggle-agent"
      logo={<AgentLogo client={c} size={16} tooltip={false} decorative />}
      name={c.name}
      state={state}
      title={toggleTitle(row, c, state)}
      inert={inertReason(row, c, state)}
      locked={locked !== undefined}
      pending={pending}
      onClick={() => {
        if (locked !== undefined) {
          notifyLocked(row, locked);
        } else if (!pending) {
          toggle(row, c, state === "off");
        }
      }}
    />
  );
};

/** The most logos the collapsed header draws; a "+n" stands for the rest. */
const MAX_LOGOS = 30;

/** What a logo of the collapsed header overlaps: nothing, the logo before it, or the group's border. */
type Overlap = "none" | "logo" | "group";

/**
 * A logo of the collapsed header. Pointed at, it rises above its neighbours, like an icon in the
 * Dock; the box that takes the pointer stays put, so the logo does not slip from under it.
 */
const RaisedLogo = ({
  client,
  overlap,
}: {
  client: Configuration;
  overlap: Overlap;
}) => (
  <span
    className={cn(
      "group/logo relative flex hover:z-10",
      overlap === "logo" && "-ml-1.5",
      overlap === "group" && "-ml-2.5"
    )}
  >
    <span className="flex duration-150 group-hover/logo:-translate-y-1 motion-safe:transition-transform">
      <AgentLogo client={client} size={20} ring />
    </span>
  </span>
);

/**
 * The logos of the clients that see the skill: Universal's in a bordered group, named under the
 * border while one of them is pointed at, then the others; past MAX_LOGOS, a "+n" whose hover card
 * lists the rest. Every logo overlaps the one before it, the first after the group its border.
 */
const SeenBy = ({
  universal,
  direct,
}: {
  universal: Configuration[];
  direct: Configuration[];
}) => {
  const grouped = universal.slice(0, MAX_LOGOS);
  const loose = direct.slice(0, MAX_LOGOS - grouped.length);
  const rest = [
    ...universal.slice(grouped.length),
    ...direct.slice(loose.length),
  ];
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-y-4 pl-1.5">
      {grouped.length > 0 && (
        <span className="group/universal rounded-agent-group border-agent-group-border p-agent-group relative -ml-1.5 flex border">
          {grouped.map((c, i) => (
            <RaisedLogo
              key={c.id}
              client={c}
              overlap={i === 0 ? "none" : "logo"}
            />
          ))}
          {grouped.length > 1 && (
            <span
              aria-hidden
              className="type-agent-group-label text-agent-group-label pointer-events-none absolute inset-x-0 top-full mt-0.5 text-center opacity-0 group-hover/universal:opacity-100"
            >
              Universal
            </span>
          )}
        </span>
      )}
      {loose.map((c, i) => (
        <RaisedLogo
          key={c.id}
          client={c}
          overlap={i === 0 && grouped.length > 0 ? "group" : "logo"}
        />
      ))}
      {rest.length > 0 && (
        <AgentListCard clients={rest}>
          <span className="type-technical-sm text-text-hint ml-1.5 cursor-default">
            +{rest.length}
          </span>
        </AgentListCard>
      )}
    </div>
  );
};

const byName = (a: Configuration, b: Configuration) =>
  a.name.localeCompare(b.name);

export const AgentsSection = ({
  row,
  configurations,
  onRemove,
}: {
  row: SkillRow;
  configurations: Configuration[];
  /** Opens the Remove dialog: the Universal row, on, removes the skill from the machine. */
  onRemove: () => void;
}) => {
  const [open, setOpen] = useState(false);
  const direct = configurations.filter((c) => !c.reads_library);
  direct.sort(byName);
  const universal = configurations.filter((c) => c.reads_library);
  universal.sort(byName);
  const locked = lockOf(row);

  const rows: ReactNode[] = direct.map((c) => (
    <DirectRow key={c.id} row={row} c={c} />
  ));
  if (universal.length > 0) {
    rows.unshift(
      <AgentToggle
        key="universal"
        track="skill-agents.toggle-universal"
        logo={
          <LogoStack
            clients={universal.slice(0, 3)}
            size={16}
            tooltip={false}
            decorative
          />
        }
        name="Universal"
        state={row.universal ? "on" : "off"}
        title={universalTitle(row)}
        locked={locked !== undefined || !row.universal}
        onClick={() => {
          if (locked !== undefined) {
            notifyLocked(row, locked);
          } else if (row.universal) {
            onRemove();
          }
        }}
      />
    );
  }
  const seen = direct.filter((c) => toggleStateOf(row, c) !== "off");
  const count = seen.length + (row.universal ? 1 : 0);

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <div className="-ml-caption-toggle-hang flex items-center gap-2">
        <CaptionToggle
          track="skill-agents.expand"
          label="Agents"
          count={`${count} of ${rows.length}`}
        />
        {!open && (
          <SeenBy universal={row.universal ? universal : []} direct={seen} />
        )}
      </div>
      <CollapsibleContent asChild>
        <div
          className={cn(
            "-ml-caption-toggle-hang pl-caption-toggle-hang relative grid grid-cols-3 gap-x-2 pt-2",
            LIST_GUIDE
          )}
        >
          {rows}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
};
