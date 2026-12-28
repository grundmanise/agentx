import { ExternalLinkIcon } from "#/components/icons/external-link.tsx";
import { FolderIcon } from "#/components/icons/folder.tsx";
import { Button } from "#/components/ui/button.tsx";
import { openInEditor } from "#/lib/editor.ts";
import { revealInFinder, showInLabel } from "#/lib/reveal.ts";
import { fileName } from "#/screens/agents/paths.ts";

/** Shows a file of an agent in Finder, or the file manager. */
export const ShowFile = ({ path }: { path: string }) => (
  <Button
    variant="ghost"
    size="icon"
    track="agents.file-reveal"
    aria-label={showInLabel(fileName(path))}
    title={showInLabel()}
    onClick={() => {
      void revealInFinder(path);
    }}
  >
    <FolderIcon />
  </Button>
);

/** Opens a file of an agent in the editor, or shows it in Finder. */
export const FileButtons = ({
  agent,
  path,
}: {
  agent: string;
  path: string;
}) => (
  <span className="flex flex-none items-center">
    <Button
      variant="ghost"
      size="icon"
      track="agents.file-open"
      aria-label={`Open ${fileName(path)} in editor`}
      title="Open in editor"
      onClick={() => {
        void openInEditor(path, agent);
      }}
    >
      <ExternalLinkIcon />
    </Button>
    <ShowFile path={path} />
  </span>
);
