package cli

import (
	"context"
	"errors"
	"sort"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/treeid"
)

// The hub step brings a fork up to date with what another machine
// published to the hub, by a plain Git merge on the ancestry the two
// histories share: nothing when the hub holds nothing this machine lacks, a
// fast-forward when this machine holds nothing the hub lacks, and otherwise
// a merge of the two tips, git finding their merge base. It is the first
// step of a fork's update, see updateRun.hubStep; a publish never takes
// anything in. A clean merge is committed by the fork commit writer, with
// the local tip and the remote tip as its parents and the base the two
// sides agree on, see lineage.PickBase, and the branch and the skill
// folder move to it in one journal, as an update's do. A merge that conflicts
// becomes a pending merge in a checkout under agentx home, as an update's
// does: the fork's skill folder and branch stay as they are, and the next
// update of the fork completes it once it is resolved there with git. The
// hub step refuses a remote branch of the same name that is another
// fork, by its fork id. It records the fork's unpublished edits before it
// takes anything in, see recordFirst, so they are kept, still unpublished,
// unless the hub holds them already: a fork whose skill folder holds what
// the remote tip holds, and whose tip the remote tip descends from, is
// fast-forwarded with nothing recorded and its folder left as it is.

// pullEvent is what the hub step did to one fork.
type pullEvent struct {
	event
	Name    string `json:"name"`
	Outcome string `json:"outcome"`
	Commit  string `json:"commit,omitempty"` // the fork's new tip, when the hub step moved it
	Base    string `json:"base,omitempty"`   // the base the merge records, when the hub step merged
}

// The outcomes of the hub step, one per fork. An up to date fork is
// never reported: the step took nothing in.
const (
	pullUpToDate    = "up to date"   // the hub holds nothing the fork lacks
	pullFastForward = "fast-forward" // the fork's branch moved to the remote tip
	pullMerged      = "merged"       // the two tips were merged
	pullConflict    = "conflict"     // the merge is pending
	pullRefused     = "refused"      // see the error
)

// remoteForks is what the hub held of the forks a run covers,
// as its fetch left the remote-tracking branches: each fork's remote tip,
// by name, and the lineage of every remote tip the fork's own branch does
// not hold already, read in one walk. For a fork renamed here whose own
// name has no branch there, that is the branch of the name it was renamed
// from, see publishedName.
type remoteForks struct {
	remote string // the hub's git remote, whose remote-tracking branches were read
	tips   map[string]string
	walked map[string]lineage.ForkLineage
}

// walkRemoteForks reads remoteForks for names from the hub's
// remote-tracking branches, tips, by name, which the run read already. It
// walks the remote tips of names that differ from the local ones, in one
// git process; for a
// renamed skill whose own name has no branch there, the tip of the old
// name's, see publishedName, so that its fork id tells whether it is the
// same skill.
func (inv *invocation) walkRemoteForks(ctx context.Context, gitDir, remote string, tips map[string]string, records map[string]lineage.Record, names []string) (remoteForks, error) {
	var walk []string
	for _, n := range names {
		rec := records[n]
		tip := tips[n]
		if tip == "" && rec.Fork != nil {
			tip = tips[publishedName(n, rec.Fork.Renamed, tips)]
		}
		if tip != "" && tip != rec.Commit {
			walk = append(walk, tip)
		}
	}
	walked, err := lineage.Walk(ctx, inv.git, gitDir, walk)
	if err != nil {
		return remoteForks{}, storeFailure(err)
	}
	return remoteForks{remote: remote, tips: tips, walked: walked}, nil
}

// forkSync is what the hub step of an update made of one fork: its
// outcome, see the outcomes of the hub step, the update it applied or
// left pending, and why it was refused.
type forkSync struct {
	name    string
	outcome string
	u       *updating
	f       *failure
	subject string // the remote tip's subject, the message the other machine published it with
}

// moved reports whether the sync moved the fork's branch.
func (s forkSync) moved() bool {
	return s.outcome == pullFastForward || s.outcome == pullMerged
}

// syncFork runs the hub step of an update for the fork whose branch is
// rec, see judgePull, and applies what it found, in a hold of the lock and
// a journal of its own, see applyForkUpdate.
func (inv *invocation) syncFork(ctx context.Context, gitDir string, rec lineage.Record, remote remoteForks) forkSync {
	s := forkSync{name: rec.Name, subject: remote.walked[remote.tips[rec.Name]].Subject}
	s.outcome, s.u, s.f = inv.judgePull(ctx, gitDir, rec, remote)
	if s.f != nil {
		s.outcome = pullRefused
		return s
	}
	if s.u == nil {
		return s
	}
	err := home.Mutate(inv.dirs.Home, inv.refs(ctx), func() error { return inv.applyForkUpdate(ctx, gitDir, s.u) })
	var f *failure
	switch {
	case errors.Is(err, home.ErrMovedBeforeApply):
		s.f = refuse(exitRefused, sanitised(s.name)+" changed while it was being updated, so nothing was changed",
			"run '"+skillCommand("update", s.name)+"' again to update it as it is now")
	case errors.As(err, &f):
		s.f = f
	case err != nil:
		s.f = failureOf(mutationFailure(err))
	case s.u.merged.conflicted:
		s.outcome, s.f = pullConflict, forkConflictFailure(s.u, inv.checkoutPath(s.name))
	}
	if s.f != nil && s.outcome != pullConflict {
		s.outcome = pullRefused
	}
	return s
}

// judgePull decides, before the lock, what the hub step of the fork
// whose branch is rec takes in from remote, and merges it. Its caller never
// gives it a fork with a merge pending: the update completes that one, see
// judgeForkCompletion. In this order: a fork the hub holds no
// branch of, or one that holds what the fork holds already, is left as it
// is, up to date; a remote branch whose history names another fork id than
// the fork's, or one of the two that names none, is refused, exit code 6,
// since two forks of one name are never tangled; so are a remote branch
// that shares no commit with the fork, a fork whose skill folder is
// missing, see folderMissing, and one with a repository nested in it that
// no ignore rule covers or what git cannot record, see recordFirst, exit
// code 6, before anything is written. A fork the hub has
// nothing new for is up to date whatever its skill folder holds. Then a
// fork whose tip the remote tip descends from, and whose skill folder holds
// what the remote tip holds, the tree recordFirst would record of it, see
// hubVersion, is fast-forwarded to it with nothing recorded and its folder
// left as it is. Any other fork's unpublished edits are
// recorded, see recordFirst, and what follows is judged on the tip that
// holds them.
//
// A fork whose tip the remote tip descends from is fast-forwarded to it.
// Any other is merged with it by merge-tree, with git's own merge base: a
// clean merge is committed here by the fork commit writer, with the local
// tip and the remote tip as its parents and the base lineage.PickBase
// chooses as its Agentx-Base; one that conflicts is left pending under the
// lock, with that base in its MERGE_MSG.
func (inv *invocation) judgePull(ctx context.Context, gitDir string, rec lineage.Record, remote remoteForks) (string, *updating, *failure) {
	name := rec.Name
	theirs := remote.tips[name]
	fork := &forkUpdate{pull: true, theirsRef: lineage.RemoteForkRef(remote.remote, name), theirs: theirs, with: "the hub"}
	if theirs == "" || theirs == rec.Commit {
		return pullUpToDate, nil, nil
	}
	there := remote.walked[theirs]
	if f := sameForkRefusal(rec, there, "updated"); f != nil {
		return "", nil, f
	}
	out, status, err := inv.git.IsolatedStatus(ctx, gitDir, 1, "merge-base", rec.Commit, theirs)
	base := strings.TrimSpace(out)
	switch {
	case err != nil:
		return "", nil, failureOf(storeFailure(err))
	case status != 0:
		return "", nil, unrelatedHubRefusal(rec)
	case base == theirs:
		return pullUpToDate, nil, nil
	}
	site, err := inv.forkSiteOf(ctx, gitDir, rec)
	if err != nil {
		return "", nil, failureOf(err)
	}
	fork.site, fork.laidTip = site, site.rec.Commit
	j, f := inv.judgeRecord(ctx, site, func(lost []string) *failure { return fork.unrecordable(site, lost) })
	if f != nil {
		return "", nil, f
	}
	// A fork whose tip the remote tip descends from and whose skill folder
	// holds what the remote tip holds already takes it as it is: nothing is
	// recorded and the folder is left alone, the branch alone moving. Any
	// other's edits are recorded first, as a commit on the tip that the remote tip
	// does not descend from, so the fork is merged with the remote tip
	// rather than fast-forwarded past them. The merge base read above still
	// holds, since the remote tip does not hold the new commit.
	// The writer is read only when there are edits to record, and then
	// kept for the merge, which a recorded commit always makes.
	var w *forkWriter
	if held := hubVersion(site, theirs, there.Tree); base == rec.Commit && !j.clean && held.holds(j.written) {
		j.clean, j.at = true, held
		fork.judged, fork.held = j, true
	} else if site, _, f = inv.recordJudged(ctx, &w, site, j, "updated"); f != nil {
		return "", nil, f
	}
	rec, fork.site = site.rec, site
	u := &updating{name: name, libPath: site.libPath, fork: fork}
	if base == rec.Commit {
		if !fork.held {
			judged, f := inv.cleanSite(ctx, site, fork)
			if f != nil {
				return "", nil, f
			}
			fork.judged = judged
		}
		fork.base = there.Base
		fork.stale = staleCandidate(rec, there.Base)
		if f := inv.layFork(ctx, u, theirs); f != nil {
			return "", nil, f
		}
		return pullFastForward, u, nil
	}
	if w == nil {
		if w, err = inv.newForkWriter(ctx, gitDir); err != nil {
			return "", nil, failureOf(err)
		}
	}
	judged, f := inv.cleanSite(ctx, site, fork)
	if f != nil {
		return "", nil, f
	}
	fork.judged = judged
	u.merge = lineage.Merge{Mine: rec.Commit, Theirs: theirs}
	if u.merged, err = mergeVersions(ctx, inv.git, gitDir, u.merge); err != nil {
		return "", nil, failureOf(storeFailure(err))
	}
	u.merge.Base = base
	if rec.Fork != nil {
		fork.base = lineage.PickBase(*rec.Fork, there, rec.CandidateCommit())
	}
	subject := hubMergeSubject(name)
	if u.merged.conflicted {
		files, err := conflictFiles(u.merged.stages, site.dir)
		if err == nil {
			fork.message, err = w.mergeMessage(subject, fork.base)
		}
		if err != nil {
			return "", nil, failureOf(storeFailure(err))
		}
		u.conflict, fork.start = conflictOfSkill(name, u.merge, files), true
		return pullConflict, u, nil
	}
	// The base the merge records is the fork's own or the remote's, which
	// is the one that can pass the candidate.
	fork.stale = staleCandidate(rec, fork.base)
	commit, err := w.commit(ctx, u.merged.tree, []string{rec.Commit, theirs}, forkMessage{subject: subject, trailers: lineage.ForkTrailers{Base: fork.base}})
	if err != nil {
		return "", nil, failureOf(storeFailure(err))
	}
	if f := inv.layFork(ctx, u, commit); f != nil {
		return "", nil, f
	}
	return pullMerged, u, nil
}

// hubVersion is the remote tip theirs of the fork at site, whose root
// tree is tree, as a version its skill folder is compared with: a folder
// holds it when its tree under the skill's directory is the tip's whole
// tree, which takes no git, so a tip holding anything beside that
// directory is held by no folder.
func hubVersion(site forkSite, theirs, tree string) version {
	return version{load: theirs + ":" + site.dir, holds: func(id string) bool { return treeid.Wrap(site.dir, id) == tree }}
}

// sameForkRefusal refuses to take in, or to publish over, a remote branch
// whose history there says is not the fork rec: its nearest fork id is
// another one, or one of the two names none, so nothing can tell that
// they are one fork. Two forks of one name are never tangled; the way on
// is to give this machine's another name, under which it publishes as a
// fork of its own. nil when the ids agree.
func sameForkRefusal(rec lineage.Record, there lineage.ForkLineage, doing string) *failure {
	name := sanitised(rec.Name)
	branch := strings.TrimPrefix(rec.Ref, "refs/heads/")
	rename := "rename yours with '" + skillCommand("rename", rec.Name, "<new>") + "', then publish that one"
	here := ""
	if rec.Fork != nil {
		here = rec.Fork.ID
	}
	switch {
	case here != "" && there.ID != "" && here != there.ID:
		return refuse(exitRefused, "the hub's "+branch+" is a different skill than "+name+" on this machine, so "+name+" cannot be "+doing, rename)
	case here == "" || there.ID == "":
		return refuse(exitRefused, "the history of "+name+" here or of the hub's "+branch+" records no fork id, so nothing tells that they are one skill and "+name+" cannot be "+doing, rename)
	}
	return nil
}

// unrelatedHubRefusal is the refusal of the hub step of the fork rec when
// the hub's branch of it shares no commit with its own, which cannot be
// merged. skill diff --update gives it too, see hubAheadOf.
func unrelatedHubRefusal(rec lineage.Record) *failure {
	return refuse(exitRefused, sanitised(rec.Name)+" and the hub's "+strings.TrimPrefix(rec.Ref, "refs/heads/")+" share no commit, so they cannot be merged",
		"run '"+skillCommand("history", rec.Name)+"' to read the history of yours")
}

// hubMergeSubject is the subject of the commit that merges what the
// hub holds of a fork into it, as in "pdf: merge the hub".
func hubMergeSubject(name string) string {
	return name + ": merge the hub"
}

// forkRecords is the lineage of the store with every fork's
// history read, see lineage.ReadForks.
func (inv *invocation) forkRecords(ctx context.Context, gitDir string) (map[string]lineage.Record, error) {
	records, err := inv.listLineage(ctx, gitDir)
	if err == nil {
		err = lineage.ReadForks(ctx, inv.git, gitDir, records, inv.forkWalks)
	}
	if err != nil {
		return nil, storeFailure(err)
	}
	return records, nil
}

// remoteSelection is the skills a bare publish covers, in name order: every
// hub skill this machine holds whose branch the hub holds, see
// remoteForks.branchOf, and the ones it skips, those it holds no branch of,
// in name order: a bare publish never creates a branch, so a first publish,
// and putting back a skill another machine removed, take naming the skill.
// Pure.
func remoteSelection(records map[string]lineage.Record, remote remoteForks) (names, skipped []string) {
	for n, rec := range records {
		switch {
		case rec.Kind != lineage.KindFork:
		case remote.branchOf(rec) != "":
			names = append(names, n)
		default:
			skipped = append(skipped, n)
		}
	}
	sort.Strings(names)
	sort.Strings(skipped)
	return names, skipped
}

// branchOf is the name of the hub's branch that holds the fork
// rec, as the fetch left it: its own name, or, for a skill renamed here and
// not yet published under its new name, the nearest name its history
// records it was renamed from, see publishedName, when that branch is the
// same skill by its fork id, see walkRemoteForks. A tip equal to the
// skill's own commit is the same skill without a walk, and the walk leaves
// such a tip out. "" when it holds neither. Pure.
func (r remoteForks) branchOf(rec lineage.Record) string {
	if r.tips[rec.Name] != "" {
		return rec.Name
	}
	if rec.Fork == nil || rec.Fork.ID == "" {
		return ""
	}
	old := publishedName(rec.Name, rec.Fork.Renamed, r.tips)
	switch {
	case old == "":
		return ""
	case r.tips[old] == rec.Commit, r.walked[r.tips[old]].ID == rec.Fork.ID:
		return old
	}
	return ""
}

// hubSkills is the names of hub skills records holds, those whose
// branch is a fork branch, in name order. Pure.
func hubSkills(records map[string]lineage.Record) []string {
	var names []string
	for n, rec := range records {
		if rec.Kind == lineage.KindFork {
			names = append(names, n)
		}
	}
	sort.Strings(names)
	return names
}

// forkPlaced reports whether the fork called name is placed on this
// machine: a library entry of its is there.
func (inv *invocation) forkPlaced(name string) bool {
	return lexists(inv.libraryPath(name))
}

// remoteHolds reports whether the hub, the git remote called
// remote, held a fork called name at the last fetch, by its remote-tracking
// branch; a read that fails says it does not.
func (inv *invocation) remoteHolds(ctx context.Context, remote, name string) bool {
	tips, err := lineage.ListRemote(ctx, inv.git, gitx.StorePath(inv.dirs.Home), remote)
	return err == nil && tips[name] != ""
}

// reportSync reports what the hub step did to one fork it updated to
// the latest published version, or refused: a pull event, a line, and for
// a merge left pending the conflict, see printConflicts.
func (inv *invocation) reportSync(s forkSync) {
	out := inv.out
	ev := pullEvent{event: newEvent("pull"), Name: s.name, Outcome: s.outcome}
	if s.u != nil && s.moved() {
		ev.Commit, ev.Base = s.u.fork.commit, s.u.fork.base
		if s.outcome == pullFastForward {
			ev.Base = ""
		}
	}
	out.emit(ev)
	name := out.paint(heading, sanitised(s.name))
	switch s.outcome {
	case pullFastForward:
		out.done("updated " + name + " to the latest published version: \"" + sanitised(s.subject) + "\"")
	case pullMerged:
		out.done("merged the latest published version of " + name + " with your local edits")
	case pullConflict:
		inv.printConflicts(s.u.conflict, s.u.conflictsWith())
	}
}

// reportForks reports each fork of names as it now stands, one
// library_skill event each, after one scan of the machine; a fork whose
// library entry is elsewhere has nothing in the library to report.
func (inv *invocation) reportForks(ctx context.Context, names []string) error {
	if len(names) == 0 {
		return nil
	}
	inventory, err := inv.scan(ctx, lockWait, "", false)
	if err != nil {
		return err
	}
	sc, err := inv.skillContext(ctx)
	if err != nil {
		return err
	}
	libs := librarySkills(inv.dirs.Library)
	for _, n := range names {
		if lib, ok := libs[n]; ok {
			inv.out.emit(sc.librarySkillEventFor(ctx, inv, inventory, lib, nil))
		}
	}
	return nil
}
