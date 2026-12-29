package cli

import (
	"context"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
)

// A fork published to a source keeps following its upstream, which a file
// in its folder names, see lineage.UpstreamFile, on every machine that can
// write to that source. An update check pins the upstream's newer version
// beside the candidate of the skill's own source, and an update merges it
// into the skill's folder once the skill is up to date with its source. The
// result is an edit, which a publish takes to the source as any other.

// followUpstreams reads into every managed skill of records the upstream it
// follows: what its folder names, when this machine can write to the
// skill's source.
func (inv *invocation) followUpstreams(records map[string]lineage.Record) error {
	s, err := inv.loadSettings()
	if err != nil {
		return err
	}
	writable := map[string]bool{}
	for _, src := range sharedSources(s.Sources) {
		writable[src.URL] = src.Access == home.AccessWritable
	}
	for name, rec := range records {
		if rec.Kind != lineage.KindManaged || !writable[rec.Import.Source] {
			continue
		}
		b, err := os.ReadFile(filepath.Join(inv.libraryPath(name), lineage.UpstreamFile))
		if err != nil {
			continue
		}
		if u, ok := lineage.ParseUpstream(b); ok {
			rec.Upstream = &u
			records[name] = rec
		}
	}
	return nil
}

// followers are the published forks an update check compares with their
// upstream, by the canonical URL of the upstream's source, each source's by
// name. As for a fork not yet published, an upstream whose source is not on
// this machine is not checked.
func (inv *invocation) followers(records map[string]lineage.Record, s home.Settings) map[string][]lineage.Record {
	added := sourceURLs(s)
	bySource := map[string][]lineage.Record{}
	for _, rec := range records {
		if rec.Upstream != nil && rec.UpstreamRemoved == "" && added[rec.Upstream.Source] && inv.holdsSkill(rec.Name) {
			bySource[rec.Upstream.Source] = append(bySource[rec.Upstream.Source], rec)
		}
	}
	for _, recs := range bySource {
		sort.Slice(recs, func(i, j int) bool { return recs[i].Name < recs[j].Name })
	}
	return bySource
}

// upstreamFinding is what a check found for one published fork in its
// upstream: update, nil when the upstream has no newer version than the one
// the fork last took in.
type upstreamFinding struct {
	name     string
	upstream lineage.Upstream
	update   *lineage.UpstreamUpdate
}

// compareUpstreams compares each fork of recs with its upstream in the
// commit a fetch brought. A fork whose upstream cannot be compared costs
// the check a warning alone, and keeps the update found before.
func (c *checkRun) compareUpstreams(ctx context.Context, res source.Result, recs []lineage.Record) {
	for _, rec := range recs {
		update, f := c.inv.findUpstreamUpdate(ctx, c.gitDir, res, rec)
		if f != nil {
			c.notes = append(c.notes, sanitised(rec.Name)+" could not be compared with the skill it was forked from: "+f.message)
			continue
		}
		c.upstreams = append(c.upstreams, upstreamFinding{name: rec.Name, upstream: *rec.Upstream, update: update})
	}
}

// findUpstreamUpdate is the update the fetched commit of res holds for the
// published fork rec, nil when it holds the version the fork last took in,
// or no longer holds the skill. Only an update not found before fetches the
// commit that version was taken at, which the merge needs as its base.
func (inv *invocation) findUpstreamUpdate(ctx context.Context, gitDir string, res source.Result, rec lineage.Record) (*lineage.UpstreamUpdate, *failure) {
	was, src, tip := *rec.Upstream, res.Source, res.Listing.Commit
	sk, ok := sourceSkill(res.Listing, was.Import())
	if !ok || tip == was.Commit {
		return nil, nil
	}
	next, f := inv.versionAt(ctx, src, tip, sk)
	if f != nil || next.imp.Hash == was.Hash {
		return nil, f
	}
	if found, ok := rec.UpstreamCandidate(); ok && found.Next.Import() == next.imp {
		return &found, nil
	}
	repo := inv.sourceRepo(src.URL)
	drop, err := source.FetchCommits(ctx, inv.git, repo, src, []string{was.Commit})
	if err != nil {
		return nil, inv.sharedFailure(sourceFailure(err, src))
	}
	defer drop()
	tree, err := inv.subtree(ctx, repo, was.Commit, was.Path)
	if err != nil {
		return nil, inv.sharedFailure(storeFailure(err))
	}
	if tree == "" {
		return nil, refuse(exitRefused, "commit "+short(was.Commit)+" of "+shownURL(src.URL)+" does not hold it", "")
	}
	base, f := inv.versionAt(ctx, src, was.Commit, source.Skill{Subpath: was.Path, Name: rec.Name, Tree: tree})
	if f != nil {
		return nil, f
	}
	run := lineage.NewRun()
	if err := inv.writeVersions(ctx, gitDir, run, []*imported{base, next}); err != nil {
		return nil, inv.sharedFailure(err)
	}
	defer inv.dropImporting(ctx, gitDir, run, 2)
	now := lineage.Upstream{Source: src.URL, Path: sk.Subpath, Commit: tip, Hash: next.imp.Hash}
	update, err := lineage.WriteUpstream(ctx, inv.git, gitDir, rec.Import.Dir(), was, now, base.commit, next.commit)
	if err != nil {
		return nil, inv.sharedFailure(storeFailure(err))
	}
	return &update, nil
}

// versionAt reads the version of the skill sk the commit at of src holds,
// as an install reads it.
func (inv *invocation) versionAt(ctx context.Context, src source.Source, at string, sk source.Skill) (*imported, *failure) {
	repo := inv.sourceRepo(src.URL)
	versions, missing, err := inv.listVersions(ctx, repo, src, at, []source.Skill{sk})
	if err != nil {
		return nil, inv.sharedFailure(err)
	}
	if f := inv.importable(versions[0], src); f != nil {
		return nil, f
	}
	var refused *failure
	if _, err := inv.fillVersions(ctx, repo, src, versions, missing, func(_ *imported, f *failure) { refused = f }); err != nil {
		return nil, inv.sharedFailure(err)
	}
	return versions[0], refused
}

// stageUpstreams records, under the lock, what a check found for published
// forks. live is the lineage read again under it: a fork whose folder names
// another version by now gets nothing.
func stageUpstreams(m *home.Mutation, gitDir string, live map[string]lineage.Record, found []upstreamFinding) {
	for _, fd := range found {
		rec, ok := live[fd.name]
		if !ok || rec.Upstream == nil || *rec.Upstream != fd.upstream {
			continue
		}
		held := rec.UpstreamCommit()
		rec.UpstreamUpdate = fd.update
		if set := rec.UpstreamCommit(); set != held {
			m.Ref(gitDir, lineage.UpstreamRef(fd.name), held, set)
		}
		live[fd.name] = rec
	}
}

// describeUpstreams is the update_available event of each fork of found
// that has an update from its upstream in live.
func (inv *invocation) describeUpstreams(ctx context.Context, gitDir string, live map[string]lineage.Record, found []upstreamFinding) ([]updateAvailableEvent, error) {
	var events []updateAvailableEvent
	for _, fd := range found {
		rec := live[fd.name]
		u, ok := rec.UpstreamCandidate()
		if !ok {
			continue
		}
		files, err := inv.upstreamDiff(ctx, gitDir, rec, u)
		if err != nil {
			return nil, err
		}
		ev := updateAvailableEvent{
			event: newEvent("update_available"), Name: rec.Name, SourceHash: u.Base.Hash,
			Candidate: u.Commit, CandidateHash: u.Next.Hash, Files: []changedFile{},
		}
		ev.Kind, ev.Source, ev.Subpath, ev.Upstream, ev.UpstreamSubpath = skillOrigin(rec, "")
		for _, file := range files {
			ev.Files = append(ev.Files, changedFile{Path: file.path, Status: file.status})
		}
		events = append(events, ev)
	}
	return events, nil
}

// upstreamDiff is what the upstream update u of the published fork rec
// changes, the file that names the upstream left out, as it is no change of
// the upstream's.
func (inv *invocation) upstreamDiff(ctx context.Context, gitDir string, rec lineage.Record, u lineage.UpstreamUpdate) ([]fileDiff, error) {
	dir := rec.Import.Dir()
	files, err := diffTrees(ctx, inv.git, gitDir, u.Parent+":"+dir, u.Commit+":"+dir)
	if err != nil {
		return nil, storeFailure(err)
	}
	return slices.DeleteFunc(files, func(f fileDiff) bool { return f.path == lineage.UpstreamFile }), nil
}

// mergeUpstream readies u, the update of a published fork from its
// upstream, for the merge every update of an edited skill goes through, see
// updateRun.merge: the folder is merged whether or not it was edited.
func (inv *invocation) mergeUpstream(ctx context.Context, gitDir string, u *updating) *failure {
	u.edited = true
	if u.written != "" {
		return nil
	}
	tree, err := inv.git.Isolated(ctx, gitDir, "rev-parse", "--verify", u.rec.Commit+":"+u.rec.Import.Dir())
	if err != nil {
		return failureOf(storeFailure(err))
	}
	u.written = strings.TrimSpace(tree)
	return nil
}

// mergesUpstream reports whether the merge pending in the checkout at path
// for a skill merges its upstream, false for one git cannot read.
func (inv *invocation) mergesUpstream(ctx context.Context, gitDir, path string) bool {
	s, err := inv.readMerge(ctx, path)
	if err != nil || s.theirs == "" {
		return false
	}
	_, ok, err := lineage.ReadUpstream(ctx, inv.git, gitDir, s.theirs)
	return err == nil && ok
}

// takeUpstreams merges the upstream's update into each published fork the
// run just updated from its own source, which comes first.
func (r *updateRun) takeUpstreams(ctx context.Context, sources map[string]bool) error {
	inv, own := r.inv, r.applied
	if !slices.ContainsFunc(own, func(u *updating) bool { return u.upstream == nil && u.rec.UpstreamUpdate != nil }) {
		return nil
	}
	records, err := inv.listLineage(ctx, r.gitDir)
	if err != nil {
		return storeFailure(err)
	}
	r.ready, r.applied = nil, nil
	for _, done := range own {
		rec := records[done.name]
		if _, ok := rec.UpstreamCandidate(); !ok || done.upstream != nil {
			continue
		}
		lib, held := librarySkill(inv.dirs.Library, done.name)
		switch u, f := inv.judgeUpdate(ctx, r.gitDir, done.name, rec, true, lib, held, sources); {
		case f != nil:
			r.drop(done.name, f)
		case u != nil:
			r.ready = append(r.ready, u)
		}
	}
	if err := r.read(ctx); err != nil {
		return err
	}
	if len(r.ready) > 0 {
		if err := r.apply(ctx); err != nil {
			return err
		}
	}
	for _, done := range own { // a skill updated twice is reported once
		if !slices.ContainsFunc(r.applied, func(u *updating) bool { return u.name == done.name }) {
			r.applied = append(r.applied, done)
		}
	}
	return nil
}

// addUpstream makes the first publish p of a fork whose base version is
// base name its upstream, in a file the published folder holds.
func (inv *invocation) addUpstream(ctx context.Context, p *sharedPublish, base lineage.Record) error {
	installs, err := home.LoadInstalls(inv.dirs.Home)
	if err != nil {
		inv.out.debugf("no source commit is read from the installs file: %v", err)
	}
	from := base.Import
	commit := inv.sourceCommitOf(ctx, base, installs)
	if commit == "" {
		return fail(exitRefused, sanitised(p.name)+" is behind "+shownURL(from.Source)+", which it was forked from, so it was not published: update it first", "")
	}
	p.upstream = &lineage.Upstream{Source: from.Source, Path: from.Path, Commit: commit, Hash: from.Hash}
	p.unnamed = p.written
	p.written, err = inv.git.EditTree(ctx, p.gitDir, p.unnamed, []gitx.TreeEdit{{Path: lineage.UpstreamFile, Mode: source.FileMode, Content: p.upstream.File()}})
	if err != nil {
		return storeFailure(err)
	}
	return nil
}

// stageUpstreamFile puts the file that names the upstream of the fork p
// published into its skill folder, and into each copy that holds what the
// folder held, so that all of them hold the version published.
func (inv *invocation) stageUpstreamFile(ctx context.Context, m *home.Mutation, p *sharedPublish) error {
	folder, ok := skillFolder(inv.libraryPath(p.name))
	if p.upstream == nil || !ok {
		return nil
	}
	if err := m.ReplaceFileIn(folder, lineage.UpstreamFile, p.upstream.File()); err != nil {
		return libraryFailure(folder, err)
	}
	edit, err := inv.beginSettings()
	if err != nil {
		return err
	}
	copies := edit.copiesOf(p.name)
	if len(copies) == 0 {
		return nil
	}
	laid, lay, err := inv.forkLayout(ctx, p.gitDir, p.imp, p.rec.Import.Dir())
	if err != nil {
		return storeFailure(err)
	}
	var done placements
	inv.refreshCopies(ctx, m, p.gitDir, p.name, laid, []version{treeVersion(p.unnamed)}, lay, copies, &done)
	return nil
}
