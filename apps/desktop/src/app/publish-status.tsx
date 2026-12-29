// The sync status at the right of the title bar, once there is a source this machine can publish to:
// how many skills there are to publish, those with edits and, unless Settings leaves them out, those
// never published, or that it is synced. A click opens a popover that lists them by the source they
// go to, each with a checkbox and Edit, which opens the Publish dialog on it. Publish publishes the
// checked ones. While synced it says when the sources were last checked, and it runs no check
// itself: serve checks on its own, and Check updates on the Skills screen checks by hand.
import { useState } from "react";

import { MorphButton } from "#/components/morph-button.tsx";
import {
  StatusAnnouncement,
  StatusButton,
} from "#/components/status-button.tsx";
import {
  SyncFooter,
  SyncGroup,
  SyncGroups,
  SyncNote,
  SyncRow,
} from "#/components/sync-list.tsx";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "#/components/ui/popover.tsx";
import { Spinner } from "#/components/ui/spinner.tsx";
import { formatAgo } from "#/lib/dates.ts";
import { useListNewSkills } from "#/lib/list-new-skills.ts";
import { useNow } from "#/lib/now.ts";
import { shortSource } from "#/screens/skills/projection.ts";
import { EditPublishDialog } from "#/screens/skills/publish-dialog.tsx";
import {
  choosePublish,
  PUBLISH_ALL,
  publishAll,
  settlePublishRim,
  usePublishChoices,
  usePublishProgress,
  usePublishRim,
} from "#/screens/skills/publish.ts";
import { useSkillRows } from "#/screens/skills/rows.ts";
import { publishItems, writableSources } from "#/screens/skills/writable.ts";
import type { PublishItem } from "#/screens/skills/writable.ts";
import { usePending } from "#/store/runner.ts";
import { sourcesOf, useAppStore } from "#/store/store.ts";

/**
 * Every skill there is something to publish of, with what the user set for it; undefined while
 * there is no source to publish to.
 */
export const usePublishItems = (): PublishItem[] | undefined => {
  const rows = useSkillRows();
  const sources = useAppStore(sourcesOf);
  const choices = usePublishChoices();
  const [listNew] = useListNewSkills();
  return writableSources(sources).length === 0
    ? undefined
    : publishItems(rows, sources, choices).filter(
        (item) => listNew || !item.fresh
      );
};

/** The items by where they go, in the order of the first of each, those with no source yet last. */
const groupsOf = (items: readonly PublishItem[]) => {
  const groups = new Map<string, PublishItem[]>();
  for (const item of items) {
    const url = item.target?.url ?? "";
    groups.set(url, [...(groups.get(url) ?? []), item]);
  }
  const sorted = [...groups];
  sorted.sort(([a], [b]) => Number(a === "") - Number(b === ""));
  return sorted;
};

/** What the label says while a publish of several runs, from its progress. */
const publishingLabel = (progress?: { current: number; total: number }) =>
  progress === undefined
    ? "Publishing…"
    : `Publishing ${progress.current} of ${progress.total}`;

export const PublishStatus = () => {
  const items = usePublishItems();
  const publishing = usePending(PUBLISH_ALL);
  const progress = usePublishProgress();
  const rim = usePublishRim();
  const lastChecked = useAppStore((s) => s.inventory?.updates_checked);
  const now = useNow();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | undefined>();
  if (items === undefined) {
    return null;
  }
  const synced = items.length === 0;
  const checkedItems = items.filter((item) => item.checked);
  const edit = items.find((item) => item.row.key === editing);
  const ago =
    lastChecked === undefined ? undefined : formatAgo(lastChecked, now);
  const lastCheck = ago === undefined ? undefined : `Sources checked ${ago}`;
  const label = synced ? "Synced" : `${items.length} to publish`;
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <StatusButton
            tone={synced ? "synced" : "pending"}
            label={publishing ? publishingLabel(progress) : label}
            // The tooltip would cover the popover, and says nothing while the publish runs.
            tooltip={
              publishing || open || !synced || lastCheck === undefined
                ? []
                : [lastCheck]
            }
            busy={publishing}
            rim={rim}
            onRimSettled={settlePublishRim}
            track="sync.open"
          />
        </PopoverTrigger>
        <PopoverContent aria-label="Sync" placement="below-end" width="fit">
          {synced ? (
            <>
              <SyncNote>Everything is synced</SyncNote>
              {lastCheck !== undefined && <SyncNote>{lastCheck}</SyncNote>}
            </>
          ) : (
            <SyncGroups>
              {groupsOf(items).map(([url, group]) => (
                <SyncGroup
                  key={url}
                  caption={
                    url === "" ? "No source picked" : `To ${shortSource(url)}`
                  }
                >
                  {group.map(({ checked: picked, fresh, row, target }) => (
                    <SyncRow
                      key={row.key}
                      name={row.name}
                      fresh={fresh}
                      checked={picked}
                      disabled={publishing || target === undefined}
                      onToggle={() => {
                        choosePublish(row.name, { checked: !picked });
                      }}
                      onEdit={() => {
                        setEditing(row.key);
                      }}
                    />
                  ))}
                </SyncGroup>
              ))}
            </SyncGroups>
          )}
          {!synced && (
            <SyncFooter>
              <MorphButton
                morph={publishing}
                variant="primary"
                size="sm"
                disabled={publishing || checkedItems.length === 0}
                aria-busy={publishing}
                track="sync.publish"
                onClick={() => {
                  setOpen(false);
                  void publishAll(checkedItems);
                }}
              >
                {publishing && <Spinner />}
                Publish
              </MorphButton>
            </SyncFooter>
          )}
          {/* Inside the popover, which it leaves open. */}
          {edit !== undefined && (
            <EditPublishDialog
              item={edit}
              onClose={() => {
                setEditing(undefined);
              }}
            />
          )}
        </PopoverContent>
      </Popover>
      {/* The summary alone, never the publish's progress, so a screen reader hears each change once. */}
      <StatusAnnouncement text={label} />
    </>
  );
};
