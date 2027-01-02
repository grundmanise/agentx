---
status: accepted
date: 2026-12-28
---

# Sets are kept on the machine, by logical id

A library of many skills needs a way to group the ones that belong together. The skills of one kind of work come from anywhere: a shared source, the hub, a plugin, a folder of the user's.

## Decision

- A **set** is a named, colored group of skills of any origin. A skill can be in several sets, in one or in none. Sets are the only grouping: agentx has no labels or tags beside them.
- Sets live in `sets.json` in agentx home, written under the lock like every other state file there. They are this machine's: nothing about them goes to the hub, into a snapshot or into a skill's files. Usage data, once the user agrees to send it, carries how many there are and which `agentx set` commands ran, never a name or a skill.
- A set keeps a skill by its logical id ([ADR 0027](0027-a-skill-is-named-by-its-origin-and-its-name.md)), with its name beside it for a person and for naming a skill that is gone.
- A skill that leaves the machine keeps its place in its sets, and a reader shows only the skills that are there. Installing the skill again puts it back where it was.
- A command that gives a skill another logical id, while the user would call it the same skill, moves its memberships in the same journaled mutation: a rename, a fork in its place, an import, an install that takes the place of a folder or a copy that was the skill, and a new machine id. A fork beside its source is another skill and starts in no set.
- A set's name is its identity, whatever its case. Its color is one of a closed list, by name; what a name looks like is the reader's.
- A set can be disabled: its library skills leave every configuration, and enabling it puts each one back where it was. Where each was is recorded once per skill beside the sets, so a skill in two disabled sets is back once either is enabled, and a deleted set takes no record with it. Whether the set is disabled is recorded too: it cannot be told from the placements, since a copy with edits stays and a skill can be placed again by itself.
- `agentx set` reads and changes them, and an inventory lists them under `sets`.

## Why

A logical id stays the same through an edit, an update and a move of the skill, and names a skill the library does not hold, such as a plugin's. A library name does neither: it covers the library alone, and two skills of one name would share a membership.

Pruning a set when a skill leaves would lose what the user put together to a removal, a plugin turned off by its client or an agent uninstalled for a day.

## Considered and rejected

Sets in the hub, as folders or as metadata of its skills: only hub skills could be in one.

Sets in a skill's frontmatter: agentx would edit files it does not own, and every edit would be a new version of the skill.

Labels beside sets: two ways to say the same thing.

An id of its own for each set: nothing outside `sets.json` refers to a set, so a rename has nothing to keep in step.

## Consequences

Two machines have sets of their own. A `sets.json` agentx cannot read is a warning in a scan, which then lists no set, and refuses every command that would write it. A skill renamed or moved outside agentx is another skill to its sets, as it is to everything else.
