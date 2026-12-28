---
status: accepted, the account remote superseded by ADR-0032
date: 2026-09-18
---

# No local database: git holds content and lineage, plain files hold machine state, the account service holds the fleet

agentx keeps no database on the machine. Every piece of local state has exactly one home, chosen by what must survive and who must see it.

| State | Home | Survives a reinstall | Visible to other machines |
|---|---|---|---|
| Fork and greenfield content and history | `skills/<name>` branches in the account repo, one worktree per placed fork | yes | after publish |
| Managed skill base versions and upstream coordinates | `managed/<name>` import branches in the account repo, no worktree | yes | V1: separate backup refs per machine and logical asset |
| Update candidates and upstream-removed markers | refs in the account repo | yes | no |
| Pending merges | a Git merge in progress in a linked Git worktree of the account repo, `merges/<name>` in agentx home | yes | no |
| Per-machine settings | `settings.json` in agentx home | yes | no; the fleet sees their effect in the snapshot |
| Local mutation journals | one file per mutation, with retained old content | until completion or recovery | no |
| Fleet upload protocol metadata | `sync.json`, with registered generation and reserved sequence | yes; validate on reconnect | ordering only |
| In-flight operation records | one file per operation in agentx home | until acknowledged | through the account service |
| The snapshot of this machine | memory of the serve child, recomputed by a scan | recomputed | through the account service when signed in |
| Fleet state: machines, snapshots, operations | the account service, one writer per record | not local | yes |
| The last fetched state of each source | refs of agentx's own in the account repo, blobless | re-fetched | no |
| MCP handshake signatures | one file in agentx home | rebuilt by the next handshake | no |

```mermaid
flowchart LR
  subgraph home["agentx home"]
    repo["account repo<br/>skills/* forks<br/>managed/* import branches<br/>candidate, removed markers and source refs"]
    wt["worktrees"]
    merges["merges"]
    files["settings.json, sync.json<br/>mutation journals, operation records<br/>lock, mutation counter"]
  end
  lib["library"] -- symlink --> wt
  wt -- checkout --> repo
  merges -- checkout --> repo
  lib -. tree id equals tip .-> repo
  sources["sources"] -- fetch, blobless --> repo
  repo <-- fetch, push --> remote["account remote"]
  serve["agentx serve"] -- scan --> lib
  serve -- watch --> home
  serve <-- snapshot, operations --> svc["account service"]
```

Mutating commands take one advisory lock in agentx home and finish by bumping a mutation counter file. The serve child watches that file, the account repo, the worktrees and the library, and re-emits the whole snapshot. Scans hold a shared lock across local reads; mutations and recovery hold the exclusive lock. Unfinished journals must be resolved before fresh inventory is emitted. Desktop ordering follows the [snapshot-ordering contract](../spec/inventory-ordering.md). V1 fleet uploads use a separate durable sequence and a registered generation; restarting serve does not reset that sequence. Settings, fleet protocol metadata, mutation journals and operation records are written by temp file, fsync and rename, with the containing directory synced where required. Commands that change refs and live paths also follow the [mutation-safety contract](../spec/mutation-safety.md). A lock alone cannot recover a partially applied mutation. Journal recovery precedes reconciliation; unexpected edits stop recovery for resolution and are never overwritten. Sources are fetched into the account repo under refs of agentx's own, blobless and one ref per source, so an import commit is one object over a tree the fetch already stored and a check for updates is one round trip per source.

Two git environments. Commands that write objects or merge run with the user's global and system git configuration excluded and an explicit author, so an imported upstream version has the same commit id on every machine whatever the user's signing, hook or line-ending settings. Commands that touch the network run in the user's environment, so their credential helpers, SSH configuration and URL rewrites apply. agentx never stores git credentials. Source URLs are stored without any embedded user or token.

## Why

A local database alone supplies neither remote backup nor cross-machine visibility. Reinstall survival depends on retaining or backing up durable state, regardless of its storage format. The state the user cannot afford to lose, which upstream a skill came from and which version was its base, is therefore committed into the account repo as branches. A fresh install that retains the repo first recovers unfinished local mutations, then matches branches against the library and restores managed lineage, forks and their worktrees. V1 remote recovery uses separate backup refs for each machine and logical asset, preserving that machine's exact accepted base rather than an account-wide latest version. Everything the machine alone needs is either a handful of scalars, which fit in one file, or derived from the filesystem and git, which a scan recomputes in a quarter of a second for three hundred skills.

The product's queries were measured both ways. Plain code over the in-memory snapshot answered every screen the app has in fewer lines than a database with its schema and loaders, and ten to a hundred times faster. A persisted cache would have saved about a third of a second per command at three hundred skills, at the price of per-file validation, schema migrations and a second place a fact can be wrong.

Git config and git refs were tried as the settings store and the operation queue and rejected by measurement: no batch write, lost writes under contention, a stale lock file that blocks later worktree operations, and one hundred milliseconds and seven processes per operation. A JSON file under the existing lock does the same work in a millisecond with no failure mode git does not already have.

The fleet needs per-machine records with one writer each and a way to wake the target machine. That is a small service with a store behind it, not a synchronised database on every machine. Skill content never travels through it; git carries content.

## Considered and rejected

A local SQL database as the source of truth: needs its own retention and backup policy, remains invisible to machine B without a transport, and adds a second truth beside git for lineage. A local SQL database as a rebuildable cache: the staleness contract needs per-file validation, and the query layer got longer, not shorter. An in-process SQL engine over the snapshot: slower to populate than the structs it would copy, for queries that are map lookups. A synchronised database per machine with last-writer-wins: lost one side of concurrent offline edits silently in the scenarios tested, with the winner decided by clock skew, and loaded a second engine into the binary. Git config for settings and refs for operations: the measurements above. Skill metadata in SKILL.md frontmatter: conflicts with every upstream edit of the same lines, leaks into every library that installs a published fork, and means editing third-party files to store our state.

## Consequences

Hand edits are expected and survive. Retain unfinished mutation journals, their recovery content and unacknowledged operation records when reinstalling. Keeping only the account repo and worktrees preserves committed lineage and fork history, not settings or unfinished operations. A full wipe recovers only remotely backed-up state. `agentx export` writes the settings file and a lineage listing for people who want a readable copy; nothing reads it back except `agentx import`. Reinstalling on the same machine reclaims its fleet record because the machine id is derived from the platform, not generated. Two agentx processes serialise on the lock; a command that finds the lock held exits with its own code instead of waiting silently. One exception has since been made, and it does not reopen this decision: a command taking back a write an earlier hold of its own already made waits a few seconds for the holder, because giving up there leaves that write behind for good, and it still ends with its own exit code. The [CLI contract](../spec/cli-contract.md#lock-and-version-file) states the exception and its bound. Startup rejects Git below 2.40; doctor reports the same requirement and probes `merge-tree --write-tree --merge-base`. The desktop app imports the user's login shell environment before spawning the CLI so that network git commands behave as they do in a terminal. Later features that need account-wide metadata, such as sets and tags, get a branch of small files in the account repo keyed by skill identity, never a file inside a skill directory.

## Amendment, 2026-10-02

Two rows of the table change with [ADR 0008](0008-sources-have-a-layout-and-an-access-only-the-account-remote-is-pushed-automatically.md). The last fetched state of each source is blobless for a source of the tree layout only; a source of the fork layout, the account remote, is fetched whole into its remote-tracking branches, since its forks' history is read in full. Each source's layout, account flag, push URL and access, the last of them as git last answered a dry run of a push, are per-machine settings in `settings.json`, beside its URL and pin; an import resets the access, which belongs to this machine's credentials. The account remote's git remote is named after its source id, `src-<id>`, like every source's.

_Amendment, 2026-10-03:_ the settings entry of a source carries no push URL. A source is pushed to at its URL, see [ADR 0008](0008-sources-have-a-layout-and-an-access-only-the-account-remote-is-pushed-automatically.md).

_Amendment, 2026-10-03:_ the settings entry of a source carries no layout. The account remote is the source whose entry carries the account flag, fetched whole; every other source is fetched blobless, see [ADR 0008](0008-sources-have-a-layout-and-an-access-only-the-account-remote-is-pushed-automatically.md).

_Amendment, 2026-10-04:_ "fork" and "greenfield" are no longer kinds of skill, see [ADR 0002](0002-per-machine-libraries-one-account-repo-content-moves-by-install.md). The table's first row holds the user's own skills, made with `skill new` or `skill fork` or installed from the account remote: their content and history are the `skills/<name>` branches, visible to other machines once published. Nothing else in the table changes.

_Amendment, 2026-10-04:_ the remote-removed marker, `refs/agentx/remote-removed/<name>`, is removed. A fetch of the account remote that found the branch of one of the user's own skills gone wrote one, so that the skill was compared with its last published version and a bare publish left it out. Only the fetch that saw the branch disappear could write it, so a marker that failed to be written, or that went with the account remote when it was detached and added again, was gone for good, and the next bare publish silently put the deleted skill back. Nothing replaces it: whether one of the user's own skills is published is read on every read from the account remote's remote-tracking branches, and a bare publish only updates branches the remote holds, so putting a removed skill back takes naming it. The table's third row holds the update check's markers alone.

_Note, 2026-10-23:_ Where this ADR says "snapshot", it means the result of a scan, which the glossary now calls an **inventory**: [ADR 0011](0011-snapshots-live-on-the-account-remote-import-applies-them-every-cloud-agent-is-one-machine.md) gives "snapshot" to an inventory saved with the machine settings. The CLI's `snapshot` event is now the `inventory` event, and the snapshot-ordering contract is now the [inventory-ordering contract](../spec/inventory-ordering.md).

_Amendment, 2026-11-23:_ one row joins the table. When each skill last entered the library of this machine and when it last left it are kept in `installs.json` in agentx home, one entry per logical asset with the last of each date: it survives a reinstall when agentx home is retained, and the inventory lists the entries as stored, so other machines can see them once the account service collects inventories, with no protocol of their own. Each command that adds or removes a skill writes the file under the lock its mutation holds, so it has one writer per machine. It is not part of a snapshot.

_Amendment, 2026-12-07:_ the last fetched state of each shared source lives in that source's own repository beside the store, not in the store, see [ADR 0023](0023-each-shared-source-has-its-own-repository-beside-the-store.md).
