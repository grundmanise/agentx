---
status: accepted
date: 2026-12-28
---

# The changes of an agent's files are kept in agentx home

An agent's options and instructions are changed by the user, by agentx, by the client itself and by agents, any of which can edit the files of any other. When an agent behaves differently, the user wants to know what changed, and to go back. Files say neither.

## Decision

- agentx keeps, per agent, what its files last said and each change since, in agentx home and nowhere else. A change is of one option or one instructions file, with what was there before, so that it can be undone. A group of options that came or went whole, such as an MCP server, is one change.
- agentx records its own changes as it makes them. Any other is found by comparing the files with the last record, when serve scans and when the history is asked for.
- A change of an option says who made it, the user in agentx or anyone outside it. A change of an instructions file doesn't: those files are written in an editor, so it would nearly always be "outside agentx".
- A credential is kept as any other value, so that its change can be undone. The history is a file only its owner can read, as the agent's own is, and is never in telemetry, the hub or a snapshot.

## Why

The files and the time they were written are on disk already, so nothing has to run inside an agent, and a change made while agentx was closed is still found later.

## Considered and rejected

Reading the session logs of the agents, to name the agent that made a change: the makers can change the format of a log at any time, each agent has its own, and a change made by a script or in a settings screen is in none of them.

Hooks in each agent client that report its edits: they would write into the very files agentx watches, exist for a few clients only, and miss every change made before they were set up.

Keeping the files in a Git repository of agentx's: one that is pushed by mistake would take the credentials along, and a line diff of a configuration file says less than the option that changed.

One append-only log per agent with the last state apart: two files that have to agree after a crash. One file replaced whole holds both, and its size is bounded.

## Consequences

Which program made a change outside agentx is not known.

Two changes of one option made between two looks are one, with the time of the later.

The history holds the texts of the instructions files, in a file only its owner can read.
