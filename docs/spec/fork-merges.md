# Fork updates

Status: accepted, 2026-09-19; updated 2026-10-02 to plain Git merges. This replaces inferred import ancestry in ADR 0003.

A fork is a skill of this machine with a branch of its own in the store. It takes in newer versions of its upstream, each as a Git merge. Nothing is classified, nothing is selected in place of a merge, and no record of a choice is kept beside the history: the branch's commits and their trailers are the whole record.

A fork published to a source is a skill of that source, and follows its upstream through a file in its folder: see **A published fork** in the [CLI contract](cli-contract.md#skills).

## Required behavior

- Verify the canonical source and subpath: an upstream version is merged into a fork only when it holds the skill under the same source and directory as the fork's base.
- Record the fork's unpublished edits first, edits its skill directory holds that no commit records, as one commit on its branch, and merge from the tip that holds them, so they are never merged over or lost. Ignored files are never edits. Edits made while the merge runs are refused under the lock, as `git merge` refuses over a work tree with changes it would overwrite.
- Follow the [mutation-safety](mutation-safety.md) contract: a branch moves with its old tip as the expected value, and the skill folder follows through the mutation journal.
- Never write conflict markers where an agent reads: a merge that conflicts is left pending in a hidden worktree of the store, and the fork's skill folder and branch stay as they are until it is resolved there and completed, or given up.

## Updating from upstream

An upstream update is always a three-way merge with the accepted import as the explicit base: `merge-tree --write-tree --merge-base=<accepted import> <fork tip> <new import>`, whether or not the fork holds commits of its own. So the fork's own changes are kept, a line it put back to an older upstream text stays so, and what changed upstream alone comes in clean. A clean result is committed with the fork tip and the new import as parents and `Agentx-Base` naming the new import. A conflict becomes a pending merge whose completion commit carries that same base.

A binary file or a symlink both sides changed conflicts whole, as Git merges it: the pending merge holds the fork's version and the upstream's as its own stage, with no markers.

## The recorded base

Every merge commit agentx writes on a fork's branch carries `Agentx-Base`, naming the import commit that is the fork's base after that merge, so that the next upstream update merges with the right base. A skill `skill new` made has no upstream and records none.

Commits made with Git on the fork's branch while its merge is pending are merged with the completed merge, on ordinary ancestry. That merge records the base the completed merge records.

A wrong base costs at most a conflict on the next upstream update. No content is lost over it, since the merge itself is Git's.

## Deterministic parentless imports

Every upstream version becomes a commit with no parent whose id is a pure function of its source, its subpath and its content, identical on every machine whatever commit of the source it was read at.

## No inferred ancestry

Ancestry is never inferred: no grafts, no replacement refs, no ordering by import time or committer time, and no fallback when history is missing. What Git's own history does not prove is not assumed.

## Acceptance

- An upstream version merges clean where it and the fork changed different lines, and conflicts where both changed the same lines.
- The recorded `Agentx-Base` names the import the fork last took in, never one a timestamp picks.
- A line the fork put back to an older upstream text survives an update, or surfaces as a conflict; it is never silently undone.
- Custom content is never silently lost.
- Source aliases, a cross-subpath candidate, a force-pushed source, file modes, binary files and symlinks behave as specified.
