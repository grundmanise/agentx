package cli

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	"github.com/spf13/cobra"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
)

// A hub skill agentx creates or installs on this machine, by skill new,
// skill fork, an install from the hub or an import of a skill in an agent
// client's own skills directory, goes in the default skills folder, the
// skills_folder machine setting: <default skills folder>/<name>, its
// library entry a symlink to it. While the setting is absent the default
// skills folder is the library, and the skill folder is the library entry
// itself. Changing the setting moves nothing already there.

// isFolderArg reports whether arg names a folder rather than a skill: it
// holds a path separator, or starts with . or ~, which no skill name does.
// Pure.
func isFolderArg(arg string) bool {
	return strings.ContainsRune(arg, '/') || strings.ContainsRune(arg, filepath.Separator) ||
		strings.HasPrefix(arg, ".") || strings.HasPrefix(arg, "~")
}

// folderPath is the folder arg names as an absolute, clean path: ~ and ~/
// start at the user's home directory, and a relative path is read against
// the working directory.
func (inv *invocation) folderPath(arg string) (string, error) {
	switch {
	case arg == "~":
		arg = inv.dirs.User
	case strings.HasPrefix(arg, "~/"):
		arg = filepath.Join(inv.dirs.User, arg[2:])
	}
	abs, err := filepath.Abs(arg)
	if err != nil {
		return "", fail(exitUsage, "cannot read the folder "+quotedPath(arg)+": "+err.Error(), "")
	}
	return abs, nil
}

// realPath is path with every symlink on it resolved, as far as it exists:
// the part that does not exist yet is kept as it is spelled.
func realPath(path string) string {
	path = filepath.Clean(path)
	if real, err := filepath.EvalSymlinks(path); err == nil {
		return real
	}
	parent := filepath.Dir(path)
	if parent == path {
		return path
	}
	return filepath.Join(realPath(parent), filepath.Base(path))
}

// within reports whether path is dir or lies inside it, both clean. Pure.
func within(path, dir string) bool {
	return path == dir || strings.HasPrefix(path, strings.TrimSuffix(dir, string(filepath.Separator))+string(filepath.Separator))
}

// libraryFolder is one entry of the library and the folder it is or leads
// to, by its real path.
type libraryFolder struct {
	name   string
	folder string
}

// libraryFolders are the visible entries of the library that are or lead
// to a folder, each with that folder by its real path: the skill folders
// of the hub skills and the folders of every other library skill. A
// symlink that leads nowhere has the folder it names, as far as that
// exists, see realPath: a skill whose folder is missing keeps its place.
func (inv *invocation) libraryFolders() []libraryFolder {
	entries, err := os.ReadDir(inv.dirs.Library)
	if err != nil {
		return nil
	}
	var folders []libraryFolder
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), ".") {
			continue
		}
		path := inv.libraryPath(e.Name())
		real, err := filepath.EvalSymlinks(path)
		if errors.Is(err, fs.ErrNotExist) && e.Type()&fs.ModeSymlink != 0 {
			folders = append(folders, libraryFolder{name: e.Name(), folder: realPath(linkedFolder(path))})
			continue
		}
		if err != nil {
			continue
		}
		if info, err := os.Stat(real); err == nil && info.IsDir() {
			folders = append(folders, libraryFolder{name: e.Name(), folder: real})
		}
	}
	return folders
}

// placeRefusal refuses folder, by its real path, as a skill folder of the
// skill called name, "" for one not named yet: one inside agentx home, one
// inside the library but for name's own entry, one that is the folder of
// another library entry, and one inside such a folder or, unless holding
// is allowed, holding one. nil when there is none of them.
func (inv *invocation) placeRefusal(folder, name string, holding bool) error {
	where := quotedPath(folder)
	if agentxHome := realPath(inv.dirs.Home); within(folder, agentxHome) {
		return fail(exitRefused, where+" is inside agentx home", "")
	}
	if library := realPath(inv.dirs.Library); within(folder, library) && (name == "" || folder != filepath.Join(library, name)) {
		return fail(exitRefused, where+" is inside the library", "")
	}
	for _, f := range inv.libraryFolders() {
		switch {
		case f.name == name:
		case folder == f.folder:
			return fail(exitRefused, where+" is already "+sanitised(f.name)+"'s skill folder", "")
		case within(folder, f.folder):
			return fail(exitRefused, where+" is inside "+sanitised(f.name)+"'s skill folder", "")
		case !holding && within(f.folder, folder):
			return fail(exitRefused, where+" holds "+sanitised(f.name)+"'s skill folder", "")
		}
	}
	return nil
}

// newSkillFolder is the skill folder of a hub skill called name that
// agentx creates or installs on this machine: <default skills folder>/<name>,
// or its library entry while the machine settings name no default skills
// folder, or name one that is the library by its real path.
func (inv *invocation) newSkillFolder(name string) (string, error) {
	s, err := inv.loadSettings()
	if err != nil {
		return "", err
	}
	if s.SkillsFolder == "" || realPath(s.SkillsFolder) == realPath(inv.dirs.Library) {
		return inv.libraryPath(name), nil
	}
	return filepath.Join(s.SkillsFolder, name), nil
}

// folderRoom refuses folder, the skill folder a hub skill is about to be
// put in outside the library, when anything is there already, when it is
// in an agent client's own skills directory, and when it is no place for
// a skill folder, see placeRefusal, and makes the folder that holds it.
// nil for a folder that is the library entry, libPath, which newSkillRoom
// judges.
func (inv *invocation) folderRoom(folder, libPath string) error {
	if err := inv.folderRoomRefusal(folder, libPath); err != nil || folder == libPath {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(folder), 0o755); err != nil {
		return libraryFailure(filepath.Dir(folder), err)
	}
	return nil
}

// folderRoomRefusal is every refusal of folderRoom, which it asks with
// nothing written.
func (inv *invocation) folderRoomRefusal(folder, libPath string) error {
	if folder == libPath {
		return nil
	}
	if err := inv.clientDirRefusal(filepath.Dir(folder)); err != nil {
		return err
	}
	if err := inv.placeRefusal(realPath(folder), "", false); err != nil {
		return err
	}
	state, err := home.State(folder)
	if err != nil {
		return libraryFailure(filepath.Dir(folder), err)
	}
	if !home.IsAbsent(state) {
		return fail(exitRefused, quotedPath(folder)+" already exists", "")
	}
	return nil
}

// layNewFolder plans, into m, the skill folder of a new hub skill: what is
// staged beside folder is published there, and a folder outside the
// library gets the library entry, libPath, as a symlink to it.
func layNewFolder(m *home.Mutation, libPath, folder, staged, fingerprint string) {
	m.Publish(folder, staged, fingerprint)
	if folder != libPath {
		m.Link(libPath, folder)
	}
}

func newSkillsFolderCommand(inv *invocation) *cobra.Command {
	var library bool
	cmd := &cobra.Command{
		Use:         "skills-folder <folder>|--library",
		Short:       "Choose the folder new hub skills go in",
		Annotations: map[string]string{annotationSection: "settings", annotationSynopsis: "<folder>"},
		Long: "Choose where new hub skills go on this machine: the ones you create, fork,\n" +
			"install from the hub or import from an agent's skills folder. A skill goes in\n" +
			"<folder>/<name>. With --library, the default, it goes in the library. Skills\n" +
			"already on this machine do not move.",
		Args: cobra.MaximumNArgs(1),
		Example: examples(
			"agentx config skills-folder ~/Code/skills", "new hub skills go in ~/Code/skills",
			"agentx config skills-folder --library", "new hub skills go in the library again",
		),
		RunE: func(cmd *cobra.Command, args []string) error {
			if library == (len(args) == 1) {
				return fail(exitUsage, "name a folder, or --library", "")
			}
			folder := ""
			if !library {
				var err error
				if folder, err = inv.skillsFolderArg(args[0]); err != nil {
					return err
				}
			}
			var s home.Settings
			err := home.Mutate(cmd.Context(), inv.dirs.Home, inv.refs(cmd.Context()), func() error {
				var err error
				if s, err = inv.loadSettings(); err != nil {
					return err
				}
				s.SkillsFolder = folder
				return home.SaveSettings(inv.dirs.Home, s)
			})
			if err != nil {
				return err
			}
			inv.emitSettings(s)
			what := quotedPath(folder)
			if folder == "" {
				what = "the library, " + quotedPath(inv.dirs.Library)
			}
			inv.out.done("the default skills folder is now " + inv.out.paint(heading, what))
			inv.summary = "the default skills folder is now " + what
			return nil
		},
	}
	cmd.Flags().BoolVar(&library, "library", false, "put new hub skills in the library, the default")
	return cmd
}

// skillsFolderArg is the default skills folder arg names, as the setting
// holds it: an absolute path, or "" for the library. A folder inside
// agentx home, inside the library or inside a skill's folder is refused,
// and so are an agent client's own skills directory, see clientDirRefusal,
// and a path that is no folder.
func (inv *invocation) skillsFolderArg(arg string) (string, error) {
	folder, err := inv.folderPath(arg)
	if err != nil {
		return "", err
	}
	real := realPath(folder)
	if real == realPath(inv.dirs.Library) {
		return "", nil
	}
	if info, err := os.Stat(real); err == nil && !info.IsDir() {
		return "", fail(exitRefused, quotedPath(folder)+" is not a folder", "")
	}
	if err := inv.clientDirRefusal(folder); err != nil {
		return "", err
	}
	if err := inv.placeRefusal(real, "", true); err != nil {
		return "", err
	}
	return folder, nil
}

// clientDirRefusal refuses dir as the default skills folder when it is,
// by its real path, the skills directory of an agent client agentx places
// into, where a placement of each new skill would take the skill folder's
// path. nil otherwise.
func (inv *invocation) clientDirRefusal(dir string) error {
	return inv.clientDirUse(dir, "be the default skills folder")
}

// clientDirUse refuses dir, for what use says it would do, when it is, by
// its real path, the skills directory of an agent client agentx places
// into. nil otherwise.
func (inv *invocation) clientDirUse(dir, use string) error {
	real := realPath(dir)
	for _, t := range inv.detectedTargets() {
		if !t.atLibrary && t.dir != "" && realPath(t.dir) == real {
			return fail(exitRefused, quotedPath(dir)+" is "+t.name+"'s skills directory, so it cannot "+use, "")
		}
	}
	return nil
}
