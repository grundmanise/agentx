/** `text` with each control character written as a `\u` escape: a bell reads `\u0007`. */
export const escapeControls = (text: string) =>
  text.replaceAll(
    /\p{Cc}/gu,
    (char) =>
      `\\u${(char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}`
  );
