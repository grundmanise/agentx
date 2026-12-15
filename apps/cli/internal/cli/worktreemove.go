package cli

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
)

// moveWorktrees moves the skill folder of every hub skill an earlier
// version of agentx kept in a worktree of the store, at
// <agentx home>/worktrees/<name>/<dir>, to its library entry, under the
// lock and once every journal is finished. It runs with the first command
// that takes the lock, and finds nothing to do after that.
//
// Each skill is one journal: the library's symlink into the worktree goes
// and the skill's directory moves to the library entry as it is,
// unpublished edits and files git ignores included, or, on another file
// system than the library, is copied there and removed once the journal
// is applied. Then the worktree's registration in the store, its .git file
// and the worktree directory go, and last the worktrees directory, once
// it is empty. A worktree that holds only its .git file, its skill already
// a directory at its library entry, is one whose journal was applied and
// whose cleanup was not, and is dropped the same way. A worktree in the middle of a git merge, a cherry-pick, a
// revert or a rebase keeps the user's files as they are, conflict markers
// included, and the git command is given up, which a warning says. A
// worktree that holds anything but its .git file and one directory, and
// one whose library entry is anything but a symlink into it or nothing,
// is left where it is, with a warning.
func (inv *invocation) moveWorktrees(u home.RefUpdater) error {
	root := filepath.Join(inv.dirs.Home, "worktrees")
	entries, err := os.ReadDir(root)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	sweepStaged(root)
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), ".") || !e.IsDir() {
			continue
		}
		if err := inv.moveWorktree(filepath.Join(root, e.Name()), e.Name(), u); err != nil {
			inv.out.warn(quotedPath(filepath.Join(root, e.Name())) + " could not be moved into the library: " + err.Error())
		}
	}
	_ = os.Remove(root)
	return nil
}

// moveWorktree moves the skill folder of the hub skill called name out of
// its worktree wt, see moveWorktrees.
func (inv *invocation) moveWorktree(wt, name string, u home.RefUpdater) error {
	entries, err := os.ReadDir(wt)
	if err != nil {
		return err
	}
	var dirs []string
	for _, e := range entries {
		if e.IsDir() && e.Name() != ".git" {
			dirs = append(dirs, e.Name())
		}
	}
	libPath := inv.libraryPath(name)
	libState, err := home.State(libPath)
	if err != nil {
		return err
	}
	if len(dirs) == 0 && home.IsDir(libState) {
		inv.dropWorktree(wt, name, libPath, worktreeAdmin(wt))
		return nil
	}
	if len(dirs) != 1 {
		inv.out.warn(quotedPath(wt) + " holds " + plural(len(dirs), "directory") + " beside its .git file, not the one skill directory, so it was left where it is")
		return nil
	}
	skillDir := filepath.Join(wt, dirs[0])
	if !home.IsAbsent(libState) && (!home.IsLink(libState) || !linksInto(libPath, wt)) {
		inv.out.warn(quotedPath(libPath) + " is not " + sanitised(name) + "'s symlink into " + quotedPath(wt) + ", so its skill folder was left there")
		return nil
	}
	state, err := home.State(skillDir)
	if err != nil {
		return err
	}
	fp, ok := home.DirFingerprint(state)
	if !ok {
		return nil
	}
	admin := worktreeAdmin(wt)
	merging := gitInProgress(admin)
	if err := os.MkdirAll(inv.dirs.Library, 0o755); err != nil {
		return err
	}
	same, err := home.SameDevice(wt, inv.dirs.Library)
	if err != nil {
		return err
	}
	sweepStaged(inv.dirs.Library)
	m := home.NewMutation(inv.dirs.Home)
	if home.IsLink(libState) {
		m.Remove(libPath, libState)
	}
	if same {
		m.Move(skillDir, libPath, fp)
	} else {
		staged := m.Sibling(libPath, "staged")
		if err := copyTreeTo(skillDir, staged); err != nil {
			_ = home.RemoveTree(staged)
			return err
		}
		copied, err := home.Fingerprint(staged)
		if err != nil {
			_ = home.RemoveTree(staged)
			return err
		}
		m.Publish(libPath, staged, copied)
	}
	if err := m.Apply(u); err != nil {
		return err
	}
	if !same {
		if err := home.RemoveTree(skillDir); err != nil {
			return err
		}
	}
	if merging != "" {
		inv.out.warn(sanitised(name) + " was in the middle of a git " + merging + " in " + quotedPath(wt) + "; its files were moved to " + quotedPath(libPath) + " as they were, conflict markers included, and the " + merging + " was given up")
	}
	inv.dropWorktree(wt, name, libPath, admin)
	return nil
}

// dropWorktree drops the worktree wt once the skill folder of the hub
// skill called name is at libPath: its registration admin in the store,
// its .git file and the directory itself, which a warning names when it
// holds other files.
func (inv *invocation) dropWorktree(wt, name, libPath, admin string) {
	if admin != "" {
		_ = os.RemoveAll(admin)
	}
	_ = os.Remove(filepath.Join(wt, ".git"))
	if err := os.Remove(wt); err != nil {
		inv.out.warn(sanitised(name) + "'s skill folder was moved to " + quotedPath(libPath) + ", and " + quotedPath(wt) + " was left where it is, since it holds other files")
	}
}

// linksInto reports whether the symlink at link leads into dir, a
// relative link read from the directory it really sits in.
func linksInto(link, dir string) bool {
	target, err := os.Readlink(link)
	if err != nil {
		return false
	}
	if !filepath.IsAbs(target) {
		target = filepath.Join(canonicalPath(filepath.Dir(link)), target)
	}
	return inside(filepath.Clean(target), dir) || inside(filepath.Clean(target), canonicalPath(dir))
}

// worktreeAdmin is the git directory the .git file of the worktree wt
// names, its registration in the store; "" when there is none.
func worktreeAdmin(wt string) string {
	b, err := os.ReadFile(filepath.Join(wt, ".git"))
	if err != nil {
		return ""
	}
	admin, ok := strings.CutPrefix(strings.TrimSpace(string(b)), "gitdir: ")
	if !ok {
		return ""
	}
	if !filepath.IsAbs(admin) {
		admin = filepath.Join(wt, admin)
	}
	if filepath.Base(filepath.Dir(admin)) != "worktrees" {
		return ""
	}
	return admin
}

// gitInProgress names the git command a worktree whose git directory is
// admin is in the middle of, "" for none.
func gitInProgress(admin string) string {
	if admin == "" {
		return ""
	}
	for _, c := range []struct{ file, what string }{
		{"MERGE_HEAD", "merge"},
		{"CHERRY_PICK_HEAD", "cherry-pick"},
		{"REVERT_HEAD", "revert"},
		{"rebase-merge", "rebase"},
		{"rebase-apply", "rebase"},
	} {
		if lexists(filepath.Join(admin, c.file)) {
			return c.what
		}
	}
	return ""
}
