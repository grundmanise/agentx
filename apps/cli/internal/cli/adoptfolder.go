package cli

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
)

// agentx skill import <folder> adopts a skill folder in its place: the
// folder stays where it is, its files become the first commit of a hub
// skill named after it, and its library entry becomes a symlink to it. A
// folder that holds no SKILL.md of its own and holds skill folders adopts
// each of them. A folder in an agent client's own skills directory is
// imported by its name instead, as it always was: it moves to the default
// skills folder.

// splitFolderArgs splits the arguments of agentx skill import into the
// skill names and the folders, see isFolderArg, each in the order given.
// Pure.
func splitFolderArgs(args []string) (names, folders []string) {
	for _, arg := range args {
		if isFolderArg(arg) {
			folders = append(folders, arg)
		} else {
			names = append(names, arg)
		}
	}
	return names, folders
}

// sortFolders reads the folders named to agentx skill import, see
// sortFolder: the names of the skills in agent clients' own skills
// directories, imported by name, and the folders adopted in their place,
// by their real paths. A folder that is not there, or is no skill folder
// and holds none, refuses the run before anything changes.
func (inv *invocation) sortFolders(args []string) (names, folders []string, err error) {
	clientDirs := map[string]bool{}
	for _, t := range inv.detectedTargets() {
		if t.dir != "" {
			clientDirs[realPath(t.dir)] = true
		}
	}
	for _, arg := range args {
		path, err := inv.folderPath(arg)
		if err != nil {
			return nil, nil, err
		}
		n, f, err := inv.sortFolder(realPath(path), path, clientDirs)
		if err != nil {
			return nil, nil, err
		}
		names, folders = append(names, n...), append(folders, f...)
	}
	return names, folders, nil
}

// sortFolder sorts one folder, real being its real path and shown how it
// was named: a folder in an agent client's own skills directory, one of
// clientDirs, is a name; a folder holding a SKILL.md is adopted in its
// place; and one holding neither is sorted by the skill folders it holds.
// One inside agentx home or the library is refused, see placeRefusal.
func (inv *invocation) sortFolder(real, shown string, clientDirs map[string]bool) (names, folders []string, err error) {
	switch info, err := os.Stat(real); {
	case errors.Is(err, fs.ErrNotExist):
		return nil, nil, fail(exitNotFound, quotedPath(shown)+" does not exist", "")
	case err != nil:
		return nil, nil, libraryFailure(filepath.Dir(real), err)
	case !info.IsDir():
		return nil, nil, fail(exitRefused, quotedPath(shown)+" is a file, and agentx imports folders only", "")
	}
	if within(real, realPath(inv.dirs.Home)) || within(real, realPath(inv.dirs.Library)) {
		return nil, nil, inv.placeRefusal(real, "", false)
	}
	if clientDirs[filepath.Dir(real)] {
		return []string{filepath.Base(real)}, nil, nil
	}
	if holdsSkillFile(real) {
		return nil, []string{real}, nil
	}
	children := skillFolders(real)
	if len(children) == 0 {
		return nil, nil, fail(exitRefused, quotedPath(shown)+" has no SKILL.md file and holds no skill folders, so there is nothing to import", "")
	}
	for _, child := range children {
		n, f, err := inv.sortFolder(realPath(filepath.Join(real, child)), filepath.Join(shown, child), clientDirs)
		if err != nil {
			return nil, nil, err
		}
		names, folders = append(names, n...), append(folders, f...)
	}
	return names, folders, nil
}

// planFolderAdoption plans the adoption of folder, by its real path, in
// its place, and runs every refusal of it before anything is written, see
// forkOf: the skill is named after the folder, and its library entry is to
// become a symlink to it. A folder that is or lies inside another library
// entry's folder, or holds one, is refused, see placeRefusal. A library
// entry under the name is in the way, but a symlink to the folder itself,
// which an unmanaged skill so linked has and keeps.
func (inv *invocation) planFolderAdoption(ctx context.Context, folder string) (*forking, error) {
	fk, records, err := inv.beginFork(ctx, modeAdopt)
	if err != nil {
		return nil, err
	}
	name := filepath.Base(folder)
	libPath := inv.libraryPath(name)
	state, err := home.State(libPath)
	if err != nil {
		return nil, libraryFailure(inv.dirs.Library, err)
	}
	except := ""
	if linksTo(state, libPath, folder) {
		except = name
	}
	if err := inv.placeRefusal(folder, except, false); err != nil {
		return nil, err
	}
	fk.from, fk.linked, fk.libState = folder, true, state
	src := forkSource{kind: lineage.KindUnmanaged, name: name, dir: folder}
	if err := inv.forkOf(ctx, fk, src, "", records); err != nil {
		return nil, err
	}
	return fk, nil
}

// linksTo reports whether the library entry libPath, which holds state, is
// a symlink to folder, by its real path.
func linksTo(state, libPath, folder string) bool {
	return home.IsLink(state) && realPath(entryFolder(libPath)) == folder
}

// adoptFolders plans the adoption of every folder of folders in its place,
// see planFolderAdoption, in name order, each once. Two folders of one
// name, or of a name that differs only by case, refuse the run, and so
// does a folder named like one of names, the skills the run imports by
// name: one name holds one skill. A folder inside another of folders
// refuses it too: one skill folder never holds another.
func (inv *invocation) adoptFolders(ctx context.Context, folders, names []string) ([]*forking, error) {
	slices.SortFunc(folders, func(a, b string) int {
		if c := strings.Compare(filepath.Base(a), filepath.Base(b)); c != 0 {
			return c
		}
		return strings.Compare(a, b)
	})
	folders = slices.Compact(folders)
	for _, outer := range folders {
		for _, inner := range folders {
			if inner != outer && within(inner, outer) {
				return nil, fail(exitRefused, quotedPath(outer)+" holds "+quotedPath(inner)+", and one skill folder cannot hold another", "")
			}
		}
	}
	seen := map[string]string{}
	for _, name := range names {
		seen[strings.ToLower(name)] = sanitised(name)
	}
	var plans []*forking
	for _, folder := range folders {
		name := filepath.Base(folder)
		if other, ok := seen[strings.ToLower(name)]; ok {
			return nil, fail(exitRefused, quotedPath(folder)+" and "+other+" would both be imported as "+sanitised(name), "")
		}
		seen[strings.ToLower(name)] = quotedPath(folder)
		fk, err := inv.planFolderAdoption(ctx, folder)
		if err != nil {
			return nil, err
		}
		plans = append(plans, fk)
	}
	return plans, nil
}
