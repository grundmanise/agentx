---
status: accepted
date: 2026-12-07
---

# An import commit is named by its content

An import commit recorded the upstream commit of its version, the last commit of the source that touched the skill's directory, in an `Agentx-Upstream-Commit` trailer, and was dated with that commit's committer time ([ADR 0003](0003-account-repo-one-branch-per-fork-checked-out-as-worktrees.md)). Finding that commit meant walking the source's history on every install and every update check, so each source's repository had to hold its whole history ([ADR 0023](0023-each-shared-source-has-its-own-repository-beside-the-store.md)). The same upstream commit also decided which of two versions was newer, when a merge of two histories of a fork picked its base and when an import of a snapshot moved a skill forward.

## Decision

An import commit has exactly three trailers, `Agentx-Source`, `Agentx-Path` and `Agentx-Content-Hash`, the subject `import <url>[/<path>] content <hash12>`, and one fixed author and committer date, `946684800 +0000`, the date of every isolated commit. Its id depends only on the source URL, the path and the content. A reader refuses any other `Agentx-` trailer, except the `Agentx-Upstream-Commit` of import commits written before, whose value it ignores.

Nothing reads a source's history: an install and an update check read the skill's tree at the fetched commit, and nothing else.

No output carries an upstream commit. `upstream_time` and `candidate_upstream_time` stay as optional fields, absent for a version of a source, since an import commit's date names no time. A hub tip keeps its committer time, unless the tip is an import commit.

The order of versions comes from the update check alone. A merge of two histories of a fork records the remote side's base only when it is this machine's update candidate, and this machine's otherwise. A hub step that moves the fork's base to another import drops the candidate, unless the candidate is that import, and the next check pins an update against the new base. An import of a snapshot reads the version the source holds at the fetched commit: it keeps a skill already at it, installs or updates when the entry follows or names that version by its content hash, and skips an exact entry otherwise.

Text output and the desktop app name a version by its short content hash.

## Why

The same content in the same directory of the same source is the same version, whatever commit it was read at. A source that moves on in other directories, or is force pushed, no longer changes a version's id. Without the walk an install's cost follows the size of the skills, not of the source's history.

## Considered and rejected

Keeping the upstream commit as a trailer that is not part of the id: a commit id is a hash of the whole message, so any trailer is part of it.

Ordering versions by date: ADR 0003 already rejects timestamps as proof of order.

## Consequences

Import commits written before this change keep their ids and their fourth trailer, which the reader reads past, so a fork whose base is one keeps its upstream without a history rewrite. A version taken again gets the new id. Snapshots that carry `upstream_commit` are saved again. A base kept by the candidate rule where the other side's was newer costs at most a conflict on the next update, as before. The Forked from link opens the skill's folder on the source's default branch.
