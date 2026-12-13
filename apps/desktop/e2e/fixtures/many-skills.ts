// A machine with about 500 skills, as one with many plugins has: the Skills fixture machine plus
// generated plugin skills and unmanaged skills. The names sort in the order they are generated.
import type { Plugin, SkillNode } from "#/cli/events.gen.ts";

import { occurrenceAt, skillNode } from "../harness/cli.ts";
import type { InlineEvent } from "../harness/cli.ts";
import {
  showReads as baseShowReads,
  filesOf,
  inventory as base,
} from "./skills.ts";

const PLUGINS = 20;
const PLUGIN_SKILLS = 440;
const UNMANAGED_SKILLS = 51;

const padded = (n: number) => String(n).padStart(3, "0");
const pluginName = (n: number) => `pack-${padded(n)}`;
/** The name of the nth generated plugin skill, from 1. */
export const pluginSkillName = (n: number) => `pack-skill-${padded(n)}`;
/** The name of the nth generated unmanaged skill, from 1. */
export const unmanagedSkillName = (n: number) => `stray-skill-${padded(n)}`;

const numbers = (count: number) =>
  Array.from({ length: count }, (_, i) => i + 1);

/** The folder of the nth generated plugin, which Claude Code reads. */
const pluginDir = (n: number) =>
  `/home/me/.claude-code/plugins/${pluginName(n)}`;

const plugins: Plugin[] = numbers(PLUGINS).map((n) => ({
  logical_id: `plugin:${pluginName(n)}`,
  marketplace: "acme-marketplace",
  name: pluginName(n),
  occurrences: [
    {
      hooks: [],
      id: `occurrence:${pluginDir(n)}`,
      path: pluginDir(n),
      version: "1.0.0",
    },
  ],
  physical_id: `plugin:${pluginName(n)}`,
}));

const pluginOf = (n: number) => pluginName(((n - 1) % PLUGINS) + 1);

/** How many skills each generated plugin has. */
export const SKILLS_PER_PLUGIN = PLUGIN_SKILLS / PLUGINS;
/**
 * The generated plugin skill at place `i` (from 0) in the list, which shows them plugin by plugin,
 * A to Z by name in each: its name, its plugin's caption and its place in the plugin.
 */
export const listedPluginSkill = (i: number) => {
  const plugin = Math.floor(i / SKILLS_PER_PLUGIN) + 1;
  const at = i % SKILLS_PER_PLUGIN;
  return {
    name: pluginSkillName(plugin + PLUGINS * at),
    plugin: pluginName(plugin).toUpperCase(),
    posinset: at + 1,
  };
};

const pluginSkills: SkillNode[] = numbers(PLUGIN_SKILLS).map((n) => {
  const name = pluginSkillName(n);
  return skillNode(
    `skill:h-${name}`,
    name,
    { kind: "plugin", plugin: `plugin:${pluginOf(n)}` },
    // Every third skill has no description, so the rows have both heights.
    n % 3 === 0 ? "" : `Do the work of ${name}`,
    [
      occurrenceAt(
        `/home/me/.claude-code/plugins/${pluginOf(n)}/skills/${name}`,
        `h-${name}`
      ),
    ]
  );
});

const unmanagedSkills: SkillNode[] = numbers(UNMANAGED_SKILLS).map((n) => {
  const name = unmanagedSkillName(n);
  return skillNode(
    `skill:h-${name}`,
    name,
    { kind: "machine" },
    `Do the work of ${name}`,
    [occurrenceAt(`/home/me/.cursor/skills/${name}`, `h-${name}`)]
  );
});

/** How many skills the inventory holds. */
export const SKILL_COUNT =
  base.skills.length + PLUGIN_SKILLS + UNMANAGED_SKILLS;
/** How many of them are in the PLUGINS group. */
export const PLUGIN_SKILL_COUNT = PLUGIN_SKILLS + 1;
/** How many of them are in the UNMANAGED group. */
export const UNMANAGED_SKILL_COUNT = UNMANAGED_SKILLS + 2;

/** The serve child's first inventory on this machine. */
export const inventory = {
  ...base,
  configurations: base.configurations.map((c) =>
    c.id === "claude-code"
      ? {
          ...c,
          plugin_dirs: [...c.plugin_dirs, ...numbers(PLUGINS).map(pluginDir)],
        }
      : c
  ),
  plugins: [...base.plugins, ...plugins],
  skills: [...base.skills, ...pluginSkills, ...unmanagedSkills],
} satisfies InlineEvent;

/** The `skill show` read of every skill of the inventory, as the app names each one. */
export const showReads = [
  ...baseShowReads,
  ...numbers(PLUGIN_SKILLS).map((n) => ({
    args: [`${pluginOf(n)}:${pluginSkillName(n)}`],
    events: filesOf(pluginSkillName(n)),
  })),
  ...numbers(UNMANAGED_SKILLS).map((n) => ({
    args: [unmanagedSkillName(n), "--configuration", "cursor"],
    events: filesOf(unmanagedSkillName(n)),
  })),
];
