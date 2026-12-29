---
status: accepted, the hub as an origin superseded by ADR-0032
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

A skill's physical id is its logical id and the machine id. Each path the scan finds it at is an occurrence: its id is the physical id and the path, and it records the path, the real path behind it, its kind (directory, symlink or copy) and the content hash there. An occurrence names no agent configuration. Each configuration records the skill directories its agent reads, and which agents see an occurrence is the join of the two, a view.

A hub skill carries no permanent id of its own. Two machines that each made a skill of one name made one skill: the second one's update merges the two histories, which share no commit, over the empty tree, and a conflict is a pending merge like any other.

An update check finds a skill of a shared source at its subpath, else by its directory name, so a skill its source moved is still found. Install records are keyed by the logical id.

A plugin follows the same rule. Its logical id is its marketplace and its name, and its physical id is its logical id and the machine id; whether the client installs it itself follows from its marketplace, and is the plugin's. Each folder it is installed in is an occurrence: its id is the physical id and the path, and it records the path, the version there and the hooks, icon and URL that folder's files declare, since two versions can declare different ones. An occurrence names no agent configuration. Each configuration records the plugin folders its agent reads and the plugins its client records as turned on or off, by logical id, as the clients record that state per plugin; which agents read an occurrence is the join of its path with those folders, a view. A plugin installed in two agent clients, or in two versions, is one plugin with two occurrences, one folder two clients read is one occurrence both read, and an update keeps its id.

An agent configuration is named by its id, such as `claude-code`, which a scan finds once: the edges to its MCP servers and the identity of each declaration of a server in it name it by that id. No edge leads from a configuration to a skill or a plugin: the folders it reads say what it has.

An occurrence is one place a physical asset is found on a machine: a skill folder, a plugin's install folder, or the declaration of an MCP server in a configuration file. A placement is only what agentx puts into an agent's folder.

## Why

An id that holds nothing an edit or a move changes stays the same for the life of the skill, on every machine, the way an MCP tool's id is its server, kind and name and its definition is a hash beside it ([#320](https://github.com/grundmanise/agentx/pull/320)). The scan records facts with stable ids and strict hashes; grouping, matching and change detection are the views'.

A name is what an agent loads a skill by, and a library holds one skill of a name. Two folders of one name in a source are one skill in two versions, of which a machine installs one.

## Considered and rejected

A source's subpath as the identity: a source that moves a folder would turn its skill into a new one, and a hub skill's location is its name already.

The hub's URL in a hub skill's id: setting another hub would turn every hub skill into a new one.

The path in the physical id: one folder that several agents read, directly or through a symlink, would count as several skills.

Tracing renames: git itself only guesses a rename by the similarity of content; a view can make the same guess when it is wanted.

## Consequences

The `fork_id` field, the `Agentx-Fork-ID` trailer and the refusals that compared fork ids go; trailers already written stay in the history, unread. An inventory's skill node, its occurrences and each configuration's skill directories change shape, under a new output schema version; so does a plugin node, which gains occurrences, and a configuration, which loses its hashed ids and gains its plugin folders and the plugins its client turned on or off. A handshake stored under a declaration's former id is not read, and the next handshake stores it again. Nothing in the store is rewritten.
