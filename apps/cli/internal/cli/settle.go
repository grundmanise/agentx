package cli

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
)

// settleMerge readies the merge pending for the skill called name, under
// the lock, for the update that runs right after: with theirs false, it
// takes every file of the checkout as the user left it, as 'git add -A'
// in the checkout does, once no file that conflicted still holds a
// conflict marker, and the update applies the merge as it applies one
// resolved with git, see judgePending and judgeForkCompletion. With theirs
// true, a skill of a shared source gives the merge up, its checkout
// removed unread as --abort removes it, and the update replaces the
// library directory with the update, its edits dropped; a fork's checkout,
// and that of a published fork's merge with its upstream,
// is set to MERGE_HEAD's tree, so its merge resolves to the update. The
// library directory, every placement and every branch stay as they are
// until the update.
func (inv *invocation) settleMerge(ctx context.Context, name string, theirs bool, keep map[string]side) error {
	gitDir, _, err := gitx.CheckStore(ctx, inv.git, inv.dirs.Home)
	if err != nil {
		return storeFailure(err)
	}
	err = home.Mutate(ctx, inv.dirs.Home, inv.refs(ctx), func() error {
		if !inv.mergePending(name) {
			return refuse(exitRefused, sanitised(name)+" has no merge pending",
				"a merge is left pending by '"+skillCommand("update", name)+"' when your edits conflict with the update; run 'agentx skill list' to see which skills have one")
		}
		path := inv.checkoutPath(name)
		if !theirs {
			return inv.takeResolved(ctx, gitDir, name, path, keep)
		}
		values, err := inv.git.Refs(ctx).RefValues(gitDir, []string{lineage.ForkRef(name)})
		if err != nil {
			return storeFailure(err)
		}
		if values[lineage.ForkRef(name)] != "" || inv.mergesUpstream(ctx, gitDir, path) {
			return inv.takeTheirs(ctx, name, path)
		}
		inv.leaveCheckout(path)
		if err := inv.git.RemoveCheckout(ctx, gitDir, path); err != nil {
			return storeFailure(err)
		}
		inv.dropEdits = name
		return nil
	})
	if err != nil {
		return mutationFailure(err)
	}
	return nil
}

// side is which version of a file --keep-local and --keep-remote take:
// the library directory's or the update's.
type side int

const (
	sideMine side = iota
	sideTheirs
)

// keeps is the side each file named takes: mine for the paths of
// --keep-local, theirs for those of --keep-remote, theirs winning for a
// path given to both. Pure.
func keeps(local, remote []string) map[string]side {
	keep := map[string]side{}
	for _, p := range local {
		keep[p] = sideMine
	}
	for _, p := range remote {
		keep[p] = sideTheirs
	}
	return keep
}

// keepCommands are the git commands, by the file's path in the checkout at
// path of the merge pending for the skill called name, that set each file
// of keep, by its path relative to the skill's directory, to the version
// of the side it is given, or delete it when that side has none: a file
// left to resolve from its stage, one the update changes that merged on
// its own, see mergedFiles, from that side's commit. Any other path is
// refused. Nothing is written.
func (inv *invocation) keepCommands(ctx context.Context, gitDir, name, path string, keep map[string]side) (map[string][]string, error) {
	if len(keep) == 0 {
		return nil, nil
	}
	_, rec, _, err := inv.hubRecord(ctx, name)
	if err != nil {
		return nil, err
	}
	dir := rec.Import.Dir()
	if rec.Kind == lineage.KindFork {
		if dir, _, err = inv.forkDir(ctx, gitDir, rec); err != nil {
			return nil, storeFailure(err)
		}
	}
	s, err := inv.readPending(ctx, rec, path)
	if err != nil {
		return nil, mergeFolderFailure(name, path, err)
	}
	files, err := conflictFiles(s.unmerged, dir)
	if err != nil {
		return nil, storeFailure(err)
	}
	m, err := pendingMergeOf(ctx, inv.git, gitDir, rec, s)
	if err != nil {
		return nil, storeFailure(err)
	}
	merged, err := mergedFiles(ctx, inv.git, gitDir, dir, m, files)
	if err != nil {
		return nil, storeFailure(err)
	}
	unmerged := map[string]bool{}
	byPath := map[string]conflictFile{}
	for _, f := range files {
		unmerged[f.Path] = true
		byPath[f.Path] = f
	}
	for _, f := range merged {
		byPath[f.Path] = f
	}
	commands := map[string][]string{}
	for p, k := range keep {
		f, ok := byPath[p]
		if !ok {
			return nil, refuse(exitRefused, p+" is not a file the update of "+sanitised(name)+" changes",
				"run 'agentx skill show "+name+"' to list the files of the merge")
		}
		full := dir + "/" + p
		blob, commit, stage := f.Mine, s.mine, "--ours"
		if k == sideTheirs {
			blob, commit, stage = f.Theirs, s.theirs, "--theirs"
		}
		switch {
		case blob == nil:
			commands[full] = []string{"--literal-pathspecs", "rm", "--quiet", "--force", "--ignore-unmatch", "--", full}
		case unmerged[p]:
			commands[full] = []string{"--literal-pathspecs", "checkout", stage, "--", full}
		default:
			commands[full] = []string{"--literal-pathspecs", "checkout", commit, "--", full}
		}
	}
	return commands, nil
}

// readPending reads the merge in the checkout at path for the skill whose
// branch is rec: a fork's as readForkMerge reads it, since its tip may be
// a merge an earlier update committed, and a managed skill's as readMerge
// reads it.
func (inv *invocation) readPending(ctx context.Context, rec lineage.Record, path string) (pendingState, error) {
	if rec.Kind != lineage.KindFork {
		return inv.readMerge(ctx, path)
	}
	p, err := inv.readForkMerge(ctx, path)
	return pendingState{mine: p.mine, theirs: p.theirs, unmerged: p.unmerged, tree: p.tree}, err
}

// takeTheirs sets the checkout at path of the merge pending for the skill
// called name to the update it merges, MERGE_HEAD, in its index and its
// work tree, every edit dropped. A merge already committed in the checkout
// has no MERGE_HEAD, and is refused.
func (inv *invocation) takeTheirs(ctx context.Context, name, path string) error {
	paths, err := inv.gitPaths(ctx, path, "MERGE_HEAD")
	if err != nil {
		return mergeFolderFailure(name, path, err)
	}
	b, err := os.ReadFile(paths[0])
	if errors.Is(err, fs.ErrNotExist) {
		return refuse(exitRefused, "the merge of "+sanitised(name)+" was already committed in "+quotedPath(path)+", so the update cannot replace it",
			"run '"+skillCommand("update", name)+"' to apply the merge as committed, or '"+skillCommand("update", name, "--abort")+"' to give it up")
	}
	if err != nil {
		return err
	}
	if _, err := inv.git.InCheckout(ctx, path, "read-tree", "--reset", "-u", strings.TrimSpace(string(b))); err != nil {
		return mergeFolderFailure(name, path, err)
	}
	return nil
}

// takeResolved stages every file of the checkout at path of the merge
// pending for the skill called name as the user left it, once no file
// still unmerged holds a conflict marker git wrote, each file of keep
// first set to the side it is given, see keepCommands: a marker left in is
// a merge not finished, which would reach every agent the skill is placed
// for. A file of keep is not looked at for markers, and nothing is written
// while another holds one. A merge with nothing left unmerged and no file
// to keep, staged or committed with git, is left as it is.
func (inv *invocation) takeResolved(ctx context.Context, gitDir, name, path string, keep map[string]side) error {
	s, err := inv.readMerge(ctx, path)
	if err != nil {
		return mergeFolderFailure(name, path, err)
	}
	if len(s.unmerged) == 0 && len(keep) == 0 {
		return nil
	}
	commands, err := inv.keepCommands(ctx, gitDir, name, path, keep)
	if err != nil {
		return err
	}
	size, err := conflictMarkerSize(ctx, inv.git, gitDir, s.unmerged)
	if err != nil {
		return storeFailure(err)
	}
	for _, p := range unmergedPaths(s.unmerged) {
		if _, kept := commands[p]; kept {
			continue
		}
		body, err := os.ReadFile(filepath.Join(path, filepath.FromSlash(p)))
		if errors.Is(err, fs.ErrNotExist) {
			continue // deleted: the deletion is the resolution
		}
		if err != nil {
			return err
		}
		if holdsMarker(string(body), size) {
			file := filepath.Join(path, filepath.FromSlash(p))
			return refuse(exitPendingMerge, "failed to update the skill: "+quotedPath(file)+" still holds a conflict marker",
				"edit the file until no conflict marker is left, then run '"+skillCommand("update", name, "--continue")+"' again")
		}
	}
	paths := make([]string, 0, len(commands))
	for p := range commands {
		paths = append(paths, p)
	}
	sort.Strings(paths)
	for _, p := range paths {
		if _, err := inv.git.InCheckout(ctx, path, commands[p]...); err != nil {
			return mergeFolderFailure(name, path, err)
		}
	}
	if _, err := inv.git.InCheckout(ctx, path, "add", "-A"); err != nil {
		return mergeFolderFailure(name, path, err)
	}
	return nil
}

// unmergedPaths are the paths of stages as ls-files -u lists them,
// "<mode> <blob> <stage>\t<path>" each, a path's stages together, each
// path once. Pure.
func unmergedPaths(stages []string) []string {
	var paths []string
	for _, entry := range stages {
		_, p, ok := strings.Cut(entry, "\t")
		if ok && (len(paths) == 0 || paths[len(paths)-1] != p) {
			paths = append(paths, p)
		}
	}
	return paths
}

// holdsMarker reports whether a line of body opens or closes a conflict
// git wrote with markers size long: a run of exactly size '<' or '>', alone
// or followed by a space and the side's label. The middle markers, '|' and '=', are left out, since
// a line of '=' of that length is also a Markdown heading's underline. The
// markers are sized so that no line of the versions merged reads as one,
// see markerSize. Pure.
func holdsMarker(body string, size int) bool {
	for _, line := range strings.Split(strings.ReplaceAll(body, "\r\n", "\n"), "\n") {
		for _, c := range []string{"<", ">"} {
			marker := strings.Repeat(c, size)
			if line == marker || strings.HasPrefix(line, marker+" ") {
				return true
			}
		}
	}
	return false
}
