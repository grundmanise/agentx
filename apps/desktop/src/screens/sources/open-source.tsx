// The open source on the Sources screen: its card, what Refresh runs, its menu's change of the
// Default and the Remove dialog. Refresh fetches the source, `source fetch <id>`, whose listing the
// screen reads again once the inventory gives it the new commit.
import { useRef, useState } from "react";
import type { RefObject } from "react";

import type { LibraryEntry } from "#/cli/events.gen.ts";
import { defaultArgs, defaultLabel } from "#/screens/sources/default.ts";
import type { SourcePill } from "#/screens/sources/projection.ts";
import {
  RemoveSourceDialog,
  removeSourceLabel,
} from "#/screens/sources/remove-source-dialog.tsx";
import { SourceDetail } from "#/screens/sources/source-detail.tsx";
import { agentx, usePending } from "#/store/runner.ts";

/** The pending label of Refresh. */
export const REFRESH_LABEL = "refresh source";

export const OpenSource = ({
  pill,
  library,
  newSkills,
  onlyNew,
  onOnlyNewChange,
  now,
  fallbackFocus,
}: {
  pill: SourcePill;
  library: LibraryEntry[];
  /** How many of its skills are new. */
  newSkills: number;
  /** The list shows only the new skills. */
  onlyNew: boolean;
  onOnlyNewChange: (onlyNew: boolean) => void;
  /** Date.now(), for the Fetched fact. */
  now: number;
  /** Where focus goes when the Remove dialog closes while Remove cannot take it. */
  fallbackFocus: RefObject<HTMLElement | null>;
}) => {
  const [removing, setRemoving] = useState(false);
  const removeButton = useRef<HTMLButtonElement>(null);
  const refreshing = usePending(REFRESH_LABEL);
  const pendingRemove = usePending(removeSourceLabel(pill.source.id));
  const { source } = pill;
  const changingDefault = usePending(defaultLabel(source.id));
  return (
    <>
      <SourceDetail
        source={source}
        skills={pill.skills}
        newSkills={newSkills}
        onlyNew={onlyNew}
        onOnlyNewChange={onOnlyNewChange}
        now={now}
        refreshing={refreshing}
        onRefresh={() => {
          void agentx(["source", "fetch", source.id], { label: REFRESH_LABEL });
        }}
        changingDefault={changingDefault}
        onChangeDefault={() => {
          void agentx(
            defaultArgs(source.default === true ? undefined : source.id),
            { label: defaultLabel(source.id) }
          );
        }}
        removing={pendingRemove}
        onRemove={() => {
          setRemoving(true);
        }}
        removeRef={removeButton}
      />
      <RemoveSourceDialog
        source={source}
        library={library}
        open={removing}
        onOpenChange={setRemoving}
        onCloseAutoFocus={(event, confirmed) => {
          // Back to Remove after Cancel; after a removal its card goes, so the fallback takes it.
          event.preventDefault();
          const button = removeButton.current;
          (confirmed || button === null
            ? fallbackFocus.current
            : button
          )?.focus();
        }}
      />
    </>
  );
};
