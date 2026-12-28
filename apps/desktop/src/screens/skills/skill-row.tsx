import { memo, useId } from "react";

import type { Configuration } from "#/cli/events.gen.ts";
import { LogoStack } from "#/components/agent-logo.tsx";
import { AlertTriangleIcon } from "#/components/icons/alert-triangle.tsx";
import { PencilIcon } from "#/components/icons/pencil.tsx";
import { InlineMarkdown } from "#/components/inline-markdown.tsx";
import { ListRow } from "#/components/list-row.tsx";
import { Badge } from "#/components/ui/badge.tsx";
import { Checkbox } from "#/components/ui/checkbox.tsx";
import { escapeControls } from "#/lib/control-chars.ts";
import { markdownText } from "#/lib/inline-markdown.ts";
import { bannerFor } from "#/screens/skills/banners.ts";
import type { BannerFacts } from "#/screens/skills/banners.ts";
import { kindAndPlace, logicalId } from "#/screens/skills/projection.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import { RowSets } from "#/screens/skills/row-sets.tsx";
import { seenTwice, sightsOf } from "#/screens/skills/sights.ts";

/** How many agent client logos a row shows before "+n". */
const MAX_LOGOS = 4;

interface RowAlert {
  tone: "attention" | "danger";
  title: string;
}

/**
 * What a row warns of, as one icon in the tone of the worst: its banner when that warns (attention
 * or danger), and another skill of its name that an agent sees beside it.
 */
const alertOf = (
  row: SkillRow,
  configurations: Configuration[],
  facts: BannerFacts
): RowAlert | undefined => {
  const banner = bannerFor(row, configurations, facts);
  const warns = banner?.tone === "attention" || banner?.tone === "danger";
  const duplicate =
    row.sameName !== undefined &&
    seenTwice(sightsOf(row, row.sameName, configurations));
  if (!warns && !duplicate) {
    return undefined;
  }
  return {
    title: [warns ? banner.title : "", duplicate ? "Duplicate" : ""]
      .filter((part) => part !== "")
      .join(". "),
    tone: banner?.tone === "danger" ? "danger" : "attention",
  };
};

const alertTones: Record<RowAlert["tone"], string> = {
  attention: "text-tone-attention-fg relative flex flex-none",
  danger: "text-tone-danger-fg relative flex flex-none",
};

/**
 * The checkbox, in the space left of the row: while the row is pointed at, while the box has
 * the focus, and on every row while any is checked, which the list's `data-checking` says. Its hit
 * area meets the row's edge, so the pointer never leaves the row on its way to it.
 */
const CHECK =
  "py-row -left-row-check w-row-check absolute inset-y-0 z-10 flex cursor-pointer justify-center opacity-0 group-hover/list-row:opacity-100 has-focus-visible:opacity-100 group-data-checking/skills:opacity-100";

/**
 * One skill in the list, washed out (`row.off`) when it is in no agent client, unless it has an error: its name, a pencil
 * when it holds edits its source or the hub lacks, an Update pill when it has one, one icon when something is wrong with it, and the logos of the agent
 * clients that see it, then its description and its sets. Cmd or Ctrl with a click checks the row,
 * as its checkbox does. Selecting it shows the skill in the detail pane, where the banner says what
 * the icon stands for. It draws again only when one of its props changes, so the list passes it the
 * same values from one render to the next.
 */
const SkillRowView = ({
  row,
  configurations,
  facts,
  selected,
  tags,
  checked,
  onSelect,
  onCheck,
}: {
  row: SkillRow;
  configurations: Configuration[];
  /** What the row's banner reads besides the row, for its alert triangle (the list has no diff). */
  facts: BannerFacts;
  selected: boolean;
  /** Whether the row shows the sets its skill is in, as it does among every skill. */
  tags: boolean;
  checked: boolean;
  onSelect: (row: SkillRow) => void;
  /** Checks or unchecks the row, for the sets the checked rows go in. */
  onCheck: (row: SkillRow) => void;
}) => {
  const clients = row.agents
    .map((id) => configurations.find((c) => c.id === id))
    .filter((c) => c !== undefined);
  const shown = clients.slice(0, MAX_LOGOS);
  const alert = alertOf(row, configurations, facts);
  const checkId = useId();
  const checkable = logicalId(row) !== undefined;
  const description = [
    kindAndPlace(row),
    row.hasUpdate ? "Update" : "",
    alert?.title ?? "",
    markdownText(row.description),
  ]
    .filter((part) => part !== "")
    .join(". ");
  return (
    <ListRow
      track="skills.row-open"
      name={escapeControls(row.name)}
      description={description}
      selected={selected}
      onSelect={(e) => {
        if (checkable && (e.metaKey || e.ctrlKey)) {
          onCheck(row);
        } else {
          onSelect(row);
        }
      }}
    >
      {(name) => (
        <>
          {checkable && (
            <label htmlFor={checkId} className={CHECK}>
              <span className="flex h-5 items-center">
                <Checkbox
                  id={checkId}
                  track="skills.row-check"
                  aria-label={`Select ${row.name}`}
                  checked={checked}
                  onCheckedChange={() => {
                    onCheck(row);
                  }}
                />
              </span>
            </label>
          )}
          <span
            className={
              row.enabled || alert?.tone === "danger"
                ? "gap-row-line flex min-w-0 flex-1 flex-col"
                : "gap-row-line opacity-row-off flex min-w-0 flex-1 flex-col"
            }
          >
            <span className="gap-row-inline flex h-5 items-center">
              {name}
              {row.modified && (
                <span
                  title="Edited locally"
                  className="text-row-edited relative flex flex-none"
                >
                  <PencilIcon size="xs" />
                </span>
              )}
              {row.hasUpdate && <Badge tone="update">Update</Badge>}
              {alert !== undefined && (
                <span
                  aria-label={alert.title}
                  title={alert.title}
                  className={alertTones[alert.tone]}
                >
                  <AlertTriangleIcon size="xs" />
                </span>
              )}
              <span className="flex-1" />
              {shown.length > 0 && (
                <span className="relative flex flex-none">
                  <LogoStack
                    clients={shown}
                    size={20}
                    hidden={clients.slice(MAX_LOGOS)}
                  />
                </span>
              )}
            </span>
            {row.description !== "" && (
              <span className="type-row-desc text-row-desc truncate">
                <InlineMarkdown text={row.description} />
              </span>
            )}
            {tags && row.sets.length > 0 && (
              <RowSets sets={row.sets} skill={row.key} />
            )}
          </span>
        </>
      )}
    </ListRow>
  );
};

export const SkillRowItem = memo(SkillRowView);
