import { useId } from "react";

import type { Configuration, InventoryEvent } from "#/cli/events.gen.ts";
import { Segmented } from "#/components/filter-controls.tsx";
import { Spinner } from "#/components/ui/spinner.tsx";
import { placedAsCount } from "#/screens/agents/counts.ts";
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
  `How new skills reach ${c.name}. Symlink: ${c.name} reads them from your library, so updates show at once. Copy: ${c.name} gets its own copy, for an agent client that doesn't follow symlinks. Skills already there stay as they are until you convert them.`;

/**
 * Converts the skills already in `c` to `mode`: `config placement <id> <mode> --convert`. The CLI
 * keeps a copy edited in place, and the toast says how many it kept.
 */
const convert = (c: Configuration, mode: Placement) => {
  void agentx(["config", "placement", c.id, mode, "--convert"], {
    label: placementLabel(c),
    success: (events) => convertedText(events, c.name, mode),
  });
};

/**
 * How later placements in the configuration are made: a symlink to the library (the default) or
 * a copy. The control shows the inventory's `placement` and is pending until the inventory that
 * follows the command arrives.
 */
export const PlacementControl = ({
  c,
  inventory,
}: {
  c: Configuration;
  inventory: InventoryEvent;
}) => {
  const id = useId();
  const pending = usePending(placementLabel(c));
  const value: Placement = c.placement === "copy" ? "copy" : "symlink";
  const onChange = (mode: Placement) => {
    // The skills already there as the other kind, which the toast offers to convert.
    const n = placedAsCount(inventory, c.id, value);
    void agentx(["config", "placement", c.id, mode], {
      action:
        n > 0
          ? {
              label: "Convert existing",
              onClick: () => {
                convert(c, mode);
              },
              track: "placement-toast.convert",
            }
          : undefined,
      label: placementLabel(c),
      success:
        mode === "copy"
          ? `${c.name} now gets copies of new skills`
          : `${c.name} now gets symlinks to new skills`,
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
        New skills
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
