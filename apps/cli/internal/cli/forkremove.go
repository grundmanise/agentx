package cli

import (
	"context"
	"errors"
	"path/filepath"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/treeid"
)

// Removing a fork takes it off this machine as one journaled mutation:
// every placement agentx made of it, its library entry, the fork's branch,
// its update candidate and its copy modes. A library entry that is the
// skill folder goes with whatever it holds, unpublished edits and ignored
// files included, and the journal retains it until the removal is
// complete, so a removal that stops part way loses nothing a recovery
// cannot put back. A library entry that is a symlink to a skill folder
// elsewhere goes alone: the folder is the user's, and stays.

// forkRemoval is the removal of one fork, as it is judged before the lock.
type forkRemoval struct {
	name   string
	gitDir string
	tip    string // what the fork's branch held when it was judged
	// guard is the fork's skill folder as it was judged clean, when the
	// removal must find it still clean under its lock: skill rename
	// removes the fork it has just forked, and an edit made in between
	// would be in neither.
	guard *forkGuard
	// quiet leaves the removal's lines out of the text output, for skill
	// rename, which reports both of its steps in one line of its own; its
	// events are emitted all the same.
	quiet bool
}

// forkGuard is a fork's site and how its skill folder was judged.
type forkGuard struct {
	site   forkSite
	judged siteJudged
}

// removeFork removes the fork called name, see judgeForkRemoval, and
// reports it. handled is false when name is no fork of this machine: the
// removal is then the one of any other skill.
func (inv *invocation) removeFork(ctx context.Context, name string) (handled bool, err error) {
	r, err := inv.judgeForkRemoval(ctx, name)
	if r == nil && err == nil {
		return false, nil
	}
	if err != nil {
		return true, err
	}
	return true, inv.runForkRemoval(ctx, r)
}

// judgeForkRemoval refuses the removal of a fork a merge is pending for,
// exit code 4, before anything changes. It returns nil and no error when
// name is no fork of this machine.
func (inv *invocation) judgeForkRemoval(ctx context.Context, name string) (*forkRemoval, error) {
	gitDir, hasRepo, err := gitx.CheckStore(ctx, inv.git, inv.dirs.Home)
	if err != nil {
		return nil, storeFailure(err)
	}
	if !hasRepo {
		return nil, nil
	}
	values, err := inv.lineageRefs(ctx, gitDir, name)
	if err != nil || values[lineage.ForkRef(name)] == "" {
		return nil, err
	}
	// A journal an earlier command left is finished first, so that what
	// the removal judges is what the machine holds.
	if err := inv.finishJournals(ctx); err != nil {
		return nil, err
	}
	if values, err = inv.lineageRefs(ctx, gitDir, name); err != nil || values[lineage.ForkRef(name)] == "" {
		return nil, err
	}
	if inv.mergePending(name) {
		return nil, forkPendingRefusal(name, "removed")
	}
	return &forkRemoval{name: name, gitDir: gitDir, tip: values[lineage.ForkRef(name)]}, nil
}

// runForkRemoval removes the fork and reports it.
func (inv *invocation) runForkRemoval(ctx context.Context, r *forkRemoval) error {
	plan, err := inv.applyForkRemoval(ctx, r)
	if err != nil {
		return err
	}
	plan.quiet = r.quiet
	return inv.reportRemoved(ctx, plan, inv.detectedTargets())
}

// committedCopy reports, for a copy of the fork r removes that differs
// from the library, whether it holds what a commit of the fork's branch
// holds in its skill directory: a copy a later commit left behind, which is
// out of date but holds nothing the branch lacks. The branch's trees are
// read once, with two git runs, the first time a copy asks.
func (inv *invocation) committedCopy(ctx context.Context, r *forkRemoval) func(path string) bool {
	var trees map[string]bool
	return func(path string) bool {
		if trees == nil {
			trees = inv.branchTrees(ctx, r)
		}
		t, err := treeid.Read(path)
		return err == nil && fastHolds(t, inv.systemFilesIgnored(), version{holds: func(id string) bool { return trees[id] }})
	}
}

// branchTrees is the set of trees the skill directory of r's fork had in
// every commit of its branch. One that cannot be read is empty, and every
// copy that differs from the library is then said to.
func (inv *invocation) branchTrees(ctx context.Context, r *forkRemoval) map[string]bool {
	trees := map[string]bool{}
	dir, _, err := inv.forkDir(ctx, r.gitDir, lineage.Record{Name: r.name, Ref: lineage.ForkRef(r.name), Commit: r.tip})
	if err != nil {
		inv.out.debugf("%s: %v", r.name, err)
		return trees
	}
	commits, err := inv.git.Isolated(ctx, r.gitDir, "rev-list", r.tip)
	if err != nil {
		inv.out.debugf("%s: %v", r.name, err)
		return trees
	}
	var query strings.Builder
	for _, c := range strings.Fields(commits) {
		query.WriteString(c + ":" + dir + "\n")
	}
	out, err := inv.git.IsolatedInput(ctx, r.gitDir, strings.NewReader(query.String()), "cat-file", "--batch-check=%(objectname) %(objecttype)")
	if err != nil {
		inv.out.debugf("%s: %v", r.name, err)
		return trees
	}
	for _, line := range strings.Split(out, "\n") {
		if fields := strings.Fields(line); len(fields) == 2 && fields[1] == "tree" {
			trees[fields[0]] = true
		}
	}
	return trees
}

// applyForkRemoval removes the fork r judged as one journaled mutation,
// once everything it was judged on is read again under the lock: the
// branch still holds the commit judged, no merge is pending since, and,
// for skill rename, the skill folder is still as clean as it was. It
// records, in the order they apply: a step that holds the branch to that
// commit, which the journal's first transaction checks before any path
// changes, since git moves the branch without the lock; the placement
// agentx made in every detected configuration, by the rule every removal
// deletes by, see planRemoval; the library entry, a symlink, dangling or
// not, which goes alone, or a directory, the skill folder, retained until
// the journal is complete; copy_mode; and last the branch, the import
// branch of the name if one is left, the update candidate and the
// upstream-removed marker, each with the value it holds now. A file at the
// library path is not agentx's, and is left where it is and named.
func (inv *invocation) applyForkRemoval(ctx context.Context, r *forkRemoval) (removalPlan, error) {
	targets := inv.detectedTargets()
	plan := removalPlan{name: r.name, whole: true, fork: true, from: targetIDs(targets)}
	libPath := inv.libraryPath(r.name)
	real, err := filepath.EvalSymlinks(libPath)
	if err != nil {
		real = libPath
	}
	// A shell working in the skill folder is left in the nearest directory
	// above it that is still there, so that a git run after the removal
	// does not inherit a directory that is gone.
	back := reenterReplaced(real)
	err = home.Mutate(ctx, inv.dirs.Home, inv.refs(ctx), func() error {
		values, err := inv.lineageRefs(ctx, r.gitDir, r.name)
		if err != nil {
			return err
		}
		if values[lineage.ForkRef(r.name)] != r.tip {
			return movedWhileRemoved(r.name)
		}
		if inv.mergePending(r.name) {
			return forkPendingRefusal(r.name, "removed")
		}
		if r.guard != nil {
			if _, err := inv.forkGuards(ctx, r.guard.site, r.guard.judged, "removed"); err != nil {
				return err
			}
		}
		edit, err := inv.beginSettings()
		if err != nil {
			return err
		}
		libState, err := home.State(libPath)
		if err != nil {
			return err
		}
		// The library entry is the skill folder or a symlink to it, dangling
		// or not; a file there is the user's.
		ours := home.IsAbsent(libState) || home.IsLink(libState) || home.IsDir(libState)
		m := home.NewMutation(inv.dirs.Home)
		m.Ref(r.gitDir, lineage.ForkRef(r.name), r.tip, r.tip)
		plan.deleted, plan.kept, plan.dropped = nil, nil, nil
		judge := copyJudge{against: "the library"}
		lib, inLibrary := librarySkill(inv.dirs.Library, r.name)
		if inLibrary && ours && lib.ContentHash != "" {
			committed := inv.committedCopy(ctx, r)
			judge.differs = func(path string) bool { return contentHashAt(path) != lib.ContentHash && !committed(path) }
		}
		// A library entry that leads nowhere, its skill folder missing,
		// gave no client the skill, so no client is said to lose it; nor
		// does a file there, which stays.
		plan.absent = !inLibrary || !ours
		copies := edit.copiesOf(r.name)
		gone := removalDeletes(targets, r.name, libPath, copies, ours)
		var traced map[string]adoptPlace
		if ours && inLibrary {
			traced = inv.tracedCopies(r.name, libPath)
			for path := range traced {
				gone[path] = true
			}
		}
		if err := inv.stageRemovals(m, &plan, targets, libPath, judge, copies, gone, traced); err != nil {
			m.Discard()
			return err
		}
		plan.folderGone, plan.folderKept = false, ""
		if ours {
			if !home.IsAbsent(libState) {
				m.Remove(libPath, libState)
			}
			plan.folderGone = home.IsDir(libState)
			if folder, ok := skillFolder(libPath); ok && home.IsLink(libState) {
				plan.folderKept = folder
			}
		} else {
			step := removalStep{path: libPath, mode: stepLibrary, state: libState, why: libraryKept(libPath, r.name)}
			plan.kept = append(plan.kept, step)
			inv.out.warn(step.why)
		}
		plan.branch = r.tip
		m.Ref(r.gitDir, lineage.ForkRef(r.name), r.tip, "")
		if commit := values[lineage.ManagedRef(r.name)]; commit != "" {
			plan.managed = commit
			m.Ref(r.gitDir, lineage.ManagedRef(r.name), commit, "")
		}
		dropCheckRefs(m, r.gitDir, r.name, values)
		edit.dropSkill(r.name)
		if err := edit.stage(m, inv.dirs.Home); err != nil {
			m.Discard()
			return err
		}
		if err := m.Apply(inv.refs(ctx)); err != nil {
			return err
		}
		inv.recordInstalls(nil, []home.Install{home.OwnInstall(r.name)})
		return nil
	})
	back()
	if errors.Is(err, home.ErrMovedBeforeApply) {
		return plan, movedWhileRemoved(r.name)
	}
	if err != nil {
		return plan, mutationFailure(err)
	}
	return plan, nil
}

// movedWhileRemoved refuses the removal of the fork called name whose
// branch moved after it was judged, a commit made with git for one:
// nothing was removed. It wraps errMovedWhileRemoved.
func movedWhileRemoved(name string) error {
	return refuse(exitRefused, sanitised(name)+" changed while it was being removed, so nothing was removed",
		"run '"+skillCommand("remove", name)+"' again").wrap(errMovedWhileRemoved)
}

// errMovedWhileRemoved is what movedWhileRemoved wraps, so that skill
// rename, whose new fork was made from the commit the branch held before
// it moved, can say what running the removal again would drop.
var errMovedWhileRemoved = errors.New("fork branch moved while it was being removed")

// libraryKept is the line a fork's removal reports a file at its library
// path with: it is no skill folder, and it stays.
func libraryKept(libPath, name string) string {
	return libPath + " is not " + sanitised(name) + "'s skill folder and was kept"
}
