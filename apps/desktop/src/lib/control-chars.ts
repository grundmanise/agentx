// Control characters (Unicode Cc: C0, DEL and C1) in a name or a description a SKILL.md gave.
// A font draws them as boxes, or not at all, so the page shows each as an escape instead.

/** `text` with each control character written as a `\u` escape: a bell reads `\u0007`. */
export const escapeControls = (text: string) =>
  text.replaceAll(
    /\p{Cc}/gu,
    (char) =>
      `\\u${(char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}`
  );
