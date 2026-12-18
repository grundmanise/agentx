# Preserve edits through interrupted mutations

Status: accepted. Applies to commands that change lineage refs, library directories and skill folders, placements or machine settings.

## Adoption

Install a skill another tool recorded from its source, as an install does, at the version the source holds at its pin, and record that version as the base. Whatever the other tool left under the skill's name in Universal's folder, `~/.agents/skills`, gives way to a placement of it through the journal, a directory retained until the mutation is verified; its content is never imported as if it came from upstream, and nothing of the other tool's files is written. The one thing kept is a directory that already holds exactly the version, which is adopted in place.

Adopt an unmanaged skill no tool recorded, or a recorded one whose record names nowhere agentx can install it from, with its files as they are: record them as the first commit of a branch of its own, with no upstream, and keep the directory as the skill's folder: a library directory stays where it is, and a directory in an agent configuration's own skills directory, Universal's included, moves to the default skills folder through the journal, a placement taking its place, so the skill never exists twice. When the directory comes out of an agent client's own skills directory, refuse unless every other directory of that name in the agent clients' own skills directories holds the same content, then remove the others through the journal, each retained until the mutation is verified.

## Mutation and recovery

Use the machine's mutation lock and a durable local journal at `~/.agentx/mutations/<id>.json`. This journal is required without an account and is separate from remote operation records.

1. Capture the expected refs and current content of every affected live path, including unpublished fork edits and copy placements. Stage and validate the proposed content before replacing live content.
2. Persist the expected old state, intended new state, staged and retained-content paths, and recovery progress before changing live state. Sync the journal and its directory where the platform requires it. Keep required objects and recovery content reachable until completion.
3. Revalidate the inputs under the lock before applying. Use expected-old values when changing refs. If live content changed, re-merge or request resolution. A branch tip alone cannot detect an edit that is not committed yet.
4. Apply the recorded steps and persist progress. Retain displaced content until the final state is verified. Locks coordinate agentx processes, not editors; recheck retained content for intervening edits before discarding it. Preserve unexpected content and stop for resolution if it differs from the captured input.
5. Verify refs, live content, placements and settings agree with the reported outcome before completing the journal. A copy is unchanged only when it matches the content previously placed there, normally the library content before this mutation. Preserve a modified copy and report it for resolution, never refresh it by overwrite. Report incomplete placements explicitly.

After a crash or cancellation, recover the journal before further mutations or ordinary reconciliation. Inspect actual refs and paths because a process may have stopped after a write but before recording its progress. Resume or roll back only steps whose preconditions still hold. Otherwise report recovery required and retain both versions for resolution. Do not classify half-applied state as a new unmanaged skill or repair it by overwriting content.

An operation spanning multiple directories and refs is recoverable, not globally atomic. Agents may read across a replacement. Conflict markers stay in the pending merge's Git worktree in agentx home; unresolved content never replaces the library. An explicitly requested removal or `skill place --force` may discard the content it was asked to discard, but must still guard against later edits. A skill folder outside the library is the user's: `skill relink` writes the branch tip only into a folder that is missing or holds nothing but system files, replacing that folder and its system files, never into one that holds other files. Beyond that it replaces only the library entry, and no command moves a folder because the default skills folder changed.

## Verification required by implementations

Exercise process termination at each durable boundary, including after a live write but before its journal update. Recovery must preserve both committed lineage and unexpected edits. Cover adoption followed by update, edits during a pending merge before it is applied, a modified copy placement, cancellation, and a source path changed immediately before replacement. Re-running recovery must not repeat a completed destructive step.
