// The keys that go back and forward through the screens and items shown, as a browser's do.
// ⌘ with a bracket or an arrow on macOS, Alt with an arrow elsewhere, and a keyboard's own keys.
import { isMac } from "#/lib/platform.ts";

/** One step back or forward in the history. */
export type HistoryStep = -1 | 1;

const own: Record<string, HistoryStep> = { BrowserBack: -1, BrowserForward: 1 };
const arrows: Record<string, HistoryStep> = { ArrowLeft: -1, ArrowRight: 1 };
const brackets: Record<string, HistoryStep> = { "[": -1, "]": 1 };

type KeyPress = Pick<
  KeyboardEvent,
  "altKey" | "ctrlKey" | "key" | "metaKey" | "shiftKey"
>;

/**
 * The step a key press asks for, if any. `inField` says that the press is in a text field, where
 * ⌘ with an arrow moves the caret.
 */
export const historyStepOf = (
  { altKey, ctrlKey, key, metaKey, shiftKey }: KeyPress,
  inField: boolean,
  mac = isMac
): HistoryStep | undefined => {
  if (own[key] !== undefined) {
    return own[key];
  }
  if (ctrlKey || shiftKey) {
    return undefined;
  }
  if (mac) {
    return metaKey && !altKey
      ? (brackets[key] ?? (inField ? undefined : arrows[key]))
      : undefined;
  }
  return altKey && !metaKey ? arrows[key] : undefined;
};
