package cli

import (
	"context"
	"path"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
	"github.com/grundmanise/agentx/apps/cli/internal/treeid"
)

// The first publish of a skill made on this machine to a source adds one
// commit to the branch of that source, which holds the skill in
// skills/<name>, see sharedPublish. From then on the skill is a managed
// skill of the source: its branch in the store gives way to an import
// branch, and its sets follow it to its new id, in one journaled mutation.
// Its skill folder stays where it is and is not written to.

// publishFolder is the folder of a source a first publish puts skills in.
const publishFolder = "skills"

// publishTarget is the source a first publish goes to: the one arg names,
// or the Default when arg is empty, ok false when the user picked none.
func (inv *invocation) publishTarget(ctx context.Context, arg string) (entry home.Source, ok bool, err error) {
	if arg == "" {
		s, err := inv.loadSettings()
		if err != nil {
			return entry, false, err
		}
		entry, ok = s.DefaultSource()
		return entry, ok, nil
	}
	src, entry, err := inv.findSource(ctx, arg)
	switch {
	case err != nil:
		return entry, false, err
	case entry.Hub:
		return entry, false, fail(exitUsage, shownURL(entry.URL)+" is the hub, not a source", "")
	case src.Subpath != "":
		return entry, false, fail(exitUsage, "--to takes a whole source, not a folder in it", "")
	case src.Ref != "" && src.Ref != entry.Pin:
		return entry, false, pinMismatch(src, entry)
	}
	return entry, true, nil
}

// publishFirst publishes the skill called name, which this machine alone
// holds, to the source entry.
func (inv *invocation) publishFirst(ctx context.Context, name string, entry home.Source, message string) error {
	if err := inv.finishJournals(ctx); err != nil {
		return err
	}
	p := &sharedPublish{name: name, message: strings.TrimSpace(message), gitDir: gitx.StorePath(inv.dirs.Home), entry: entry, first: true}
	records, err := inv.forkRecords(ctx, p.gitDir)
	if err != nil {
		return err
	}
	rec, ok := records[name]
	switch {
	case !ok:
		return inv.noLibrarySkill(name)
	case rec.Kind != lineage.KindFork: // a journal finished above published it
		return publishedAlready(name, rec)
	}
	if rec.Fork != nil && rec.Fork.Base != "" {
		return fail(exitRefused, sanitised(name)+" is a fork of a skill of "+shownURL(rec.Fork.Import.Source)+", and a source cannot record that yet, so it was not published", "")
	}
	site, err := inv.forkSiteOf(ctx, p.gitDir, rec)
	if err != nil {
		return err
	}
	tree, err := inv.readLibraryTree(site.libPath)
	if err != nil {
		return err
	}
	// The identity and the user's core.excludesFile come in one read of
	// their configuration, before git reads the skill folder.
	config := inv.git.ReadUserConfig(ctx, p.gitDir)
	inv.excludes.Do(func() { inv.excludesPath = config.ExcludesFile })
	p.ident = config.Ident.Sanitised()
	if f := sharedPublishRefusal(sharedPublishState{name: name, held: true, readable: true, added: true, url: entry.URL,
		pending: inv.mergePending(name), unrecordable: tree.Unrecordable, libPath: site.folder, ident: p.ident}); f != nil {
		return f
	}
	j, err := inv.judgeSite(ctx, site, false)
	if err != nil {
		return err
	}
	if p.written = j.written; j.clean {
		p.written = site.sub
	}
	p.rec = rec
	p.rec.Import = lineage.Import{Source: entry.URL, Path: path.Join(publishFolder, name)}
	if f := inv.judgeShared(ctx, p); f != nil {
		return inv.reportShared(ctx, p, outcomeOf(f), f)
	}
	return inv.pushShared(ctx, p)
}

// publishedAlready refuses --to for a skill that has a source.
func publishedAlready(name string, rec lineage.Record) error {
	return fail(exitUsage, sanitised(name)+" is published to "+shownURL(rec.Import.Source)+" already, so it takes no --to", "")
}

// judgeFirst fetches the source and refuses a name it already holds, or a
// place in it that is taken, then writes the commit to push. A source that
// holds the very files under that name took them from a run that stopped
// after its push, and is left with nothing to push.
func (inv *invocation) judgeFirst(ctx context.Context, p *sharedPublish) *failure {
	src := source.Source{URL: p.entry.URL, Ref: p.entry.Pin}
	if f := inv.fetchToPublish(ctx, p, src); f != nil {
		return f
	}
	listing, err := source.List(ctx, inv.git, p.repo, src)
	if err != nil {
		return inv.sharedFailure(sourceFailure(err, src))
	}
	for _, sk := range listing.Skills {
		if source.SkillDir(src.URL, sk.Subpath) != p.name {
			continue
		}
		versions, _, err := inv.listVersions(ctx, p.repo, src, p.tip, []source.Skill{sk})
		if err != nil {
			return inv.sharedFailure(err)
		}
		if versions[0].version().ImportTree() != treeid.Wrap(p.name, p.written) {
			return refuse(exitRefused, shownURL(src.URL)+" already holds a skill called "+p.name+", so yours was not published", "")
		}
		p.commit, p.rec.Import.Path = p.tip, sk.Subpath
		return inv.importShared(ctx, p, src, p.tip)
	}
	for _, at := range []string{publishFolder, p.rec.Import.Path} {
		kind, err := inv.entryKind(ctx, p.repo, p.tip, at)
		if err != nil {
			return inv.sharedFailure(storeFailure(err))
		}
		if kind != "" && (at != publishFolder || kind != "tree") {
			return refuse(exitRefused, shownURL(src.URL)+" already holds something else at "+quotedPath(at)+", so "+p.name+" was not published", "")
		}
	}
	if f := inv.branchToPublish(ctx, p, src); f != nil {
		return f
	}
	return inv.writeShared(ctx, p, src)
}

// entryKind is what git calls the entry commit holds at the path at, tree or
// blob, and "" when it holds none.
func (inv *invocation) entryKind(ctx context.Context, gitDir, commit, at string) (string, error) {
	out, err := inv.git.Isolated(ctx, gitDir, "ls-tree", "-z", commit, "--", at)
	if err != nil {
		return "", err
	}
	meta, _, _ := strings.Cut(out, "\t")
	if fields := strings.Fields(meta); len(fields) == 3 {
		return fields[1], nil
	}
	return "", nil
}

// stageFirstPublish makes the skill of p a managed skill of the source it was
// published to: its branch goes, its import branch starts at the version
// published, and its sets follow it to its new id.
func (inv *invocation) stageFirstPublish(m *home.Mutation, p *sharedPublish) {
	m.Ref(p.gitDir, lineage.ForkRef(p.name), p.rec.Commit, "")
	m.Ref(p.gitDir, lineage.ManagedRef(p.name), "", p.imp)
	inv.moveInSets(m, []home.SetMove{{
		From: scan.HubSkillID(p.name),
		To:   home.SetSkill{ID: scan.SourceSkillID(p.rec.Import.Source, p.rec.Import.Dir()), Name: p.name},
	}})
}

// recordFirstPublish notes, once stageFirstPublish is applied, that the skill is its
// source's now, and moves the source's own ref to the commit published, so
// that the source lists the skill before its next fetch.
func (inv *invocation) recordFirstPublish(p *sharedPublish) {
	url := p.rec.Import.Source
	in := home.SourceInstall(p.name, url, p.rec.Import.Dir())
	in.SourceCommit = p.commit
	in.Hash, _ = scan.ContentHashAt(inv.libraryPath(p.name))
	inv.recordInstalls([]home.Install{in}, []home.Install{home.HubInstall(p.name)})
	if p.commit == p.tip {
		return
	}
	if _, err := inv.git.Isolated(context.Background(), p.repo, "update-ref", source.Ref(source.ID(url)), p.commit, p.tip); err != nil {
		inv.out.debugf("the ref of %s stays where it was fetched: %v", url, err)
	}
}
