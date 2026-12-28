---
status: accepted
date: 2026-12-28
---

# Every skill comes from a source, and some sources are writable

[ADR 0020](0020-agentx-is-for-one-person-and-their-one-hub.md) gives each machine one hub, a repository of agentx's own shape with one branch per skill, and makes it the only place a new skill can be published to. A person who keeps their own skills in one repository and shares others with a few colleagues in another needs two such places. A hub also cannot be read by anything but agentx: a colleague who opens the repository sees no skills on its main branch.

A shared source already takes a publish of an edit, as one commit on its branch. It lacks the first publish of a new skill.

## Decision

- **There is no hub.** A skill comes from a source, a normal Git repository that holds skills in folders on one branch, or it is this machine's own until it is published.
- **A source is writable or read-only**, as Git answers. agentx publishes to any writable source.
- **One source can be the Default.** The user picks it, and agentx never does. A first publish goes there unless it names another source. The Default means nothing else.
- **A first publish** adds one commit to the source's branch, under the user's own Git identity, with the skill in `skills/<name>`. It is refused when the source already holds a skill of that name, unless its files are the same.
- **An empty repository is a source** with no skills. The first publish makes its first commit.
- **A skill's id is where it lives and its name** ([ADR 0027](0027-a-skill-is-named-by-its-origin-and-its-name.md)): this machine before the first publish, the source after it. The publish changes the id once and moves the skill's sets in the same journaled mutation ([ADR 0031](0031-sets-are-kept-on-the-machine-by-logical-id.md)).
- **A skill folder stays where it is** ([ADR 0026](0026-a-hub-skill-lives-in-a-folder-of-the-users-choosing.md)). A skill whose library entry links to a folder keeps the link through a publish and every update, which write into that folder.
- **A fork's origin** travels in a file in the skill's folder, since a source's history is not agentx's. Only a machine that can write to the source follows it.
- Sharing skills with a team is a goal. Who may read or write a repository stays with its Git host.

## Considered and rejected

- Several hubs: every hub is a repository only agentx can read, and a skill would still belong to either a hub or a source, under two sets of rules.
- Giving a new skill the Default's id before it is published: picking another Default would take the skill out of its sets, and a different skill of that name in the Default would share its id.
- A permanent id in the skill's files: a copied folder would copy the id.
- A pull request for each publish: a source with a protected branch declines the push today and the edits stay. It can be added later.

## Consequences

- Nothing converts a hub. Its skills stay on the machine as the machine's own, and publishing them puts them in a source.
- A machine sees what another machine published when it updates from the source, as it sees everyone else's changes. A skill that is not published stays on its machine.
- A snapshot is a file ([ADR 0011](0011-snapshots-live-on-the-account-remote-import-applies-them-every-cloud-agent-is-one-machine.md)).
- This supersedes ADR 0020 and [ADR 0015](0015-serve-polls-the-account-remote-with-ls-remote-and-fetches-only-on-a-difference.md), and the hub in every earlier ADR. A skill of this machine keeps its branch in the store, as [ADR 0003](0003-account-repo-one-branch-per-fork-checked-out-as-worktrees.md) says, and the branch stays on the machine.
