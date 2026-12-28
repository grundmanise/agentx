import { useId } from "react";

import type { Configuration } from "#/cli/events.gen.ts";
import { Segmented } from "#/components/filter-controls.tsx";
import { Spinner } from "#/components/ui/spinner.tsx";
import { convertedText } from "#/screens/skills/placements.ts";
import { agentx, usePending } from "#/store/runner.ts";

type Placement = "symlink" | "copy";

const placements: { value: Placement; label: string }[] = [
  { label: "Symlink", value: "symlink" },
  { label: "Copy", value: "copy" },
];

/** The label of a configuration's Placement control: the runner's name for it. */
const placementLabel = (c: Configuration) => `placement ${c.id}`;

/** What the control decides, on hover. */
const placementTitle = (c: Configuration) =>
  `How ${c.name} gets its skills. Symlink: ${c.name} reads them from your library, so updates show at once. Copy: ${c.name} gets its own copies, for an agent client that doesn't follow symlinks. A copy you edited stays as it is.`;

/**
 * How the configuration holds its skills, those already there and those placed later: symlinks to
 * the library (the default) or copies. The CLI keeps a copy edited in place, and the toast says how
 * many it kept. The control shows the inventory's `placement` and is pending until the inventory
 * that follows the command arrives.
 */
export const PlacementControl = ({ c }: { c: Configuration }) => {
  const id = useId();
  const pending = usePending(placementLabel(c));
  const value: Placement = c.placement === "copy" ? "copy" : "symlink";
  const onChange = (mode: Placement) => {
    void agentx(["config", "placement", c.id, mode, "--convert"], {
      label: placementLabel(c),
      success: (events) => convertedText(events, c.name, mode),
    });
  };
  return (
    <div className="flex items-center gap-3">
      {pending && (
        <span className="text-text-hint flex">
          <Spinner />
        </span>
      )}
      <span id={id} className="type-secondary text-text-hint">
        Skills
      </span>
      <div className="w-agent-placement">
        <Segmented
          track="agents.placement"
          options={placements}
          value={value}
          onChange={onChange}
          labelledBy={id}
          title={placementTitle(c)}
          busy={pending}
        />
      </div>
    </div>
  );
};
