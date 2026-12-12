---
status: accepted
date: 2026-12-12
---

# A skill is named by its origin and its name

The store, the library, the install records and snapshots name a skill of a shared source by its source and subpath, and a hub skill by its fork id. The scan names every skill by its content: a skill node's logical id is its content hash, and its physical id adds the machine and the hash again. An edit made the scan report a new skill, the desktop app matched library entries to scan nodes by content hash and path, and a hub skill was identified differently from a skill of a source although the hub is a source.

## Decision

A skill's logical id is its origin and its name:

| Origin | Logical id |
|---|---|
| a shared source | `skill`, `source`, the canonical URL, the skill's directory name in the source, which its import commit's `Agentx-Path` records, the repository's name for a skill at its root; whatever library name it is installed under |
| the hub | `skill`, `hub`, the name, whatever hub is set |
| a plugin | `skill`, `plugin`, the plugin's logical id, the skill's directory name; with the machine id when the plugin has no marketplace |
| an agent, which installed it itself | `skill`, `agent`, the configuration id, the directory name |
| this machine, for every other skill | `skill`, `machine`, the machine id, the directory name |

The name is the skill's directory name, which the Agent Skills specification requires its frontmatter name to equal. Agents load a skill by one or the other, most by the frontmatter name; a skill whose two differ is a fact a view can report. A renamed skill is a new skill. A moved skill, in its source or on the machine, keeps its id.

A skill's version is its content hash: the hash of its files, any `.git` in it left out. It is never part of an identity.

A skill's physical id is its logical id and the machine id. Each path the scan finds it at is a placement: its id is the physical id and the path, and it records the path, the real path behind it, its kind (directory, symlink or copy) and the content hash there. A placement names no agent configuration. Each configuration records the skill directories its agent reads, and which agents see a placement is the join of the two, a view.

A hub skill carries no permanent id of its own. Two machines that each made a skill of one name made one skill: the second one's update merges the two histories, which share no commit, over the empty tree, and a conflict is a pending merge like any other.

An update check finds a skill of a shared source at its subpath, else by its directory name, so a skill its source moved is still found. Install records are keyed by the logical id.

A plugin follows the same rule. Its logical id is its marketplace and its name, and its physical id is its logical id and the machine id. Each folder an agent client installed it in is a placement: its id is the physical id and the path, and it records the path, the version there, the configuration that installed it, whether the client records it as enabled, and the hooks, icon and URL that folder's files declare, since two versions can declare different ones. A plugin installed in two agent clients, or in two versions, is one plugin with two placements, and an update keeps its id.

An agent configuration is named by its id, such as `claude-code`, which a scan finds once: the edges to what it has, the identity of each declaration of an MCP server in it and its plugins' placements name it by that id.

## Why

An id that holds nothing an edit or a move changes stays the same for the life of the skill, on every machine, the way an MCP tool's id is its server, kind and name and its definition is a hash beside it ([#320](https://github.com/grundmanise/agentx/pull/320)). The scan records facts with stable ids and strict hashes; grouping, matching and change detection are the views'.

A name is what an agent loads a skill by, and a library holds one skill of a name. Two folders of one name in a source are one skill in two versions, of which a machine installs one.

## Considered and rejected

A source's subpath as the identity: a source that moves a folder would turn its skill into a new one, and a hub skill's location is its name already.

The hub's URL in a hub skill's id: setting another hub would turn every hub skill into a new one.

The path in the physical id: one folder that several agents read, directly or through a symlink, would count as several skills.

Tracing renames: git itself only guesses a rename by the similarity of content; a view can make the same guess when it is wanted.

## Consequences

The `fork_id` field, the `Agentx-Fork-ID` trailer and the refusals that compared fork ids go; trailers already written stay in the history, unread. An inventory's skill node, its placements and each configuration's skill directories change shape, under a new output schema version; so does a plugin node, which gains placements, and a configuration, which loses its hashed ids. A handshake stored under a declaration's former id is not read, and the next handshake stores it again. Nothing in the store is rewritten.
