// What History shows of an entry, as pure functions over its `history` event: the meta line, and
// the subject in runs of text and links to where a fork came from.
import type { ForkOrigin, HistoryEvent } from "#/cli/events.gen.ts";
import { formatDate } from "#/lib/dates.ts";
import { isMac } from "#/lib/platform.ts";

const files = (n: number) => (n === 1 ? "1 file" : `${n} files`);

/** What this machine is called in an entry's meta line. */
const HERE = isMac ? "this Mac" : "this machine";

/** The name in a commit's author, `<name> <<email>>`. */
const authorName = (author: string) => author.replace(/ *<[^>]*>$/u, "");

/**
 * What the meta line of an entry says: the date when it has one, the author's name in the
 * history of a source, `shared`, which others publish to as well, the machine that wrote the commit
 * when known (this one by name, another by the start of its id) and the number of files it changed,
 * when any.
 */
export const metaOf = (
  e: HistoryEvent,
  here: string | undefined,
  shared = false
) => {
  const parts = e.time === undefined ? [] : [formatDate(e.time)];
  if (shared) {
    parts.push(authorName(e.author));
  }
  if (e.machine !== undefined) {
    parts.push(e.machine === here ? HERE : e.machine.slice(0, 8));
  }
  if (e.files.length > 0) {
    parts.push(files(e.files.length));
  }
  return parts.join(" · ");
};

/** Whether History lists a commit: every one but the upstream versions agentx stored. */
export const isShown = (e: HistoryEvent) => e.import !== true;

/** An https URL, which the window opens; undefined for anything else. */
const https = (url: string | undefined) =>
  url?.startsWith("https://") === true ? url : undefined;

/**
 * The page of what a fork came from, on the commit that created the fork, when the CLI knows one:
 * a plugin's or a skill's, an https URL alone, since the window opens nothing else. A source's is
 * no link: the fork's name links to the skill's folder in it.
 */
export const originPage = (e: HistoryEvent) =>
  e.origin?.kind === "source" ? undefined : https(e.origin?.url);

/** The page of the skill's folder in the source a fork came from, when the CLI knows it. */
const skillPage = (e: HistoryEvent) =>
  e.origin?.kind === "source" ? https(e.origin.skill_url) : undefined;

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
  return origin.skill;
};

/**
 * The subject of the commit that created a fork, split around the name of its origin, the part
 * that links to the origin's page: the plugin or the skill, as the CLI writes them after "from".
 * Undefined when the subject does not name it.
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

const FORK = "Fork ";

/** A run of an entry's subject, with the page it links to, if any. */
interface Segment {
  text: string;
  page?: string;
}

/**
 * An entry's subject in runs, of text and of links: on the commit that created a fork of a source's
 * skill, the fork's name, after "Fork", links to the skill's folder in the source, and on one of a
 * plugin's skill or another skill, the origin's name links to its page, each when the CLI knows it.
 */
export const subjectSegments = (e: HistoryEvent): Segment[] => {
  const folder = skillPage(e);
  const from = e.subject.indexOf(" from ");
  if (
    folder !== undefined &&
    e.subject.startsWith(FORK) &&
    from > FORK.length
  ) {
    return [
      { text: FORK },
      { page: folder, text: e.subject.slice(FORK.length, from) },
      { text: e.subject.slice(from) },
    ];
  }
  const page = originPage(e);
  const parts = page === undefined ? undefined : originParts(e);
  if (page === undefined || parts === undefined) {
    return [{ text: e.subject }];
  }
  return [
    { text: parts.before },
    { page, text: parts.name },
    { text: parts.after },
  ].filter((s) => s.text !== "");
};
