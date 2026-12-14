// The DETAILS of a skill, per kind: key and value pairs read from its library entry, its node and
// the plugin that provides it, as the CLI reported them. An https URL opens in the browser, and a
// directory on this machine shows in Finder.
import type {
  Configuration,
  LibraryEntry,
  SkillVersionEvent,
} from "#/cli/events.gen.ts";
import { formatDate } from "#/lib/dates.ts";
import { shortId, toolName } from "#/screens/skills/projection.ts";
import type { SkillRow } from "#/screens/skills/projection.ts";
import { skillPage } from "#/screens/sources/projection.ts";

/**
 * Where a value leads: a URL opened in the browser, a path shown in Finder, or a list of paths, each
 * shown in Finder.
 */
export type DetailLink =
  | { kind: "page"; url: string }
  | { kind: "path"; path: string }
  | { kind: "paths"; paths: string[] };

export interface Detail {
  key: string;
  value: string;
  link?: DetailLink;
  /** What the key means, shown on hover. */
  tip?: string;
}

/** What a Version means: the id of the version installed from the source, the same on every machine. */
export const VERSION_TIP =
  "The id of the version installed from the source. The same version has the same id on every machine.";

/** What a hub skill's Folder means. */
export const FOLDER_TIP =
  "The folder that holds the skill's files on this machine. Agents read it through the library.";

/** `url` opened in the browser, when it is an https URL; an SSH remote stays text. */
const pageLink = (url: string | undefined): DetailLink | undefined =>
  url?.startsWith("https://") === true ? { kind: "page", url } : undefined;

/**
 * The page the origin beside the skill's name opens: its source's, or the repository it was forked
 * from. Other skills have none.
 */
export const originPage = (row: SkillRow): string | undefined => {
  let url: string | undefined;
  if (row.kind === "source") {
    url = row.entry?.source;
  } else if (row.kind === "hub") {
    url = row.entry?.upstream;
  }
  return url?.startsWith("https://") === true ? url : undefined;
};

/** `path` shown in Finder, when it is absolute. */
const pathLink = (path: string): DetailLink | undefined =>
  path.startsWith("/") ? { kind: "path", path } : undefined;

/** `detail` with `link` when there is one. */
const linked = (detail: Detail, link: DetailLink | undefined): Detail =>
  link === undefined ? detail : { ...detail, link };

const at = (source: string, subpath: string | undefined) =>
  subpath === undefined || subpath === "" ? source : `${source}/${subpath}`;

/** A hub skill's skill folder, as the library sighting resolves, when the CLI names none. */
const skillFolderOf = (row: SkillRow): string | undefined => {
  const library = row.entry?.placements.find((p) => p.mode === "library");
  const sighting =
    row.sightings.find(
      (o) =>
        library !== undefined &&
        o.configuration === library.configuration &&
        o.path === library.path
    ) ?? row.sightings[0];
  return sighting?.resolved_path;
};

/**
 * When this machine last changed the skill's version, from the newest of `versions`: "Added"
 * when the skill is still at the version it was added at, "Last updated" once an update moved it.
 */
const lastChange = (versions: SkillVersionEvent[]): Detail | undefined => {
  const [newest] = versions;
  if (newest?.time === undefined) {
    return undefined;
  }
  return {
    key: newest.first === true ? "Added" : "Last updated",
    value: formatDate(newest.time),
  };
};

const sourceDetails = (
  entry: LibraryEntry,
  versions: SkillVersionEvent[]
): Detail[] => {
  const details: Detail[] = [
    linked(
      { key: "Source", value: at(entry.source ?? "", entry.subpath) },
      pageLink(entry.source)
    ),
  ];
  const change = lastChange(versions);
  if (change !== undefined) {
    details.push(change);
  }
  if (entry.source_hash !== undefined) {
    details.push({
      key: "Version",
      tip: VERSION_TIP,
      value: shortId(entry.source_hash),
    });
  }
  if (entry.candidate !== undefined) {
    details.push({
      key: "Update",
      value: shortId(entry.candidate.content_hash),
    });
  }
  if (entry.state !== undefined) {
    details.push({ key: "State", value: entry.state });
  }
  return details;
};

const hubDetails = (row: SkillRow, entry: LibraryEntry): Detail[] => {
  const details: Detail[] = [];
  if (entry.upstream !== undefined) {
    // The skill's folder in the repository it was forked from, as the fork's name in HISTORY
    // opens; the repository when the host's pages are unknown.
    const forkedAt = skillPage(
      entry.upstream,
      "HEAD",
      entry.upstream_subpath ?? ""
    );
    details.push(
      linked(
        {
          key: "Forked from",
          value: at(entry.upstream, entry.upstream_subpath),
        },
        pageLink(forkedAt ?? entry.upstream)
      )
    );
  }
  details.push(
    linked(
      { key: "Published to", value: entry.source ?? "Not published" },
      pageLink(entry.source)
    )
  );
  const folder = entry.skill_folder ?? skillFolderOf(row);
  if (folder !== undefined) {
    const detail = { key: "Folder", tip: FOLDER_TIP, value: folder };
    details.push(
      entry.folder_missing === true ? detail : linked(detail, pathLink(folder))
    );
  }
  return details;
};

const pluginDetails = (
  row: SkillRow,
  configurations: Configuration[]
): Detail[] => {
  const { install, plugin } = row;
  const [first] = row.sightings;
  if (plugin === undefined || install === undefined) {
    return [{ key: "Plugin", value: first?.plugin ?? "" }];
  }
  const details: Detail[] = [
    { key: "Plugin", value: `${plugin.name} ${install.version}`.trim() },
  ];
  if (plugin.marketplace !== "") {
    details.push({ key: "Marketplace", value: plugin.marketplace });
  }
  const readers = new Set(
    row.sightings
      .filter((o) => o.path.startsWith(`${install.path}/`))
      .map((o) => o.configuration)
  );
  const agents = [...readers].map(
    (id) => configurations.find((c) => c.id === id)?.name ?? id
  );
  details.push({ key: "Agent", value: agents.join(", ") });
  return details;
};

const diskDetails = (row: SkillRow): Detail[] => {
  const paths =
    row.sightings.length > 0
      ? row.sightings.map((o) => o.path)
      : (row.entry?.placements.map((p) => p.path) ?? []);
  // Universal clients share the library directory: one place, not one per client.
  const places = [...new Set(paths)];
  const details: Detail[] = [];
  const [only] = places;
  if (places.length === 1 && only !== undefined) {
    details.push(linked({ key: "Found at", value: only }, pathLink(only)));
  } else if (places.length > 1) {
    details.push({
      key: "Found at",
      link: { kind: "paths", paths: places },
      value: `${places.length} locations`,
    });
  }
  if (row.recorded !== undefined) {
    const { source, tool } = row.recorded;
    details.push({
      key: "Installed by",
      value:
        source === undefined ? toolName(tool) : `${toolName(tool)} · ${source}`,
    });
  }
  return details;
};

/**
 * The DETAILS of `row`; `configurations` name the agent client a plugin is installed in, and
 * `versions` are the versions of a skill of a source that this machine held, newest first.
 */
export const detailsOf = (
  row: SkillRow,
  configurations: Configuration[],
  versions: SkillVersionEvent[] = []
): Detail[] => {
  const { entry } = row;
  switch (row.kind) {
    case "source": {
      return entry === undefined ? [] : sourceDetails(entry, versions);
    }
    case "hub": {
      return entry === undefined ? [] : hubDetails(row, entry);
    }
    case "plugin": {
      return pluginDetails(row, configurations);
    }
    case "disk": {
      return diskDetails(row);
    }
    default: {
      return [];
    }
  }
};
