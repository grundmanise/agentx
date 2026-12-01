// A value that stands for several paths, such as "15 locations": a click opens a popover that lists
// each path, and a click on a path shows it in Finder.
import { FolderIcon } from "#/components/icons/folder.tsx";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "#/components/ui/popover.tsx";
import { revealInFinder, showInLabel } from "#/lib/reveal.ts";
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
  <Popover>
    <PopoverTrigger asChild>
      <button
        type="button"
        {...trackAttribute(track)}
        className="text-text-secondary hover:text-text-primary cursor-pointer border-0 bg-transparent p-0 text-left hover:underline"
      >
        {label}
      </button>
    </PopoverTrigger>
    <PopoverContent padding="rows" width="fit" placement="below-start">
      <ul aria-label="Locations" className="m-0 flex list-none flex-col p-0">
        {paths.map((path) => (
          <li key={path}>
            <button
              type="button"
              {...trackAttribute(`${track}.show`)}
              title={showInLabel()}
              onClick={() => {
                void revealInFinder(path);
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
    </PopoverContent>
  </Popover>
);
