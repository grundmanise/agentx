// What the Config tab says of an agent's options: how each is edited, its value in words, and the
// sections of the list.
import type { AgentFileChange, AgentOptionValue } from "#/cli/events.gen.ts";
import { plural } from "#/lib/plural.ts";

/** What the CLI writes in place of a credential, and takes back to keep it. */
export const HIDDEN = "(hidden)";

/** How an option's value is edited: `lines` is a list with one entry per line, `area` a long text. */
export type EditorKind =
  | "area"
  | "switch"
  | "choice"
  | "text"
  | "number"
  | "lines"
  | "json";

export const isSet = (o: AgentOptionValue) => o.value !== undefined;

const editors = {
  any: "json",
  boolean: "switch",
  enum: "choice",
  integer: "number",
  list: "lines",
  number: "number",
  object: "json",
  string: "text",
} satisfies Record<AgentOptionValue["type"], EditorKind>;

const NEW_LINE = /[\n\r]/u;

/** Whether each entry of `value` is a text that takes one line. */
const isLines = (value: unknown): value is string[] =>
  Array.isArray(value) &&
  value.every(
    (entry) =>
      typeof entry === "string" && entry !== "" && !NEW_LINE.test(entry)
  );

/** The editor that can show the value the option has now, by its type when it has none. */
export const editorOf = (o: AgentOptionValue): EditorKind => {
  const kind = editors[o.type];
  if (!isSet(o)) {
    return kind;
  }
  const { value } = o;
  if (typeof value === "string") {
    if (kind === "choice" && value !== HIDDEN) {
      return kind;
    }
    return NEW_LINE.test(value) ? "area" : "text";
  }
  const fits =
    (kind === "switch" && typeof value === "boolean") ||
    (kind === "number" && typeof value === "number") ||
    (kind === "lines" && isLines(value));
  return fits ? kind : "json";
};

/** The text an editor of a value starts from; a credential's is empty. */
export const editText = (o: AgentOptionValue): string => {
  if (!isSet(o) || o.value === HIDDEN) {
    return "";
  }
  if (typeof o.value === "string") {
    return o.value;
  }
  return editorOf(o) === "lines" && isLines(o.value)
    ? o.value.join("\n")
    : JSON.stringify(o.value, null, 2);
};

/** What a draft of a list, an object or a long text is written from, to tell a newer value by. */
export const baseOf = (o: AgentOptionValue): string =>
  JSON.stringify(o.value ?? null);

/**
 * What a typed text stands for: a value, `undefined` for an empty text, which takes the option out,
 * or why it is none.
 */
export const parseText = (
  o: AgentOptionValue,
  text: string
): { value: unknown; problem?: undefined } | { problem: string } => {
  const kind = editorOf(o);
  if (kind === "text" || kind === "area") {
    return { value: text === "" ? undefined : text };
  }
  if (text.trim() === "") {
    return { value: undefined };
  }
  if (kind === "lines") {
    return { value: text.split("\n").filter((line) => line.trim() !== "") };
  }
  if (kind === "number") {
    const value = Number(text);
    return Number.isFinite(value)
      ? { value }
      : { problem: "this is not a number" };
  }
  try {
    return { value: JSON.parse(text) as unknown };
  } catch {
    return { problem: "this is not valid JSON" };
  }
};

/** A value in words, on one line. */
export const valueText = (value: unknown): string => {
  if (value === undefined) {
    return "Not set";
  }
  if (typeof value === "boolean") {
    return value ? "On" : "Off";
  }
  if (value === HIDDEN) {
    return "Hidden";
  }
  if (value === "") {
    return "Empty";
  }
  return typeof value === "string" ? value : JSON.stringify(value);
};

/** A list or an object as its size, such as "4 entries". */
export const sizeText = (value: unknown): string => {
  if (Array.isArray(value)) {
    return value.length === 1 ? "1 entry" : `${value.length} entries`;
  }
  return typeof value === "object" && value !== null
    ? plural(Object.keys(value).length, "key")
    : valueText(value);
};

/** What a change took away and what it brought: for two lists, the entries alone. */
export const changeText = ({
  old,
  new: now,
}: Pick<AgentFileChange, "new" | "old">): { gone?: string; came?: string } => {
  if (Array.isArray(old) && Array.isArray(now)) {
    const texts = (entries: unknown[], others: unknown[]) => {
      const kept = new Set(others.map((entry) => JSON.stringify(entry)));
      return entries
        .filter((entry) => !kept.has(JSON.stringify(entry)))
        .map(valueText)
        .join(", ");
    };
    const gone = texts(old, now);
    const came = texts(now, old);
    if (gone !== "" || came !== "") {
      return {
        ...(gone === "" ? {} : { gone }),
        ...(came === "" ? {} : { came }),
      };
    }
  }
  return {
    came: valueText(now),
    ...(old === undefined ? {} : { gone: valueText(old) }),
  };
};

/** Whether two JSON values are the same, whatever the order of an object's keys. */
export const sameValue = (a: unknown, b: unknown): boolean => {
  if (
    typeof a !== "object" ||
    typeof b !== "object" ||
    a === null ||
    b === null
  ) {
    return a === b;
  }
  const left = Object.entries(a);
  const right = new Map(Object.entries(b));
  return (
    Array.isArray(a) === Array.isArray(b) &&
    left.length === right.size &&
    left.every(
      ([key, value]) => right.has(key) && sameValue(value, right.get(key))
    )
  );
};

/** The section of an option that has none of its own. */
export const GENERAL = "General";

export interface OptionSection {
  name: string;
  options: AgentOptionValue[];
}

/** The options by the part of their key before the first dot; those without one come first. */
export const sectionsOf = (
  options: readonly AgentOptionValue[]
): OptionSection[] => {
  const sections = new Map<string, AgentOptionValue[]>([[GENERAL, []]]);
  for (const o of options) {
    const at = o.key.indexOf(".");
    const name = at === -1 ? GENERAL : o.key.slice(0, at);
    const held = sections.get(name);
    if (held === undefined) {
      sections.set(name, [o]);
    } else {
      held.push(o);
    }
  }
  return [...sections]
    .filter(([, list]) => list.length > 0)
    .map(([name, list]) => ({ name, options: list }));
};

/** The options whose key or description holds `query`, whatever its case. */
export const searchOptions = (
  options: readonly AgentOptionValue[],
  query: string
) => {
  const words = query.trim().toLowerCase();
  return options.filter((o) =>
    `${o.key} ${o.description ?? ""}`.toLowerCase().includes(words)
  );
};
