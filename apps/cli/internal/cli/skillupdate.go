package cli

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"slices"
	"sort"
	"strings"

	"github.com/spf13/cobra"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
	"github.com/grundmanise/agentx/apps/cli/internal/treeid"
)

func newSkillUpdateCommand(inv *invocation) *cobra.Command {
	var all, abort, resume, theirs bool
	var keepLocal, keepRemote []string
	cmd := &cobra.Command{
		Use:         "update [<name>...] [--continue | --theirs | --abort]",
		Short:       "Apply the update the last check found",
		Annotations: map[string]string{annotationSection: "updates", annotationSynopsis: "<name>..."},
		Long: "Replace the library directory of a managed skill with the newer upstream version\n" +
			"'" + checkUpdatesCommand + "' found for it, and record that version as the one the\n" +
			"skill is at. A skill edited since it was installed keeps its edits: they are\n" +
			"merged into the newer version. When they conflict with it, the library is left as\n" +
			"it is and the conflicting files are listed: the merge waits, an ordinary Git merge\n" +
			"in progress in a Git worktree under agentx home, never in the library, for you to\n" +
			"resolve with git. Run the update again once it is resolved to apply it, or pass\n" +
			"--abort to give it up. Pass --continue to apply the files of the worktree as you\n" +
			"left them, with no git, once no conflict marker is left in them, or --theirs to\n" +
			"give the merge up, drop your edits and apply the update as published. Files git\n" +
			"ignores in the skill, such as a .DS_Store or an\n" +
			"ignored build directory, are not edits, and stay. A copy placement that holds the\n" +
			"version replaced is refreshed; a copy edited on its own is kept and named.\n\n" +
			"A forked skill's update is always merged, with the upstream version it was last\n" +
			"forked or updated from as the merge base, so its own commits are kept, and the\n" +
			"merge is committed on its branch. The unpublished edits of a hub skill are\n" +
			"recorded on its branch first, and stay unpublished until\n" +
			"'agentx skill publish <name>'. A conflict waits as for a skill of a shared\n" +
			"source, and its files do not change until it is applied. With a\n" +
			"hub set, it is fetched first. When your other machines published a newer\n" +
			"version of the skill, the update takes in that version alone, as a commit of its\n" +
			"own, and the update from upstream waits for the next run. A skill made with\n" +
			"'agentx skill new' has no upstream: its update only brings it to the latest\n" +
			"published version.\n\n" +
			"Name several skills to update them in one run, under one hold of the lock: the\n" +
			"run goes on past a skill it cannot update, as --all does, and reports each skill\n" +
			"as it is done with it. Pass --all instead of names to update every managed skill\n" +
			"the last check found an update for, and every hub skill placed here that\n" +
			"your other machines published to. Read an update before you apply it with\n" +
			"'agentx skill diff <name> --update'.",
		Example: examples(
			"agentx skill update pdf", "apply the update found for one skill",
			"agentx skill update pdf docx", "apply the updates found for two skills in one run",
			"agentx skill update --all", "apply every update the last check found",
			"agentx skill update docx --continue", "apply a merge that conflicted, with its files as you left them",
			"agentx skill update docx --keep-local SKILL.md --keep-remote notes.md", "apply a merge that conflicted, each file as one side holds it",
			"agentx skill update docx --theirs", "drop your edits and apply the update instead",
			"agentx skill update docx --abort", "give up a merge that conflicted",
		),
		RunE: func(cmd *cobra.Command, args []string) error {
			resume = resume || len(keepLocal) > 0 || len(keepRemote) > 0
			names, f := updateNames(args, all, pendingFlag(abort, resume, theirs))
			switch {
			case f != nil:
				return f
			case abort:
				return inv.abortMerge(cmd.Context(), names[0])
			case resume || theirs:
				if err := inv.settleMerge(cmd.Context(), names[0], theirs, keeps(keepLocal, keepRemote)); err != nil {
					return err
				}
			}
			return inv.skillUpdate(cmd.Context(), names)
		},
	}
	cmd.Flags().BoolVar(&all, "all", false, "update every managed skill the last check found an update for, and every hub skill another machine published to")
	cmd.Flags().BoolVar(&resume, "continue", false, "apply the merge pending for the skill with the files of its worktree as you left them, once no conflict marker is left")
	cmd.Flags().BoolVar(&theirs, "theirs", false, "give the merge pending for the skill up, drop your edits and apply the update as published")
	cmd.Flags().BoolVar(&abort, "abort", false, "give up the merge pending for the skill; its files do not change")
	cmd.Flags().StringArrayVar(&keepLocal, "keep-local", nil, "apply the merge pending for the skill with this file as your edits left it, or deleted if you deleted it; repeat it for each file")
	cmd.Flags().StringArrayVar(&keepRemote, "keep-remote", nil, "apply the merge pending for the skill with this file as the update holds it, or deleted if the update deleted it; repeat it for each file")
	cmd.MarkFlagsMutuallyExclusive("continue", "theirs", "abort")
	cmd.MarkFlagsMutuallyExclusive("keep-local", "theirs", "abort")
	cmd.MarkFlagsMutuallyExclusive("keep-remote", "theirs", "abort")
	return cmd
}

// pendingFlag is the flag of skill update that acts on one skill's pending
// merge, --continue, --theirs or --abort, or "" for none; cobra refuses
// more than one. Pure.
func pendingFlag(abort, resume, theirs bool) string {
	switch {
	case abort:
		return "--abort"
	case resume:
		return "--continue"
	case theirs:
		return "--theirs"
	}
	return ""
}

// updateNames is what one run of skill update was asked to update, from
// its arguments: the names given, in name order, each once however often it
// was given, or nil for --all. A name and --all together, neither, a
// pending merge's flag, --continue, --theirs or --abort, with --all and
// with more than one name are usage errors, in that order. Pure.
func updateNames(args []string, all bool, pending string) ([]string, *failure) {
	const hint = "name the skills to update, or run 'agentx skill update --all' to update every skill the last check found an update for"
	abortHint := "run 'agentx skill update <name> " + pending + "' for each skill whose merge to " + pendingVerb(pending)
	names := slices.Clone(args)
	slices.Sort(names)
	names = slices.Compact(names)
	switch {
	case all && len(names) > 0:
		return nil, refuse(exitUsage, "skill update takes skill names or --all, not both", hint)
	case all && pending != "":
		return nil, refuse(exitUsage, pending+" "+pendingVerbs(pending)+" the merge of one skill, not of --all", abortHint)
	case all:
		return nil, nil
	case len(names) == 0:
		return nil, refuse(exitUsage, "no skill to update", hint)
	case pending != "" && len(names) > 1:
		return nil, refuse(exitUsage, pending+" "+pendingVerbs(pending)+" the merge of one skill, not of several", abortHint)
	}
	return names, nil
}

// pendingVerb is what the pending merge's flag does to a merge, as a verb:
// give up for --abort, apply for --continue, replace for --theirs. Pure.
func pendingVerb(pending string) string {
	switch pending {
	case "--continue":
		return "apply"
	case "--theirs":
		return "replace with the update"
	}
	return "give up"
}

// pendingVerbs is pendingVerb for the flag as the subject. Pure.
func pendingVerbs(pending string) string {
	switch pending {
	case "--continue":
		return "applies"
	case "--theirs":
		return "replaces"
	}
	return "gives up"
}

// errSourceRemoved marks the refusal of a managed skill whose source was
// removed from this machine, which a run over every skill skips rather than
// counts, see updateRun.drop.
var errSourceRemoved = errors.New("source removed")

// errNothingApplied ends the hold of the lock of a run whose every skill
// was dropped under it, so that the version file is not bumped for a
// mutation that changed nothing. It never leaves the run.
var errNothingApplied = errors.New("nothing applied")

// updating is one skill an update applies its candidate to: what was read
// of it before the lock, to be read again under it, and what the mutation
// did to its copies.
type updating struct {
	name     string
	rec      lineage.Record // the import branch at the version the library holds
	next     lineage.Record // the import branch as the update leaves it, at the candidate
	libPath  string
	folder   string       // where the skill's files are: libPath, or the person's folder it links to, see personFolder
	captured string       // the folder when the run began, in the words a journal records
	edited   bool         // the library directory is not the base version, so the update merges
	written  string       // the tree git wrote of the library directory, when it was edited
	ignored  []string     // the files git ignores in the library directory, which the new one keeps
	theirs   lineage.Base // the candidate's version
	base     lineage.Base // the version laid out in the library: the candidate's, or the merge of it with the edits
	target   version      // base, as the copies are compared with it
	placed   []version    // the versions a copy holds that agentx could have placed there, which the update refreshes
	merge    lineage.Merge
	mine     version       // merge.Mine, as the copies are compared with it
	merged   mergeResult   // what merge-tree made of merge; one that conflicts the update leaves pending
	checkout string        // the checkout of the merge pending for the skill, which the update applies once it is resolved; "" for none
	conflict conflictEvent // the conflicts of the merge left pending
	done     placements    // the copies the mutation refreshed or kept
	// fork is what the update of a fork reads and applies besides, see
	// judgeForkUpdate; nil for a managed skill. For a fork, rec is the
	// record of its base version and next the candidate's, or, for a merge
	// it completes, of the base the merge records.
	fork *forkUpdate
	// upstream is the update a published fork takes from its upstream, nil
	// for one of the skill's own source. The import branch stays where it
	// is, so next is rec.
	upstream *lineage.UpstreamUpdate
}

// updateRun is one run of agentx skill update, for the names it was given
// or for --all: the skills it applies an update to, those it skipped
// because their source was removed and those it gave up on, each reported
// on its own while the run goes on.
type updateRun struct {
	refusals
	inv        *invocation
	gitDir     string
	all        bool
	names      []string          // the names the run was given, in name order; nil for --all
	ended      map[string]bool   // the named skills the run is done with, see end
	selected   int               // the skills the run set out to update
	sourceless []string          // the skills --all skipped because their source was removed, by name
	ready      []*updating       // the skills judged ready to update, by name
	forks      []*updating       // the forks judged ready to update, by name, each applied on its own
	bodies     map[string]string // what the files of every version staged hold, by blob id
	applied    []*updating       // the skills whose update the mutation applied, by name
	pending    []*updating       // the skills whose merge the mutation left pending, by name
	hub        *hubFetch         // the hub as the run fetched it; nil when it did not, see fetchHub
}

// hubFetch is the hub as a run of skill update fetched it,
// once, before it selected anything, see updateRun.fetchHub.
type hubFetch struct {
	entry  home.Source       // the hub's settings entry
	remote string            // its git remote in the store
	tips   map[string]string // the tip of each skill it holds, by name, as its remote-tracking branches hold them
	err    error             // why git could not fetch it, which leaves the tips of the fetch before; nil when it fetched
}

// several reports whether the run was given more than one name, which
// reports each skill as it is done with, see end.
func (r *updateRun) several() bool { return len(r.names) > 1 }

// batch reports whether the run goes on past a skill it gives up on: one
// over every skill, or over several names.
func (r *updateRun) batch() bool { return r.all || r.several() }

// end reports, in a run of several names, that the run is done with the
// skill called name: after the events that say what it did of the skill,
// a library_skill, a conflict or an error naming it, or none for a skill
// that was up to date, one progress event of phase update, so that a
// client follows each skill as it ends. Each skill ends once.
func (r *updateRun) end(name string) {
	if !r.several() || r.ended[name] {
		return
	}
	if r.ended == nil {
		r.ended = map[string]bool{}
	}
	r.ended[name] = true
	r.inv.out.emit(progressEvent{event: newEvent("progress"), Phase: phaseUpdate, Subject: name, Current: len(r.ended), Total: len(r.names)})
}

// about scopes the warnings written until the returned function is called
// to the skill called name, in a run of several names, see writer.about.
func (r *updateRun) about(name string) func() {
	if !r.several() {
		return func() {}
	}
	return r.inv.out.about(name)
}

// drop gives up on one skill. A run over every skill or over several names
// goes on with the rest, with a warning naming the skill when there are
// others it does not apply to, which in a run of several names is an error
// event naming the skill with --json, see writer.skillFailed; the error and
// the result name every skill it gave up on, see refusals.
//
// A skill whose source was removed from this machine is skipped by a run
// over every skill instead, whether that was found before the lock or
// under it: removing a source is the user's own choice, and the update a
// check found for the skill stays for as long as the source is gone, so
// counting it would fail every later run over every skill too. The warning
// says so and how to add the source again.
func (r *updateRun) drop(name string, f *failure) {
	if r.all && errors.Is(f, errSourceRemoved) {
		r.sourceless = append(r.sourceless, name)
		r.inv.out.warnWith(f.message, f.hint)
		return
	}
	r.add(name, f)
	switch {
	case r.several():
		r.inv.out.skillFailed(name, f)
		r.end(name)
	case r.all && r.selected > 1:
		r.inv.out.warn(namedReason(name, f.message))
	}
}

// failure is how the run answers for the skills it gave up on: nil when it
// gave up on none, which a typed nil would hide from the caller.
func (r *updateRun) failure() error {
	if f := r.refusals.failure(r.selected, len(r.applied)); f != nil {
		return f
	}
	return nil
}

// skillUpdate applies the update candidate of each managed skill names
// names, or with no names the candidate of every managed skill that has
// one, in one journaled mutation for the whole run. A skill that was
// not edited since it was installed updates by replacement: the import
// branch moves from the version the library holds to the candidate, the
// library directory is retained and replaced by the candidate's version
// laid out beside it, with the files git ignores in it kept, the copies
// that held the version replaced are refreshed with it, and the candidate
// ref is deleted last.
//
// A modified skill updates by a three-way merge, see updateRun.merge: the
// library directory as git records it, committed on its base version,
// merged with the candidate. A clean merge applies exactly as a
// replacement does, with the merged version laid out in place of the
// candidate's, and the skill stays modified against its new base. A merge
// that conflicts changes neither the library nor the import branch nor
// the candidate: under the same hold of the lock, once the journal is
// applied, it is left pending in the skill's checkout, see startMerge, the
// conflicts are reported, and the run ends with exit code 4. Once the
// merge is resolved in the checkout with git, the next update of the skill
// applies it, see judgePending, as a clean merge applies, the checkout
// going with the rest; until then it reports what is left unmerged with
// that same code.
//
// Everything the mutation replaces is read before the lock and again under
// it: the import branch, the candidate, the settings entry of the source
// and the library directory, whose content is captured as the fingerprint
// the journal compares, before git reads what a merge merges. A change to
// any of them in between refuses the skill rather than updating something
// nobody judged, so an edit made meanwhile is never replaced with the rest;
// the journal's remove step carries the same fingerprint, and the content
// it retains is dropped only when it still hashes to it.
//
// A skill whose source was removed from this machine is refused, and
// skipped with a warning by --all, see updateRun.drop.
func (inv *invocation) skillUpdate(ctx context.Context, names []string) error {
	r := &updateRun{
		refusals: refusals{verb: "updated", mixed: "run 'agentx skill list' to see which skills have an update, then update the rest one at a time"},
		inv:      inv,
		all:      len(names) == 0,
		names:    names,
	}
	gitDir, exists, err := gitx.CheckStore(ctx, inv.git, inv.dirs.Home)
	if err != nil {
		return storeFailure(err)
	}
	r.gitDir = gitDir
	// An unfinished journal is finished before anything is read. A stopped
	// update's journal moves the import branch to the candidate first, so
	// until it is finished the skill reads as already updated while the
	// library still holds the version replaced, or holds no directory once
	// that was retained, and the run would answer for a machine halfway
	// through its own change.
	if err := inv.finishJournals(ctx); err != nil {
		return err
	}
	records := map[string]lineage.Record{}
	if exists {
		records, err = inv.listLineage(ctx, gitDir)
		if err == nil {
			err = lineage.ReadForks(ctx, inv.git, gitDir, records, inv.forkWalks)
		}
		if err != nil {
			return storeFailure(fmt.Errorf("store %s: %w", gitDir, err))
		}
	}
	s, err := inv.loadSettings()
	if err != nil {
		return err
	}
	sources := sourceURLs(s)

	if err := r.fetchHub(ctx, records); err != nil {
		return err
	}
	names, libs := r.selection(ctx, records)
	r.selected = len(names)
	pulled, dropped, err := r.hubStep(ctx, names, records)
	if err != nil {
		return err
	}
	if len(pulled) > 0 {
		if records, err = inv.forkRecords(ctx, gitDir); err != nil {
			return err
		}
	}
	if r.all {
		names = r.afterHubStep(names, records, pulled, dropped)
		if len(names)+len(pulled)+len(dropped) == 0 {
			inv.summary = "nothing to update: no managed skill has an update as of the last update check; run '" + checkUpdatesCommand + "' to look again"
			inv.out.print("Nothing to update: no managed skill has an update as of the last update check. Run ",
				inv.out.paint(label, checkUpdatesCommand), " to look again.")
			return nil
		}
	}
	for _, n := range names {
		if dropped[n] {
			continue
		}
		lib, held := libs[n]
		rec, managed := records[n]
		var u *updating
		var f *failure
		fork := managed && rec.Kind == lineage.KindFork
		if fork && slices.Contains(pulled, n) {
			// A fork takes one update at a time: the hub step moved
			// it, so its update from upstream, if it still has one,
			// waits for the next run.
			inv.summary = "updated " + n + " to the latest published version"
			if rec.Fork != nil && rec.Fork.NoUpstream {
				inv.summary += "; it has no upstream to update from"
			}
			continue // ended once it is reported, see reportForks
		}
		if fork && r.hub != nil && rec.Fork != nil && rec.Fork.NoUpstream && !inv.mergePending(n) {
			// A fork with no upstream is up to date when its hub step
			// found nothing to take in; one the hub holds no branch of
			// has nothing to take in until it is published. One with a
			// merge pending goes on to judgeForkUpdate, the one way that
			// completes it.
			switch {
			case !r.all && r.hub.tips[n] == "":
				inv.summary = n + " has no branch on the hub; run '" + publishCommand(n) + "' to publish it"
				inv.out.print(inv.out.paint(heading, sanitised(n)), " has no branch on the hub; run ",
					inv.out.paint(label, publishCommand(n)), " to publish it")
			case !r.all:
				inv.summary = n + " is up to date with the hub"
				inv.out.print(inv.out.paint(heading, sanitised(n)), " is up to date with the hub")
			}
			r.end(n)
			continue
		}
		if fork {
			u, f = inv.judgeForkUpdate(ctx, gitDir, rec, sources)
		} else {
			u, f = inv.judgeUpdate(ctx, gitDir, n, rec, managed, lib, held, sources)
		}
		switch {
		case f != nil:
			r.drop(n, f)
		case u == nil: // a name the last check found no update for, which only a run of names asks about
			inv.summary = n + " is up to date as of the last update check; run '" + checkUpdatesCommand + "' to look again"
			inv.out.print(inv.out.paint(heading, sanitised(n)), " is up to date as of the last update check; run ",
				inv.out.paint(label, checkUpdatesCommand), " to look again")
			if !r.several() {
				return nil
			}
			r.end(n)
		case u.merged.conflicted && (u.fork == nil || !u.fork.start): // a merge pending with files still to resolve, left as it is
			r.pending = append(r.pending, u)
		case fork:
			r.forks = append(r.forks, u)
		default:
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
		if err := r.takeUpstreams(ctx, sources); err != nil {
			return err
		}
	}
	for _, u := range r.forks {
		if err := r.applyFork(ctx, u); err != nil {
			return err
		}
	}
	if err := inv.reportForks(ctx, pulled); err != nil {
		return err
	}
	for _, n := range pulled {
		r.end(n)
	}
	if len(r.applied) > 0 || len(r.pending) > 0 {
		if err := r.report(ctx); err != nil {
			return err
		}
	} else if r.batch() && len(r.broken) == 0 {
		skips, _ := r.skippedNote(inv.out)
		inv.summary = "no skill was updated" + skips
		if len(pulled) > 0 {
			inv.summary = "no skill was updated from upstream" + skips
		}
		inv.out.print(inv.summary)
	}
	for _, n := range r.names {
		r.end(n) // a skill the run said nothing more of, a fork up to date with the hub say
	}
	return r.failure()
}

// afterHubStep is what a run over every skill goes on to update once
// the hub step ran, see hubStep: the skills it selected but for
// the forks the hub step moved, whose update from upstream waits for the
// next run, and the forks that have no update from upstream, a candidate
// other than their base version, and no merge pending. Those were selected
// for the hub step alone, since the hub held another tip of them,
// and it already took in what there was: a fork with no upstream is up to
// date then, and one the remote is behind, with commits not yet published,
// was up to date all along, so nothing is said of either. The forks the
// hub step dropped are left out too. The hub step already took
// the forks left out silently off the count of skills the run set out to
// update.
func (r *updateRun) afterHubStep(names []string, records map[string]lineage.Record, pulled []string, dropped map[string]bool) []string {
	var kept []string
	for _, n := range names {
		if dropped[n] || slices.Contains(pulled, n) {
			continue
		}
		if rec, ok := records[n]; ok && rec.Kind == lineage.KindFork && !r.inv.mergePending(n) {
			if _, update := rec.ForkCandidate(); !update {
				continue
			}
		}
		kept = append(kept, n)
	}
	return kept
}

// fetchHub fetches the hub once for the run, before it
// selects anything, when one is set and the run needs it: for names, when
// one is a fork, a skill of the hub, with no merge pending; with
// --all, when any fork is placed on this machine, a library entry of its
// there. A run that needs no fork, the update of a skill of a
// shared source say, never fetches the hub, so one git cannot
// reach neither warns nor fails it. The remote-tracking branches are read
// once, after the fetch: --all selects from them, see selection, and the
// hub step takes in what they hold, see hubStep. A fetch that fails
// is no failure of the run here: the hub step answers for it from what
// the fetch before left, and --all selects from that.
func (r *updateRun) fetchHub(ctx context.Context, records map[string]lineage.Record) error {
	inv := r.inv
	need := false
	if r.all {
		for n, rec := range records {
			if rec.Kind == lineage.KindFork && inv.forkPlaced(n) {
				need = true
				break
			}
		}
	} else {
		need = slices.ContainsFunc(r.names, func(n string) bool {
			return records[n].Kind == lineage.KindFork && !inv.mergePending(n)
		})
	}
	if !need {
		return nil
	}
	entry, remote, ok, err := inv.hubSource()
	if err != nil || !ok {
		return err
	}
	if err := inv.alignHub(ctx, r.gitDir, entry); err != nil {
		return err
	}
	a := &hubFetch{entry: entry, remote: remote, err: inv.fetchForks(ctx, r.gitDir, remote, false)}
	if a.tips, err = lineage.ListRemote(ctx, inv.git, r.gitDir, remote); err != nil {
		return storeFailure(err)
	}
	r.hub = a
	return nil
}

// hubStep is the first step of a fork's update when the run fetched
// the hub, see fetchHub: what another machine published of
// the fork is taken in first, see syncFork, as a commit of its own. A fork
// takes one update at a time: a fork whose branch the step moved takes no
// update from upstream in the same run. Its candidate stays for the next
// run, unless the new base leaves it stale, see staleCandidate. With --all
// that covers every fork placed here that another machine published to,
// see selection, a fork with no upstream included, which its hub step
// alone brings up to date. A fork with a merge pending is left to the update, which
// completes it; one whose remote branch holds nothing it lacks, or that
// the remote holds no branch of, is left as it is, with nothing reported.
// A fork whose hub step conflicts, and so is left pending, or is
// refused, is dropped from the run, see drop, and its update from upstream
// waits: dropped names them. pulled names the forks whose branch it moved,
// in name order. A remote git could not reach drops each fork with no
// upstream, exit code 3, since it has nothing else to update from, and
// each fork the hub held new commits of at the last fetch, see hubAhead,
// since its hub step comes first; for the others it is a warning, and
// the update from upstream goes on without it.
func (r *updateRun) hubStep(ctx context.Context, names []string, records map[string]lineage.Record) (pulled []string, dropped map[string]bool, err error) {
	inv := r.inv
	a := r.hub
	if a == nil {
		return nil, nil, nil
	}
	var forks []string
	for _, n := range names {
		if rec, ok := records[n]; ok && rec.Kind == lineage.KindFork && !inv.mergePending(n) {
			forks = append(forks, n)
		}
	}
	dropped = map[string]bool{}
	if a.err != nil {
		var upstream []string
		for _, n := range forks {
			rec := records[n]
			if rec.Fork != nil && rec.Fork.NoUpstream || inv.hubAhead(ctx, rec, a.tips[n]) {
				dropped[n] = true
				r.drop(n, unreachableRemote(a.entry.URL, a.err))
				continue
			}
			if _, update := rec.ForkCandidate(); update {
				upstream = append(upstream, n)
			}
		}
		why := ": " + trimGit(a.err.Error())
		switch {
		case len(upstream) > 0:
			what := sanitised(upstream[0]) + " is"
			if len(upstream) > 1 {
				what = "your skills are"
			}
			inv.out.warn("could not fetch the hub " + shownURL(a.entry.URL) + ", so " + what + " updated from upstream only" + why)
		case len(dropped) == 0:
			inv.out.warn("could not fetch the hub " + shownURL(a.entry.URL) + ", so nothing was updated to the latest published version" + why)
		}
		return nil, dropped, nil
	}
	if len(forks) == 0 {
		return nil, nil, nil
	}
	remote, err := inv.walkRemoteForks(ctx, r.gitDir, a.remote, a.tips, records, forks)
	if err != nil {
		return nil, nil, err
	}
	var failed []forkFailure
	for _, n := range forks {
		if tip := remote.tips[n]; tip == "" || tip == records[n].Commit {
			continue
		}
		s := inv.syncFork(ctx, r.gitDir, records[n], remote)
		if s.outcome == pullUpToDate {
			continue // the remote is behind: the hub step took nothing in
		}
		inv.reportSync(s)
		switch {
		case s.f != nil:
			dropped[n] = true
			failed = append(failed, forkFailure{n, s.f})
		case s.moved():
			pulled = append(pulled, n)
		}
	}
	// With --all, a fork the step neither moved nor dropped, with no
	// candidate, was selected for the hub step alone and is left out
	// of the run silently, see afterHubStep: the count of skills the
	// run set out to update loses it before any fork is dropped, so that a
	// drop warns only when other skills are left to update.
	for _, n := range forks {
		if _, update := records[n].ForkCandidate(); r.all && !update && !dropped[n] && !slices.Contains(pulled, n) {
			r.selected--
		}
	}
	for _, d := range failed {
		r.drop(d.name, d.f)
	}
	return pulled, dropped, nil
}

// forkFailure is a fork the hub step gave up on, dropped once the step
// is done with every fork.
type forkFailure struct {
	name string
	f    *failure
}

// finishJournals finishes any unfinished journal before a command reads
// what it works on, for a command whose reads would otherwise answer for a
// machine halfway through an earlier change. The lock is taken for it only
// when there is a journal to finish, and nothing is written beyond what
// the recovery writes, its own bump of the version file included, as for
// the recovery a scan runs.
func (inv *invocation) finishJournals(ctx context.Context) error {
	switch journals, err := home.Journals(inv.dirs.Home); {
	case err != nil:
		return mutationFailure(err)
	case len(journals) > 0:
		inv.out.debugf("recovering %s", strings.Join(journals, ", "))
		if err := home.MutateQuiet(ctx, inv.dirs.Home, inv.refs(ctx), func() error { return nil }); err != nil {
			return mutationFailure(err)
		}
	}
	return nil
}

// selection is the skills a run sets out to update, in name order, with
// what the library holds of each: the names it was given, or with --all
// every managed skill with an update, a candidate agentx can read that its
// branch does not already hold (see lineage.Record.AtCandidate), every
// published fork with an update from its upstream, every fork
// with one, a candidate other than its base version (see
// lineage.Record.ForkCandidate), and, when the run fetched the hub, every
// fork placed on this machine whose branch there differs from its own, or
// whose merge is pending, see hubStep: one the remote is behind is
// judged up to date there, with nothing said, see afterHubStep. A
// remote git could not reach selects, of those, the forks with no upstream
// it held at the last fetch and those it held new commits of then, see
// hubAhead, which then fail, and those with a merge pending. A skill with
// no candidate has nothing to update, an upstream-removed one included,
// since the check that marks a skill deletes its candidate.
func (r *updateRun) selection(ctx context.Context, records map[string]lineage.Record) ([]string, map[string]scan.LibrarySkill) {
	libs := map[string]scan.LibrarySkill{}
	if !r.all {
		for _, n := range r.names {
			if lib, ok := librarySkill(r.inv.dirs.Library, n); ok {
				libs[n] = lib
			}
		}
		return r.names, libs
	}
	var names []string
	for n, rec := range records {
		_, managed := rec.AtCandidate()
		_, fork := rec.ForkCandidate()
		_, upstream := rec.UpstreamCandidate()
		if managed && rec.Kind == lineage.KindManaged || upstream || fork || r.published(ctx, n, rec) {
			names = append(names, n)
		}
	}
	sort.Strings(names)
	if len(names) > 0 {
		libs = librarySkills(r.inv.dirs.Library)
	}
	return names, libs
}

// published reports whether rec, the record of the skill called name, is a
// fork placed on this machine whose merge is pending, or that the hub, as
// the run fetched it, holds another tip of. When git could not fetch it,
// nothing is taken in from the tips the fetch before left, and a fork it
// held is selected only when it has no upstream, or when it held commits
// the fork lacks, see hubAhead, for the hub step to fail it, see hubStep.
func (r *updateRun) published(ctx context.Context, name string, rec lineage.Record) bool {
	if r.hub == nil || rec.Kind != lineage.KindFork || !r.inv.forkPlaced(name) {
		return false
	}
	if r.inv.mergePending(name) {
		return true
	}
	tip := r.hub.tips[name]
	if r.hub.err != nil {
		return tip != "" && rec.Fork != nil && rec.Fork.NoUpstream || r.inv.hubAhead(ctx, rec, tip)
	}
	return tip != "" && tip != rec.Commit
}

// judgeUpdate decides, before the lock, whether the skill called name can
// be updated, and reads what the mutation replaces. A fork is judged by
// judgeForkUpdate instead. It refuses, in this order: a name the library
// does not hold and no lineage names, an unmanaged skill, a managed skill
// whose library directory is gone and one whose import branch agentx
// cannot read; a skill whose source was removed from this machine, which
// is exit code 5 as installing from it is; a skill the last update check
// found its source no longer holds, which is kept as it is and never
// updated; and, having found an update for it, a skill whose library
// entry is a symlink to anything but a folder of the person's own, see
// personFolder, and one that holds something
// git cannot record, which the update would discard with no record of
// it. A skill with no update is neither: u
// and f are then both nil. A skill edited since it was installed is no
// refusal: its update merges the edits, and u says so. A skill with a
// merge pending is judged by its checkout, see judgePending, and its
// library directory must still hold the mine the merge started from.
//
// Edited is decided as drift decides it, by git over a throwaway index
// loaded from the base version, with the in-process tree id as the fast
// path, so a file git ignores is no edit. The files git ignores, which the
// update keeps, are read here, outside the lock: they still hold under it
// for as long as the fingerprint recheckUpdate compares does, since that
// covers every byte of the directory.
func (inv *invocation) judgeUpdate(ctx context.Context, gitDir, name string, rec lineage.Record, managed bool, lib scan.LibrarySkill, held bool, sources map[string]bool) (*updating, *failure) {
	again := "run '" + skillCommand("update", name) + "' again"
	switch {
	case !held && !managed:
		return nil, failureOf(inv.noLibrarySkill(name))
	case !managed:
		return nil, refuse(exitRefused, name+" is not managed by agentx, so it has no upstream to update from",
			"run 'agentx skill list' to see which skills are managed")
	case !held:
		sc := skillContext{records: map[string]lineage.Record{name: rec}}
		what, wayOut := sc.absentNotice(inv, name)
		return nil, refuse(exitRefused, what+", so there is nothing to update", wayOut)
	case !rec.HasImport:
		return nil, refuse(exitRefused, fmt.Sprintf("the import branch %s records no version agentx can read", rec.Ref),
			"run 'agentx doctor' and check the store it names")
	case !sources[rec.Import.Source]:
		return nil, removedSourceRefusal(name, rec.Import.Source)
	case rec.UpstreamRemoved != "":
		return nil, upstreamRemovedRefusal(name)
	}
	libPath := inv.libraryPath(name)
	u := &updating{name: name, rec: rec, libPath: libPath, folder: libPath}
	v := baseVersion(rec)
	if inv.mergePending(name) {
		switch f := inv.judgePending(ctx, gitDir, u); {
		case f != nil:
			return nil, f
		case u.merged.conflicted:
			return u, nil
		}
		v = u.mine
	} else if next, ok := rec.AtCandidate(); ok {
		u.next = next
	} else if next, ok := rec.UpstreamCandidate(); ok {
		u.next, u.upstream = rec, &next
	} else {
		return nil, nil
	}
	entry, err := home.State(libPath)
	if err != nil {
		return nil, failureOf(libraryFailure(inv.dirs.Library, err))
	}
	// A library entry that is a symlink to the person's own folder keeps
	// it: the update goes into the folder. Any other link would be replaced
	// with a directory, so it is refused before what it leads to is judged.
	if folder, ok := inv.personFolder(name); ok {
		u.folder = folder
	} else if target, isLink := home.LinkTarget(entry); isLink {
		return nil, refuse(exitRefused, fmt.Sprintf("%s is a symlink to %s; an update replaces the library directory and would drop the link without touching the files it leads to", quotedPath(libPath), quotedPath(target)),
			"replace the link with the directory it points to, then "+again)
	}
	tree, err := inv.readLibraryTree(lib.Path)
	if err != nil {
		return nil, failureOf(err)
	}
	captured, err := home.State(u.folder)
	if err != nil {
		return nil, failureOf(libraryFailure(filepath.Dir(u.folder), err))
	}
	if u.folder == libPath { // the person's own folder keeps its .git, see replaceFolder
		if tree, err = withRootRepo(lib.ResolvedPath, tree); err != nil {
			return nil, failureOf(libraryFailure(inv.dirs.Library, err))
		}
	}
	if len(tree.Unrecordable) > 0 {
		return nil, unrecordableAt(name, libPath, tree.Unrecordable, "an update", skillCommand("update", name))
	}
	j, err := inv.judgeDir(ctx, gitDir, lib.ResolvedPath, tree, v, true)
	if err != nil {
		return nil, failureOf(storeFailure(err))
	}
	if u.checkout != "" && !j.holds {
		return nil, refuse(exitRefused, name+" was edited while its merge was pending, so the merge cannot be applied",
			"run '"+skillCommand("update", name, "--abort")+"' and update again")
	}
	u.captured, u.written, u.ignored = captured, j.written, j.ignored
	u.edited = (!j.holds || u.checkout != "") && inv.dropEdits != name // a resolved merge is laid out as a clean one is
	if u.upstream != nil && u.checkout == "" {
		if f := inv.mergeUpstream(ctx, gitDir, u); f != nil {
			return nil, f
		}
	}
	return u, nil
}

// judgePending reads, before the lock, the merge pending for u's skill in
// its checkout, as the user left it resolving it with git, see readMerge.
// A merge with files still unmerged, or no merge in progress at all, once
// git merge --abort ran there say, is left as it is: u's merge conflicts,
// with the files still unmerged. One with nothing left unmerged, in
// progress or committed, is applied as merged: its tree is the index's,
// and the update it moves the import branch to is the one it merged,
// whatever the candidate is now; the import branch must still be at the
// merge's base, or it is refused and the checkout kept, for --abort.
func (inv *invocation) judgePending(ctx context.Context, gitDir string, u *updating) *failure {
	u.checkout = inv.checkoutPath(u.name)
	s, err := inv.readMerge(ctx, u.checkout)
	if err != nil {
		return mergeFolderFailure(u.name, u.checkout, err)
	}
	if s.theirs == "" {
		s.theirs = u.rec.CandidateCommit() // no merge in progress: the update it would merge
		if s.base != u.rec.Commit {
			s.theirs = u.rec.UpstreamCommit()
		}
	}
	if upstream, ok, err := lineage.ReadUpstream(ctx, inv.git, gitDir, s.theirs); err != nil {
		return failureOf(storeFailure(err))
	} else if ok {
		u.next, u.upstream = u.rec, &upstream
	} else if u.next, err = u.rec.At(ctx, inv.git, gitDir, s.theirs); err != nil {
		return failureOf(storeFailure(err))
	}
	dir := u.rec.Import.Dir()
	u.merge = lineage.Merge{Base: s.base, Mine: s.mine, Theirs: s.theirs}
	u.mine = version{load: s.mine + ":" + dir, holds: func(id string) bool { return treeid.Wrap(dir, id) == s.mineTree }}
	if s.tree == "" {
		files, err := conflictFiles(s.unmerged, dir)
		if err != nil {
			return failureOf(storeFailure(err))
		}
		u.merged.conflicted, u.conflict = true, conflictOfSkill(u.name, u.merge, files)
		return nil
	}
	if u.upstream == nil && s.base != u.rec.Commit {
		return refuse(exitRefused, "the import branch "+lineage.ManagedRef(u.name)+" moved outside agentx while the merge was pending, so the merge cannot be applied",
			"run '"+skillCommand("update", u.name, "--abort")+"' to give it up")
	}
	u.merged.tree = s.tree
	return nil
}

// removedSourceRefusal refuses a skill whose source is gone from this
// machine, in the words the refusal of that source's id uses, and with the
// command that adds it again: the update the last check found for the
// skill stays, and applies once the source is back. A run over every skill
// skips the skill with the same words, see updateRun.drop.
func removedSourceRefusal(name, url string) *failure {
	return refuse(exitNotFound, name+" was installed from "+url+", which was removed from this machine, so it is not updated",
		"run 'agentx source add "+sourceAddArg(url, "")+"' to add it again").wrap(errSourceRemoved)
}

// upstreamRemovedRefusal refuses a skill the last update check found its
// source no longer holds: it is kept as it is and never updated.
func upstreamRemovedRefusal(name string) *failure {
	return refuse(exitRefused, "the last update check found that the source of "+name+" no longer holds it, so it is kept as it is and never updated",
		"run '"+checkUpdatesCommand+"' once the source holds it again, or '"+skillCommand("remove", name)+"' to remove it")
}

// read reads, outside the lock, the version each skill is updated to: the
// entries of its candidate's upstream directory, one ls-tree each, and for
// a skill that was edited the merge of its edits with them, see merge; then
// the files of every version laid out, in one cat-file for the whole run.
func (r *updateRun) read(ctx context.Context) error {
	var ready []*updating
	var ids []string
	for _, u := range r.ready {
		theirs, err := lineage.ReadBase(ctx, r.inv.git, r.gitDir, u.next)
		if err != nil {
			r.drop(u.name, failureOf(storeFailure(err)))
			continue
		}
		u.theirs, u.base = theirs, theirs
		u.target = baseVersion(u.next)
		u.placed = []version{baseVersion(u.rec)}
		if u.written != "" && !u.edited {
			u.placed = append(u.placed, treeVersion(u.written)) // edits dropped: copies of them are refreshed
		}
		if u.edited {
			if f := r.merge(ctx, u); f != nil {
				r.drop(u.name, f)
				continue
			}
		}
		if !u.merged.conflicted {
			ids = append(ids, baseBlobs(u.base)...)
		}
		ready = append(ready, u)
	}
	r.ready = ready
	if len(ready) == 0 {
		return nil
	}
	bodies, err := source.ReadBlobs(ctx, r.inv.git, r.gitDir, ids)
	if err != nil {
		return storeFailure(err)
	}
	r.bodies = bodies
	return nil
}

// merge merges the edits of a modified skill with its update, outside the
// lock, as git merges three versions: the tree git wrote of the library
// directory, over the index judgeUpdate loaded from the base version, is
// wrapped in the upstream directory as an import tree is and committed on
// the base version as "mine"; then merge-tree merges it with the
// candidate, the base version given as the merge base, see mergeVersions.
// A file git ignores is not in mine, and the update carries it over as a
// replacement does.
//
// A clean merge is the version the update lays out, in place of the
// candidate's, and the skill keeps its edits on the new base. The copies
// agentx could have placed are then the ones holding the library directory
// as it was or the base version, since a copy placed before the edits holds
// the base. A merge that conflicts lays nothing out: the update leaves it
// pending as merge-tree found it, see startMerge, and the files that
// conflict are read from merge-tree's own list. A pending merge resolved
// with git, see judgePending, is merged already, and is laid out as a
// clean one is.
func (r *updateRun) merge(ctx context.Context, u *updating) *failure {
	git, gitDir := r.inv.git, r.gitDir
	dir := u.rec.Import.Dir()
	if u.next.Import.Dir() != dir {
		return refuse(exitStore, "the update candidate "+lineage.CandidateRef(u.name)+" holds "+u.name+" under another directory than its import branch",
			"run '"+checkUpdatesCommand+"' to pin the update again")
	}
	if u.checkout == "" {
		u.merge = lineage.Merge{Base: u.rec.Commit, Theirs: u.next.Commit}
		if u.upstream != nil {
			u.merge = lineage.Merge{Base: u.upstream.Parent, Theirs: u.upstream.Commit}
		}
		mine, err := lineage.CommitDir(ctx, git, gitDir, dir, u.written, u.merge.Base, "library directory of "+u.name+"\n")
		if err != nil {
			return failureOf(storeFailure(err))
		}
		u.merge.Mine = mine
		u.mine = treeVersion(u.written)
		if u.merged, err = mergeVersions(ctx, git, gitDir, u.merge); err != nil {
			return failureOf(storeFailure(err))
		}
		if u.merged.conflicted {
			files, err := conflictFiles(u.merged.stages, dir)
			if err != nil {
				return failureOf(storeFailure(err))
			}
			u.conflict = conflictOfSkill(u.name, u.merge, files)
			return nil
		}
	}
	merged, err := lineage.ReadMerged(ctx, git, gitDir, u.merged.tree, dir)
	if err != nil {
		return failureOf(storeFailure(err))
	}
	u.base = merged
	u.target = treeVersion(merged.ID())
	u.placed = []version{u.mine, baseVersion(u.rec)}
	return nil
}

// changedWhileUpdating refuses a skill whose library directory changed
// after the update read it: what the update would replace, or merge, is
// no longer what it judged, and an edit made meanwhile is never replaced
// with the rest.
func changedWhileUpdating(name string) *failure {
	return refuse(exitRefused, name+" changed while it was being updated, so nothing was changed",
		"run '"+skillCommand("update", name)+"' again to update it as it is now")
}

// apply reads every skill's inputs again under the lock and applies the
// update of each one they still hold as one journaled mutation. A skill
// with a merge pending, or whose import branch, candidate, source or
// library directory changed since it was judged, is dropped on its own and
// the others go on; a run whose every skill was dropped here writes no
// journal. A skill whose merge conflicts has no step in the journal and
// nothing of it changes: once the journal is applied, and only then, its
// merge is left pending in its checkout, under the same hold of the lock.
// A skill whose merge cannot be set up is dropped with nothing of it left.
// The checkout of a pending merge the journal applied is removed by it,
// and git's registration of it once it is applied; one left behind is
// pruned by the next command that changes anything.
func (r *updateRun) apply(ctx context.Context) error {
	inv := r.inv
	var refs []string
	for _, u := range r.ready {
		refs = append(refs, lineage.ManagedRef(u.name), lineage.ForkRef(u.name), lineage.CandidateRef(u.name), lineage.UpstreamRef(u.name), lineage.UpstreamRemovedRef(u.name))
	}
	var staged, pending []*updating
	err := home.Mutate(ctx, inv.dirs.Home, inv.refs(ctx), func() error {
		values, err := inv.git.Refs(ctx).RefValues(r.gitDir, refs)
		if err != nil {
			return storeFailure(err)
		}
		edit, err := inv.beginSettings()
		if err != nil {
			return err
		}
		sources := sourceURLs(edit.s)
		var live, conflicted []*updating
		for _, u := range r.ready {
			switch f := inv.recheckUpdate(u, values, sources); {
			case f != nil:
				r.drop(u.name, f)
			case u.merged.conflicted:
				conflicted = append(conflicted, u)
			default:
				live = append(live, u)
			}
		}
		if len(live)+len(conflicted) == 0 {
			return errNothingApplied
		}
		// An update killed before its journal was written left what it
		// staged with nothing to name it: beside each skill's folder, and
		// beside each copy it was refreshing. All of it is swept before
		// anything is staged, since a sweep of a directory two
		// configurations share would take a sibling this plan staged a
		// moment earlier.
		targets := inv.detectedTargets()
		sweepStaged(inv.dirs.Library)
		swept := map[string]bool{inv.dirs.Library: true}
		for _, u := range live {
			if parent := filepath.Dir(u.folder); !swept[parent] {
				swept[parent] = true
				sweepStaged(parent)
			}
			for _, t := range targets {
				if !swept[t.dir] && slices.Contains(edit.copiesOf(u.name), t.id) {
					swept[t.dir] = true
					sweepStaged(t.dir)
				}
			}
		}
		m := home.NewMutation(inv.dirs.Home)
		for _, u := range live {
			restore := r.about(u.name)
			err := inv.stageUpdate(ctx, m, r.gitDir, u, r.bodies, edit.copiesOf(u.name))
			restore()
			if err != nil {
				m.Discard()
				return err
			}
		}
		if len(live) > 0 {
			backs := make([]func(), 0, len(live))
			for _, u := range live {
				backs = append(backs, reenterReplaced(u.folder))
			}
			err := m.Apply(inv.refs(ctx))
			for _, back := range backs {
				back()
			}
			if err != nil {
				return err
			}
			inv.recordVersions(updatedVersions(ctx, inv, live))
		}
		for _, u := range live {
			if u.checkout == "" {
				continue
			}
			if err := inv.git.RemoveCheckout(ctx, r.gitDir, u.checkout); err != nil {
				inv.out.debugf("cannot remove the registration of %s, which the next command prunes: %v", u.checkout, err)
			}
		}
		staged = live
		for _, u := range conflicted {
			from, to := u.versions()
			start := mergeStart{mine: u.merge.Mine, theirs: u.merge.Theirs, merged: u.merged, message: updateMergeMessage(u.name, from, to)}
			if err := inv.startMerge(ctx, r.gitDir, u.name, start); err != nil {
				r.drop(u.name, failureOf(storeFailure(err)))
				continue
			}
			pending = append(pending, u)
		}
		if len(staged)+len(pending) == 0 {
			return errNothingApplied
		}
		return nil
	})
	switch {
	case errors.Is(err, errNothingApplied):
		return nil
	case err != nil:
		return mutationFailure(err)
	}
	r.applied, r.pending = staged, append(r.pending, pending...)
	return nil
}

// updatedVersions is the version each managed skill of live is at once its
// update is applied, for the installs file: the candidate's, with the
// commit of its source this machine last fetched when that commit holds it.
// A fork's is its own commits on top of a base version, which a snapshot
// names by its hub branch, so a fork has none.
func updatedVersions(ctx context.Context, inv *invocation, live []*updating) []home.Install {
	var versions []home.Install
	for _, u := range live {
		if u.fork != nil || u.upstream != nil || !u.next.HasImport || u.next.Import.Source == "" {
			continue
		}
		in := home.SourceInstall(u.name, u.next.Import.Source, u.next.Import.Dir())
		in.Hash, in.SourceCommit = u.next.Import.Hash, inv.fetchedHolding(ctx, u.next)
		versions = append(versions, in)
	}
	return versions
}

// recheckUpdate reads again, under the lock, everything the update of one
// skill replaces or depends on, and refuses the skill when any of it is no
// longer what judgeUpdate read: the import branch, which a fork of the name
// would supersede; whether a merge is pending for the skill, one pending
// now refusing an update that merges anew; the settings entry of the
// source; the upstream-removed marker and the candidate, which a check may
// have written meanwhile; and the library directory, whose content an edit
// made since it was captured would otherwise be replaced unseen: the
// fingerprint was captured before git read the directory, so it covers
// what the update merged too. A removed source is answered for before the
// marker, in the order judgeUpdate answers for them.
func (inv *invocation) recheckUpdate(u *updating, values map[string]string, sources map[string]bool) *failure {
	name := u.name
	again := "run '" + skillCommand("update", name) + "' again"
	switch {
	case values[lineage.ManagedRef(name)] != u.rec.Commit || values[lineage.ForkRef(name)] != "":
		return refuse(exitRefused, "the import branch "+lineage.ManagedRef(name)+" moved while "+name+" was being updated, so nothing was changed", again)
	case u.checkout == "" && inv.mergePending(name):
		return pendingMergeRefusal(name, "updated")
	case !sources[u.rec.Import.Source]:
		return removedSourceRefusal(name, u.rec.Import.Source)
	case values[lineage.UpstreamRemovedRef(name)] != "":
		return upstreamRemovedRefusal(name)
	case values[lineage.CandidateRef(name)] != u.rec.CandidateCommit():
		return refuse(exitRefused, "the update candidate "+lineage.CandidateRef(name)+" moved while "+name+" was being updated, so nothing was changed",
			again+" to apply the update the last check found")
	case u.upstream != nil && values[lineage.UpstreamRef(name)] != u.rec.UpstreamCommit():
		return refuse(exitRefused, "the update "+lineage.UpstreamRef(name)+" moved while "+name+" was being updated, so nothing was changed", "")
	}
	live, err := home.State(u.folder)
	if err != nil {
		return failureOf(libraryFailure(filepath.Dir(u.folder), err))
	}
	folder, linked := inv.personFolder(name)
	if live != u.captured || linked != (u.folder != u.libPath) || linked && folder != u.folder {
		return changedWhileUpdating(name)
	}
	return nil
}

// stageUpdate records, under the lock, the steps of one skill's update, in
// the order the journal applies them: the import branch moved from the
// version the library holds to the candidate, with the tip read before the
// lock as its expected old value; the library directory, or the person's
// folder the library entry links to, replaced by the version the update
// lays out, the candidate's or its merge with the edits, see
// replaceFolder; the copies that held what agentx could have placed there
// refreshed with the new one, see refreshCopies; the checkout of a pending
// merge the update applies removed; and the candidate ref deleted, with
// the candidate as its expected old value, which the journal runs after
// every path step, so that a refusal on the way leaves it in place. A
// candidate a check moved on while the merge was pending stays, as the
// skill's next update.
//
// The files git ignores in the library directory are carried into the new
// one, as git checkout keeps them, but for a path the new version holds,
// which keeps the new version's file. What they held before stays in the
// retained library directory until the update is complete.
func (inv *invocation) stageUpdate(ctx context.Context, m *home.Mutation, gitDir string, u *updating, bodies map[string]string, recorded []string) error {
	lay := func(dest string) error { return materialise(dest, u.base, bodies) }
	u.done = placements{}
	if u.upstream == nil {
		m.Ref(gitDir, lineage.ManagedRef(u.name), u.rec.Commit, u.next.Commit)
	}
	if err := replaceFolder(m, u.folder, u.captured, u.target, lay, u.ignored); err != nil {
		return err
	}
	inv.refreshCopies(ctx, m, gitDir, u.name, u.target, u.placed, lay, recorded, &u.done)
	if u.checkout != "" {
		inv.leaveCheckout(u.checkout)
		checkout, err := home.State(u.checkout)
		if err != nil {
			return err
		}
		m.Remove(u.checkout, checkout)
	}
	if u.rec.CandidateCommit() == u.next.Commit {
		m.Ref(gitDir, lineage.CandidateRef(u.name), u.next.Commit, "")
	}
	if u.upstream != nil && u.rec.UpstreamCommit() == u.upstream.Commit {
		m.Ref(gitDir, lineage.UpstreamRef(u.name), u.upstream.Commit, "")
	}
	return nil
}

// report reports every skill the run updated and every merge it left
// pending, and in a run of several names ends each, see end. The machine is read again for the skills it updated, which are
// reported as they now stand, in name order: a warning for each whose new
// version names it otherwise, one library_skill event each, carrying every
// placement as skill list reports them, and the line that says what the
// run did. Every merge left pending is reported after them, in name order,
// see printConflicts, and costs its skill as a refusal does: the skill was
// not updated, and the run exits 4 for it.
func (r *updateRun) report(ctx context.Context) error {
	if len(r.applied) > 0 {
		if err := r.reportApplied(ctx); err != nil {
			return err
		}
	}
	slices.SortFunc(r.pending, func(a, b *updating) int { return strings.Compare(a.name, b.name) })
	for _, u := range r.pending {
		r.inv.printConflicts(u.conflict, u.conflictsWith())
		if u.fork != nil {
			r.drop(u.name, forkConflictFailure(u, r.inv.checkoutPath(u.name)))
			continue
		}
		r.drop(u.name, conflictFailure(u.name, filepath.Join(r.inv.checkoutPath(u.name), u.rec.Import.Dir()), len(u.conflict.Files)))
	}
	return nil
}

// conflictsWith is what the merge left pending for u's skill merged the
// skill with, as the line that reports it names it: its update, from the
// content hash of its base to the candidate's; for a fork's merge with
// the hub, what forkUpdate.with names it; or, for a fork whose
// completed merge was merged again with commits made while it was pending,
// those commits.
func (u *updating) conflictsWith() string {
	switch {
	case u.fork != nil && u.fork.with != "":
		return u.fork.with
	case u.fork != nil && u.fork.remerge:
		return "the commits made while its merge was pending"
	}
	from, to := u.versions()
	return "its update from " + short(from.Import.Hash) + " to " + short(to.Import.Hash)
}

// versions are the version u's skill is updated from and the one it is
// updated to: its upstream's, for an update from there.
func (u *updating) versions() (from, to lineage.Record) {
	if u.upstream != nil {
		return lineage.Record{Import: u.upstream.Base.Import()}, lineage.Record{Import: u.upstream.Next.Import()}
	}
	return u.rec, u.next
}

// conflictFailure is how an update answers for a skill whose merge it left
// pending, path being the skill's directory in the checkout, which the
// files it lists are relative to: exit code 4, the library directory left
// as it is, and the ways on from there, all of them git's own but for the
// update that applies the merge once it is resolved and the one that gives
// it up.
func conflictFailure(name, path string, files int) *failure {
	return refuse(exitPendingMerge, name+" conflicts with its update in "+plural(files, "file")+", so the merge is pending",
		conflictHintAt(name, path))
}

// conflictHintAt is the hint of an update that left the merge of the skill
// called name pending, path being the skill's directory in the checkout.
func conflictHintAt(name, path string) string {
	return "resolve it with git in " + quotedPath(path) + " ('git add' each file you resolved, or 'git checkout --ours|--theirs <file>' then 'git add'; 'git commit' is optional), " +
		"then run '" + skillCommand("update", name) + "' again to apply it, or '" + skillCommand("update", name, "--abort") + "' to give it up"
}

// reportApplied is report's part for the skills the run updated.
func (r *updateRun) reportApplied(ctx context.Context) error {
	inv := r.inv
	slices.SortFunc(r.applied, func(a, b *updating) int { return strings.Compare(a.name, b.name) })
	inventory, err := inv.scan(ctx, "", false)
	if err != nil {
		return err
	}
	sc, err := inv.skillContext(ctx)
	if err != nil {
		return err
	}
	libs := librarySkills(inv.dirs.Library)
	for _, u := range r.applied {
		lib, ok := libs[u.name]
		switch {
		case !ok && u.fork != nil: // a fork whose library entry is elsewhere has nothing in the library to report
			r.end(u.name)
			continue
		case !ok:
			return fail(exitInternal, "the library holds no "+u.name+" after updating it", "run 'agentx doctor' and check the library it names")
		}
		inv.out.emit(sc.librarySkillEventFor(ctx, inv, inventory, lib, nil))
		r.end(u.name)
	}
	out := inv.out
	if !r.batch() {
		u := r.applied[0]
		from, to := u.versions()
		moved := " from " + short(from.Import.Hash) + " to " + short(to.Import.Hash)
		if u.upstream != nil {
			moved += " of " + sanitised(shownURL(u.upstream.Next.Source))
		}
		switch {
		case u.checkout != "" && u.fork != nil && u.rec.Import.Hash == u.next.Import.Hash:
			// A merge the hub step left pending moves no upstream version.
			moved = " with the merge you resolved"
		case u.checkout != "":
			moved += " with the merge you resolved"
		case u.edited:
			moved += " and merged its edits cleanly"
		}
		if u.fork != nil {
			moved += ", committed as " + short(u.fork.commit)
		}
		plain, painted := copiesNote(out, len(u.done.copies), len(u.done.skipped))
		inv.summary = "updated " + u.name + moved + plain
		out.done("updated " + out.paint(heading, sanitised(u.name)) + moved + painted)
		return nil
	}
	refreshed, skipped, merged := 0, 0, 0
	for _, u := range r.applied {
		refreshed += len(u.done.copies)
		skipped += len(u.done.skipped)
		if u.edited && u.checkout == "" {
			merged++
		}
	}
	var mergedNote, paintedMerged string
	if merged > 0 {
		mergedNote = ", " + plural(merged, "edited skill") + " merged cleanly"
		paintedMerged = ", " + out.paint(noteStyle, plural(merged, "edited skill")+" merged cleanly")
	}
	note, painted := copiesNote(out, refreshed, skipped)
	skips, paintedSkips := r.skippedNote(out)
	inv.summary = "updated " + plural(len(r.applied), "skill") + mergedNote + note + skips
	out.done("updated " + plural(len(r.applied), "skill") + paintedMerged + painted + paintedSkips)
	t := &table{}
	for _, u := range r.applied {
		notes, _ := copiesNote(out, len(u.done.copies), len(u.done.skipped))
		if u.fork != nil {
			notes = ", committed as " + short(u.fork.commit) + notes
		}
		switch {
		case u.checkout != "":
			notes = ", the merge you resolved" + notes
		case u.edited:
			notes = ", edits merged cleanly" + notes
		}
		from, to := u.versions()
		t.add(c(sanitised(u.name), heading), c(short(from.Import.Hash)+" -> "+short(to.Import.Hash), plain), c(strings.TrimPrefix(notes, ", "), noteStyle))
	}
	out.render(t, "  ")
	return nil
}

// skippedNote is what a run over every skill skipped, as its line and its
// result say it: how many skills whose source was removed, after a comma,
// or nothing when there were none.
func (r *updateRun) skippedNote(out *writer) (plain, painted string) {
	var notes []string
	switch n := len(r.sourceless); {
	case n == 1:
		notes = append(notes, "1 skill from a removed source skipped")
	case n > 1:
		notes = append(notes, fmt.Sprintf("%d skills from removed sources skipped", n))
	}
	for _, note := range notes {
		plain += ", " + note
		painted += ", " + out.paint(warnStyle, note)
	}
	return plain, painted
}

// unrecordableAt refuses to replace the directory of the skill called
// name, at libPath, while it holds paths git cannot record, a repository
// nested in it say, relative to the directory: what replaces the directory
// would discard them with no record of them anywhere. what is the
// replacement in words, "an update" say, and again the command line to
// run again once they are moved out.
func unrecordableAt(name, libPath string, unrecordable []string, what, again string) *failure {
	paths := make([]string, len(unrecordable))
	for i, p := range unrecordable {
		paths[i] = quotedPath(filepath.Join(libPath, filepath.FromSlash(p)))
	}
	return refuse(exitRefused, fmt.Sprintf("%s holds %s, which git cannot record", name, strings.Join(paths, ", ")),
		what+" would discard it with no record of it anywhere; move it out of the skill, then run '"+again+"' again")
}
