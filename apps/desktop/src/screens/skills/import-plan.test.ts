// The skills Import all covers and how a run ended for each, when a skill's SKILL.md names it
// otherwise than its folder: the name the import gives it, and the run's events matched by either.
import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  Adoptable,
  CliEvent,
  InventoryEvent,
  LibraryEntry,
  SkillNode,
} from "#/cli/events.gen.ts";
import {
  doneSkill,
  importPlan,
  renameOf,
  resultsOf,
} from "#/screens/skills/import-plan.ts";
import type { ImportPlan } from "#/screens/skills/import-plan.ts";
import { projectRows } from "#/screens/skills/projection.ts";
import type { Outcome } from "#/store/runner.ts";

const library = "/home/me/.agentx/skills";
const cursorSkills = "/home/me/.cursor/skills";

/** A skill node of this machine in `folder`, whose SKILL.md names it `named` when given. */
const machineNode = (
  name: string,
  folder: string,
  named?: string
): SkillNode => ({
  logical_id: `skill:machine:${name}`,
  name,
  occurrences: [
    {
      content_hash: `h-${name}`,
      id: `occurrence:${folder}/${name}`,
      kind: "directory",
      path: `${folder}/${name}`,
      resolved_path: `${folder}/${name}`,
    },
  ],
  origin: { kind: "machine" },
  physical_id: `skill:machine:${name}:${folder}`,
  versions: [
    {
      content_hash: `h-${name}`,
      description: "",
      ...(named === undefined ? {} : { name: named }),
    },
  ],
});

/** An unmanaged library skill, whose SKILL.md names it `named` when given. */
const unmanaged = (name: string, named?: string) => ({
  entry: {
    content_hash: `h-${name}`,
    kind: "unmanaged",
    name,
    placements: [],
  } satisfies LibraryEntry,
  node: machineNode(name, library, named),
});

/** The rows and the inventory of a machine with `skills` in the library and `loose` in Cursor's folder. */
const machine = (
  skills: ReturnType<typeof unmanaged>[],
  loose: SkillNode[] = [],
  adoptable: Adoptable[] = []
) => {
  const inventory: InventoryEvent = {
    adoptable,
    arrivals: [],
    configurations: [
      {
        client: "cursor",
        enabled_plugins: {},
        files: null,
        id: "cursor",
        name: "Cursor",
        path: "/home/me/.cursor",
        placement: "symlink",
        plugin_dirs: [],
        reads_universal: false,
        skill_dirs: [cursorSkills],
      },
    ],
    edges: [],
    installs: [],
    instance_id: "instance-1",
    library: skills.map((s) => s.entry),
    machine: {
      derivation: "random",
      home: "/home/me/.agentx",
      id: "machine-1",
      label: "studio-mac",
      library,
      settings_file: "/home/me/.agentx/settings.json",
      universal: "/home/me/.agents/skills",
    },
    mcp_servers: [],
    plugins: [],
    scan_counter: 1,
    schema_version: 8,
    sets: [],
    settings: { ignore_system_files: true },
    skills: [...skills.map((s) => s.node), ...loose],
    sources: [],
    type: "inventory",
    warnings: [],
  };
  return { inventory, rows: projectRows({ inventory }) };
};

test("a skill no tool recorded takes the name its SKILL.md gives, when the library can hold it and nothing has it", () => {
  // [what its SKILL.md names it, what has a name already, the name it gets]
  const table: [string | undefined, string[], string | undefined][] = [
    ["writer", [], "writer"],
    ["draft", [], undefined],
    [undefined, [], undefined],
    ["", [], undefined],
    [".hidden", [], undefined],
    ["team/writer", [], undefined],
    ["team\\writer", [], undefined],
    ["writer", ["writer"], undefined],
    ["who?", [], undefined],
    ["a b", [], undefined],
    ["draft.lock", [], undefined],
  ];
  for (const [named, taken, as] of table) {
    const { rows } = machine([unmanaged("draft", named)]);
    const [row] = rows;
    assert.ok(row !== undefined);
    assert.equal(renameOf(row, "draft", new Set(taken)), as, String(named));
  }
});

test("the plan names each skill as the import will: from the inventory for a recorded one, from its SKILL.md for any other", () => {
  const { inventory, rows } = machine(
    [
      unmanaged("team__beta", "beta"),
      unmanaged("draft", "writer"),
      unmanaged("plain", "plain"),
      unmanaged("copy", "draft"),
    ],
    [machineNode("loose", cursorSkills, "beta")],
    [
      {
        as: { team__beta: "beta" },
        skills: ["team__beta"],
        tool: "skillshare",
      },
    ]
  );
  const plan = importPlan(rows, inventory);
  assert.deepEqual(plan.leftOut, []);
  assert.deepEqual(plan.skills, [
    { from: "Library", name: "copy", origin: "other" },
    { as: "writer", from: "Library", name: "draft", origin: "other" },
    { from: "Cursor", name: "loose", origin: "other" },
    { from: "Library", name: "plain", origin: "other" },
    { as: "beta", from: "Library", name: "team__beta", origin: "skillshare" },
  ]);
});

const plan: ImportPlan = {
  leftOut: [],
  skills: [
    { as: "writer", from: "Library", name: "draft", origin: "other" },
    { as: "taken", from: "Cursor", name: "loose", origin: "other" },
    { as: "new", from: "Library", name: "old", origin: "other" },
    { as: "beta", from: "Library", name: "team__beta", origin: "skillshare" },
  ],
};

const landed = (name: string): CliEvent => ({
  content_hash: `h-${name}`,
  kind: "managed",
  name,
  placements: [],
  schema_version: 8,
  type: "library_skill",
});

test("the run is done with a skill when it names the skill by either name", () => {
  const install: CliEvent = {
    current: 1,
    phase: "install",
    schema_version: 8,
    subject: "beta",
    type: "progress",
  };
  assert.equal(doneSkill(plan.skills, install), "team__beta");
  assert.equal(doneSkill(plan.skills, landed("writer")), "draft");
  assert.equal(doneSkill(plan.skills, landed("loose")), "loose");
  assert.equal(doneSkill(plan.skills, landed("elsewhere")), undefined);
});

test("a run's results match the plan by either name, and say a skill was renamed only when it landed under the new one", () => {
  const outcome: Outcome = {
    cancelled: false,
    events: [
      {
        as: "beta",
        file: "/home/me/.config/skillshare/registry.yaml",
        name: "team__beta",
        schema_version: 8,
        state: "adopted",
        tool: "skillshare",
        type: "adoption",
      },
      landed("beta"),
      landed("writer"),
      landed("loose"),
    ],
    exitCode: 0,
    logs: [
      {
        level: "warn",
        message: "new: a skill of this name is in the way",
        schema_version: 8,
        type: "log",
      },
    ],
    timedOut: false,
  };
  assert.deepEqual(resultsOf(plan, outcome), {
    failed: [
      {
        as: "new",
        from: "Library",
        kind: "other",
        name: "old",
        origin: "other",
        reason: "a skill of this name is in the way",
      },
    ],
    imported: [
      { as: "writer", from: "Library", name: "draft", origin: "other" },
      { from: "Cursor", name: "loose", origin: "other" },
      { as: "beta", from: "Library", name: "team__beta", origin: "skillshare" },
    ],
  });
});
