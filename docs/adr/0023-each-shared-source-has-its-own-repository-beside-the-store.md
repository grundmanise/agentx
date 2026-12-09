---
status: accepted, the rejected tip-only fetch and the packing of a source's repository superseded by ADR-0025
date: 2026-12-07
---

# Each shared source has its own repository beside the store

Every source was a remote `src-<id>` of the store, its last fetched state the ref `refs/agentx/sources/<id>` there ([ADR 0008](0008-sources-have-a-layout-and-an-access-only-the-account-remote-is-pushed-automatically.md)). A blobless fetch still brings every commit and tree of a source's branch, and each fetch adds what changed since the last one. Nothing ever dropped an object: maintenance only packed. A store with one large source reached 167.5 MiB, almost all of it that source's history, for skills that need a few files each. Removing the source left its objects in the store.

## Decision

Each shared source gets a bare repository of its own, `sources/<id>.git` in agentx home. It holds the source's remote, its source ref, its staging refs and every object its fetches bring. It borrows no object from the store, so no cleanup of the store can take one from it: a publish to a shared source first copies the few store objects its commit is made of into the source's repository.

The store keeps the user's own skills, the hub and the import commits of the versions installed from sources. An install writes the import commits in the source's repository, then sends them into the store with one `git send-pack` to the run's staging refs `refs/agentx/importing/<run>/<n>`. The store gets those commits with their trees and blobs, and nothing of the source's history. The upstream-removed marker names the skill's import commit, which the store holds, not the fetched source commit.

The hub stays in the store: its fork branches track its remote-tracking branches there.

`source remove` deletes the source's repository. Serve's daily maintenance repacks the store with a cruft pack and prunes what nothing has referred to for two weeks. A source's repository is only packed: its objects leave with it.

`agentx machine` reports the folder `sources` and its size beside the store. Doctor reports a source repository that no settings entry names, as it reports such a remote.

## Why

The store's size follows what the user keeps, and a source's weight is visible and removable on its own. The change moves where objects live and adds no new kind of state: the ids, refs, refspecs and fetch steps are those of ADR 0008, in another repository.

## Considered and rejected

Keeping sources in the store and pruning it: a source ref holds the whole branch history, so a prune frees nothing while the source is there.

Tip-only fetches with dates kept by agentx: they lose the history that tells when a version first appeared, and add state of agentx's own.

## Consequences

A machine that ran an earlier agentx keeps the old source remotes and refs in its store. No code removes them; the store is rebuilt once by hand. Until a source is fetched again, it lists as not fetched: the update check that serve runs at start fetches every source, and so does `agentx source fetch --all`. Pins are kept.
