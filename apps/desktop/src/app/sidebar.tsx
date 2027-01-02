import type { ReactNode } from "react";
import { useLocation } from "react-router";

import { screenOf, useLastRoute } from "#/app/kept-screens.tsx";
import { SOURCES_PATH, screens } from "#/app/screens.ts";
import type { Screen } from "#/app/screens.ts";
import { SidebarSets } from "#/app/sidebar-sets.tsx";
import { AgentxMark } from "#/components/agentx-mark.tsx";
import { ArrowUpIcon } from "#/components/icons/arrow-up.tsx";
import { NavLink } from "#/components/nav-item.tsx";
import { Badge, BadgeButton } from "#/components/ui/badge.tsx";
import {
  Collapsible,
  CollapsibleContent,
} from "#/components/ui/collapsible.tsx";
import { plural } from "#/lib/plural.ts";
import { trackAttribute } from "#/lib/track.ts";
import { cn } from "#/lib/utils.ts";
import { useOpenSet } from "#/screens/skills/sets.ts";
import { UpdateSkillsDialog } from "#/screens/skills/update-dialog.tsx";
import {
  UPDATE_PILL_ID,
  openUpdateDialog,
  useOfferedUpdates,
} from "#/screens/skills/updates.ts";
import { useUnseenSkills } from "#/screens/sources/new-skills.ts";
import { useAppStore } from "#/store/store.ts";

/** This machine's label, from the inventory, under the product name. */
const MachineLabel = () => {
  const label = useAppStore((s) => s.inventory?.machine.label);
  return label === undefined ? null : (
    <span className="type-machine-label text-text-muted truncate">{label}</span>
  );
};

/**
 * One screen's nav item, active on its own routes. A nested screen has a path of its own, outside
 * its parent's, so Skills is active on a skill and on Update review, and Sources alone on its page;
 * a set has an item of its own, active in place of Skills while the set is open. The item goes back
 * to the route its screen last showed, such as the skill selected there; Skills always to every
 * skill, never to a set.
 */
const NavItem = ({
  screen: { icon: ScreenIcon, label, path, track },
  nested = false,
  badge,
}: {
  screen: Screen;
  nested?: boolean;
  /** A pill at the item's right end, within the link. */
  badge?: ReactNode;
}) => {
  const showing = screenOf(useLocation().pathname)?.path === path;
  const inSet = useOpenSet() !== undefined;
  return (
    <NavLink
      to={useLastRoute(path)}
      track={`sidebar.${track}`}
      active={showing && !inSet}
      nested={nested}
      icon={<ScreenIcon />}
      label={label}
      end={badge}
    />
  );
};

/**
 * The update pill at the right of the Skills nav item, while the last update check found an
 * update the app offers: "1 update", "4 updates". It sits beside the link, not in it, so a click
 * opens the Update skills dialog and goes nowhere.
 */
const UpdatePill = () => {
  const n = useOfferedUpdates().length;
  return n === 0 ? null : (
    <span className="absolute top-1/2 right-2 flex -translate-y-1/2">
      <BadgeButton
        id={UPDATE_PILL_ID}
        tone="update"
        {...trackAttribute("sidebar.update-pill")}
        aria-label={plural(n, "update")}
        title="Update skills"
        onClick={openUpdateDialog}
      >
        <ArrowUpIcon size="2xs" />
        {plural(n, "update")}
      </BadgeButton>
    </span>
  );
};

/**
 * The count on the Sources nav item of the new skills the user has not seen: "1 new", "4 new".
 * It is part of the link, which opens Sources, where a dot marks each source that holds them.
 */
const NewSkillsPill = () => {
  const n = useUnseenSkills().length;
  return n === 0 ? null : <Badge tone="update">{`${n} new`}</Badge>;
};

/**
 * A screen's nav item and its submenu: the screens nested under it, then `children`. The submenu
 * shows only while the screen or one nested under it does, and folds open and closed.
 */
const NavSection = ({
  screen,
  pill,
  badges,
  children,
}: {
  screen: Screen;
  /** What lies over the item's right end, beside its link. */
  pill?: ReactNode;
  /** The pill in a nested screen's link, by the screen's path. */
  badges?: Record<string, ReactNode>;
  /** What the submenu holds after the nested screens. */
  children?: ReactNode;
}) => {
  const current = screenOf(useLocation().pathname);
  const nested = screen.children ?? [];
  const open = current !== undefined && [screen, ...nested].includes(current);
  const submenu = nested.length > 0 || children !== undefined;
  return (
    <Collapsible asChild open={open}>
      <div
        className={cn(
          "flex flex-col",
          submenu ? "min-h-0" : "flex-none",
          screen.atBottom === true && "mt-auto"
        )}
      >
        <div className="relative flex flex-none flex-col">
          <NavItem screen={screen} />
          {pill}
        </div>
        {submenu && (
          <CollapsibleContent asChild>
            <div className="data-[state=open]:animate-submenu-open data-[state=closed]:animate-submenu-close flex min-h-0 flex-col overflow-clip data-[state=closed]:pointer-events-none">
              {/* Nested items stand further in, under their parent's label. */}
              <div className="gap-nav min-h-submenu flex flex-col pt-0.5 pl-7">
                {nested.map((s) => (
                  <NavItem
                    key={s.path}
                    screen={s}
                    nested
                    badge={badges?.[s.path]}
                  />
                ))}
                {children}
              </div>
            </div>
          </CollapsibleContent>
        )}
      </div>
    </Collapsible>
  );
};

export const Sidebar = () => (
  <aside className="bg-shell-bg w-sidebar gap-nav pt-sidebar-top pr-sidebar-right pb-sidebar pl-sidebar flex flex-none flex-col">
    <div className="flex items-center gap-2.5 px-2.5 pt-1 pb-5.5">
      <AgentxMark size={30} />
      <div className="flex min-w-0 flex-col">
        <span className="type-brand">agentx</span>
        <MachineLabel />
      </div>
    </div>
    <nav aria-label="Main" className="gap-nav flex min-h-0 flex-1 flex-col">
      {screens.map((s) =>
        s.path === "/skills" ? (
          <NavSection
            key={s.path}
            screen={s}
            pill={<UpdatePill />}
            badges={{ [SOURCES_PATH]: <NewSkillsPill /> }}
          >
            <SidebarSets />
          </NavSection>
        ) : (
          <NavSection key={s.path} screen={s} />
        )
      )}
    </nav>
    <UpdateSkillsDialog />
  </aside>
);
