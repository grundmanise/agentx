---
status: accepted
date: 2026-12-27
---

# Who changed an agent's files is read from the session logs

An agent's options and instructions are changed by the user, by agentx, by the client itself and by agents, any of which can edit the files of any other. When an agent behaves differently, the user wants to know what changed and who did it. Files say neither.

## Decision

- agentx keeps, per agent, what its files last said and each change since, in agentx home and nowhere else. A change is of one option or one instructions file, with what was there before, so that it can be undone.
- agentx records its own changes as it makes them. Any other is found by comparing the files with the last record, when serve scans and when the history is asked for.
- A change is an agent's only when its session log shows a tool call that names the file and ran while the file changed. Everything else is "outside agentx". agentx never guesses.
- The logs are read only when there is a change to explain, and only those written to since. Agents whose log format is public are covered: Claude Code, Codex, GitHub Copilot and Gemini CLI.
- A credential is kept as any other value, so that its change can be undone. The history is a file only its owner can read, as the agent's own is, and is never in telemetry, the hub or a snapshot.

## Why

The time a file was written and the span of a tool call are both on disk already, so nothing has to run inside an agent, and a change made while agentx was closed can still be explained later. Asking for the file's name as well keeps a call that only ran at the same time from being blamed.

## Considered and rejected

Hooks in each agent client that report its edits: they would write into the very files agentx watches, exist for a few clients only, and miss every change made before they were set up.

Keeping the files in a Git repository of agentx's: one that is pushed by mistake would take the credentials along, and a line diff of a configuration file says less than the option that changed.

One append-only log per agent with the last state apart: two files that have to agree after a crash. One file replaced whole holds both, and its size is bounded.

Reading the log databases of OpenCode and others: they are SQLite files a running client writes, and agentx would need a reader for them.

## Consequences

An agent that changes a file by a script it runs, without naming the file, shows as outside agentx.

A client that writes its own configuration file, as after a choice in its settings screen, shows as outside agentx too.

Two changes made between two looks are one, with the time of the later.

The history holds the texts of the instructions files, in a file only its owner can read.
