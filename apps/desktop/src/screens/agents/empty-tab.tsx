import { HistoryIcon } from "#/components/icons/history.tsx";
import type { IconComponent } from "#/components/icons/icon-props.ts";
import { PencilIcon } from "#/components/icons/pencil.tsx";
import { PluginsIcon } from "#/components/icons/plugins.tsx";
import { ServersIcon } from "#/components/icons/servers.tsx";
import { SettingsIcon } from "#/components/icons/settings.tsx";
import { SkillsIcon } from "#/components/icons/skills.tsx";
import { Empty, EmptyMedia, EmptyTitle } from "#/components/ui/empty.tsx";
import type { AgentTab } from "#/screens/agents/open.ts";

const icons: Record<AgentTab, IconComponent> = {
  config: SettingsIcon,
  history: HistoryIcon,
  instructions: PencilIcon,
  plugins: PluginsIcon,
  servers: ServersIcon,
  skills: SkillsIcon,
};

/** What a tab shows when the agent has nothing for it, or nothing agentx can read. */
export const EmptyTab = ({ tab, title }: { tab: AgentTab; title: string }) => {
  const TabIcon = icons[tab];
  return (
    <Empty>
      <EmptyMedia>
        <TabIcon size="xl" />
      </EmptyMedia>
      <EmptyTitle>{title}</EmptyTitle>
    </Empty>
  );
};
