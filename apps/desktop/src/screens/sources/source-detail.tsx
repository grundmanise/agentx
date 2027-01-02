// The card of the open source on the Sources screen (DESIGN.md §6 "Source card"): its owner's
// tile, its name, a Default tag on the source a first publish goes to, a Writable or Read-only
// tag, its full URL with its pin beneath, which opens the repository in the browser, Refresh and
// Remove, a menu that makes a writable source the Default, and a strip of facts from the inventory
// and its listing. The name, the URL and the facts' values are selectable.
import type { ReactNode, Ref } from "react";

import type { Source } from "#/cli/events.gen.ts";
import { MoreIcon } from "#/components/icons/more.tsx";
import { RefreshIcon } from "#/components/icons/refresh.tsx";
import { MorphButton } from "#/components/morph-button.tsx";
import { SelectableLink } from "#/components/selectable-link.tsx";
import { Badge } from "#/components/ui/badge.tsx";
import { Button } from "#/components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu.tsx";
import { Spinner } from "#/components/ui/spinner.tsx";
import { Toggle } from "#/components/ui/toggle.tsx";
import { openInBrowser } from "#/lib/open-url.ts";
import { cn } from "#/lib/utils.ts";
import { shortId, shortSource } from "#/screens/skills/projection.ts";
import { count, fetchedFact, webUrl } from "#/screens/sources/projection.ts";

/** The source as `source add` takes it: its URL, with `#<pin>` when pinned. */
const fullSource = (source: Source) =>
  source.pin === undefined ? source.url : `${source.url}#${source.pin}`;

/** The value of a fact the CLI does not report. */
const NONE = "–";

const Fact = ({
  label,
  value,
  attention = false,
  end,
}: {
  label: string;
  value: string;
  /** What follows the value, on its line. */
  end?: ReactNode;
  /** The value needs a look, in `tone.attention.fg`: a source never fetched. */
  attention?: boolean;
}) => (
  <div className="border-source-card-divider flex min-w-0 flex-col gap-0.5 border-l px-5 py-2.5 first:border-l-0">
    <dt className="type-secondary text-source-card-fact-label">{label}</dt>
    <dd
      className={cn(
        "type-technical-sm m-0 flex min-w-0 items-center gap-2",
        attention ? "text-tone-attention-fg" : "text-source-card-fact-value"
      )}
    >
      <span className="min-w-0 truncate select-text">{value}</span>
      {end}
    </dd>
  </div>
);

/**
 * The full URL under the name, a link to its repository when its URL names one. It is
 * selectable: a drag selects its text, and the release that ends the drag opens nothing.
 */
const SourceUrl = ({ source }: { source: Source }) => {
  const text = fullSource(source);
  const page = webUrl(source.url);
  return (
    <p
      className="type-technical-sm text-text-muted m-0 truncate select-text"
      title={text}
    >
      {page === undefined ? (
        text
      ) : (
        <SelectableLink
          href={page}
          tone="muted"
          track="source-detail.url-open"
          onOpen={() => {
            void openInBrowser(page);
          }}
        >
          {text}
        </SelectableLink>
      )}
    </p>
  );
};

/** The card's menu: Make default, or Stop using as default on the Default. */
const DefaultMenu = ({
  source,
  busy,
  onChange,
}: {
  source: Source;
  busy: boolean;
  onChange: () => void;
}) => (
  <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button
        variant="ghost"
        size="icon-sm"
        track="source-detail.menu"
        aria-label="More actions"
        aria-busy={busy ? true : undefined}
        disabled={busy}
      >
        {busy ? <Spinner /> : <MoreIcon />}
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent>
      <DropdownMenuItem
        track="source-detail.toggle-default"
        onSelect={onChange}
      >
        <span className="type-body text-text-primary">
          {source.default === true ? "Stop using as default" : "Make default"}
        </span>
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
);

export const SourceDetail = ({
  source,
  skills,
  newSkills,
  onlyNew,
  onOnlyNewChange,
  now,
  refreshing,
  onRefresh,
  changingDefault,
  onChangeDefault,
  removing,
  onRemove,
  removeRef,
}: {
  source: Source;
  /** How many skills it holds, once known. */
  skills: number | undefined;
  /** How many of them are new. */
  newSkills: number;
  /** The list shows only the new skills. */
  onlyNew: boolean;
  onOnlyNewChange: (onlyNew: boolean) => void;
  /** Date.now(), for the Fetched fact. */
  now: number;
  /** The source is being fetched again. */
  refreshing: boolean;
  onRefresh: () => void;
  /** The source is being made the Default, or no longer it. */
  changingDefault: boolean;
  /** Makes the source the Default, or no longer it. */
  onChangeDefault: () => void;
  /** The source is being removed. */
  removing: boolean;
  /** Opens the Remove dialog. */
  onRemove: () => void;
  /** The Remove button, which focus returns to when its dialog closes. */
  removeRef?: Ref<HTMLButtonElement>;
}) => (
  <section
    aria-label="Source details"
    className="rounded-source-card border-source-card-border bg-source-card-bg flex flex-col border"
  >
    <div className="flex items-start gap-3.5 px-5 pt-4.5">
      <div className="flex min-h-9 min-w-0 flex-1 flex-col justify-center gap-0.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2
            className="type-source-name text-source-card-name m-0 min-w-0 truncate select-text"
            title={shortSource(source.url)}
          >
            {shortSource(source.url)}
          </h2>
          {source.default === true && <Badge tone="neutral">Default</Badge>}
          {source.access === "writable" && (
            <Badge tone="neutral">Writable</Badge>
          )}
          {source.access === "read-only" && (
            <Badge tone="neutral">Read-only</Badge>
          )}
        </div>
        <SourceUrl source={source} />
      </div>
      <div className="gap-button flex flex-none items-center">
        <Button
          variant="secondary"
          size="sm"
          track="source-detail.refresh"
          aria-busy={refreshing}
          disabled={refreshing}
          onClick={onRefresh}
        >
          {refreshing ? <Spinner /> : <RefreshIcon size="sm" />}
          Refresh
        </Button>
        <MorphButton
          morph={removing}
          ref={removeRef}
          variant="danger-quiet"
          size="sm"
          track="source-detail.remove"
          aria-busy={removing}
          disabled={removing}
          onClick={onRemove}
        >
          {removing && <Spinner />}
          Remove
        </MorphButton>
        {(source.access === "writable" || source.default === true) && (
          <DefaultMenu
            source={source}
            busy={changingDefault}
            onChange={onChangeDefault}
          />
        )}
      </div>
    </div>
    <dl className="border-source-card-divider m-0 mt-4 grid grid-cols-4 border-t">
      <Fact
        label="Skills"
        value={skills === undefined ? NONE : String(skills)}
        end={
          newSkills > 0 && (
            <div className="-my-px flex">
              <Toggle
                kind="new-skills"
                track="source-detail.new-skills"
                aria-label={count(newSkills, "new skill")}
                pressed={onlyNew}
                onPressedChange={onOnlyNewChange}
              >
                {`${newSkills} new`}
              </Toggle>
            </div>
          )
        }
      />
      {source.default_branch !== undefined && (
        <Fact label="Branch" value={source.default_branch} />
      )}
      {/* An empty repository has no commit. */}
      {(skills !== 0 || source.default_branch !== undefined) && (
        <Fact
          label="Commit"
          value={source.commit === undefined ? NONE : shortId(source.commit)}
        />
      )}
      <Fact
        label="Fetched"
        value={fetchedFact(source.last_fetched, now)}
        attention={source.last_fetched === undefined}
      />
    </dl>
  </section>
);
