// The Default: the source a first publish goes to unless the user picks another. Only the user sets
// it, on Sources or in the Publish dialog.

/** The pending label of a change of the Default from the source `id`. */
export const defaultLabel = (id: string) => `default source ${id}`;

/** `source default <id>`, or `source default --clear` when no source is to be the Default. */
export const defaultArgs = (id?: string): string[] => [
  "source",
  "default",
  id ?? "--clear",
];
