// What History shows of an entry, as pure functions over its `history` event: the meta line, and
// the subject in runs of text and links, the name of a fork's origin linking to its page.
import type { ForkOrigin, HistoryEvent } from "#/cli/events.gen.ts";
import { formatDate } from "#/lib/dates.ts";
import { isMac } from "#/lib/platform.ts";

const files = (n: number) => (n === 1 ? "1 file" : `${n} files`);

/** What this machine is called in an entry's meta line. */
const HERE = isMac ? "this Mac" : "this machine";

/**
 * What the meta line of an entry says: the date when it has one, the machine that wrote the commit when known (this
 * one by name, another by the start of its id) and the number of files.
 */
export const metaOf = (e: HistoryEvent, here: string | undefined) => {
  const parts = e.time === undefined ? [] : [formatDate(e.time)];
  if (e.machine !== undefined) {
    parts.push(e.machine === here ? HERE : e.machine.slice(0, 8));
  }
  parts.push(files(e.files.length));
  return parts.join(" · ");
};

/** Whether History lists a commit: every one but the upstream versions agentx stored. */
export const isShown = (e: HistoryEvent) => e.import !== true;

/**
 * The page of the skill a fork came from, on the commit that created the fork, when the CLI knows
 * one: an https URL alone, since the window opens nothing else.
 */
export const originPage = (e: HistoryEvent) =>
  e.origin?.url?.startsWith("https://") === true ? e.origin.url : undefined;

/**
 * Text as the CLI writes it into a commit's subject: a control character as a space, runs of
 * spaces as one, none at either end.
 */
const displayed = (text: string) =>
  text
    .replaceAll(/\p{Cc}/gu, " ")
    .replaceAll(/ +/gu, " ")
    .trim();

const originName = (origin: ForkOrigin) => {
  if (origin.kind === "plugin" && origin.plugin !== undefined) {
    return origin.plugin;
  }
  if (origin.kind === "source" && origin.source !== undefined) {
    return origin.path === undefined || origin.path === ""
      ? origin.source
      : `${origin.source}/${origin.path}`;
  }
  return origin.skill;
};

/**
 * The subject of the commit that created a fork, split around the name of its origin, the part
 * that links to the origin's page: the plugin, the source with its path, or the skill, as the CLI
 * writes them after "from". Undefined when the subject does not name it.
 */
export const originParts = (e: HistoryEvent) => {
  const name = e.origin === undefined ? "" : displayed(originName(e.origin));
  const from = e.subject.indexOf(" from ");
  const at =
    name === "" || from === -1
      ? -1
      : e.subject.indexOf(name, from + " from ".length);
  return at === -1
    ? undefined
    : {
        after: e.subject.slice(at + name.length),
        before: e.subject.slice(0, at),
        name,
      };
};

/** An https URL, which the window opens; undefined for anything else. */
const https = (url: string | undefined) =>
  url?.startsWith("https://") === true ? url : undefined;

/** A run of an entry's subject, with the page it links to, if any. */
interface Segment {
  text: string;
  page?: string;
}

/**
 * An entry's subject in runs, of text and of links. On the commit that created a fork, the
 * origin's name links to its page, and for a fork of a source's skill, the fork's name, after
 * "Fork", links to the page of the skill's directory at the commit it was forked from, each when
 * the CLI knows it.
 */
export const subjectSegments = (e: HistoryEvent): Segment[] => {
  const links: { at: number; end: number; page: string }[] = [];
  const skillPage =
    e.origin?.kind === "source" ? https(e.origin.skill_url) : undefined;
  const from = e.subject.indexOf(" from ");
  if (
    skillPage !== undefined &&
    e.subject.startsWith("Fork ") &&
    from > "Fork ".length
  ) {
    links.push({ at: "Fork ".length, end: from, page: skillPage });
  }
  const page = originPage(e);
  const parts = page === undefined ? undefined : originParts(e);
  if (page !== undefined && parts !== undefined) {
    const at = parts.before.length;
    links.push({ at, end: at + parts.name.length, page });
  }
  const segments: Segment[] = [];
  let done = 0;
  for (const link of links) {
    if (link.at < done) {
      continue;
    }
    if (link.at > done) {
      segments.push({ text: e.subject.slice(done, link.at) });
    }
    segments.push({
      page: link.page,
      text: e.subject.slice(link.at, link.end),
    });
    done = link.end;
  }
  if (done < e.subject.length) {
    segments.push({ text: e.subject.slice(done) });
  }
  return segments;
};
