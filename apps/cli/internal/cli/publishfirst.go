package cli

import (
	"context"
	"path"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
	"github.com/grundmanise/agentx/apps/cli/internal/treeid"
)

// The first publish of a skill made on this machine to a source adds one
// commit to the branch of that source, which holds the skill in
// skills/<name>, see publishEdits. From then on the skill is a managed
// skill of the source: its branch in the store gives way to an import
// branch, and its sets follow it to its new id, in one journaled mutation.
// Its skill folder stays where it is, and only the first publish of a fork
// writes to it: the file that names the fork's upstream, see addUpstream.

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
	case src.Subpath != "":
		return entry, false, fail(exitUsage, "--to takes a whole source, not a folder in it", "")
	case src.Ref != "" && src.Ref != entry.Pin:
		return entry, false, pinMismatch(src, entry)
	}
	return entry, true, nil
}

// publishFirst publishes the skill p.rec records, which this machine alone
// holds, to the source entry.
func (inv *invocation) publishFirst(ctx context.Context, p *publishing, entry home.Source) error {
	name, rec := p.name, p.rec
	p.entry, p.first = entry, true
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
	if f := publishRefusal(publishState{name: name, done: p.done, held: true, readable: true, added: true, url: entry.URL,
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
	if base, ok := rec.ForkBase(); ok {
		if err := inv.addUpstream(ctx, p, base); err != nil {
			return err
		}
	}
	p.rec.Import = lineage.Import{Source: entry.URL, Path: path.Join(publishFolder, name)}
	if f := inv.judgePublish(ctx, p); f != nil {
		return inv.reportPublish(ctx, p, outcomeOf(f), f)
	}
	return inv.pushPublish(ctx, p)
}

// judgeFirst fetches the source and refuses a name it already holds, or a
// place in it that is taken, then writes the commit to push. A source that
// holds the very files under that name took them from a run that stopped
// after its push, and is left with nothing to push.
func (inv *invocation) judgeFirst(ctx context.Context, p *publishing) *failure {
	src := p.source()
	if f := inv.openSource(ctx, &p.sourceCommit); f != nil {
		return f
	}
	listing, err := source.List(ctx, inv.git, p.repo, src)
	if err != nil {
		return inv.publishFailure(sourceFailure(err, src))
	}
	for _, sk := range listing.Skills {
		dir := source.SkillDir(src.URL, sk.Subpath)
		if dir != p.name && sk.Name != p.name {
			continue
		}
		versions, _, err := inv.listVersions(ctx, p.repo, src, p.tip, []source.Skill{sk})
		if err != nil {
			return inv.publishFailure(err)
		}
		if dir != p.name || versions[0].version().ImportTree() != treeid.Wrap(p.name, p.written) {
			return refuse(exitRefused, shownURL(src.URL)+" already holds a skill called "+p.name+", so yours was not published", "")
		}
		p.commit, p.rec.Import.Path = p.tip, sk.Subpath
		return inv.importPublished(ctx, p, p.tip)
	}
	for _, at := range []string{publishFolder, p.rec.Import.Path} {
		kind, _, err := inv.entryAt(ctx, p.repo, p.tip, at)
		if err != nil {
			return inv.publishFailure(storeFailure(err))
		}
		if kind != "" && (at != publishFolder || kind != "tree") {
			return refuse(exitRefused, shownURL(src.URL)+" already holds something else at "+quotedPath(at)+", so "+p.name+" was not published", "")
		}
	}
	if f := inv.findBranch(ctx, &p.sourceCommit); f != nil {
		return f
	}
	return inv.writePublish(ctx, p)
}

// stageFirstPublish makes the skill of p a managed skill of the source it was
// published to: its import branch holds the version published, in place of
// its own branch or, for a move, of the version of the source it leaves,
// and its sets follow it to its new id.
func (inv *invocation) stageFirstPublish(m *home.Mutation, p *publishing) {
	from, was := scan.OwnSkillID(p.name), ""
	if p.moves() {
		from, was = scan.SourceSkillID(p.from.Source, p.from.Dir()), p.rec.Commit
	} else {
		m.Ref(p.gitDir, lineage.ForkRef(p.name), p.rec.Commit, "")
	}
	m.Ref(p.gitDir, lineage.ManagedRef(p.name), was, p.imp)
	inv.moveInSets(m, []home.SetMove{{
		From: from,
		To:   home.SetSkill{ID: scan.SourceSkillID(p.rec.Import.Source, p.rec.Import.Dir()), Name: p.name},
	}})
}

// recordFirstPublish notes, once stageFirstPublish is applied, that the skill is its
// source's now, and moves the source's own ref to the commit published, so
// that the source lists the skill before its next fetch.
func (inv *invocation) recordFirstPublish(p *publishing) {
	was := home.OwnInstall(p.name)
	if p.moves() {
		was = home.SourceInstall(p.name, p.from.Source, p.from.Dir())
	}
	inv.recordInstalls([]home.Install{p.install()}, []home.Install{was})
	inv.followCommit(&p.sourceCommit)
}
