# Inventory ordering and refresh

Status: accepted, 2026-09-18. Implements the local snapshot contract in ADR 0001, which says "snapshot" for what the glossary now calls an inventory.

## One desktop inventory stream

The desktop applies inventories only from its active `agentx serve` child. One-shot commands remain independently usable and may emit inventories for terminal consumers. The desktop consumes their outcomes, progress and conflicts, but does not apply their inventories to the one it displays. Inventory rows and drift state come from the authoritative inventory; individual events may supply details or notifications but cannot overwrite those rows independently.

Each serve process creates a new `instance_id`. Its `scan_counter` starts at 1 for the initial inventory and increases for each changed inventory it emits. The desktop associates events with the child that produced them: each connection to serve's door stands for one child, and the next connection after a drop for the next. Apply inventories only from that active child's instance and with increasing counters within it; never compare counters across instances or with one-shot commands. On restart, keep the displayed inventory marked stale until the new child's initial inventory arrives. Ignore queued events from old children, including refresh acknowledgements.

At launch, before any serve child runs, the desktop may display the kept inventory: the last inventory it applied in an earlier run, read from its own storage ([ADR 0014](../adr/0014-the-app-keeps-the-last-inventory-and-shows-it-while-the-startup-checks-run.md)). It is displayed, not applied: it belongs to no child and no instance, and its counter is never compared. The initial inventory of the first child replaces it whole. Until the startup checks pass, the desktop shows it washed out, pulsing, and runs no command.

## Refresh after a command

After a one-shot command terminates, including a partial failure or cancellation that might have changed state, the desktop sends a `refresh` request to its active serve child. The command is over for the desktop when serve answers that request: its control stays pending until then, and its toast, the dialog it closes and the row it selects show with the inventory of that scan, in one frame.

Serve writes a scan's inventory, then the answers to the requests the scan satisfies. The desktop therefore holds an inventory that arrives while a request waits for its answer, and applies it with the next answer, in one store update. Serve also watches the files a command changes, and may write their inventory before the command terminates: the desktop holds an inventory that arrives while a command that might change state runs, too, and applies it with the next answer. With no such command running and no request waiting it applies an inventory at once. A serve child that ended holds nothing back: the held inventory is applied, and a request it did not answer goes to the next child.

An action of the desktop that runs several commands one after another, such as the removal of a source with its skills, is one update. No command of the action sends a `refresh` request of its own. The desktop holds every inventory that arrives while the action runs, and the toasts of its commands. When the last command has ended, the desktop sends one `refresh` request, and applies the inventory of that scan with what it held, in one frame. The commands of an action never run in parallel: each takes the exclusive lock, and a command that finds the lock held does not wait for it.

A client of serve's WebSocket door runs its commands through serve with `run`, and follows the same rule: serve does not scan for a command it ran, so the client sends the `refresh` method after one that might have changed state.

Serve serializes scans. A refresh starts a scan at once, without the quiet time a watched change waits for. A refresh requires a scan begun after the request was received. A scan already in progress cannot satisfy it. Multiple requests received before a subsequent scan begins may share that scan. The initial scan may satisfy a request only if it begins after that request.

Compute identities and drift before comparing canonical inventory data. Exclude instance ids, counters, observation times and request ids from that comparison. When the inventory changed, emit the whole inventory first. Always answer each satisfied request with the `instance_id` and the `scan_counter` of the current inventory, even when the inventory is unchanged. Accept a matching answer even when its counter equals the displayed inventory's counter. A failed or unstable scan answers with an error and cannot mark inventory fresh. If serve restarts, the desktop reissues pending requests to the new child.

Serve always emits an initial whole inventory. Later unchanged background scans emit no inventory. Terminal mutations reach serve through the existing change signal and filesystem watches. If an operation requests fresh inventory, it uses the same refresh acknowledgement rule rather than waiting for a content-change event.

`agentx set` commands that change the sets alone need no scan: the desktop's `refresh` after `set create`, `edit`, `delete`, `add` or `remove` names them, and serve answers it with the current inventory and the sets as they are then, without a scan. Changes to anything else that serve has seen by then reach the desktop with the scan they set off. A client's toast, pending state and row follow the same rule as after a scan: they change with that inventory, in one frame.

## Consistent local reads

Scans hold a shared advisory lock while reading local settings, lineage and inventory. Mutators and journal recovery hold the exclusive lock. A mutation's own post-action scan may use its already-held exclusive lock. Waiting for a lock to be free without holding it during the reads is insufficient.

If an unfinished mutation journal is found under a read lock, release it and recover under the exclusive lock before rescanning. Do not upgrade a held shared lock. Unresolved recovery reports an error; it must not emit partially applied state as fresh inventory. Lock waits and retries respect the command or refresh deadline; failure to acquire the lock reports code 7.

Network fetches and MCP handshakes stay outside the local read section. Validate that their referenced declarations or refs still match when composing the result. Agentx locks do not coordinate arbitrary editors or installers. Detect observed file changes during the scan, retry within a bound and report instability when a consistent observation cannot be obtained. Inventories converge after external writes settle; they are not transactional filesystem snapshots. Destructive commands validate their own current inputs under the mutation-safety contract.

## Whole inventories and targeted work

Serve may rescan affected configurations and retain the untouched subtrees of its existing whole inventory only when invalidation identifies all affected inputs. A library or lineage change can affect multiple configurations; unknown scope falls back to a full scan. A refresh must also process outstanding watch and mutation invalidations before it is acknowledged.

Standalone commands have no previous inventory. Commands promising an `inventory` event, including `scan --configuration`, therefore perform a full scan; the configuration is a refresh hint, not permission to label a partial graph as a whole inventory. No inventory is persisted to support this optimization.

Fleet upload ordering uses a separate durable protocol. Neither `instance_id` nor `scan_counter` is the fleet sequence.

## Required verification

Cover an old serve event after a one-shot result, old-child events and acknowledgements after restart, refresh during an earlier scan, unchanged-content refresh completion, partial command failure, scan overlap with mutations, a crash before the mutation signal, pending journal recovery, external file changes, and standalone targeted scans. Initial inventories must emit even when an earlier process observed identical content.
