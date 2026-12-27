package scan

import (
	"maps"
	"slices"

	"github.com/grundmanise/agentx/apps/cli/internal/agentconfig"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
)

// Inputs are user-scope paths the scan reads, by how serve learns that
// one changed.
type Inputs struct {
	// Skills are skills folders, watched with every folder below them.
	Skills []string
	// Files are watched by name: MCP configuration files, the files where
	// clients record their plugins and turn them on or off, and the
	// configuration and instructions files of the agents.
	Files []string
	// Folders are plugin folders and folders of instructions files, watched
	// only as deep as each says.
	Folders []Folder
	// Content are folders the scan reads whole but serve does not watch:
	// the plugins' own files. A plugin added or removed changes a file or
	// a folder above; an edit inside a plugin shows at the next scan.
	Content []string
}

// Folder is a directory serve watches with its subdirectories Depth levels
// down: deep enough to see a plugin arrive or leave, not every file in it.
type Folder struct {
	Path  string
	Depth int
}

// Watched is every user-scope path the scan reads skills, MCP servers and
// plugins from, each once, in registry order: the library, each client's
// skills folders, built-in skills folder, MCP configuration files and own
// files, and the paths each client reads its plugins from, see
// Client.PluginInputs.
// Detection is left out on purpose: these are the paths serve watches, and
// a client whose configuration appears while serve runs must be watched
// from the sync that first sees it. A path no detected client reads costs a
// rescan that finds the inventory unchanged.
func Watched(d home.Dirs) Inputs {
	in := Inputs{Skills: []string{d.Library}}
	for _, c := range registry {
		in.Skills = appendNew(in.Skills, SkillsDirs(c, d)...)
		if bi, ok := c.(builtInSkills); ok {
			in.Skills = appendNew(in.Skills, bi.BuiltInSkillsDir(d))
		}
		for _, config := range c.MCPConfigs(d) {
			in.Files = appendNew(in.Files, config.Path)
		}
		if a, ok := agentconfig.For(c.Slug(), c.ConfigDir(d), d); ok {
			files, folders := a.Watched()
			in.Files = appendNew(in.Files, files...)
			for _, path := range slices.Sorted(maps.Keys(folders)) {
				in.addFolder(Folder{Path: path, Depth: folders[path]})
			}
		}
		more := c.PluginInputs(d)
		in.Skills = appendNew(in.Skills, more.Skills...)
		in.Files = appendNew(in.Files, more.Files...)
		in.Content = appendNew(in.Content, more.Content...)
		for _, folder := range more.Folders {
			in.addFolder(folder)
		}
	}
	return in
}

// addFolder adds a folder the list does not hold yet.
func (in *Inputs) addFolder(folder Folder) {
	if !slices.ContainsFunc(in.Folders, func(f Folder) bool { return f.Path == folder.Path }) {
		in.Folders = append(in.Folders, folder)
	}
}

// appendNew appends to list each of paths it does not hold yet.
func appendNew(list []string, paths ...string) []string {
	for _, p := range paths {
		if !slices.Contains(list, p) {
			list = append(list, p)
		}
	}
	return list
}
