# agentx

A desktop app and CLI that inventories the AI agent clients, skills, MCP servers and plugins on a developer's machines, and lets the developer create, fork, update and sync skills across those machines.

## Language

### Assets

**Agent client**:
A product that runs an AI coding agent on a machine. Examples: Claude Code, Grok Build, Codex, Gemini CLI.
_Avoid_: harness, agent, client (accepted as aliases in conversation, never in code or docs)

**Agent configuration**:
One install of one agent client on one machine, identified by the client's id, such as `claude-code`, which a scan finds once. It records the skill directories and plugin folders its agent reads, and the plugins its client records as turned on or off. Universal is one too: the folder the universal clients share, with no client of its own.
_Avoid_: config, profile, install

**Skill**:
A directory following the Agent Skills standard, containing a SKILL.md with frontmatter. Rules files, AGENTS.md and custom commands are not skills.
_Avoid_: prompt, command, rule

**MCP server**:
One server declared in an agent configuration. What it exposed to a handshake, its tool signature, is one of its versions, recorded on it and never part of its identity. The app lists them as MCPs.

**Plugin**:
A bundle of skills, MCP servers, hooks and subagents installed from a marketplace into an agent client. Identified across machines by its marketplace and plugin name; on one machine it is one physical asset, however many agent configurations read it and in whichever versions, each folder it is installed in one of its occurrences. Whether a client installs it itself is the plugin's, from its marketplace; which agents read a folder, and whether each has the plugin turned on, are the agent configuration's ([ADR 0027](docs/adr/0027-a-skill-is-named-by-its-origin-and-its-name.md)).
_Avoid_: extension, package

**Machine**:
One Mac or Linux system a developer uses, the root of one inventory.
_Avoid_: computer, device, host, node

**Machine id**:
The stable identifier of a machine, derived from its platform identity, so agentx reinstalled on it is the same machine. A random id is used only where no platform identity exists.
_Avoid_: device id, installation id

**Anonymous id**:
The id usage data is sent under: a keyed hash of the machine id that can't be turned back into it. Exists only while the user has agreed to send usage data.
_Avoid_: telemetry id, user id, distinct id

### Identity

**Logical asset**:
The identity of a skill, MCP server or plugin on every machine. For a skill its origin, a source, this machine, a plugin or the agent that installed it itself, and its directory name. For a server its address or package. For a plugin its marketplace and name. Copies on any machine, in any version and at any path share one logical asset; a renamed skill is another one ([ADR 0027](docs/adr/0027-a-skill-is-named-by-its-origin-and-its-name.md)).
_Avoid_: skill id, key

**Physical asset**:
One logical asset on one machine, whatever its versions: for a skill its occurrences, each with its content hash; for a server its occurrences and whatever it exposed, its versions, the tool signatures its declarations answered with, recorded on it; for a plugin its occurrences, each with its version. The unit drift is evaluated on and machine views count.

**Occurrence**:
One place a physical asset is found on a machine, as a scan finds it: a skill folder, with the path, the real path behind it, its kind, directory, symlink or copy, and the content hash there; a plugin's install folder, with the version there and what that folder declares; or the declaration of an MCP server in a configuration file. A skill or plugin occurrence names no agent configuration: which agents see it is the join of its path with the skill directories or plugin folders each configuration reads. A server occurrence is one declaration in one agent configuration's file and names it.
_Avoid_: placement (for what a scan finds)

**Inventory**:
The complete result of one scan of one machine: its agent configurations with their skills, MCP servers and plugins. Replaced whole on every rescan, never edited. A snapshot is an inventory saved with the machine settings, which, unlike a scan's, may be partial.
_Avoid_: scan result, state

**Kept inventory**:
The last inventory the desktop app applied, kept in the app's own storage with the settings, machine and sources it loaded. A launch shows it under a frosted pane with a spinner until the startup checks pass; no command runs against it, and the serve child's first inventory replaces it.
_Avoid_: cached snapshot, last session, offline inventory

**Kept read**:
What one of the desktop app's reads returned, kept in the app's own storage for the next launch: the read of a skill (its files, edits, update diff and history), a source's skill list, or a SKILL.md. A read of a SKILL.md at the version a kept read names shows it and runs no command, since that version names its content; the read of a skill and a source's skill list show while their command runs again. At most about 25 MB, the least recently used dropped first; another build of the app drops them all.
_Avoid_: cache entry, offline data

**Snapshot**:
An inventory saved with the machine settings, in a file, as a backup of a machine or to set up another one like it. Leaves out what only describes the machine it was taken on: absolute paths, state and drift, scan counters and physical ids. `agentx snapshot save` saves it, and `agentx snapshot apply` applies it: it installs and places the skills it lists, each at its version; it skips a skill it cannot install, such as an unmanaged skill or one that is not published, and ignores MCP servers and plugins. It may be partial; a scan's inventory is always complete.
_Avoid_: machine snapshot, machine document, export file, profile, manifest, pinned (for an entry's version)

### Skill lifecycle

**Source**:
A git repository added by URL that holds skills in folders on one branch. Skills are installed from it and, when it is writable, published to it. Fetched without blobs; installing one of its skills reads a managed copy. An empty repository is a source with no skills. Identified by its canonical URL, which is the same over SSH and HTTPS and on every machine. Its address, the URL git reaches it at, is this machine's own. Neither holds a token.
_Avoid_: registry, marketplace, catalog, remote, shared source

**Writable source**:
A source whose access is writable: agentx publishes new skills and edits to it, whoever it belongs to. Any other is read-only or unknown.
_Avoid_: own source, personal source

**Default**:
The one source a skill's first publish goes to when it names no other. The user picks it, with `agentx source default` or in the desktop app; agentx never does, and a machine can have none. It means nothing else.
_Avoid_: main source, home source, default source (for anything but this)

**Source alias**:
A second URL for a source that moved, mapped to the canonical URL before any identity is derived.
_Avoid_: mirror, redirect

**Access**:
What git lets this machine do at a source, as the last add or fetch of it found: writable, read-only when the server answered with a known denial, or unknown, which is everything else. Advice, never a rule: no command refuses on it.
_Avoid_: permission, write rights, writable flag

**Default branch**:
The branch a source's `HEAD` named when it was last looked at. Shown, never followed: an unpinned source follows whatever `HEAD` names at each fetch.

**Upstream**:
Where a forked skill came from, which its later versions come from: a source, a subpath inside it, and the version last taken. Only a skill made by `agentx skill fork` of a skill of a source, or of a forked skill that has an upstream, has one. A published fork keeps it in a file in its folder, `.agentx-origin.json`, and only a machine that can write to the fork's source follows it. Any other skill of a source has no upstream: its newer versions come from its source.
_Avoid_: origin, parent, remote

**Kind**:
Whether agentx keeps a skill: managed or unmanaged, and nothing else. Where a managed skill lives, in a source or on this machine alone, and where a forked one came from, its upstream, are not kinds.
_Avoid_: fork, from-scratch skill, account skill (as kinds)

**Managed skill**:
A skill agentx keeps a branch of in the store. Either a skill of a source, installed with `agentx skill add <source>`, adopted from another tool's record of it, or published to it from this machine, whose base version is the import commit on its import branch; or a skill of this machine, whose branch holds its history.

**Skill of this machine**:
The user's own skill, not published: made with `agentx skill new` or `agentx skill fork`, or adopted as it is with `agentx skill import`. Its files, its branch in the store and its history are on this machine alone. It has no source; its first publish makes it a skill of the source it goes to. Not a kind.
_Avoid_: own skill, personal skill, local skill, account skill, draft

**Upstream-removed skill**:
A managed skill whose subpath no longer holds a skill in its source, as the last update check found it: no directory there, or one without a SKILL.md. Kept as it is, never updated, shown with this state until a check finds it in the source again.
_Avoid_: orphaned, dead

**Not published**:
What a skill of this machine is until its first publish. Its edits are recorded on its branch by an update, a fork or a rename, and reach no other machine. Publishing with no name leaves it out.
_Avoid_: unpushed, orphaned

**Source-removed skill**:
A skill whose source is gone from this machine: the canonical URL its lineage records names no source in machine settings. Kept as it is, coordinates and placements included, and shown with this state until the source is added again; derived on every read and never recorded. A skill of this machine has no source to lose, and removing the source of its upstream marks nothing.
_Avoid_: orphaned, detached

**Unmanaged skill**:
A skill found on disk that agentx keeps no branch of, so it knows neither a source nor an upstream for it: a library entry no branch records, or a directory in an agent configuration's own skills directory, Universal's `~/.agents/skills` included, such as one another tool left there. Inventoried, never updated. `agentx skill import` adopts it: from its source when another tool recorded one agentx can install from, and otherwise as a skill of this machine.

**Adopt**:
An action, not a kind: `agentx skill import` brings an unmanaged skill under agentx's management, in one of two ways, which the skill decides and no flag does. A skill another tool recorded as installed from a source agentx can install from is installed from that source, at the version it holds now, and becomes a managed skill of that source; what the tool left in Universal's folder, or in another agent's, gives way to a placement of that version, an edit included. Any other unmanaged skill, one no tool recorded or one whose record names nowhere agentx can install it from, such as a local folder, becomes a skill of this machine with its files as they are, with no upstream, whose first commit holds them. One in the library, or a folder elsewhere named to `agentx skill import <folder>` or dropped on the desktop app, is adopted in its place and becomes the skill folder; a directory in an agent configuration's own skills directory, Universal's included, moves into the default skills folder, and a placement takes its place. A skill that cannot be adopted, such as a symlink, a folder inside agentx home or one holding a `.git` below its root, stays unmanaged, and agentx says why and what to do. An adoption makes a new managed skill, where an adopt candidate is taken into a fork that already exists; the `candidate` state of an `adoption` event, a record that can be adopted, is not an adopt candidate either. The CLI (`agentx skill import`) and the desktop app (Import skills, Import all, Imported) call the action import, the word users know; this glossary and the spec keep Adopt as the name of the concept.
_Avoid_: migrate, claim, convert; import is fine for this action, but do not confuse it with applying a snapshot

**Fork**:
An action, not a kind: `agentx skill fork` makes a skill of this machine from another skill, whose upstream is where it came from, keeping that skill's name unless given another. In the store and in this glossary, fork also names the branch that holds any skill of this machine, one made with `agentx skill new` or adopted as it is with `agentx skill import` included. A fork of a managed skill under its own name supersedes that skill in the agent configuration; a fork under a new name, and any fork of a plugin's skill or of a fork, sits beside the skill it came from instead, so an agent with the plugin turned on sees both under one name when the fork keeps it. An unmanaged skill is adopted instead, with `agentx skill import`. Renaming one with `agentx skill rename` makes it another skill, which takes the old one's history with it under the new name. Its lineage record keeps the upstream so later upstream versions can be merged in. Its history lives in the store and its files in its skill folder until its first publish.
_Avoid_: copy, variant, override (as names of the action or of the skill it makes; the files a fork starts from are still a copy)

**Store**:
The git repository in agentx home, `~/.agentx/store.git`, that holds every skill of this machine as one branch per skill, and every other managed skill's base version as an import branch. It is never pushed anywhere, and what a source holds is in that source's own repository beside it. It checks out no branch, since the files of a skill are its skill folder. Shared upstream versions establish lineage, separately from each fork's identity.
_Avoid_: account repo, home repo, library repo, fork repo, cache

**Import commit**:
A commit with no parent whose tree is one upstream version of a skill and whose id is a pure function of its source, its subpath and its content, so every machine produces the same commit for the same version, whatever commit of the source it read. The first commit of a fork, and every upstream version merged into it later.
_Avoid_: base commit, snapshot commit, root

**Import branch**:
The branch `managed/<name>` in the store that points at a managed skill's current import commit. Never checked out; the library holds the real directory. When the skill is forked in its place, the fork's branch starts from its import commit and the import branch is deleted, so the import commit becomes the fork's base.
_Avoid_: managed branch, shadow branch, cache branch

**Adopt candidate**:
Something of the user's where a fork placed on this machine belongs: a directory or a symlink of the user's at its library entry. Reported and left as it is; `skill place --force` adopts it, every file kept as an unpublished edit of the fork.
_Avoid_: orphan, stray directory

**Publish**:
An explicit user action, `agentx skill publish`, that puts a skill's files, or its edits, in a source, as one commit on the source's branch under the user's Git identity, changing that skill's folder alone. The published version becomes the skill's base. There is no separate commit step: edits stay on this machine until they are published. The first publish of a skill of this machine adds it to `skills/<name>` in the Default, or in the source it names, and makes it a skill of that source, with the same skill folder, placements and sets. Each skill is published on its own, and one that is refused stops no other. With no name it publishes the edits of every skill of a writable source. It never merges: when the source changed the skill since the base, it pushes nothing, and an update takes the change in first.
_Avoid_: sync, share, upload

**Move**:
Taking a skill from its source to another, `agentx skill move <name> --to <url|id>`: one commit adds it to `skills/<name>` in the other source, then one deletes its folder from the source it leaves. On this machine it is another logical asset from then on, with the same skill folder, placements and sets. A skill of this machine is published, not moved.
_Avoid_: transfer, migrate

**Publish status**:
Whether there are skills to publish, or all are published: the skills of the sources the user can write to with edits not published, and the skills of this machine, unless the desktop app's settings leave those out. Shown at the right of the desktop app's title bar. A state, never an action: publishing and updating stay the user's explicit actions.
_Avoid_: sync status, up to date

**Update check**:
Fetching the sources the managed skills came from, a forked skill's upstream included, and comparing each skill's base version with what its source holds now, by tree id; a fork's base version is the import commit its history names, whatever its own commits changed. It records what it found and never applies anything: a newer version becomes the skill's update candidate. Run by hand with `agentx skill check-updates`, and by the desktop app when it launches, where the same pass also fetches every other added source, so that browsing and search see what the sources hold now. While it is open, the app checks the sources this machine can write to every 10 minutes, and fetches only one that changed.
_Avoid_: sync, poll

**Update candidate**:
The import commit of the newer upstream version an update check found for a managed skill, a forked one included, pinned in the store until an update applies it, a later check finds another version or none, or the skill is removed. The same commit an install of that version writes.
_Avoid_: pending update, available version

**Update**:
Applying a managed skill's update candidate, only ever at the user's request: the import branch moves to the candidate, which becomes the skill's base version, the library directory takes the new content, keeping the files git ignores there, and copy placements that held the old version are refreshed while ones edited in place are kept. A skill that is not modified updates by replacement; a modified skill updates by a three-way merge of its edits with the candidate, over the base version, which applies when it is clean and leaves a pending merge when it conflicts; the next update applies a pending merge once it is resolved. The skill keeps its library name and its placements, whatever the newer version calls it. A fork always updates by a merge of its tip with the candidate, with its base version as the merge base, committed on its branch, whether or not it has commits of its own, its unpublished edits recorded on the branch first and kept, still unpublished.
_Avoid_: upgrade, pull, sync

**Pending merge**:
The merge an update of a modified skill or a fork leaves when the edits and the update candidate conflict: an ordinary Git merge in progress in a Git worktree of the store under agentx home, resolved with Git, or by editing its files and running `skill update --continue`. The library directory, or a fork's skill folder and branch, and so every agent, keeps its content until the next update applies the resolved merge, `skill update --theirs` drops the edits and applies the update candidate instead, or the merge is given up with `skill update --abort`. While it exists the skill is not removed. Survives restarts.
_Avoid_: merge ref, conflict state

**Modified skill**:
A managed skill holding edits not yet published: a skill of a source whose on-disk content differs from its base version, the version it was installed at or last published, or a skill of this machine changed since the commit that created it. Decided as git decides for a work tree: git records the directory over an index loaded from that version, and the skill is modified when the tree it writes differs from the version's, so a changed file mode or symlink counts as an edit and a file git ignores does not. Edits an update or a fork recorded on a branch stay edits, in skill diff too, until a publish. Local to one machine, never synced. An update merges the edits with the newer version.
_Avoid_: dirty, drifted, changed

**Lineage record**:
What ties a managed skill to its source or, for a forked one, its upstream, meaning a source, a subpath and a version, and to its base. Read from the store: the lineage trailers on a fork's branch or on a managed skill's import branch. There is no separate copy.
_Avoid_: metadata

**Lineage trailers**:
The `Agentx-` commit trailers in the store: source, path and content hash on every imported upstream version, the id of the current base on every merge agentx makes, the origin on the commit that creates a fork of a skill with no import commit, and the machine on every commit agentx writes on a fork's branch. A commit published to a source carries none.
_Avoid_: manifest, metadata file, provenance file

**Foreign commit**:
A commit on a fork's branch that agentx did not write: one made with git directly on the store's branch, by the user or an agent. It carries no `Agentx-Machine` trailer. agentx never rewrites it, and shows it as foreign in the fork's history.
_Avoid_: external commit, manual commit

**Library**:
One machine's canonical directory of skills managed by agentx, `<agentx home>/skills`, `~/.agentx/skills` by default. No agent reads it: an agent sees a library skill through a placement in its own folder ([ADR 0028](docs/adr/0028-the-library-lives-in-agentx-home-and-universal-is-an-agent.md)).
_Avoid_: cache, vault, universal location

**Skill folder**:
The directory that holds a managed skill's files on this machine: its library entry, or the folder the library entry is a symlink to, anywhere on the machine. The library entry is the only record of where it is, and the path never leaves the machine. Updates are written into it, and it stays the same when the skill is published or moved; removing the skill keeps a folder outside the library.
_Avoid_: worktree, checkout, skill directory

**Default skills folder**:
Where agentx puts a skill of this machine it creates: the library unless the machine settings name another folder, which then holds `<name>` and the library entry links to it.
_Avoid_: skills root, workspace

**Placement**:
What agentx puts into an agent's folder so the agent sees a library skill. agentx keeps one placement of a library skill for each agent configuration, Universal included, in its skills directory: a symlink to the library entry, or a copy where the configuration's placement mode is copy or `--copy` asks for one. A skill in a folder of the user's is placed the same way, so a relink changes no placement. A universal client has none of its own: it sees Universal's. Where a skill is found on disk, placed by agentx or not, is an occurrence.
_Avoid_: install, link, copy; occurrence (for what agentx puts there)

**Placement mode**:
What agentx places into one agent configuration on this machine: a symlink to the library entry, the default, or a copy, chosen with `agentx config placement` and kept in the machine settings. It decides the placements made from then on and changes none already on disk. Universal has one like any configuration. A universal client has none to choose: its placement is `universal`, and it sees what Universal's mode places.
_Avoid_: copy mode (the per-skill record of copies), link mode

**Displaced placement**:
A placement whose kind on disk is not the one agentx keeps for it: a real directory where a symlink is kept, or the symlink to the library directory where machine settings record a copy. Reported as drift and never put back on its own: `skill place` puts it back when the user asks, and replaces a directory whose content differs from the library only with `--force`, which discards that content.
_Avoid_: broken link, overwritten

**Missing placement**:
A placement a library skill lacks in a configuration: nothing is at that configuration's own placement path, whether the skill was never placed there or the placement went. Reported as drift, for information only; `skill place` places it again when the user asks. A universal client never has one.
_Avoid_: unplaced, orphaned

**Folder missing**:
A skill whose skill folder is gone: the folder its library entry links to, or the library entry itself. agentx never looks for it; `agentx skill relink` points the entry at a folder, writing the skill's last recorded version into one that is missing or empty. Not a missing placement, which is a configuration's absent place.
_Avoid_: missing fork, broken fork

**Universal**:
The agent configuration, id `universal`, whose skills directory is `~/.agents/skills`, the folder the universal clients read. Detected when any universal client is. It gets a placement of each skill like any other configuration, a symlink to the library entry or a copy where its placement mode is copy, and is named in `--to` and `--from` like one. It cannot be removed. Taking a skill out of it takes it from every universal client and keeps it on the machine. A directory another tool left in its folder, such as the Vercel skills CLI, is an unmanaged skill of Universal. A skills directory that is a symlink to its folder, as `~/.claude/skills` can be, shares its placements ([ADR 0028](docs/adr/0028-the-library-lives-in-agentx-home-and-universal-is-an-agent.md)).
_Avoid_: library, universal location, shared library

**Universal client**:
An agent client that reads `~/.agents/skills`, Universal's folder, as one of its own skills directories, such as Codex, Grok Build, Gemini CLI, GitHub Copilot (while `COPILOT_HOME` is not set), OpenCode, Cline and Devin, `reads_universal` in an inventory. It has no placement of its own and is never named in `--to` or `--from`: it sees Universal's placements, and turns on and off with Universal, together with every other universal client.
_Avoid_: library client, library reader

**Configuration file**:
The file an agent client keeps its options in, such as `~/.claude/settings.json`. The client, the user and agentx all write it; agentx edits it in place, one option at a time ([ADR 0029](docs/adr/0029-agentx-edits-an-agents-own-files-in-place.md)).
_Avoid_: settings file (the machine settings' own), config

**Option**:
One setting of an agent client in its configuration file, named by the names on the way to it, such as `permissions.allow`. Listed when the client's maker publishes it. agentx shows what the file sets and never what a project, an administrator or the command line adds.
_Avoid_: setting (a machine setting is agentx's own), preference, key

**Instructions file**:
A Markdown file an agent client gives its agent in every session on the machine, such as `~/.claude/CLAUDE.md`. Global only: one in a project is the project's. Not a skill.
_Avoid_: memory, rules file, prompt

**Universal instructions**:
`~/.agents/AGENTS.md`, the instructions file of Universal. An agent reads it by itself, by an import line, by an option or by a symlink in place of its own file; which one is read from its files, never remembered.
_Avoid_: shared instructions, global AGENTS.md

**Agent history**:
What changed in an agent's configuration file and instructions files since agentx first read them: each change with its time, what was there before, and whether it was made in agentx or outside it. Kept in agentx home, and never leaves the machine ([ADR 0030](docs/adr/0030-the-changes-of-an-agents-files-are-kept-in-agentx-home.md)).
_Avoid_: audit log, activity log (the desktop app's list of commands)

**Base version**:
The upstream content a skill was installed, forked, last updated from, or last published to its source, named by its content hash. The recorded upstream version used to distinguish local edits from upstream changes. Always an import commit in the store that every machine reproduces identically: the tip of a managed skill's import branch, which an install, an update and a publish move, or the last imported version on a fork's branch.
_Avoid_: original, parent, snapshot

**Agentx home**:
The ~/.agentx directory holding the library, the store, the machine settings, local mutation journals and in-flight operation records. There is no database. No agent reads it as a skills folder: agents reach a library entry through a placement.

**Machine settings**:
The one file in agentx home holding what only this machine decides: its label, the placement mode of each configuration, the default skills folder, sources with their pins and the Default, copy modes, and whether to send usage data. Leaves the machine only inside a snapshot file, without the answer about usage data.
_Avoid_: config, preferences, local state

**App preference**:
A choice the desktop app alone makes on this machine, such as the editor files open in. The app keeps it in its own config directory; it is never a machine setting, the CLI never reads it, and a snapshot does not carry it.
_Avoid_: app setting, machine setting

**Activity log**:
The desktop app's list of every agentx command it ran since it opened, whoever started it, a click or the app itself, each with its command line, start time, duration, exit code and output, and of what the serve child reported. Kept in memory, newest first, and gone when the app quits. It never holds a credential or an inventory's content.
_Avoid_: debug log, console, command history, journal

### Sync

**Account**:
One user's identity on the account service. Optional; the app is complete without one.
_Avoid_: user, workspace, team

**Account service**:
The hosted service that keeps the account's machine records, inventories and operations once signed in, and tells a machine when something changed. Never carries skill content.
_Avoid_: sync server, backend, cloud, sync engine

**Install generation**:
The registered incarnation of a machine on the account service. A replacement installation gets a new generation so uploads from the previous installation cannot replace its state; restarting a process keeps the same generation.
_Avoid_: epoch, session

**Operation**:
A user-requested change to one machine (install, place, remove, update), the same commands the user runs on that machine, queued until that machine's agentx executes it. Has a state: pending, claimed, applied, failed, skipped, cancelled or needs-input. Delivering an operation twice changes nothing. A bulk install is a batch of install operations, not a new kind.
_Avoid_: task, job, command, intent

**Operation record**:
The file in agentx home that holds one in-flight operation's state on the target machine until the account service has acknowledged the final state.
_Avoid_: queue entry, outbox row

**Set**:
A named, colored group of skills the user made, of any origin: a source, a plugin or the machine itself. A skill can be in several sets. Kept in `sets.json` in agentx home, by logical asset, and on this machine alone. A skill that leaves the machine keeps its place in its sets, and one that is renamed, forked in its place, imported, published or moved takes its place with it. Disabling a set takes its library skills out of every configuration, and enabling it puts each back where it was.
_Avoid_: group, label, tag, collection, bundle, profile

**Eval**:
One prompt an agent of the machine answers several times with a skill and as many times without it, each answer graded on the same checks. Its result is the score of each side, their difference and how sure it is. Kept in `evals/` in agentx home.
_Avoid_: benchmark, test, experiment

**Check**:
One statement an answer of an eval passes or fails, written by the user or by the agent from the prompt.
_Avoid_: assertion, expectation, criterion

**Account metadata**:
A branch of the store holding archived flags and descriptions as small files keyed by logical asset, merged by git like everything else. Never a file inside a skill directory.
_Avoid_: metadata file, manifest, frontmatter
