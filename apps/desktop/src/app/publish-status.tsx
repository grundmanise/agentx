// The sync status at the right of the title bar, once there is a source this machine can publish to:
// how many of its skills hold edits not published, or that it is synced. A click opens a popover
// that lists them by source, with Publish for each source and Publish all, and says when the sources were last checked. It runs
// no check itself: serve checks on its own, and Check updates on the Skills screen checks by hand.
import { useState } from "react";

import { MorphButton } from "#/components/morph-button.tsx";
import {
  StatusAnnouncement,
  StatusButton,
} from "#/components/status-button.tsx";
import {
  SyncFooter,
  SyncGroup,
  SyncNote,
  SyncRow,
  SyncRows,
} from "#/components/sync-list.tsx";
import { Button } from "#/components/ui/button.tsx";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "#/components/ui/popover.tsx";
import { Spinner } from "#/components/ui/spinner.tsx";
import { formatAgo } from "#/lib/dates.ts";
import { useNow } from "#/lib/now.ts";
import { openSkill } from "#/screens/skills/open.ts";
import { shortSource } from "#/screens/skills/projection.ts";
import {
  PUBLISH_ALL,
  publishAll,
  settlePublishRim,
  usePublishProgress,
  usePublishRim,
} from "#/screens/skills/publish.ts";
import { useSkillRows } from "#/screens/skills/rows.ts";
import { toPublish, writableSources } from "#/screens/skills/writable.ts";
import type { ToPublish } from "#/screens/skills/writable.ts";
import { usePending } from "#/store/runner.ts";
import { sourcesOf, useAppStore } from "#/store/store.ts";

/** The sync status, as the store says it. */
export interface SyncState {
  /** The skills to publish, by the source they go to. */
  outgoing: ToPublish[];
}

/** The sync status from the store; undefined while there is no source to publish to. */
export const useSyncState = (): SyncState | undefined => {
  const rows = useSkillRows();
  const sources = useAppStore(sourcesOf);
  return writableSources(sources).length === 0
    ? undefined
    : { outgoing: toPublish(rows, sources) };
};

/** What the label says while Publish all runs, from its progress. */
const publishingLabel = (progress?: { current: number; total: number }) =>
  progress === undefined
    ? "Publishing…"
    : `Publishing ${progress.current} of ${progress.total}`;

export const PublishStatus = () => {
  const state = useSyncState();
  const publishing = usePending(PUBLISH_ALL);
  const progress = usePublishProgress();
  const rim = usePublishRim();
  const lastChecked = useAppStore((s) => s.inventory?.updates_checked);
  const now = useNow();
  const [open, setOpen] = useState(false);
  if (state === undefined) {
    return null;
  }
  const { outgoing } = state;
  const names = outgoing.flatMap((to) => to.names);
  const ago =
    lastChecked === undefined ? undefined : formatAgo(lastChecked, now);
  const checked = ago === undefined ? "Not checked yet" : `Checked ${ago}`;
  const label = names.length === 0 ? "Synced" : `${names.length} to publish`;
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <StatusButton
            tone={names.length === 0 ? "synced" : "pending"}
            label={publishing ? publishingLabel(progress) : label}
            // The tooltip would cover the popover, and says nothing while the publish runs.
            tooltip={publishing || open || names.length > 0 ? [] : [checked]}
            busy={publishing}
            rim={rim}
            onRimSettled={settlePublishRim}
            track="sync.open"
          />
        </PopoverTrigger>
        <PopoverContent aria-label="Sync" placement="below-end" width="fit">
          {names.length === 0 && <SyncNote>Everything is synced</SyncNote>}
          {outgoing.map((to) => (
            <SyncGroup
              key={to.source.id}
              caption={`To ${shortSource(to.source.url)}`}
              action={
                outgoing.length > 1 && (
                  <Button
                    variant="secondary"
                    size="sm"
                    aria-label={`Publish to ${shortSource(to.source.url)}`}
                    disabled={publishing}
                    track="sync.publish-source"
                    onClick={() => {
                      setOpen(false);
                      void publishAll(to.names);
                    }}
                  >
                    Publish
                  </Button>
                )
              }
            >
              <SyncRows>
                {to.names.map((name) => (
                  <SyncRow
                    key={name}
                    name={name}
                    track="sync.outgoing-open"
                    onOpen={() => {
                      openSkill(name);
                    }}
                  />
                ))}
              </SyncRows>
            </SyncGroup>
          ))}
          {names.length > 0 && (
            <div className="flex justify-end px-2">
              <MorphButton
                morph={publishing}
                variant="primary"
                size="sm"
                aria-busy={publishing}
                track="sync.publish-all"
                onClick={() => {
                  setOpen(false);
                  void publishAll(names);
                }}
              >
                {publishing && <Spinner />}
                Publish all
              </MorphButton>
            </div>
          )}
          <SyncFooter checked={checked} />
        </PopoverContent>
      </Popover>
      {/* The summary alone, never the publish's progress, so a screen reader hears each change once. */}
      <StatusAnnouncement text={label} />
    </>
  );
};
