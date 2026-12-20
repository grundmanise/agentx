import { memo } from "react";

import type { Configuration } from "#/cli/events.gen.ts";
import { LogoStack } from "#/components/agent-logo.tsx";
import { AlertTriangleIcon } from "#/components/icons/alert-triangle.tsx";
import { InlineMarkdown } from "#/components/inline-markdown.tsx";
import { ListRow } from "#/components/list-row.tsx";
import { SkillGlyph } from "#/components/skill-glyph.tsx";
import { Badge } from "#/components/ui/badge.tsx";
import type { BadgeProps } from "#/components/ui/badge.tsx";
import { escapeControls } from "#/lib/control-chars.ts";
import { markdownText } from "#/lib/inline-markdown.ts";
import { bannerFor } from "#/screens/skills/banners.ts";
import type { BannerFacts } from "#/screens/skills/banners.ts";
import { glyphOf, glyphTitle } from "#/screens/skills/projection.ts";
import type { PillKind, SkillRow } from "#/screens/skills/projection.ts";
import { clashText, sightsOf } from "#/screens/skills/sights.ts";

/** How many agent client logos a row shows before "+n". */
const MAX_LOGOS = 4;

const pillTones: Record<PillKind, BadgeProps["tone"]> = {
  "folder-missing": "folder-missing",
  "not-published": "neutral",
};

/**
 * The banner title a row's alert triangle carries: only a banner that warns (attention or danger),
 * and none that a pill of the row already says.
 */
const alertOf = (
  row: SkillRow,
  configurations: Configuration[],
  facts: BannerFacts
) => {
  const banner = bannerFor(row, configurations, facts);
  return (banner?.tone === "attention" || banner?.tone === "danger") &&
    !row.pills.some((pill) => pill.label === banner.title)
    ? banner.title
    : undefined;
};

/**
 * One skill in the list, washed out (`row.off`) when it is in no agent client: glyph, name, its one possible pill, an amber alert triangle when its
 * banner warns, a small fork marker for each fork made from it under a new name, and the logos
 * of the agent clients that see it, then its description. Selecting it shows the skill in the
 * detail pane, where the banner says what the alert triangle stands for. It draws again only when
 * one of its props changes, so the list passes it the same values from one render to the next.
 */
const SkillRowView = ({
  row,
  forks,
  configurations,
  facts,
  selected,
  onSelect,
}: {
  row: SkillRow;
  /** The forks made from this skill under a new name, each marked on the row. */
  forks: SkillRow[];
  configurations: Configuration[];
  /** What the row's banner reads besides the row, for its alert triangle (the list has no diff). */
  facts: BannerFacts;
  selected: boolean;
  onSelect: (row: SkillRow) => void;
}) => {
  const clients = row.agents
    .map((id) => configurations.find((c) => c.id === id))
    .filter((c) => c !== undefined);
  const shown = clients.slice(0, MAX_LOGOS);
  const clash =
    row.sameName === undefined
      ? undefined
      : clashText(sightsOf(row, row.sameName, configurations));
  const alert = alertOf(row, configurations, facts);
  const duplicate = clash !== undefined;
  const description = [
    glyphTitle(row),
    ...row.pills.map((pill) => pill.label),
    duplicate ? "Duplicate" : "",
    alert ?? "",
    ...forks.map((fork) => `Forked as ${fork.name}`),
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
      onSelect={() => {
        onSelect(row);
      }}
    >
      {(name) => (
        <>
          <span
            className={
              row.enabled
                ? "w-row-glyph relative z-10 flex h-5 flex-none items-center justify-center"
                : "w-row-glyph opacity-row-off relative z-10 flex h-5 flex-none items-center justify-center"
            }
          >
            <SkillGlyph
              shape={glyphOf(row)}
              update={row.hasUpdate}
              title={glyphTitle(row)}
            />
          </span>
          <span
            className={
              row.enabled
                ? "gap-row-line flex min-w-0 flex-1 flex-col"
                : "gap-row-line opacity-row-off flex min-w-0 flex-1 flex-col"
            }
          >
            <span className="gap-row-inline flex h-5 items-center">
              {name}
              {row.pills.map((pill) => (
                <Badge key={pill.kind} tone={pillTones[pill.kind]}>
                  {pill.label}
                </Badge>
              ))}
              {duplicate && <Badge tone="neutral">Duplicate</Badge>}
              {alert !== undefined && (
                <span
                  aria-label={alert}
                  title={alert}
                  className="text-tone-attention-fg relative flex flex-none"
                >
                  <AlertTriangleIcon size="xs" />
                </span>
              )}
              {forks.map((fork) => (
                <span key={fork.key} className="relative flex">
                  <SkillGlyph
                    shape="fork"
                    size={12}
                    tone="caption"
                    title={`Forked as ${fork.name}`}
                  />
                </span>
              ))}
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
          </span>
        </>
      )}
    </ListRow>
  );
};

export const SkillRowItem = memo(SkillRowView);
