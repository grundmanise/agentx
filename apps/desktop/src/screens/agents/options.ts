// What the Config tab says of an agent's options: their names and groups, how each is edited, and
// its value in words.
import type { AgentFileChange, AgentOptionValue } from "#/cli/events.gen.ts";
import { plural } from "#/lib/plural.ts";

/** How an option's value is edited: `lines` is a list with one entry per line, `area` a long text. */
export type EditorKind =
  | "area"
  | "switch"
  | "choice"
  | "text"
  | "number"
  | "lines"
  | "json";

/** An option in words, by the names on the way to it. */
export const nameOf = (path: readonly string[]) => path.join(" \u203A ");

/** What tells an option from every other of its agent: a name can hold any character. */
export const pathKey = (path: readonly string[]) => JSON.stringify(path);

/** Whether `path` is that of `group` or of something in it. */
const isWithin = (path: readonly string[], group: readonly string[]) =>
  group.every((name, i) => path[i] === name);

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
  if (!o.set) {
    return kind;
  }
  const { value } = o;
  if (typeof value === "string") {
    if (kind === "choice" || kind === "number") {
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

/** The text an editor of a value starts from. */
export const editText = (o: AgentOptionValue): string => {
  if (!o.set) {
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
    if (o.type === "boolean" && (text === "true" || text === "false")) {
      return { value: text === "true" };
    }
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
    return { value: Number.isFinite(value) ? value : text };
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

/** What an option's value cell says, for a value or a default that stands there. */
export const cellText = ({
  default: standard,
  set,
  value,
}: AgentOptionValue): string | undefined => {
  const shown = set ? value : standard;
  return shown === undefined || shown === "" ? undefined : sizeText(shown);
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

export interface OptionNode {
  option: AgentOptionValue;
  /** What is in it, for a group. */
  options: OptionNode[];
}

/** The options as the groups they are in, each list with its groups last. */
export const treeOf = (options: readonly AgentOptionValue[]): OptionNode[] => {
  const top: OptionNode[] = [];
  const groups = new Map<string, OptionNode[]>([[pathKey([]), top]]);
  for (const option of options) {
    const node: OptionNode = { option, options: [] };
    groups.get(pathKey(option.path.slice(0, -1)))?.push(node);
    if (option.group === true) {
      groups.set(pathKey(option.path), node.options);
    }
  }
  for (const list of groups.values()) {
    list.sort(
      (a, b) =>
        Number(a.option.group ?? false) - Number(b.option.group ?? false)
    );
  }
  return top;
};

/** The part of the tree that holds the options `wanted` picks, with the groups they are in. */
export const pruned = (
  tree: readonly OptionNode[],
  wanted: (option: AgentOptionValue) => boolean
): OptionNode[] =>
  tree.flatMap(({ option, options }) => {
    const kept = pruned(options, wanted);
    return kept.length > 0 || wanted(option) ? [{ option, options: kept }] : [];
  });

/** The options in `tree` that are no groups. */
export const leavesOf = (tree: readonly OptionNode[]): AgentOptionValue[] =>
  tree.flatMap(({ option, options }) =>
    option.group === true ? leavesOf(options) : [option]
  );

/** Whether an option's names or description, or a group's names, hold `query`, whatever its case. */
export const matches = (o: AgentOptionValue, query: string) =>
  `${nameOf(o.path)} ${o.group === true ? "" : (o.description ?? "")}`
    .toLowerCase()
    .includes(query.trim().toLowerCase());

/** What the file has at `path`: for a group, the object it is. */
export const valueAt = (
  options: readonly AgentOptionValue[],
  path: readonly string[]
): unknown => {
  const at = options.find((o) => pathKey(o.path) === pathKey(path));
  if (at?.set !== true || at.group !== true) {
    return at?.value;
  }
  return Object.fromEntries(
    options
      .filter(
        (o) =>
          o.set && o.path.length === path.length + 1 && isWithin(o.path, path)
      )
      .map((o) => [o.path.at(-1), valueAt(options, o.path)])
  );
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const within = (value: unknown, names: readonly string[]) => {
  let at = value;
  for (const name of names) {
    at = isObject(at) && Object.hasOwn(at, name) ? at[name] : undefined;
  }
  return at;
};

/** The changes of an option; of one of a whole group, what it did to the option. */
export const changesOf = (
  changes: readonly AgentFileChange[],
  { path, secret = false }: AgentOptionValue
): AgentFileChange[] =>
  changes.flatMap((change) => {
    const { option } = change;
    if (option === undefined || !isWithin(path, option)) {
      return [];
    }
    if (option.length === path.length) {
      return [change];
    }
    const names = path.slice(option.length);
    const old = within(change.old, names);
    const now = within(change.new, names);
    return sameValue(old, now) ? [] : [{ ...change, new: now, old, secret }];
  });

/** The last change of a group or of anything in it. */
export const lastChangeIn = (
  changes: readonly AgentFileChange[],
  path: readonly string[]
) =>
  changes.find(
    ({ option }) =>
      option !== undefined && (isWithin(option, path) || isWithin(path, option))
  );
