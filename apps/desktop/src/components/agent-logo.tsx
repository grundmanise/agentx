import { cva } from "class-variance-authority";
import type { HTMLAttributes, ReactElement, RefCallback } from "react";

import claudeCode from "#/assets/logos/claude-code.svg";
import codex from "#/assets/logos/codex.svg";
import cursor from "#/assets/logos/cursor.svg";
import devin from "#/assets/logos/devin.svg";
import geminiCli from "#/assets/logos/gemini-cli.svg";
import githubCopilot from "#/assets/logos/github-copilot.svg";
import opencode from "#/assets/logos/opencode.svg";
import type { Configuration } from "#/cli/events.gen.ts";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "#/components/ui/hover-card.tsx";
import type { HoverCardPlacement } from "#/components/ui/hover-card.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "#/components/ui/tooltip.tsx";

/**
 * The logos bundled with the app, by client slug. The app never loads an image from the network
 * (ADR 0001): a client with no logo here gets a monogram.
 */
const logos: Record<string, string> = {
  "claude-code": claudeCode,
  codex,
  cursor,
  devin,
  "gemini-cli": geminiCli,
  "github-copilot": githubCopilot,
  opencode,
};

/** Whether the app bundles a logo for `client`, rather than drawing its monogram. */
export const hasLogo = (client: Configuration) =>
  logos[client.client] !== undefined;

/**
 * The two letters of a monogram: the initials of the first two words of the name ("Kilo Code" is
 * "KC", "roo-code" is "RC"), or, for a one-word name, its first letter and the next ("Aider" is
 * "Ai").
 */
const monogramLetters = (name: string) => {
  const words = name.split(/[\s_-]+/u).filter((w) => w !== "");
  const [first = "", second] = words;
  if (second !== undefined) {
    return `${first.charAt(0)}${second.charAt(0)}`.toUpperCase();
  }
  return `${first.charAt(0).toUpperCase()}${first.charAt(1).toLowerCase()}`;
};

/** How many monogram hues `tokens.css` holds, `monogram.0` to `monogram.9`. */
const HUES = 10;

/** The monogram hue of a name: the same name always gets the same one. */
const hueOf = (name: string) => {
  let hash = 0;
  for (const char of name) {
    hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % 2_147_483_647;
  }
  return hash % HUES;
};

/** Text safe inside the monogram's SVG. */
const escapeXml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** A colour token as the page has it, such as `--color-monogram-3-bg`. */
const token = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/**
 * The monograms made so far, by name. Reading the colours forces the page to compute its styles,
 * so they are read once per name, not on every render of every logo; the tokens have one theme.
 */
const monograms = new Map<string, string>();

/**
 * A monogram as an image: two letters of the client's name in `monogram.N.text` on a round
 * `monogram.N.bg` tint, N picked by the name's hash.
 */
const monogram = (name: string) => {
  const made = monograms.get(name);
  if (made !== undefined) {
    return made;
  }
  const hue = hueOf(name);
  const bg = token(`--color-monogram-${hue}-bg`);
  const text = token(`--color-monogram-${hue}-text`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="12" fill="${bg}"/><text x="12" y="15.5" text-anchor="middle" font-family="system-ui, sans-serif" font-size="10" font-weight="600" fill="${text}">${escapeXml(monogramLetters(name))}</text></svg>`;
  const url = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  monograms.set(name, url);
  return url;
};

/** The sizes of DESIGN.md §6 "Agent client logo chip" this app uses so far, in pixels. */
export type LogoSize = 16 | 20 | 24 | 28 | 44;

/** The surface stacked logos sit on, which colours the ring between them (`logo.ring`). */
export type LogoSurface = "content" | "card" | "overlay";

// A round box of the logo's size. A bundled logo is a white tile, padded by size, the image
// contained; a monogram fills the box, its tint drawn in its own image. The ring
// (`logo.ring`) is the parent's background, between stacked logos. A logo is never dimmed or
// greyed.
const tileVariants = cva("rounded-logo block flex-none", {
  compoundVariants: [
    { className: "ring-row-chip-ring", ring: true, surface: "content" },
    { className: "ring-card-chip-ring", ring: true, surface: "card" },
    { className: "ring-overlay-chip-ring", ring: true, surface: "overlay" },
    { className: "p-logo-sm", monogram: false, size: [16, 20] },
    { className: "p-1", monogram: false, size: 24 },
    { className: "p-logo-lg", monogram: false, size: 28 },
    { className: "p-logo-xl", monogram: false, size: 44 },
  ],
  defaultVariants: { monogram: false, surface: "content" },
  variants: {
    monogram: {
      false: "bg-logo-bg object-contain",
      true: "",
    },
    ring: {
      false: "",
      true: "ring-2",
    },
    size: {
      16: "size-4",
      20: "size-5",
      24: "size-6",
      28: "size-7",
      44: "size-agent-card-logo",
    },
    surface: {
      card: "",
      content: "",
      overlay: "",
    },
  },
});

export interface AgentLogoProps {
  /** The configuration's `client` slug, which picks the logo, and its `name`, for the title. */
  client: Pick<Configuration, "client" | "name">;
  size: LogoSize;
  /** Draws the ring behind the logo, for logos that overlap. */
  ring?: boolean;
  /** What the ringed logo sits on: the ring takes that colour. */
  surface?: LogoSurface;
  /** Inside a control that names the client itself: the image then adds nothing to its name. */
  decorative?: boolean;
  /**
   * Names the client in a Tooltip on hover, which opens at once. False inside a control that shows
   * the name itself or carries its own Tooltip.
   */
  tooltip?: boolean;
}

/**
 * What a Tooltip's trigger adds to the logo it wraps: its handlers, state and ref, passed on to
 * the image.
 */
type TriggerProps = Omit<
  HTMLAttributes<HTMLImageElement>,
  "children" | "className" | "dangerouslySetInnerHTML" | "style"
> & {
  ref?: RefCallback<HTMLImageElement>;
};

/** The logo itself: the bundled image, or the monogram drawn as an image. */
const LogoImage = ({
  client,
  size,
  ring = false,
  surface,
  decorative = false,
  ...trigger
}: Omit<AgentLogoProps, "tooltip"> & TriggerProps) => {
  const bundled = logos[client.client];
  return (
    <img
      {...trigger}
      src={bundled ?? monogram(client.name)}
      alt={decorative ? "" : client.name}
      aria-hidden={decorative ? true : undefined}
      width={size}
      height={size}
      draggable={false}
      className={tileVariants({
        monogram: bundled === undefined,
        ring,
        size,
        surface,
      })}
    />
  );
};

/**
 * A round agent client logo (DESIGN.md §6 "Agent client logo chip"): the bundled image, or a
 * monogram of the client's name when none is bundled. Every logo is an image named after the
 * client, with the name in a Tooltip on hover, unless `tooltip={false}`.
 *
 * The Tooltip is not hoverable: a hoverable one stays open while the pointer crosses towards it,
 * over the next logo of a stack, and holds back that logo's Tooltip until the pointer is well
 * inside it. The name needs no hovering to be read.
 */
export const AgentLogo = ({ tooltip = true, ...props }: AgentLogoProps) =>
  tooltip ? (
    <Tooltip disableHoverableContent>
      <TooltipTrigger asChild>
        <LogoImage {...props} />
      </TooltipTrigger>
      <TooltipContent>{props.client.name}</TooltipContent>
    </Tooltip>
  ) : (
    <LogoImage {...props} />
  );

const stackVariants = cva("flex items-center", {
  variants: {
    size: {
      16: "[&>*+*]:-ml-1.5",
      20: "[&>*+*]:-ml-1.5",
      24: "[&>*+*]:-ml-2",
      28: "[&>*+*]:-ml-2",
      44: "[&>*+*]:-ml-2",
    },
  },
});

/**
 * The "+n" after a stack that hides clients. It sits outside the stack, so the logos' overlap does
 * not pull it onto the last logo, and it grows with the logos.
 */
const countVariants = cva("cursor-default", {
  variants: {
    size: {
      16: "type-technical-sm text-text-hint ml-1",
      20: "type-technical-sm text-text-hint ml-1",
      24: "type-technical-sm text-text-hint ml-1.5",
      28: "type-technical-sm text-text-hint ml-1.5",
      44: "type-agent-card-name text-card-text ml-3",
    },
  },
});

/** Where an agent list card opens: below its trigger, from its left or right edge, or to its left. */
export type AgentListPlacement = Extract<
  HoverCardPlacement,
  "below-end" | "below-start" | "left-start"
>;

/**
 * The agents behind a trigger, such as a stack of logos: pointing at the trigger opens a hover
 * card (§6 "Hover card") that lists every client, a 16px logo beside each name, in two columns
 * that scroll past `agent-list.max-height` and run to the card's top and bottom edges. `title`
 * heads the list, for a trigger that does not show what it stands for.
 */
export const AgentListCard = ({
  clients,
  children,
  title,
  placement = "below-end",
}: {
  clients: Pick<Configuration, "client" | "name">[];
  /** The trigger: one element, which takes the hover card's handlers and ref. */
  children: ReactElement;
  title?: string;
  /**
   * Where the card opens: below the trigger, ending at its right edge, by default, or starting at
   * its left edge; to its left, from its top, for a trigger in a menu, so the card does not cover
   * the menu's rows.
   */
  placement?: AgentListPlacement;
}) => (
  <HoverCard>
    <HoverCardTrigger asChild>{children}</HoverCardTrigger>
    <HoverCardContent placement={placement} padding="list">
      <div className="flex min-h-0 flex-col">
        {title !== undefined && (
          <span className="type-secondary text-text-muted pt-3">{title}</span>
        )}
        <ul
          aria-label="Agents"
          className="max-h-agent-list m-0 grid list-none grid-cols-2 gap-x-3.5 overflow-y-auto overscroll-contain px-0 py-2.5"
        >
          {clients.map((c) => (
            <li
              key={`${c.client} ${c.name}`}
              className="type-secondary text-text-primary flex h-6.5 min-w-0 items-center gap-2"
            >
              <AgentLogo client={c} size={16} tooltip={false} decorative />
              <span className="truncate">{c.name}</span>
            </li>
          ))}
        </ul>
      </div>
    </HoverCardContent>
  </HoverCard>
);

/**
 * A logo of a stack that names its client in a Tooltip. Pointed at, it rises above its neighbours,
 * like an icon in the Dock; the box that takes the pointer, and triggers the Tooltip, stays put,
 * so the logo does not slip from under it.
 */
export const RaisedLogo = (props: Omit<AgentLogoProps, "tooltip">) => (
  <Tooltip disableHoverableContent>
    <TooltipTrigger asChild>
      <span className="group/logo relative flex hover:z-10">
        <span className="flex duration-150 group-hover/logo:-translate-y-1 motion-safe:transition-transform">
          <AgentLogo {...props} tooltip={false} />
        </span>
      </span>
    </TooltipTrigger>
    <TooltipContent>{props.client.name}</TooltipContent>
  </Tooltip>
);

/**
 * Logos stacked with `logo.overlap`, each ringed in the parent's background and raised, with its
 * client's name in a Tooltip, when pointed at, unless `tooltip={false}`. `hidden` adds a "+n"
 * count of the clients not drawn after the last logo (`text.hint`), hidden from assistive tech
 * with the logos when they are `decorative`, whose `AgentListCard` lists those clients. In a menu
 * (`listPlacement="left-start"`) the card opens to the menu's left, so the whole stack is its
 * trigger, it lists every client, and the logos name none in a Tooltip of their own.
 */
export const LogoStack = ({
  clients,
  size,
  hidden,
  surface,
  decorative = false,
  tooltip = true,
  listPlacement,
}: {
  clients: Pick<Configuration, "client" | "name">[];
  size: LogoSize;
  hidden?: Pick<Configuration, "client" | "name">[];
  surface?: LogoSurface;
  decorative?: boolean;
  tooltip?: boolean;
  /** Where the agent list card of `hidden` opens. */
  listPlacement?: AgentListPlacement;
}) => {
  const listed = hidden !== undefined && hidden.length > 0;
  const inMenu = listed && listPlacement === "left-start";
  const named = tooltip && !inMenu;
  const stack = (
    <span className={stackVariants({ size })}>
      {clients.map((c) =>
        named ? (
          <RaisedLogo
            key={`${c.client} ${c.name}`}
            client={c}
            size={size}
            ring
            surface={surface}
            decorative={decorative}
          />
        ) : (
          <AgentLogo
            key={`${c.client} ${c.name}`}
            client={c}
            size={size}
            ring
            surface={surface}
            decorative={decorative}
            tooltip={false}
          />
        )
      )}
    </span>
  );
  if (!listed) {
    return stack;
  }
  const count = (
    <span
      className={countVariants({ size })}
      aria-hidden={decorative ? true : undefined}
    >{`+${hidden.length}`}</span>
  );
  if (inMenu) {
    return (
      <AgentListCard
        clients={[...clients, ...hidden]}
        placement={listPlacement}
      >
        <span className="flex items-center">
          {stack}
          {count}
        </span>
      </AgentListCard>
    );
  }
  return (
    <span className="flex items-center">
      {stack}
      <AgentListCard clients={hidden}>{count}</AgentListCard>
    </span>
  );
};
