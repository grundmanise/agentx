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
// folder stays where it is, its files become the first commit of a skill of
// this machine named after it, and its library entry becomes a symlink to
// it. A folder that holds no SKILL.md of its own and holds skill folders
// adopts each of them. A folder in an agent client's own skills directory
// is imported by its name instead, as it always was: it moves to the
// default skills folder.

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

// namedFolder is one folder named to agentx skill import, or one a folder
// named holds, as sortFolder read it: real is its real path and shown how
// it was named. byName says it is in an agent client's own skills
// directory, imported by its name. refused is why it cannot be imported,
// nil when it can be.
type namedFolder struct {
	real, shown string
	byName      bool
	refused     error
}

// sortFolders reads the folders named to agentx skill import, see
// readFolders: the names of the skills in agent clients' own skills
// directories, imported by name, and the folders adopted in their place,
// by their real paths. A folder that is not there, or is no skill folder
// and holds none, refuses the run before anything changes.
func (inv *invocation) sortFolders(args []string) (names, folders []string, err error) {
	for _, f := range inv.readFolders(args) {
		switch {
		case f.refused != nil:
			return nil, nil, f.refused
		case f.byName:
			names = append(names, filepath.Base(f.real))
		default:
			folders = append(folders, f.real)
		}
	}
	return names, folders, nil
}

// readFolders sorts the folders args names, each as sortFolder does, in
// the order given.
func (inv *invocation) readFolders(args []string) []namedFolder {
	clientDirs := map[string]bool{}
	for _, t := range inv.detectedTargets() {
		if t.dir != "" {
			clientDirs[realPath(t.dir)] = true
		}
	}
	var read []namedFolder
	for _, arg := range args {
		path, err := inv.folderPath(arg)
		if err != nil {
			read = append(read, namedFolder{real: arg, shown: arg, refused: err})
			continue
		}
		read = append(read, inv.sortFolder(realPath(path), path, clientDirs)...)
	}
	return read
}

// sortFolder sorts one folder, real being its real path and shown how it
// was named: a folder in an agent client's own skills directory, one of
// clientDirs, is a name; a folder holding a SKILL.md is adopted in its
// place; and one holding neither is sorted by the skill folders it holds.
// One inside agentx home or the library is refused, see placeRefusal.
func (inv *invocation) sortFolder(real, shown string, clientDirs map[string]bool) []namedFolder {
	refused := func(err error) []namedFolder { return []namedFolder{{real: real, shown: shown, refused: err}} }
	switch info, err := os.Stat(real); {
	case errors.Is(err, fs.ErrNotExist):
		return refused(fail(exitNotFound, quotedPath(shown)+" does not exist", ""))
	case err != nil:
		return refused(libraryFailure(filepath.Dir(real), err))
	case !info.IsDir():
		return refused(fail(exitRefused, quotedPath(shown)+" is a file; use a skill folder", ""))
	}
	if within(real, realPath(inv.dirs.Home)) || within(real, realPath(inv.dirs.Library)) {
		return refused(inv.placeRefusal(real, "", false))
	}
	if clientDirs[filepath.Dir(real)] {
		return []namedFolder{{real: real, shown: shown, byName: true}}
	}
	if holdsSkillFile(real) {
		return []namedFolder{{real: real, shown: shown}}
	}
	children := skillFolders(real)
	if len(children) == 0 {
		return refused(fail(exitRefused, "no skill found at "+quotedPath(shown), ""))
	}
	var read []namedFolder
	for _, child := range children {
		read = append(read, inv.sortFolder(realPath(filepath.Join(real, child)), filepath.Join(shown, child), clientDirs)...)
	}
	return read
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
// refuses it too: one skill folder never holds another. So does a folder
// holding a Git repository the import would refuse, see
// nestedRepoPreview, before any folder is imported.
func (inv *invocation) adoptFolders(ctx context.Context, folders, names []string) ([]*forking, error) {
	folders = byFolderName(folders)
	for _, outer := range folders {
		if err := heldFolderRefusal(outer, folders); err != nil {
			return nil, err
		}
	}
	seen := map[string]string{}
	for _, name := range names {
		seen[strings.ToLower(name)] = sanitised(name)
	}
	var plans []*forking
	for _, folder := range folders {
		if err := nameClash(folder, seen); err != nil {
			return nil, err
		}
		seen[strings.ToLower(filepath.Base(folder))] = quotedPath(folder)
		fk, err := inv.planFolderAdoption(ctx, folder)
		if err == nil {
			err = inv.nestedRepoPreview(ctx, filepath.Base(folder), folder)
		}
		if err != nil {
			return nil, err
		}
		plans = append(plans, fk)
	}
	return plans, nil
}

// byFolderName is folders sorted by their last component, then by path,
// each once. Pure.
func byFolderName(folders []string) []string {
	folders = slices.Clone(folders)
	slices.SortFunc(folders, func(a, b string) int {
		if c := strings.Compare(filepath.Base(a), filepath.Base(b)); c != 0 {
			return c
		}
		return strings.Compare(a, b)
	})
	return slices.Compact(folders)
}

// heldFolderRefusal refuses outer when it holds another of folders, nil
// when it holds none. Pure.
func heldFolderRefusal(outer string, folders []string) error {
	for _, inner := range folders {
		if inner != outer && within(inner, outer) {
			return fail(exitRefused, quotedPath(outer)+" holds "+sanitised(filepath.Base(inner))+"'s skill folder", "")
		}
	}
	return nil
}

// plannedFolderRefusal refuses plans when the skill folder one of them
// ends in, by its real path, holds the one another ends in: a linked
// folder, or where an adoption out of an agent client's own skills
// directory moves to. Nothing is written before it.
func plannedFolderRefusal(plans []*forking) error {
	folders := make([]string, 0, len(plans))
	for _, fk := range plans {
		folder := fk.from
		if !fk.linked && fk.folder != "" {
			folder = fk.folder
		}
		folders = append(folders, realPath(folder))
	}
	for _, outer := range folders {
		if err := heldFolderRefusal(outer, folders); err != nil {
			return err
		}
	}
	return nil
}

// nameClash refuses folder when seen, the names the run imports so far in
// lower case, each with how a message names what holds it, holds its name.
// Pure.
func nameClash(folder string, seen map[string]string) error {
	name := filepath.Base(folder)
	if other, ok := seen[strings.ToLower(name)]; ok {
		return fail(exitRefused, quotedPath(folder)+" and "+other+" would both be imported as "+sanitised(name), "")
	}
	return nil
}
