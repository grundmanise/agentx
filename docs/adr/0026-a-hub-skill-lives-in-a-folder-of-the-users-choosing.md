---
status: accepted, the hub superseded by ADR-0032
date: 2026-12-09
---

# A hub skill lives in a folder of the user's choosing

A hub skill was checked out as a linked worktree of the store at `~/.agentx/worktrees/<name>`, and its library entry was a symlink into it ([ADR 0003](0003-account-repo-one-branch-per-fork-checked-out-as-worktrees.md)). Every skill the user made, forked or imported moved there: a hidden folder named after an implementation detail, not one the user picked or would look in. A skill folder the user keeps elsewhere, such as `~/Code/skills/pdf`, could only join the hub by being moved.

## Decision

- A hub skill has no worktree. Its files are its **skill folder**: the library entry itself, a real directory, or the folder the library entry is a symlink to. The library entry is the only record of where the folder is: no setting, journal or ref holds the path, and it never leaves the machine.
- Its branch in the store, its fork id, its trailers, its tree layout (the skill under its directory name) and everything that travels through the hub stay as they are.
- agentx works on the folder as it works on a managed skill's library directory today. Whether the skill is modified compares the folder's tree id with its branch tip's, in process first and with git on a temporary index when that is not enough. A publish, an update, a fork or a rename records the folder with git on a temporary index whose work tree is the folder, then writes the commit with `commit-tree`. An update merges with `merge-tree` and writes the result into the folder, keeping the files git ignores there. A merge that conflicts is pending in a checkout at `<agentx home>/merges/<name>`, as a managed skill's is, and the folder keeps its content until the merge is resolved.
- `agentx skill import <folder>` adopts a skill folder in place: the library entry becomes a symlink to it, and the folder stays where it is. A folder that holds skill folders, and no SKILL.md of its own, imports each of them. The desktop app does the same for a folder dropped on its window.
- A hub skill agentx creates or installs on this machine, by `skill new`, `skill fork`, an install from the hub or an import of a skill in an agent's own skills folder, goes in the **default skills folder**, a machine setting. It is the library unless set: the skill folder is then the library entry. Set to another folder, the skill goes in `<default skills folder>/<name>` and the library entry links to it.
- A skill folder that is gone, its library entry or the folder it links to, is **folder missing**. agentx never looks for it. `agentx skill relink <name> <folder>` points the library entry at a folder: one that holds a SKILL.md naming another skill is refused; one that is missing or empty gets the branch tip written into it, which is how a deleted folder is restored.
- `agentx skill remove` of a hub skill whose folder is outside the library removes its branch, its library symlink and its placements, and keeps the folder. A skill folder that is the library entry goes with it, as a managed skill's library directory does.
- A skill folder may sit inside another Git repository, or be the root of one: git, given the folder as its work tree, never records the `.git` at its root. A `.git` deeper in the folder is still refused, as git would record it as a link.
- Import refuses a folder inside agentx home, inside another skill folder or holding one, and one whose skill name a library entry or a hub skill of another fork id already holds.
- agentx moves each hub skill out of `~/.agentx/worktrees` into its default skills folder once, at the first command that takes the store's lock, journaled like any other change, and removes the worktree. That step is deleted in a later release.

## Why

The user's own skills are files the user edits, opens in an editor and keeps with the rest of their work. They belong where the user keeps them, and agentx's job is their history and their trip through the hub, not their location. A managed skill of a shared source already works from a plain directory with no worktree: drift, a publish to its source and a merged update all run on it. Hub skills join that path, so there is one way to keep a skill's files on disk.

## Considered and rejected

A worktree checked out in the user's folder: its `.git` file sits inside the skill folder, where agents read and where an outer repository sees a nested one, and the branch's tree would have to drop the directory it wraps the skill in.

Worktrees under a folder the user picks: the skill sits one directory below a folder named after it, next to a `.git` file, and a folder already somewhere else still has to move.

Linked folders beside worktrees: two ways to keep a hub skill, each with its own repair, drift and merge paths.

Following a moved folder: agentx would have to watch or search the disk, and a guess could link the wrong folder.

## Consequences

Git commands in a hub skill's folder no longer reach its branch; a publish is the way to record. A commit made with git on the store's branch directly is still a foreign commit. Worktree bookkeeping goes: no prune, no repair at serve start, no "worktree missing", no worktree pointers to repair after agentx home moves. The folder a skill is in can be on any volume, and macOS asks for access to one in Desktop, Documents, Downloads or iCloud Drive, for the app and for every agent that reads it. A folder moved or deleted stops the agents that read the library, or a symlink placement of it, from seeing the skill until it is relinked; an agent with a copy placement keeps the version last placed for it. Updates write into the user's folder. Another machine installs a published skill into its own default skills folder; a path is never published.

_Amendment, 2026-12-18:_ the library is `~/.agentx/skills`, and no agent reads it. Every agent, Universal included, sees a hub skill through a placement that is a symlink to its library entry, never to the folder the entry links to, so a relink changes the library entry alone. See [ADR 0028](0028-the-library-lives-in-agentx-home-and-universal-is-an-agent.md).
