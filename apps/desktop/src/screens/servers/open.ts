// Opening a server from another screen, such as Plugins or Agents. The MCP servers screen scrolls
// the row of the server its route names into view.
import { openItem } from "#/lib/opened-item.ts";

/** The route of a server: its row's key, the server's logical id. */
export const serverPath = (key: string) =>
  `/servers/${encodeURIComponent(key)}`;

/** Shows the MCP servers screen with the row of `key` in view. */
export const openServer = (key: string) => {
  openItem(serverPath(key));
};
