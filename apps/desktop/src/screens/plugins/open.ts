// Opening a plugin, on the Plugins screen or from another one, such as Agents. The Plugins screen
// shows the plugin its route names and brings its row into view.
import { openItem } from "#/lib/opened-item.ts";

/** The route of a plugin: its row's key, the plugin as one agent has it. */
const pluginPath = (key: string) => `/plugins/${encodeURIComponent(key)}`;

/** Shows the Plugins screen with the plugin of `key` open. */
export const openPlugin = (key: string) => {
  openItem(pluginPath(key));
};
