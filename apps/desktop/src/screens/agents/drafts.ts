// What the user typed on the Agents page and has not saved: the text of an option or of a file, per
// agent. It is kept here, in memory, and not in the field, so that another agent, another screen or
// a new read of the agent loses none of it: the field shows it again when it shows again.
import { create } from "zustand";

import type { Problem } from "#/store/store.ts";

export interface Draft {
  text: string;
  /** What the draft was written from: the hash of a file's text, or an option's value as JSON. */
  base?: string;
  /** Why it could not be saved. */
  problem?: Problem;
}

const useDrafts = create<Record<string, Draft>>(() => ({}));

type Edited = "file" | "new" | "option";

/** The name of what is edited: an agent's option, by its key, its file, by its path, or a field of its new option. */
export const draftKey = (agent: string, what: Edited, name: string) =>
  [agent, what, name].join("\u0000");

export const useDraft = (key: string) => useDrafts((drafts) => drafts[key]);

/** The names of the options or files of `agent` that have a draft. */
export const useDraftNames = (agent: string, what: Edited) => {
  const drafts = useDrafts();
  const start = draftKey(agent, what, "");
  return Object.keys(drafts)
    .filter((key) => key.startsWith(start))
    .map((key) => key.slice(start.length));
};

/** The same, read as a key is pressed or a field is left, when what was rendered may be older. */
export const draftOf = (key: string) => useDrafts.getState()[key];

export const setDraft = (key: string, draft: Draft) => {
  useDrafts.setState({ [key]: draft });
};

export const dropDraft = (key: string) => {
  useDrafts.setState((drafts) => {
    const { [key]: _, ...rest } = drafts;
    return rest;
  }, true);
};
