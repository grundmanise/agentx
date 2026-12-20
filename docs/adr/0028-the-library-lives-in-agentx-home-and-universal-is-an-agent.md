---
status: accepted
date: 2026-12-18
---

# The library lives in agentx home, and Universal is an agent

The library was `~/.agents/skills`, the folder that Codex, Grok Build, Gemini CLI, GitHub Copilot (while `COPILOT_HOME` is not set), OpenCode, Cline, Devin and the path clients whose own skills folder it is, such as Dexto, Kimi Code CLI, Loaf, Sarvam Code, Warp and Zed, read ([ADR 0021](0021-an-agent-reads-its-own-skills-folder-and-maybe-the-library.md)). Every skill in the library reached all of them, whatever the user enabled or named in `--to`. A skill could not be turned off for them without taking it off the machine.

## Decision

- The library is `<agentx home>/skills`, `~/.agentx/skills` by default. No agent reads it. `AGENTX_LIBRARY` is gone: the library moves with `AGENTX_HOME`.
- `~/.agents/skills` is the skills folder of an agent configuration of its own, **Universal**, id `universal`. It is detected when any client that reads that folder is detected. It gets a placement of each skill like any other configuration: a symlink to the library entry, or a copy where its placement mode is copy. It can be enabled and disabled, and `--to universal` and `--from universal` put a skill there or take it out, and the skill stays on the machine.
- A client that reads `~/.agents/skills` has `reads_universal` in an inventory, where it had `reads_library`, and its placement is `universal`, where it was `library`. What it sees is Universal's placements. It has no placement of its own, and `--to` and `--from` do not take it: it turns on and off with Universal, together with every other client that reads the folder.
- A symlink placement in any agent folder, such as `~/.claude/skills/pdf`, points at the library entry, `~/.agentx/skills/pdf`, and a copy placement holds a copy of it. A hub skill in a folder of the user's ([ADR 0026](0026-a-hub-skill-lives-in-a-folder-of-the-users-choosing.md)) is placed the same way, so a relink changes the library entry alone and every symlink placement follows it.
- A skills folder that is a symlink to `~/.agents/skills`, as `~/.claude/skills` can be, shares Universal's folder, so it has Universal's placements.
- A directory another tool left in `~/.agents/skills`, such as one of the Vercel skills CLI, Rex or the Snyk installer, is an unmanaged skill of Universal, as a folder the user made in `~/.claude/skills` is one of Claude Code. `agentx skill import` moves it into the default skills folder and puts a placement in its place. A skill the tool recorded with a source it can install from is installed from that source instead, and the tool's directory, with any edit in it, gives way to the placement.
- The default skills folder is still the library unless set.
- In an inventory, `machine.library` is the new path and `machine.universal` is `~/.agents/skills`. A library entry has no `universal` field: while Universal holds a placement of a skill, each configuration with `reads_universal` is listed among the entry's placements at Universal's path, with mode and kind `universal`, and placement counts leave those rows out.
- No command moves a library an earlier version kept in `~/.agents/skills`.

## Why

agentx kept its own files in a folder that other clients read as theirs. So the user could not choose for those clients: every library skill was on for all of them, enabled or not. With the library in agentx home, `~/.agents/skills` is one more agent folder, and each skill there is a placement the user chose. The rules every agent has then hold for it too: placement mode, missing and displaced placements, enable and disable, unmanaged skills and import. A tool that writes `~/.agents/skills` itself now writes into an agent folder. This also settles [#256](https://github.com/grundmanise/agentx/issues/256): the folder the universal clients read follows no variable meant for the library.

## Considered and rejected

Keep the library in `~/.agents/skills`: a skill there is on for every client that reads it, and the only way to turn it off is to remove it.

A switch per reader, to turn a skill off for Codex alone: the readers share one folder, so one of them alone could only be turned off by placing the skill in its own folder instead. Left out.

Placements that point at the folder of a hub skill that lives in a folder of the user's: a relink would have to rewrite every agent's link.

A one-time move in the CLI: agentx has one user, whose machines a one-off script moves. Code kept for that one move would stay as legacy.

## Consequences

`agentx skill remove <name> --from universal` turns a skill off for every client that reads `~/.agents/skills` and keeps it on the machine; `agentx skill place <name> --to universal` turns it back on. A disabled Universal gets no placement from an install without `--to`.

Codex, Gemini CLI and the other readers go on and off together. One of them alone cannot be set.

A skills folder linked to the Universal folder, such as `~/.claude/skills`, cannot be set apart from Universal. Unlink it to give that agent placements of its own.

Placements lead into agentx home. No agent reads agentx home as a skills folder; each reaches a library entry only through a placement.

The library moves with agentx home. A machine that sets `AGENTX_HOME` to another folder has its library there too.

A machine set up by an earlier version keeps its skills in `~/.agents/skills` until a one-off script, outside agentx, moves the ones agentx manages into agentx home. agentx has no migration code.

## Amendment, 2026-12-20

A configuration is no longer enabled or disabled. `agentx config enable`, `agentx config disable` and `--place-all` are gone, and so are `disabled_configurations` in the settings and `enabled` on each configuration of an inventory and a snapshot. An install, `skill place`, `skill new`, `skill fork` and `skill import` without `--to` place into every detected configuration, Universal included, and drift reports a skill missing from any of them. To keep a skill out of Universal, name the configurations with `--to`, or take it out with `agentx skill remove <name> --from universal`. Universal still cannot be removed. The desktop app's install pickers start with every agent chosen, except the agents left out of the last install.
