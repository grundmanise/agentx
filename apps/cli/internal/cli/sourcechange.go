package cli

import (
	"context"
	"errors"
	"path"
	"path/filepath"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/interrupt"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
)

// A rename or a removal of a managed skill in its source is one commit on
// the branch of the source, written and pushed as a publish writes and
// pushes its own, see sourceCommit. The skill here must be what the source
// holds, with no edits of its own. Once the source took the commit, this
// machine follows it.

// sourceChange is a change of the folder of a managed skill in its source,
// as judgeSourceChange readied it: its commit is still to be written.
type sourceChange struct {
	*sharedPublish
	theirs  string   // the tree of the skill's folder in the source
	ignored []string // the files git ignores in the skill's folder here
}

// judgeSourceChange fetches the source of the managed skill rec records and
// readies a change of its folder there, done being what the change does to
// the skill, as a refusal says it. It refuses what a publish refuses, see
// sharedPublishRefusal, a skill with edits not published, one that is the
// whole source and one the source changed since it was installed.
func (inv *invocation) judgeSourceChange(ctx context.Context, rec lineage.Record, done string) (*sourceChange, error) {
	name := sanitised(rec.Name)
	c := &sourceChange{sharedPublish: inv.publishing(rec.Name, "")}
	c.rec, c.done, c.again = rec, done, ""
	j, err := inv.readShared(ctx, c.sharedPublish, true)
	switch {
	case err != nil:
		return nil, err
	case !j.holds:
		return nil, fail(exitRefused, name+" has edits that are not published, so it was not "+done, "")
	case rec.Import.Path == "":
		return nil, fail(exitRefused, name+" is the whole of "+shownURL(rec.Import.Source)+", so it cannot be "+done+" there", "")
	}
	c.ignored = j.ignored
	theirs, imported, f := inv.openShared(ctx, c.sharedPublish)
	if f != nil {
		return nil, f
	}
	if imported != rec.Tree {
		return nil, fail(exitRefused, shownURL(rec.Import.Source)+" changed "+name+" since it was installed, so it was not "+done, "")
	}
	c.theirs = theirs
	if f := inv.findBranch(ctx, &c.sourceCommit); f != nil {
		return nil, f
	}
	return c, nil
}

// removeShared deletes the managed skill rec records from its source, and
// then takes it off this machine as skill remove does.
func (inv *invocation) removeShared(ctx context.Context, rec lineage.Record) error {
	c, err := inv.judgeSourceChange(ctx, rec, "removed")
	if err != nil {
		return err
	}
	c.message = "Remove " + rec.Import.Path
	if f := inv.pushChanges(ctx, &c.sourceCommit, []gitx.TreeChange{{Path: rec.Import.Path}}); f != nil {
		return f
	}
	inv.followCommit(&c.sourceCommit)
	deleted := sanitised(rec.Import.Path) + " from " + shownURL(rec.Import.Source)
	if err := inv.removeHere(ctx, rec.Name, nil, deleted); err != nil {
		f := failureOf(err)
		return fail(f.status, "deleted "+deleted+", but "+sanitised(rec.Name)+" is still on this machine: "+f.message, f.hint)
	}
	return nil
}

// renameShared renames the managed skill rec records to newName: in its
// source, where its folder takes the new name beside the others of its
// parent folder and its SKILL.md says it, and then on this machine, see
// followRename.
func (inv *invocation) renameShared(ctx context.Context, rec lineage.Record, newName string) error {
	if refusal := forkNameRefusal(newName); refusal != "" {
		return fail(exitRefused, refusal, "")
	}
	records, err := lineage.List(ctx, inv.git, gitx.StorePath(inv.dirs.Home))
	if err != nil {
		return storeFailure(err)
	}
	if err := inv.checkForkName(ctx, records, newName, "", ""); err != nil {
		return err
	}
	if err := inv.newSkillRoom(inv.libraryPath(newName)); err != nil {
		return err
	}
	folder, linked := inv.personFolder(rec.Name)
	if !linked {
		folder = inv.libraryPath(rec.Name)
	}
	captured, err := home.State(folder)
	if err != nil {
		return libraryFailure(filepath.Dir(folder), err)
	}
	if target, isLink := home.LinkTarget(captured); isLink {
		return fail(exitRefused, quotedPath(folder)+" is a symlink to "+quotedPath(target)+", so "+sanitised(rec.Name)+" cannot be renamed", "")
	}
	c, err := inv.judgeSourceChange(ctx, rec, "renamed")
	if err != nil {
		return err
	}
	from, to := rec.Import.Path, path.Join(path.Dir(rec.Import.Path), newName)
	if err := inv.sourceRoom(ctx, c, newName, to); err != nil {
		return err
	}
	root, err := inv.renameSkill(ctx, c.repo, c.tip, from, newName)
	if err != nil {
		return err
	}
	tree, err := inv.subtree(ctx, c.repo, root, from)
	if err != nil {
		return storeFailure(err)
	}
	changes := []gitx.TreeChange{{Path: to, Tree: tree}}
	if from != to {
		changes = append(changes, gitx.TreeChange{Path: from})
	}
	c.message = "Rename " + from + " to " + to
	if f := inv.commitChanges(ctx, &c.sourceCommit, changes); f != nil {
		return f
	}
	v, f := inv.stageImport(ctx, c.sharedPublish, c.commit, to, newName)
	if f != nil {
		return f
	}
	if f := inv.pushChanges(ctx, &c.sourceCommit, changes); f != nil {
		inv.dropImporting(ctx, c.gitDir, c.run, 1)
		return f
	}
	done, err := inv.followRename(ctx, c, v, folder, captured)
	if err != nil {
		f := failureOf(err)
		return fail(f.status, shownURL(c.entry.URL)+" holds "+sanitised(rec.Name)+" as "+newName+" now, but this machine could not follow: "+f.message, f.hint)
	}
	return inv.reportRenamed(ctx, c, newName, done)
}

// sourceRoom refuses newName for the skill of c when its source holds
// another skill of that name, or anything at the path to, which its folder
// moves to.
func (inv *invocation) sourceRoom(ctx context.Context, c *sourceChange, newName, to string) error {
	src := c.source()
	listing, err := source.List(ctx, inv.git, c.repo, src)
	if err != nil {
		return sourceFailure(err, src)
	}
	for _, sk := range listing.Skills {
		if sk.Subpath != c.rec.Import.Path && (sk.Name == newName || source.SkillDir(src.URL, sk.Subpath) == newName) {
			return fail(exitRefused, shownURL(src.URL)+" already holds a skill called "+newName, "")
		}
	}
	if to == c.rec.Import.Path {
		return nil
	}
	kind, _, err := inv.entryAt(ctx, c.repo, c.tip, to)
	if err != nil {
		return storeFailure(err)
	}
	if kind != "" {
		return fail(exitRefused, shownURL(src.URL)+" already holds something else at "+quotedPath(to), "")
	}
	return nil
}

// followRename makes the skill of c, which its source holds as v now, the
// skill v on this machine, as one journaled mutation: its import branch,
// its folder, which is captured, its placements, each a copy where the old
// one was recorded as a copy, and its sets. A folder of the person's own
// stays where it is, and gets the new SKILL.md. The source holds the commit
// already, so an interrupt does not stop it.
func (inv *invocation) followRename(ctx context.Context, c *sourceChange, v *imported, folder, captured string) (done placements, err error) {
	old, newName, url := c.name, v.name, c.entry.URL
	oldLib, newLib := inv.libraryPath(old), inv.libraryPath(newName)
	to := folder
	if folder == oldLib {
		to = newLib
	}
	undo := interrupt.Uninterruptible(ctx)
	waiting, cancel := context.WithTimeout(undo, takeBackBound(ctx))
	defer cancel()
	changed := fail(exitRefused, sanitised(old)+" changed while it was being renamed", "")
	laid, lay, err := inv.forkLayout(undo, c.gitDir, v.commit, v.dir)
	if err != nil {
		return done, storeFailure(err)
	}
	journaled := false
	back := reenterReplaced(folder)
	err = home.Mutate(waiting, inv.dirs.Home, inv.refs(undo), func() error {
		values, err := inv.lineageRefs(undo, c.gitDir, old)
		if err != nil {
			return err
		}
		now, err := home.State(folder)
		if err != nil {
			return libraryFailure(filepath.Dir(folder), err)
		}
		if values[lineage.ManagedRef(old)] != c.rec.Commit || now != captured || inv.mergePending(old) {
			return changed
		}
		if err := inv.newSkillRoom(newLib); err != nil {
			return err
		}
		edit, err := inv.beginSettings()
		if err != nil {
			return err
		}
		targets, copies := inv.detectedTargets(), edit.copiesOf(old)
		sweepStaged(filepath.Dir(to))
		for _, t := range targets {
			sweepStaged(t.dir)
		}
		m := home.NewMutation(inv.dirs.Home)
		m.Ref(c.gitDir, lineage.ManagedRef(newName), "", v.commit)
		m.Ref(c.gitDir, lineage.ManagedRef(old), c.rec.Commit, "")
		dropCheckRefs(m, c.gitDir, old, values)
		// The old placements go as a removal takes them, and the new ones
		// go where they were.
		plan := removalPlan{name: old}
		gone, traced := removalDeletes(targets, old, oldLib, copies, true), inv.tracedCopies(old, oldLib)
		for p := range traced {
			gone[p] = true
		}
		hash := contentHashAt(folder)
		judge := copyJudge{against: "the library", differs: func(path string) bool { return contentHashAt(path) != hash }}
		if err := inv.stageRemovals(m, &plan, targets, oldLib, judge, copies, gone, traced); err != nil {
			m.Discard()
			return err
		}
		if err := moveFolder(m, folder, to, captured, laid, lay, c.ignored); err != nil {
			m.Discard()
			return err
		}
		if folder != oldLib {
			link, err := home.State(oldLib)
			if err != nil {
				m.Discard()
				return libraryFailure(inv.dirs.Library, err)
			}
			m.Remove(oldLib, link)
			m.Link(newLib, folder)
		}
		done = placements{}
		for _, t := range edit.placing(targets) {
			for _, step := range plan.deleted {
				if canonicalPath(step.path) == canonicalPath(filepath.Join(t.dir, old)) {
					inv.stagePlacement(m, v.placeable(), t, newLib, false, copies, &done)
					break
				}
			}
		}
		edit.dropSkill(old)
		edit.addCopies(newName, done.copies)
		if err := edit.stage(m, inv.dirs.Home); err != nil {
			m.Discard()
			return err
		}
		inv.moveInSets(m, []home.SetMove{{
			From: scan.SourceSkillID(url, c.rec.Import.Dir()),
			To:   home.SetSkill{ID: scan.SourceSkillID(url, v.dir), Name: newName},
		}})
		err = m.Apply(inv.refs(undo))
		journaled = m.Journaled()
		if err != nil {
			return err
		}
		in := home.SourceInstall(newName, url, v.dir)
		in.Hash, in.SourceCommit = v.hash, c.commit
		if v.dir == c.rec.Import.Dir() {
			inv.recordVersions([]home.Install{in})
		} else {
			inv.recordInstalls([]home.Install{in}, []home.Install{recordedInstall(c.rec)})
		}
		return nil
	})
	back()
	if !journaled || err == nil {
		// Recovery of a journal that could not be finished needs the
		// import commit the staging ref holds.
		inv.dropImporting(undo, c.gitDir, c.run, 1)
	}
	inv.followCommit(&c.sourceCommit)
	if errors.Is(err, home.ErrMovedBeforeApply) {
		return done, changed
	}
	if err != nil {
		return done, mutationFailure(err)
	}
	return done, nil
}

// reportRenamed reads the machine again and reports the skill c renamed to
// newName: its library_skill event, and the line that names both names,
// with one row per placement.
func (inv *invocation) reportRenamed(ctx context.Context, c *sourceChange, newName string, done placements) error {
	inventory, err := inv.scan(ctx, "", false)
	if err != nil {
		return err
	}
	sc, err := inv.skillContext(ctx)
	if err != nil {
		return err
	}
	lib, ok := librarySkill(inv.dirs.Library, newName)
	if !ok {
		return fail(exitInternal, "the library holds no "+newName+" after renaming it", "")
	}
	ev := sc.librarySkillEventFor(ctx, inv, inventory, lib, targetIDs(done.placed))
	inv.out.emit(ev)
	inv.printRenamed(sanitised(c.name), newName, " on "+sanitised(c.branch)+" of "+shownURL(c.entry.URL), done, ev.Placements)
	return nil
}
