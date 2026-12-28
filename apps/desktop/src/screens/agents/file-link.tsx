import { PathLink } from "#/components/path-link.tsx";
import { useShownPath } from "#/screens/agents/paths.ts";

/** The path of a file of an agent, a link that opens it in the editor. */
export const FileLink = ({ agent, path }: { agent: string; path: string }) => {
  const shown = useShownPath();
  return (
    <span className="type-technical-sm min-w-0 truncate">
      <PathLink track="agents.file-open" path={path} agent={agent}>
        {shown(path)}
      </PathLink>
    </span>
  );
};
