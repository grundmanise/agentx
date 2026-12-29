// A path on this machine, a file's or a folder's: a link that opens it in the editor chosen in
// Settings (DESIGN.md §6 "Path").
import type { ComponentProps, ReactNode } from "react";

import { SelectableLink } from "#/components/selectable-link.tsx";
import { openInEditor } from "#/lib/editor.ts";
import type { Tracked } from "#/lib/track.ts";

export const PathLink = ({
  path,
  agent,
  tone = "secondary",
  track,
  children = path,
}: Tracked & {
  /** The absolute path. */
  path: string;
  /** The agent whose own file it is. */
  agent?: string;
  tone?: ComponentProps<typeof SelectableLink>["tone"];
  /** What it reads as, when that is not the path in full. */
  children?: ReactNode;
}) => (
  <SelectableLink
    track={track}
    href={`file://${path}`}
    title={`Open in editor: ${path}`}
    tone={tone}
    onOpen={() => {
      void openInEditor(path, agent);
    }}
  >
    {children}
  </SelectableLink>
);
