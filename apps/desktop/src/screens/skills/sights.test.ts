// What each agent sees, as tables over the pure functions: the hover card's table (`sightsTable`) and
// the notice under AGENTS (`clashText`, its title and line joined here), for the places that hold a skill of one name.
import assert from "node:assert/strict";
import { test } from "node:test";

import type { Configuration } from "#/cli/events.gen.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import type { Sighting } from "#/screens/skills/sightings.ts";
import {
  clashText,
  seenTwice,
  sightsOf,
  sightsTable,
} from "#/screens/skills/sights.ts";
import type { NameSights, Place, PlaceKind } from "#/screens/skills/sights.ts";

/** An agent's configuration: `fields` set its name, its folder and whether it reads Universal. */
const configuration = (
  id: string,
  fields: Pick<Configuration, "name"> & Partial<Configuration>
): Configuration => ({
  client: id,
  enabled_plugins: {},
  files: null,
  id,
  path: "",
  placement: "symlink",
  plugin_dirs: [],
  reads_universal: false,
  skill_dirs: [],
  ...fields,
});

const claude = configuration("claude-code", { name: "Claude Code" });
const cursor = configuration("cursor", { name: "Cursor" });
const codex = configuration("codex", { name: "Codex" });
const copilot = configuration("github-copilot", { name: "GitHub Copilot" });
const gemini = configuration("gemini-cli", { name: "Gemini CLI" });
const opencode = configuration("opencode", { name: "OpenCode" });
const cline = configuration("cline", { name: "Cline" });

const place = (kind: PlaceKind, agents: Configuration[], label = ""): Place => {
  const key = kind === "library" ? "library" : `${kind}:${label}`;
  return { agents, content: key, key, kind, label };
};

const readers = [cursor, codex, copilot, gemini, opencode, cline];
const hubSkill = place("library", [claude, ...readers]);
const devtools = place(
  "plugin",
  [claude, codex, gemini],
  "chrome-devtools-mcp"
);
const codexFolder = place("folder", [codex], "Codex");

const sights = (places: Place[], own: Place[]): NameSights => ({
  name: "a11y-debugging",
  own: own.map((p) => p.key),
  places,
});

/** A table as text: the header, then each row's agents, its cells and `!` when highlighted. */
const asText = (s: NameSights) => {
  const t = sightsTable(s);
  return [
    ["Agent", ...t.columns.map((c) => c.heading)].join(" | "),
    ...t.rows.map((r) =>
      [
        `${r.clash ? "! " : ""}${r.agents.map((a) => a.name).join(", ")}`,
        ...r.sees.map((x) => (x ? "✓" : "–")),
      ].join(" | ")
    ),
  ];
};

const cases: {
  name: string;
  sights: NameSights;
  table: string[];
  /** The footer and the notice, whole when `exact`, else a distinctive part of each. */
  footer?: string;
  notice?: string;
  exact?: true;
}[] = [
  {
    exact: true,
    footer:
      "The highlighted agents see more than one skill, and each decides which one to use. To avoid clashes, make sure each agent sees only one, for example by renaming your skill.",
    name: "your fork of a plugin's skill under its name",
    notice:
      "Found 2 skills named a11y-debugging. Agents that see more than one may pick the wrong skill.",
    sights: sights([hubSkill, devtools], [hubSkill]),
    table: [
      "Agent | Your skill | chrome-devtools-mcp",
      "! Claude Code | ✓ | ✓",
      "! Codex | ✓ | ✓",
      "! Gemini CLI | ✓ | ✓",
      "Cursor, GitHub Copilot, OpenCode, Cline | ✓ | –",
    ],
  },
  {
    footer:
      "The highlighted agent sees more than one skill and decides which one to use. To avoid clashes, make sure each agent sees only one, for example by renaming your skill.",
    name: "the plugin's skill, seen beside a skill of this machine by one agent",
    notice: "Found 2 skills named a11y-debugging.",
    sights: sights(
      [place("library", [claude, codex]), place("plugin", [claude], "acme")],
      [place("plugin", [claude], "acme")]
    ),
    table: [
      "Agent | Your skill | acme",
      "! Claude Code | ✓ | ✓",
      "Codex | ✓ | –",
    ],
  },
  {
    footer:
      "To avoid clashes, make sure each agent sees only one, for example by renaming your skill.",
    name: "three skills: an agent's own copy too",
    notice: "Found 3 skills named a11y-debugging.",
    sights: sights([hubSkill, devtools, codexFolder], [hubSkill]),
    table: [
      "Agent | Your skill | chrome-devtools-mcp | Codex's folder",
      "! Claude Code | ✓ | ✓ | –",
      "! Codex | ✓ | ✓ | ✓",
      "! Gemini CLI | ✓ | ✓ | –",
      "Cursor, GitHub Copilot, OpenCode, Cline | ✓ | – | –",
    ],
  },
  {
    footer:
      "To avoid clashes, make sure each agent sees only one, for example by uninstalling one of the plugins.",
    name: "two plugins, no skill of this machine",
    notice: "Found 2 skills named a11y-debugging.",
    sights: sights(
      [place("plugin", [claude], "alpha"), place("plugin", [claude], "beta")],
      [place("plugin", [claude], "alpha")]
    ),
    table: ["Agent | alpha | beta", "! Claude Code | ✓ | ✓"],
  },
  {
    footer:
      "To avoid clashes, make sure each agent sees only one, for example by renaming your skill.",
    name: "three skills: a skill of this machine and two plugins",
    notice: "Found 3 skills named a11y-debugging.",
    sights: sights(
      [
        hubSkill,
        place("plugin", [claude], "alpha"),
        place("plugin", [claude], "beta"),
      ],
      [hubSkill]
    ),
    table: [
      "Agent | Your skill | alpha | beta",
      "! Claude Code | ✓ | ✓ | ✓",
      "Cursor, Codex, GitHub Copilot, Gemini CLI, OpenCode, Cline | ✓ | – | –",
    ],
  },
  {
    name: "no agent sees two",
    sights: sights(
      [place("library", readers), place("plugin", [claude], "acme")],
      [place("library", readers)]
    ),
    table: [
      "Agent | Your skill | acme",
      "Claude Code | – | ✓",
      "Cursor, Codex, GitHub Copilot, Gemini CLI, OpenCode, Cline | ✓ | –",
    ],
  },
];

for (const c of cases) {
  test(`what each agent sees: ${c.name}`, () => {
    assert.deepEqual(asText(c.sights), c.table);
    const { footer } = sightsTable(c.sights);
    const clash = clashText(c.sights);
    const notice =
      clash === undefined ? undefined : `${clash.title}. ${clash.text}`;
    if (c.exact === true || c.footer === undefined) {
      assert.equal(footer, c.footer);
      assert.equal(notice, c.notice);
    } else {
      assert.equal(footer?.includes(c.footer), true);
      assert.equal(notice?.includes(c.notice ?? ""), true);
    }
  });
}

/** A sighting of a skill at `path` by `id`, of content h-review. */
const at = (id: string, path: string, plugin?: string): Sighting => ({
  configuration: id,
  content_hash: "h-review",
  id: `occurrence:${path}`,
  kind: "directory",
  path,
  resolved_path: path,
  ...(plugin === undefined ? {} : { plugin }),
});

/** A row of the Skills list named review, as far as `sightsOf` reads it. */
const row = (
  sightings: Sighting[],
  extra: Partial<SkillRow> = {}
): SkillRow => ({
  agents: [],
  description: "",
  enabled: true,
  group: "",
  hasUpdate: false,
  key: sightings[0]?.path ?? "review",
  kind: "disk",
  modified: false,
  name: "review",
  sets: [],
  sightings,
  universal: false,
  ...extra,
});

const claudeAt = configuration("claude-code", {
  name: "Claude Code",
  path: "/home/me/.claude/skills",
});

test("sightsOf: a fork of a plugin's skill under its name shows the plugin's copy beside it", () => {
  const plugin = "/home/me/.claude/plugins/cache/m/acme/1/skills/review";
  const fork = row([at("claude-code", "/home/me/.claude/skills/review")], {
    agents: ["claude-code"],
    entry: {
      content_hash: "",
      kind: "managed",
      name: "review",
      placements: [],
    },
    kind: "machine",
  });
  const ofPlugin = row([at("claude-code", plugin, "acme")], { kind: "plugin" });
  const s = sightsOf(fork, [ofPlugin], [claudeAt]);
  assert.deepEqual(
    s.places.map((p) => p.key),
    ["library", "plugin:acme"]
  );
  assert.deepEqual(clashText(s), {
    text: "Agents that see more than one may pick the wrong skill.",
    title: "Found 2 skills named review",
  });
});

test("sightsOf: an agent with only the plugin's copy does not see the library's", () => {
  const plugin = "/home/me/.claude/plugins/cache/m/acme/1/skills/review";
  const codexReads = configuration("codex", {
    name: "Codex",
    placement: "universal",
    reads_universal: true,
  });
  const fork = row([], {
    agents: ["codex"],
    entry: {
      content_hash: "",
      kind: "managed",
      name: "review",
      placements: [
        {
          configuration: "codex",
          kind: "universal",
          mode: "universal",
          path: "/home/me/.agents/skills/review",
        },
      ],
    },
    kind: "machine",
  });
  const ofPlugin = row([at("claude-code", plugin, "acme")], { kind: "plugin" });
  const s = sightsOf(fork, [ofPlugin], [claudeAt, codexReads]);
  assert.deepEqual(
    s.places.map((p) => `${p.key}: ${p.agents.map((a) => a.id).join(",")}`),
    ["library: codex", "plugin:acme: claude-code"]
  );
  assert.equal(clashText(s), undefined);
});

test("sightsOf: copies with the same content in several folders are one skill", () => {
  const cursorAt = configuration("cursor", {
    name: "Cursor",
    path: "/home/me/.cursor/skills",
  });
  const copies = row([
    at("claude-code", "/home/me/.claude/skills/review"),
    at("cursor", "/home/me/.claude/skills/review"),
    at("cursor", "/home/me/.cursor/skills/review"),
  ]);
  const s = sightsOf(copies, [], [claudeAt, cursorAt]);
  assert.equal(s.places.length, 2);
  assert.equal(clashText(s), undefined);
});

test("sightsOf: two directories in one agent's folder are two skills", () => {
  const a = row([
    { ...at("claude-code", "/home/me/.claude/skills/a"), content_hash: "h-a" },
  ]);
  const b = row([
    { ...at("claude-code", "/home/me/.claude/skills/b"), content_hash: "h-b" },
  ]);
  const s = sightsOf(a, [b], [claudeAt]);
  assert.equal(s.places.length, 2);
  assert.equal(clashText(s)?.title, "Found 2 skills named review");
});

/** A library skill of `name` that Claude Code sees. */
const libraryRow = (name: string): Partial<SkillRow> => ({
  agents: ["claude-code"],
  entry: { content_hash: name, kind: "managed", name, placements: [] },
  kind: "machine",
  name,
});

test("sightsOf: two library skills whose SKILL.md gives one name are two places, and each is seen twice", () => {
  const review = row(
    [at("claude-code", "/home/me/.claude/skills/review")],
    libraryRow("review")
  );
  const old = row(
    [at("claude-code", "/home/me/.claude/skills/old-review")],
    libraryRow("old-review")
  );
  const s = sightsOf(review, [old], [claudeAt]);
  assert.deepEqual(
    s.places.map((p) => p.key),
    ["library", "library:old-review"]
  );
  assert.equal(clashText(s)?.title, "Found 2 skills named review");
  assert.ok(seenTwice(s));
  assert.ok(seenTwice(sightsOf(old, [review], [claudeAt])));
});
