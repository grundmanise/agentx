---
status: accepted
date: 2026-12-08
---

# A source's repository holds its tip alone

A shared source was fetched without blobs but with its whole history into its own repository ([ADR 0023](0023-each-shared-source-has-its-own-repository-beside-the-store.md)). Since an import commit is named by its content ([ADR 0024](0024-an-import-commit-is-named-by-its-content.md)), nothing reads that history. It still cost the most: one large source held 137 MiB of commits and trees and grew by about 35 MiB a month. git keeps every object of a pack a filtered fetch wrote, through its own repack and prune, so not even a removed tip ever left.

## Decision

Every fetch of a shared source asks for its commit alone, `--depth=1`, the refetch for a server that refuses single objects included. The repository is shallow.

Serve's daily maintenance repacks each source's repository into one pack of what its refs reach, written by `git pack-objects --revs --all --missing=allow-promisor` and marked as a promisor pack, then removes every pack last written more than an hour before, and runs `git prune` with the same expiry, which also drops the shallow entries of commits no ref reaches any more. A pack or object written in the last hour stays: a command running now may have written it before the ref that holds it.

A repository fetched whole by an earlier agentx becomes shallow at its next fetch, and its history leaves at the next maintenance after that.

## Why

A source's repository then holds about what its tip holds, whatever the age of the source and however often it moves. A fetch brings at most the tip's commit and trees, never the commits in between, so the network cost falls with the disk.

## Considered and rejected

`git repack` and `git gc`: both keep every object of a promisor pack.

A fresh repository for each fetch: readers outside the lock would see it vanish, and a fetch whose tip did not move would download the whole tree again.

## Consequences

The tip-only fetch ADR 0023 rejects is taken up here, and ADR 0023's "a source's repository is only packed" no longer holds. A source whose history the user asked for, with `agentx skill history` of a skill of a source they can write to, is the exception: its repository holds every commit of the branch from then on, without blobs, and its later fetches bring the commits since. A source of 10,000 commits took 4 seconds and 35 MiB. An object a fetch found already there, that no ref reached when a maintenance began, can leave with its pack; the next fetch brings it again.
