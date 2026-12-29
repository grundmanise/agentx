// A value that stands for several paths, such as "15 locations": pointing at it opens a hover card
// that lists each path, and a click on a path opens it in the editor.
import { FolderIcon } from "#/components/icons/folder.tsx";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "#/components/ui/hover-card.tsx";
import { openInEditor } from "#/lib/editor.ts";
import { trackAttribute } from "#/lib/track.ts";
import type { Tracked } from "#/lib/track.ts";

export const PathsPopover = ({
  label,
  paths,
  track,
}: Tracked & {
  label: string;
  paths: string[];
}) => (
  <HoverCard>
    <HoverCardTrigger asChild>
      <span className="text-text-secondary hover:text-text-primary cursor-default hover:underline">
        {label}
      </span>
    </HoverCardTrigger>
    <HoverCardContent padding="list" placement="below-start">
      <ul
        aria-label="Locations"
        className="-mx-2.5 my-0 flex list-none flex-col px-0 py-2"
      >
        {paths.map((path) => (
          <li key={path}>
            <button
              type="button"
              {...trackAttribute(track)}
              title={`Open in editor: ${path}`}
              onClick={() => {
                void openInEditor(path);
              }}
              className="group hover:bg-popover-row-hover rounded-popover-row type-technical-sm text-text-secondary hover:text-text-primary flex w-full cursor-pointer items-center gap-3 border-0 bg-transparent px-2.5 py-1.5 text-left"
            >
              <span className="min-w-0 flex-1 truncate">{path}</span>
              <span className="text-text-hint flex flex-none opacity-0 group-hover:opacity-100">
                <FolderIcon />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </HoverCardContent>
  </HoverCard>
);
