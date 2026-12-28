import { SelectableLink } from "#/components/selectable-link.tsx";
import { openInEditor } from "#/lib/editor.ts";
import { useShownPath } from "#/screens/agents/paths.ts";

/** The path of a file of an agent, a link that opens it in the editor. */
export const FileLink = ({ agent, path }: { agent: string; path: string }) => {
  const shown = useShownPath();
  return (
    <span className="type-technical-sm min-w-0 truncate">
      <SelectableLink
        track="agents.file-open"
        href={`file://${path}`}
        title={`Open in editor: ${path}`}
        tone="secondary"
        onOpen={() => {
          void openInEditor(path, agent);
        }}
      >
        {shown(path)}
      </SelectableLink>
    </span>
  );
};
