package cli

import (
	"context"
	"errors"
	"path"
	"slices"

	"github.com/spf13/cobra"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
	"github.com/grundmanise/agentx/apps/cli/internal/treeid"
)

// A move takes a skill of one source to another. It is a first publish of
// a skill another source holds, see publishFirst, then one commit that
// deletes the skill's folder from the source it leaves. The skill is the
// other source's on this machine before anything is deleted, so a move that
// stops in between leaves it in both sources, and the same move run again
// deletes it, see leftBehind.

func newSkillMoveCommand(inv *invocation) *cobra.Command {
	var to string
	cmd := &cobra.Command{
		Use:         "move <name> --to <url|id>",
		Short:       "Move a skill to another source",
		Annotations: map[string]string{annotationSection: "updates", annotationSynopsis: "<name>"},
		Long: "Move the skill <name> from its source to the source <url|id>. You need write\n" +
			"access to both. One commit adds the skill to skills/<name> in the new source,\n" +
			"then one deletes its folder from the old source, both under your own git\n" +
			"identity. On this machine the skill keeps its folder, its agents and its sets,\n" +
			"and is a skill of the new source from then on.\n\n" +
			"Publish your edits, and update the skill when its source changed it, before you\n" +
			"move it. Another person who installed it from the old source keeps their copy.\n" +
			"Run a move that stopped halfway again to finish it.",
		Example: examples(
			"agentx skill move release-notes --to acme/skills", "move a skill to a source you share",
		),
		Args: cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			if to == "" {
				return fail(exitUsage, "--to needs a source", "")
			}
			return inv.moveSkill(cmd.Context(), args[0], to)
		},
	}
	cmd.Flags().StringVar(&to, "to", "", "the source to move the skill to")
	return cmd
}

// moveSkill moves the skill called name to the source to names. Everything
// the source it leaves could refuse is judged first, so that nothing is
// pushed for a move that could not end.
func (inv *invocation) moveSkill(ctx context.Context, name, to string) error {
	entry, _, err := inv.publishTarget(ctx, to)
	if err != nil {
		return err
	}
	if err := inv.finishJournals(ctx); err != nil {
		return err
	}
	gitDir, rec, held, err := inv.branchRecord(ctx, name)
	if err != nil {
		return err
	}
	lib, placed := librarySkill(inv.dirs.Library, name)
	switch {
	case !held:
		return inv.unpublishable(name)
	case rec.Kind == lineage.KindFork:
		return fail(exitUsage, sanitised(name)+" is this machine's own, so it is published to a source, not moved", "")
	case !placed:
		return inv.noLibrarySkill(name)
	}
	if err := managedRefusal(name, rec, held); err != nil {
		return err
	}
	already := fail(exitUsage, sanitised(name)+" is a skill of "+shownURL(entry.URL)+" already", "")
	finishing := entry.URL == rec.Import.Source
	if finishing {
		from, ok := inv.leftBehind(ctx, rec)
		if !ok {
			return already
		}
		tree, err := inv.subtree(ctx, gitDir, rec.Commit, rec.Import.Dir())
		if err != nil {
			return storeFailure(err)
		}
		rec.Import, rec.Tree = from, treeid.Wrap(from.Dir(), tree)
	}
	config := inv.git.ReadUserConfig(ctx, gitDir)
	inv.excludes.Do(func() { inv.excludesPath = config.ExcludesFile })
	old := &sourceCommit{name: name, done: "moved", ident: config.Ident.Sanitised(), message: "Remove " + rec.Import.Path}
	edited := !finishing && !inv.holdsBase(ctx, lib, rec)
	switch err := inv.judgeMove(ctx, old, rec, edited); {
	case finishing && errors.Is(err, errSourceMoved):
		return already
	case err != nil:
		return err
	}

	p := inv.publishing(name, "")
	p.entry, p.ident, p.done, p.again = entry, old.ident, old.done, ""
	if !finishing {
		p.first, p.from, p.rec, p.steps = true, rec.Import, rec, 2
		if p.written, err = inv.subtree(ctx, gitDir, rec.Commit, rec.Import.Dir()); err != nil {
			return storeFailure(err)
		}
		p.rec.Import = lineage.Import{Source: entry.URL, Path: path.Join(publishFolder, name)}
		if f := inv.judgePublish(ctx, p); f != nil {
			return inv.reportPublish(ctx, p, outcomeOf(f), f)
		}
		if err := inv.pushPublish(ctx, p); err != nil {
			return err
		}
	}
	f := inv.pushChanges(ctx, old, []gitx.TreeChange{{Path: rec.Import.Path}})
	return inv.reportMoved(ctx, p, old, f)
}

// leftBehind is where the skill rec records still is in the source it was
// moved out of, when that move stopped before it deleted the skill there.
// installs.json names that source: a move records that the skill left it and
// entered the other at one time.
func (inv *invocation) leftBehind(ctx context.Context, rec lineage.Record) (lineage.Import, bool) {
	installs, err := home.LoadInstalls(inv.dirs.Home)
	now := slices.IndexFunc(installs, func(in home.Install) bool {
		return in.Source == rec.Import.Source && in.Dir == rec.Import.Dir()
	})
	if err != nil || now < 0 {
		return lineage.Import{}, false
	}
	for _, in := range installs {
		if in.Source == "" || in.Name != rec.Name || in.Removed == "" || in.Removed != installs[now].Added {
			continue
		}
		from := lineage.Import{Source: in.Source, Path: in.Dir}
		listing, err := source.List(ctx, inv.git, inv.sourceRepo(in.Source), source.Source{URL: in.Source})
		if sk, ok := sourceSkill(listing, from); err == nil && ok {
			from.Path = sk.Subpath
			return from, true
		}
	}
	return lineage.Import{}, false
}

// judgeMove refuses a skill that cannot leave the source its branch rec
// names, from what this machine holds of it, edited saying that it has edits,
// and then from what the source answers, and reads into old where the commit
// that deletes its folder goes.
func (inv *invocation) judgeMove(ctx context.Context, old *sourceCommit, rec lineage.Record, edited bool) error {
	name, url := old.name, rec.Import.Source
	s, err := inv.loadSettings()
	if err != nil {
		return err
	}
	i := s.FindSource(url)
	switch {
	case i < 0:
		return refuse(exitNotFound, sanitised(name)+" was installed from "+shownURL(url)+", which was removed from this machine, so it cannot be moved", "").wrap(errSourceRemoved)
	case inv.mergePending(name):
		return pendingMergeRefusal(name, "moved")
	case rec.Import.Path == "":
		return refuse(exitRefused, sanitised(name)+" is the whole of "+shownURL(url)+", not a folder in it, so it cannot be moved", "")
	case old.ident.Name == "" || old.ident.Email == "":
		return refuse(exitRefused, "git has no user.name and user.email for this machine, and a move is a commit under your own name in each source", "")
	case edited:
		return refuse(exitRefused, sanitised(name)+" has edits that are not published, so it was not moved: publish them first", "")
	case inv.git.ProbeAccess(ctx, s.Sources[i].GitURL()).Access == home.AccessReadOnly:
		return refuse(exitSource, shownURL(url)+" is read-only for this machine, so "+sanitised(name)+" cannot be moved out of it", "")
	}
	old.entry = s.Sources[i]
	if f := inv.openSource(ctx, old); f != nil {
		return f
	}
	theirs, err := inv.subtree(ctx, old.repo, old.tip, rec.Import.Path)
	if err != nil {
		return storeFailure(err)
	}
	if theirs == "" {
		return refuse(exitRefused, shownURL(url)+" no longer holds "+sanitised(name)+", so it cannot be moved out of it", "")
	}
	versions, _, err := inv.listVersions(ctx, old.repo, old.source(), old.tip, []source.Skill{{Subpath: rec.Import.Path, Name: name, Tree: theirs}})
	if err != nil {
		return err
	}
	if versions[0].version().ImportTree() != rec.Tree {
		return refuse(exitRefused, shownURL(url)+" changed "+sanitised(name)+" since it was installed, so it was not moved: update it first", "").wrap(errSourceMoved)
	}
	if f := inv.findBranch(ctx, old); f != nil {
		return f
	}
	return nil
}

// reportMoved reports what became of the source the skill of p left: its
// publish event, the library_skill event of the skill as the machine now
// has it, and the line, or for f, why the source still holds the skill, the
// refusal that says so.
func (inv *invocation) reportMoved(ctx context.Context, p *publishing, old *sourceCommit, f *failure) error {
	from, to := shownURL(old.entry.URL), shownURL(p.entry.URL)
	ev := publishEvent{event: newEvent("publish"), Name: p.name, Outcome: publishPushed, Commit: old.commit, Source: old.entry.URL, Branch: old.branch}
	if f != nil {
		ev.Outcome, ev.Commit, ev.Branch = outcomeOf(f), "", ""
	} else {
		inv.followCommit(old)
	}
	inv.progress(phasePublish, p.name, 2, 2)
	inv.out.emit(ev)
	if err := inv.reportRecorded(ctx, []string{p.name}); err != nil && f == nil {
		return err
	}
	if f != nil {
		return refuse(f.status, sanitised(p.name)+" is a skill of "+to+" now, but "+from+" still holds it too: "+f.message, "")
	}
	inv.summary = "moved " + sanitised(p.name) + " to " + to
	inv.out.done("removed " + inv.out.paint(heading, sanitised(p.name)) + " from " + sanitised(old.branch) + " of " + from + " as " + short(old.commit))
	return nil
}
