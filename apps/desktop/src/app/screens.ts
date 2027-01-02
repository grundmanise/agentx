import { AgentsIcon } from "#/components/icons/agents.tsx";
import { EvalsIcon } from "#/components/icons/evals.tsx";
import type { IconComponent } from "#/components/icons/icon-props.ts";
import { PluginsIcon } from "#/components/icons/plugins.tsx";
import { ServersIcon } from "#/components/icons/servers.tsx";
import { SettingsIcon } from "#/components/icons/settings.tsx";
import { SkillsIcon } from "#/components/icons/skills.tsx";
import { SourcesIcon } from "#/components/icons/sources.tsx";

export interface Screen {
  /** Route path; routes under it (such as Update review under Skills) keep it active. */
  path: string;
  label: string;
  /**
   * The screen's fixed segment in the names clicks are sent under, such as "mcp-servers" in
   * "sidebar.mcp-servers".
   */
  track: string;
  icon: IconComponent;
  /**
   * The screens nested under this one, each at its own path. The sidebar shows them only while this
   * screen or one of them shows.
   */
  children?: Screen[];
  /** Whether the item sits at the bottom of the sidebar, away from the others. */
  atBottom?: boolean;
}

/**
 * The Sources screen, nested under Skills in the sidebar. Its path is outside /skills, where
 * `/skills/<name>` opens a skill, which could be named "sources".
 */
export const SOURCES_PATH = "/sources";

/** The Evals screen, nested under Skills in the sidebar, with a path outside /skills as Sources has. */
export const EVALS_PATH = "/evals";

/** Sidebar order: Skills with Sources and Evals under it, Agents, MCPs, Plugins, and Settings at the bottom. */
export const screens: Screen[] = [
  {
    children: [
      {
        icon: SourcesIcon,
        label: "Sources",
        path: SOURCES_PATH,
        track: "sources",
      },
      { icon: EvalsIcon, label: "Evals", path: EVALS_PATH, track: "evals" },
    ],
    icon: SkillsIcon,
    label: "Skills",
    path: "/skills",
    track: "skills",
  },
  { icon: AgentsIcon, label: "Agents", path: "/agents", track: "agents" },
  {
    icon: ServersIcon,
    label: "MCPs",
    path: "/servers",
    track: "mcp-servers",
  },
  { icon: PluginsIcon, label: "Plugins", path: "/plugins", track: "plugins" },
  {
    atBottom: true,
    icon: SettingsIcon,
    label: "Settings",
    path: "/settings",
    track: "settings",
  },
];

/** Every screen, a nested one right after its parent: the palette's GO TO and the routes. */
export const allScreens: Screen[] = screens.flatMap((s) => [
  s,
  ...(s.children ?? []),
]);

/** The title each screen shows. */
export const titles: Record<string, string> = {
  "/agents": "Agents",
  "/plugins": "Plugins",
  "/servers": "MCPs",
  "/settings": "Settings",
  "/skills": "Skills",
  [EVALS_PATH]: "Evals",
  [SOURCES_PATH]: "Sources",
};
