import type { KeyboardEvent } from "react";

/**
 * Whether a key press belongs to an input method, such as the Enter that takes a Japanese word.
 * WebKit sends that Enter once the composition is over, and only its key code tells.
 */
export const isComposing = (e: KeyboardEvent) =>
  // oxlint-disable-next-line typescript/no-deprecated -- nothing else tells in WebKit
  e.nativeEvent.isComposing || e.keyCode === 229;
