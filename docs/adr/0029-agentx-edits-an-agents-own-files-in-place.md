---
status: accepted
date: 2026-12-27
---

# agentx edits an agent's own files in place

Each agent client keeps its options in one file, in its own format, and its global instructions in another. To see what an agent is set up with, or to change it on purpose, the user has to know every file and every option. agentx already reads these files for MCP servers and plugins.

## Decision

- `agentx agent` reads and edits the configuration file and the global instructions files of the clients whose maker documents them, where they are. The file is the only state: agentx keeps no copy it works from, and what it shows is what the file says now.
- An edit is of one option. It replaces the bytes of that value and leaves all others, comments, order and unknown options among them. The result is parsed again and compared before it is written. What cannot be edited that way is refused.
- A file that does not parse is never written. A symlinked file stays a symlink.
- What agentx knows of a client's options, their types and choices, is the schema its maker publishes, for the version installed on the machine where the maker has one per version. The machine fetches it and keeps a copy. Without one, agentx shows what the file sets and takes any value. A schema refuses nothing: an option it does not have, or a value the option does not take, is shown and set with a warning, since the client's next release may take it. A client whose files are not documented is not guessed at.
- An option is named by the names on the way to it, each as it is in the file. No name is read for dots, which some clients have in their names.
- Values are given as the file has them, credentials included: the file is the user's own, on their own machine. Each one that holds a credential says so, for a client that hides them on screen. None of it goes into telemetry, the hub or a snapshot.
- An instructions file is written only over the text the user started from, by its hash.
- `~/.agents/AGENTS.md` is Universal's instructions file. An agent that does not read it by default is made to by the least its client offers: an import line, an option, or a symlink in place of the agent's file. A file that holds a text is replaced only when the user asks for that, and turning it off does not bring the text back. Whether it reads it is read from those files, never remembered.

## Why

The files belong to the user and to the client. Both write them, and a dotfiles repository may hold them. A tool that owned them, or wrote them from a model it keeps, would lose what that model leaves out, and the model is always behind the client's next release.

Editing bytes rather than writing the parsed file out again keeps a comment where it was. Comparing the result catches a mistake of the editor itself before the file has it.

## Considered and rejected

A copy of each file in agentx home that agentx writes out, as it does the library: the client writes its file too, so there would be two versions to merge.

Asking each client's own command to set an option: only a few have one, and those rewrite the file as they like.

Option lists built into agentx: they would be the same on every machine while the installed versions are not, and out of date by the client's next release.

Merging the universal instructions into a file of the user's: taking them out again could not be exact.

## Consequences

A machine that never reached the makers' sites has no descriptions, types or choices to show. Claude Code and OpenCode publish the latest schema alone, so an older version of theirs is shown options it does not have yet.

A client that writes its own notes into its instructions file, as Gemini CLI can, writes them into the universal instructions while that file is a symlink to them.

An atomic replacement gives the file a new inode, so a hard link to it is left with the old text.
