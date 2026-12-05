package cli

import (
	"context"
	"path"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/treeid"
)

// olderCopy tells, for a skill an import installs, a folder another tool
// left in an agent client's own skills directory at a version the source
// has since moved on from, from one the user made or edited. The other
// tool copied the skill there when it installed it, and an import installs
// the version the source holds now, so a copy of the version that tool
// installed differs from it, and that is the usual case and not the
// exception: nobody imports on the day the source last changed.
//
// A folder is an older copy when it holds nothing the source never had:
//
//   - its tree, as git would record it, with or without the files an
//     operating system leaves, is a tree the store holds, which is the
//     whole skill at some version, at whatever path the source kept it
//     then; or
//   - every file it holds is one the skill's directory in the source has
//     held at the same path, at some commit up to the one imported. That
//     covers a copy the other tool left files out of, which the Vercel
//     skills CLI does with metadata.json, and some of its versions with
//     README.md and names that start with _ or a dot.
//
// Replacing an older copy loses nothing of the user's: every file in it is
// in the source. A file the user deleted from it comes back, which is the
// one edit an older copy can hold. Every other edit, a file changed or
// added, makes the folder one the import leaves as it is.
//
// Nothing runs until a placement finds a folder that differs from the
// version, and the history of the skill's directory is read once per skill.
type olderCopy struct {
	ctx    context.Context
	inv    *invocation
	gitDir string
	v      *imported // the version: its import names the upstream commit and the skill's directory
	files  map[string]bool
	read   bool
}

// olderCopyOf is the check for the copies of v, read from gitDir.
func (inv *invocation) olderCopyOf(ctx context.Context, gitDir string, v *imported) *olderCopy {
	return &olderCopy{ctx: ctx, inv: inv, gitDir: gitDir, v: v}
}

// holds reports whether the folder at dir is an older copy of the skill. A
// folder it cannot read, or that holds what git cannot record, is not one.
func (o *olderCopy) holds(dir string) bool {
	tree, err := treeid.Read(dir)
	if err != nil || len(tree.Unrecordable) > 0 {
		return false
	}
	ids := []string{tree.ID}
	if !tree.Has(".gitignore") {
		ids = append(ids, tree.Without(home.IsSystemFile))
	}
	if o.storeHoldsTree(ids) {
		return true
	}
	known := o.history()
	if known == nil {
		return false
	}
	for _, b := range tree.Blobs {
		if home.IsSystemFile(path.Base(b.Path)) {
			continue
		}
		if !known[b.Path+"\x00"+b.OID] {
			return false
		}
	}
	return true
}

// storeHoldsTree reports whether the store holds a tree of one of ids. A
// partial clone holds every tree of what it fetched, and an isolated git
// never fetches one it lacks.
func (o *olderCopy) storeHoldsTree(ids []string) bool {
	out, err := o.inv.git.IsolatedInput(o.ctx, o.gitDir, strings.NewReader(strings.Join(ids, "\n")+"\n"), "cat-file", "--batch-check=%(objectname) %(objecttype)")
	if err != nil {
		return false
	}
	for _, line := range strings.Split(out, "\n") {
		if fields := strings.Fields(line); len(fields) == 2 && fields[1] == "tree" {
			return true
		}
	}
	return false
}

// history is every file the skill's directory has held up to the commit
// imported, as "<path below the directory>\x00<blob id>", read with one
// git log the first time it is asked for. nil when the store cannot say.
func (o *olderCopy) history() map[string]bool {
	if o.read {
		return o.files
	}
	o.read = true
	subpath := o.v.imp.Path
	args := []string{"log", "--raw", "-z", "--no-abbrev", "--no-renames", "--root", "--format=", o.v.imp.Commit}
	if subpath != "" {
		args = append(args, "--", subpath)
	}
	out, err := o.inv.git.Isolated(o.ctx, o.gitDir, args...)
	if err != nil {
		return nil
	}
	o.files = rawFiles(out, subpath)
	return o.files
}

// rawFiles reads the output of git log --raw -z: per changed path, a
// header ":<mode> <mode> <old> <new> <status>" and then the path, each
// ended by a NUL. Both blob ids count, the one a commit replaced and the one
// it wrote, each under the path below subpath.
func rawFiles(out, subpath string) map[string]bool {
	files := map[string]bool{}
	prefix := ""
	if subpath != "" {
		prefix = subpath + "/"
	}
	fields := strings.Split(out, "\x00")
	for i := 0; i+1 < len(fields); i++ {
		header := strings.TrimLeft(fields[i], "\n")
		if !strings.HasPrefix(header, ":") {
			continue
		}
		parts := strings.Fields(header)
		i++
		rel, ok := strings.CutPrefix(fields[i], prefix)
		if len(parts) < 5 || !ok {
			continue
		}
		for _, id := range parts[2:4] {
			if strings.Trim(id, "0") != "" {
				files[rel+"\x00"+id] = true
			}
		}
	}
	return files
}
