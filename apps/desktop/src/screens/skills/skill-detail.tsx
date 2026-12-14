import { useEffect, useState } from "react";

import type { Configuration } from "#/cli/events.gen.ts";
import { InfoTip } from "#/components/info-tip.tsx";
import { InlineMarkdown } from "#/components/inline-markdown.tsx";
import { MorphButton } from "#/components/morph-button.tsx";
import { PathsPopover } from "#/components/paths-popover.tsx";
import { SelectableLink } from "#/components/selectable-link.tsx";
import { SkillGlyph } from "#/components/skill-glyph.tsx";
import { BadgeButton } from "#/components/ui/badge.tsx";
import { Button } from "#/components/ui/button.tsx";
import { Spinner } from "#/components/ui/spinner.tsx";
import { escapeControls } from "#/lib/control-chars.ts";
import { openInEditor } from "#/lib/editor.ts";
import { openInBrowser } from "#/lib/open-url.ts";
import { revealInFinder, showInLabel } from "#/lib/reveal.ts";
import { AgentsSection } from "#/screens/skills/agents-section.tsx";
import { BannerView } from "#/screens/skills/banner-view.tsx";
import { bannerFor } from "#/screens/skills/banners.ts";
import { detailsOf, originPage } from "#/screens/skills/details.ts";
import type { Detail } from "#/screens/skills/details.ts";
import { canEdit, skillFile } from "#/screens/skills/edit.ts";
import { FilesSection } from "#/screens/skills/files.tsx";
import { ForkButton } from "#/screens/skills/fork-dialog.tsx";
import { canFork } from "#/screens/skills/fork.ts";
import { HistorySection } from "#/screens/skills/history.tsx";
import { openSkill } from "#/screens/skills/open.ts";
import { removeName } from "#/screens/skills/placements.ts";
import {
  folderMissing,
  glyphOf,
  glyphTitle,
  originOf,
  readVersionOf,
  showArgsOf,
} from "#/screens/skills/projection.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import { RemoveDialog, removeLabel } from "#/screens/skills/remove-dialog.tsx";
import { RenameButton } from "#/screens/skills/rename-dialog.tsx";
import { canRename } from "#/screens/skills/rename.ts";
import { SightsNotice } from "#/screens/skills/sights-view.tsx";
import { sightsOf } from "#/screens/skills/sights.ts";
import { VersionsSection } from "#/screens/skills/versions.tsx";
import { loadSkill } from "#/store/loaders.ts";
import { usePending } from "#/store/runner.ts";
import { sourcesOf, useAppStore } from "#/store/store.ts";
import type { SkillRead } from "#/store/store.ts";

const Caption = ({ children }: { children: string }) => (
  <h2 className="type-caption text-text-caption m-0">{children}</h2>
);

/**
 * A value of DETAILS: a link that opens its URL in the browser, or shows its directory in Finder,
 * when it has one. Like every value, it is selectable.
 */
const DetailValue = ({ detail }: { detail: Detail }) => {
  const { link, value } = detail;
  if (link === undefined) {
    return value;
  }
  if (link.kind === "paths") {
    return (
      <PathsPopover
        track="skill-detail.show-location"
        label={value}
        paths={link.paths}
      />
    );
  }
  const page = link.kind === "page";
  return (
    <SelectableLink
      track="skill-detail.open-detail-link"
      href={page ? link.url : `file://${link.path}`}
      title={page ? link.url : showInLabel()}
      tone="secondary"
      onOpen={() => {
        if (page) {
          void openInBrowser(link.url);
        } else {
          void revealInFinder(link.path);
        }
      }}
    >
      {value}
    </SelectableLink>
  );
};

/**
 * HISTORY: a hub skill's commits, or the versions this machine held of a skill of a source. Other
 * skills have none, and show no section.
 */
const History = ({
  row,
  read,
}: {
  row: SkillRow;
  read: SkillRead | undefined;
}) => {
  if (row.kind !== "hub" && row.kind !== "source") {
    return null;
  }
  return (
    <section aria-label="History" className="flex flex-col gap-3">
      <Caption>History</Caption>
      {row.kind === "hub" ? (
        <HistorySection row={row} read={read} />
      ) : (
        <VersionsSection row={row} read={read} />
      )}
    </section>
  );
};

/** The key of a value of DETAILS, which explains itself on hover when it has a tip. */
const DetailKey = ({ detail }: { detail: Detail }) =>
  detail.tip === undefined ? (
    detail.key
  ) : (
    <span className="flex items-center gap-1.5">
      {detail.key}
      <InfoTip
        name={detail.key}
        tip={detail.tip}
        track="skill-detail.detail-tip"
      />
    </span>
  );

/** Where the skill came from, beside its name: a link to its source's page when it has one. */
const Origin = ({ row }: { row: SkillRow }) => {
  const text = originOf(row);
  const page = originPage(row);
  if (page === undefined) {
    return text;
  }
  return (
    <SelectableLink
      track="skill-detail.open-origin"
      href={page}
      title={page}
      tone="caption"
      onOpen={() => {
        void openInBrowser(page);
      }}
    >
      {text}
    </SelectableLink>
  );
};

/** Remove, a danger ghost for every skill `skill remove` takes; pending until the skill has left the inventory. */
const RemoveButton = ({
  row,
  onClick,
}: {
  row: SkillRow;
  onClick: () => void;
}) => {
  const pending = usePending(removeLabel(row));
  return (
    <MorphButton
      morph={pending}
      track="skill-detail.remove"
      variant="danger"
      size="sm"
      disabled={pending}
      aria-busy={pending ? true : undefined}
      onClick={onClick}
    >
      {pending && <Spinner />}
      Remove
    </MorphButton>
  );
};

/**
 * Edit, a secondary small button for a skill the user may write to (`canEdit`): it opens the
 * skill's SKILL.md in the editor chosen in Settings and runs no command. Left out until `machine`
 * says where the library is.
 */
const EditButton = ({ row }: { row: SkillRow }) => {
  const library = useAppStore((s) => s.inventory?.machine.library);
  if (library === undefined) {
    return null;
  }
  return (
    <Button
      track="skill-detail.edit"
      variant="secondary"
      size="sm"
      onClick={() => {
        void openInEditor(skillFile(library, row.name));
      }}
    >
      Edit
    </Button>
  );
};

/**
 * The right pane: what the CLI reports about one skill. It makes one read per version of the skill,
 * `skill show`, for all it shows beyond the inventory: FILES, HISTORY and what the banner says of
 * the skill's edits and of its update. Header: the title row with the name, origin
 * (unless the banner says where the skill came from), a pill per fork made from it under a new
 * name, which opens that fork, and at its right end the action row (Edit for a skill the user may
 * write to, Fork for a skill of a source or a plugin's, Rename for a hub skill, Remove for a
 * skill `skill remove` takes; the other actions come with the changes that add them); then the description. No
 * status pill: the banner is the status. One banner, with its button; AGENTS, whose rows add and
 * remove placements, and, when some agent sees more than one skill of this name, a notice whose
 * Details shows what each agent sees; FILES; then DETAILS and HISTORY side by side. A hub skill
 * whose folder is missing shows neither FILES nor HISTORY: its banner offers Relink…. Every control runs one
 * command and redraws from the inventory that follows.
 */
export const SkillDetail = ({
  row,
  forks,
  sameName,
  configurations,
  onRemoved,
}: {
  row: SkillRow;
  /** The forks made from this skill under a new name. */
  forks: SkillRow[];
  /** The other skills on the machine with this skill's name. */
  sameName: SkillRow[];
  configurations: Configuration[];
  /** Runs once Remove removed the skill, in the same update as the list without it. */
  onRemoved?: () => void;
}) => {
  // Which control opened the Remove dialog: the Universal row says why the skill leaves every agent.
  // What opened the Remove dialog. It stays while the dialog closes, so its text does not change.
  const [removing, setRemoving] = useState<"button" | "universal">("button");
  const [removeOpen, setRemoveOpen] = useState(false);
  const sources = useAppStore(sourcesOf);
  const conflicts = useAppStore((s) => s.conflicts);
  // The pane's read: this version's, or, while that is read, the one of the version before, which
  // FILES and HISTORY keep showing until this version's replaces it.
  const version = readVersionOf(row);
  const read = useAppStore((s) => s.skillReads[row.key]);
  useEffect(() => {
    const args = showArgsOf(row);
    if (args !== undefined) {
      void loadSkill(row.key, args, version);
    }
  }, [row, version]);
  // The banner says of the edits and of the update only what this version's read says.
  const current =
    read?.failed === undefined && read?.version === version ? read : undefined;
  const banner = bannerFor(row, configurations, {
    changedFiles:
      current === undefined || current.edits.length === 0
        ? undefined
        : current.edits.length,
    conflicts,
    sources,
    updateFiles:
      current === undefined
        ? undefined
        : [...new Set(current.update.map((d) => d.path))],
  });
  const details = detailsOf(row, configurations, current?.versions);
  const sights = sightsOf(row, sameName, configurations);
  // A hub skill whose folder is missing has no files to read, and no history read with them.
  const missing = folderMissing(row);
  return (
    <article
      aria-label={row.name}
      className="pt-detail-top px-detail pb-detail-bottom max-w-detail gap-detail-section flex flex-col"
    >
      <header className="gap-detail-header flex flex-col">
        <div className="flex flex-wrap items-center gap-3">
          <SkillGlyph
            shape={glyphOf(row)}
            update={row.hasUpdate}
            title={glyphTitle(row)}
            size={18}
          />
          <h1
            aria-label={row.name}
            className="type-skill-name text-text-primary m-0 break-all select-text"
          >
            {escapeControls(row.name)}
          </h1>
          {/* Left out when the banner says where the skill came from. */}
          {banner?.coversOrigin !== true && (
            <span className="type-technical text-text-caption">
              <Origin row={row} />
            </span>
          )}
          {forks.map((fork) => (
            <BadgeButton
              key={fork.key}
              tone="neutral"
              size="detail"
              aria-label={`Forked as ${fork.name}`}
              title={`Forked as ${fork.name}`}
              onClick={() => {
                openSkill(fork.key);
              }}
            >
              <SkillGlyph
                shape="fork"
                size={12}
                tone="inherit"
                title={`Forked as ${fork.name}`}
                decorative
              />
              {fork.name}
            </BadgeButton>
          ))}
          {/* The action row, at the title row's right end: Publish and the rest come with the
              changes that add them. */}
          <div
            aria-label="Actions"
            className="ml-auto flex flex-wrap items-center gap-1.5 empty:hidden"
          >
            {canEdit(row) && <EditButton row={row} />}
            {canFork(row) && <ForkButton row={row} />}
            {canRename(row) && <RenameButton row={row} />}
            {removeName(row) !== undefined && (
              <RemoveButton
                row={row}
                onClick={() => {
                  setRemoving("button");
                  setRemoveOpen(true);
                }}
              />
            )}
          </div>
        </div>
        {/* Every notice sits under the name, above the description: the warning first. */}
        <SightsNotice sights={sights} />
        {banner !== undefined && <BannerView row={row} banner={banner} />}
        {row.description !== "" && (
          <p className="type-detail-desc text-text-muted m-0 text-pretty select-text">
            <InlineMarkdown text={row.description} />
          </p>
        )}
      </header>
      <section aria-label="Agents">
        <AgentsSection
          row={row}
          configurations={configurations}
          onRemove={() => {
            setRemoving("universal");
            setRemoveOpen(true);
          }}
        />
      </section>
      {removeName(row) !== undefined && (
        <RemoveDialog
          row={row}
          configurations={configurations}
          open={removeOpen}
          fromUniversal={removing === "universal"}
          onClose={() => {
            setRemoveOpen(false);
          }}
          onRemoved={onRemoved}
        />
      )}
      {!missing && (
        <FilesSection
          row={row}
          read={read}
          configurations={configurations}
          heading={<Caption>Files</Caption>}
        />
      )}
      <div className="gap-detail-columns grid grid-cols-2">
        <section aria-label="Details" className="flex flex-col gap-3">
          <Caption>Details</Caption>
          <dl className="gap-detail-kv m-0 flex flex-col">
            {details.map((d, i) => (
              <div
                key={`${d.key}-${i}`}
                className="gap-detail-kv group/info-row flex"
              >
                <dt className="type-secondary text-text-hint w-detail-key flex-none">
                  <DetailKey detail={d} />
                </dt>
                <dd className="type-technical-sm text-text-secondary m-0 min-w-0 flex-1 break-all">
                  <DetailValue detail={d} />
                </dd>
              </div>
            ))}
          </dl>
        </section>
        {!missing && <History row={row} read={read} />}
      </div>
    </article>
  );
};
