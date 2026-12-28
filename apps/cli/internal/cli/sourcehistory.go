package cli

import (
	"context"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
	"github.com/grundmanise/agentx/apps/cli/internal/treeid"
)

// sourceHistory lists the commits of its source's branch that changed the
// folder of the managed skill rec, newest first, as historyOf lists a hub
// skill's, the one that holds the version installed marked. It does so for
// a source this machine can write to, and starts at the folder's place now:
// no rename is followed. With fetch, the history is fetched first, see
// source.FetchHistory, and one that cannot be is a warning; without it, or
// then, the commits this machine holds are listed. ok is false when there
// are none to list.
func (inv *invocation) sourceHistory(ctx context.Context, rec lineage.Record, name string, fetch bool) (ok bool, err error) {
	s, err := inv.loadSettings()
	if err != nil {
		return false, err
	}
	i := s.FindSource(rec.Import.Source)
	if i < 0 || s.Sources[i].AccessName() != home.AccessWritable {
		return false, nil
	}
	src := source.Source{URL: s.Sources[i].URL, Ref: s.Sources[i].Pin}
	repo, id := inv.sourceRepo(src.URL), src.ID()
	refs := []string{source.HistoryRef(id), source.Ref(id)}
	if fetch {
		if err := source.FetchHistory(ctx, inv.git, repo, src); err != nil {
			if ctx.Err() != nil {
				return false, err
			}
			inv.out.warn(sourceFailure(err, src).Error())
		} else {
			refs = refs[:1] // the last fetch may hold commits the branch dropped since
		}
	}
	if !source.HoldsHistory(ctx, inv.git, repo, id) {
		return false, nil
	}
	path := rec.Import.Path
	log := func(args ...string) (string, error) {
		if path != "" {
			args = append(args, "--", ":(literal)"+path)
		}
		return inv.git.Isolated(ctx, repo, append([]string{"log", "--no-renames"}, args...)...)
	}
	out, err := log(append([]string{"--diff-merges=first-parent", "--root", "--name-status", "-z", historyFormat}, refs...)...)
	if err != nil {
		return false, storeFailure(err)
	}
	commits, err := parseForkLog(out)
	if err != nil {
		return false, storeFailure(err)
	}
	if len(commits) == 0 {
		return false, nil
	}
	installs, err := home.LoadInstalls(inv.dirs.Home)
	if err != nil {
		return false, err
	}
	// The commit recorded for the version installed is the source's tip of
	// that time: the version is of the last commit up to it that changed
	// the folder. One the branch dropped marks nothing.
	installed := ""
	if at := inv.sourceCommitOf(ctx, rec, installs); at != "" {
		if installed, err = log("-1", "--format=%H", at); err != nil {
			inv.out.debugf("the commit %s was installed at cannot be read: %v", name, err)
		}
	}
	inv.reportHistory(name, path, installed, commits)
	return true, nil
}

// sourceVersion is the version of the managed skill rec at the commit arg
// names, one 'agentx skill history' lists: an import commit of the store, a
// version this machine held, or a commit of the source, whose version is
// written as an install writes it, its files fetched when this machine
// lacks them, onto a staging ref that holds it until drop.
func (inv *invocation) sourceVersion(ctx context.Context, gitDir string, rec lineage.Record, name, arg string) (v version, id string, drop func(), err error) {
	url, dir := rec.Import.Source, rec.Import.Dir()
	repo := inv.sourceRepo(url)
	c, err := inv.resolveForkCommit(ctx, forkSite{name: name, gitDir: gitDir, dir: dir}, arg)
	switch {
	case err == nil:
		return c.version(), c.id, func() {}, nil
	case source.HasRepo(inv.dirs.Home, source.ID(url)):
		c, err = inv.resolveForkCommit(ctx, forkSite{name: name, gitDir: repo, dir: rec.Import.Path}, arg)
	}
	if err != nil {
		return version{}, "", nil, err
	}
	src := source.Source{URL: url}
	versions, missing, err := inv.listVersions(ctx, repo, src, c.id, []source.Skill{{Subpath: rec.Import.Path, Name: name, Tree: c.sub}})
	if err != nil {
		return version{}, "", nil, err
	}
	if f := inv.importable(versions[0], src); f != nil {
		return version{}, "", nil, f
	}
	var refused *failure
	ready, err := inv.fillVersions(ctx, repo, src, versions, missing, func(_ *imported, f *failure) { refused = f })
	switch {
	case err != nil:
		return version{}, "", nil, err
	case refused != nil:
		return version{}, "", nil, refused
	}
	run := lineage.NewRun()
	if err := inv.writeVersions(ctx, gitDir, run, ready); err != nil {
		return version{}, "", nil, err
	}
	imported := ready[0]
	return version{load: imported.commit + ":" + dir, holds: func(id string) bool { return treeid.Wrap(dir, id) == imported.tree }},
		c.id, func() { inv.dropImporting(ctx, gitDir, run, 1) }, nil
}
