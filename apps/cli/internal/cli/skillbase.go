package cli

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
	"github.com/grundmanise/agentx/apps/cli/internal/treeid"
)

// hubRecord is the branch the store holds for the skill called
// name, read in the one for-each-ref a listing reads, and false when it
// holds none, as a store that does not exist yet holds none. A
// command that works on managed skills and forks alike reads it first, to
// tell which of the two it was given.
func (inv *invocation) hubRecord(ctx context.Context, name string) (string, lineage.Record, bool, error) {
	gitDir, exists, err := gitx.CheckStore(ctx, inv.git, inv.dirs.Home)
	if err != nil {
		return "", lineage.Record{}, false, storeFailure(err)
	}
	records := map[string]lineage.Record{}
	if exists {
		if records, err = inv.listLineage(ctx, gitDir); err != nil {
			return "", lineage.Record{}, false, storeFailure(fmt.Errorf("store %s: %w", gitDir, err))
		}
	}
	rec, ok := records[name]
	return gitDir, rec, ok, nil
}

// managedRefusal refuses a skill with no base version to read, rec being
// its branch and ok whether it has one, each for its own reason: an
// unmanaged skill has none, and a branch whose trailers agentx cannot read
// records none it can trust. Callers send a hub skill elsewhere
// first, since its versions are its own history.
func managedRefusal(name string, rec lineage.Record, ok bool) error {
	switch {
	case !ok:
		return fail(exitRefused, name+" is not managed by agentx, so it has no base version to compare with",
			"run 'agentx skill list' to see which skills are managed")
	case !rec.HasImport:
		return fail(exitRefused, fmt.Sprintf("the import branch %s records no version agentx can read", rec.Ref),
			"run 'agentx doctor' and check the store it names")
	}
	return nil
}

// notAForkRefusal refuses a flag that names one of a fork's commits, given
// for the skill called name, which has no commits of its own: a managed
// skill, ok being whether the store holds its branch, whose one
// version is its base, which skill diff compares with instead, or an
// unmanaged one.
func notAForkRefusal(name string, ok bool) error {
	if ok {
		return fail(exitRefused, sanitised(name)+" is not a skill of the hub, so it has no commit of its own to compare with",
			"run '"+skillCommand("diff", name)+"' to compare with its base version")
	}
	return fail(exitRefused, sanitised(name)+" is not a skill of the hub, so it has no commit to compare with",
		"import it first with '"+adoptCommand(name)+"'")
}

// readLibraryTree reads a library skill's directory as git would record it,
// refusing one this machine cannot read, as a library it cannot use is
// refused. The directory read is the real one, a library entry that is a
// symlink being read where it leads, as a scan reads it.
func (inv *invocation) readLibraryTree(lib string) (treeid.Tree, error) {
	real, err := filepath.EvalSymlinks(lib)
	if err != nil {
		return treeid.Tree{}, libraryFailure(inv.dirs.Library, err)
	}
	tree, err := treeid.Read(real)
	if err != nil {
		return treeid.Tree{}, libraryFailure(inv.dirs.Library, err)
	}
	return tree, nil
}

// withRootRepo is t, read from the directory dir, with a .git at dir's
// root, in any case, among what git cannot record: a directory replaced
// whole, as a managed skill's library directory or a copy is, would drop
// it, though treeid leaves it out without a word.
func withRootRepo(dir string, t treeid.Tree) (treeid.Tree, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return treeid.Tree{}, err
	}
	for _, e := range entries {
		if strings.EqualFold(e.Name(), ".git") {
			t.Unrecordable = append(slices.Clone(t.Unrecordable), e.Name())
			slices.Sort(t.Unrecordable)
		}
	}
	return t, nil
}

// baseBlobs are the object ids of what a base version's files and symlinks
// hold, the ones a command that lays the version out has to read.
func baseBlobs(base lineage.Base) []string {
	var ids []string
	for _, e := range base.Entries {
		if source.IsFileMode(e.Mode) || e.Mode == source.SymlinkMode {
			ids = append(ids, e.OID)
		}
	}
	return ids
}

// materialise lays a base version out under dest, which it creates: every
// directory, every file with the mode git records for it and every symlink,
// and nothing else. Every path is the store's own bytes, so each one
// is held to the rule a path of a source is held to before anything is
// written, as an install holds it.
func materialise(dest string, base lineage.Base, bodies map[string]string) error {
	for _, e := range base.Entries {
		if err := source.CheckPath(e.Path); err != nil {
			return err
		}
	}
	if err := os.MkdirAll(dest, 0o755); err != nil {
		return err
	}
	for _, e := range base.Entries {
		full := filepath.Join(dest, filepath.FromSlash(e.Path))
		if e.Mode == source.DirMode {
			if err := os.MkdirAll(full, 0o755); err != nil {
				return err
			}
			continue
		}
		body, ok := bodies[e.OID]
		if !ok {
			return fmt.Errorf("the store does not hold %s of the base version", e.Path)
		}
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			return err
		}
		switch {
		case e.Mode == source.SymlinkMode:
			if err := os.Symlink(body, full); err != nil {
				return err
			}
		case source.IsFileMode(e.Mode):
			mode := os.FileMode(0o644)
			if e.Mode == source.ExecutableMode {
				mode = 0o755
			}
			if err := writeSynced(full, []byte(body), mode); err != nil {
				return err
			}
		default:
			return fmt.Errorf("%s of the base version is neither a file, a directory nor a symlink", e.Path)
		}
	}
	return nil
}
