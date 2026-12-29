package cli

import (
	"context"
	"errors"
	"slices"
	"sort"
	"strconv"
	"strings"

	"github.com/spf13/cobra"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
)

// A publish records the edits of one of your skills, what its skill
// directory holds that its branch does not, as one commit on its branch,
// and pushes the branch to the hub. Edits stay on this machine
// until they are published: there is no step between. It pushes only the
// skill's own branch, to the branch of the same name, never forced. A
// publish never merges: when the hub holds commits the skill
// lacks, another machine's, the skill is not pushed and nothing is
// recorded, and an update takes them in, see updateRun.hubStep.

// publishEvent is what one publish did with one skill.
type publishEvent struct {
	event
	Name    string `json:"name"`
	Outcome string `json:"outcome"`
	Commit  string `json:"commit,omitempty"` // what the remote's branch holds now, when the publish knows it
	Source  string `json:"source"`           // the URL of the source the skill is published to
	Branch  string `json:"branch,omitempty"` // the branch of a shared source the skill was pushed to, see publishShared
}

// The outcomes of a publish, one per skill.
const (
	publishPushed   = "pushed"     // the hub's branch now holds the skill's tip
	publishUpToDate = "up to date" // it held it already, and the skill had no edits to record
	publishRefused  = "refused"    // see the error
	// publishDeclined is a push the host refused, a hook of the remote's,
	// a protected branch or a rule of the hosting service: the error names
	// its reason.
	publishDeclined = "declined"
	// publishDenied is a push this machine may not make: the hub denied its
	// credentials, or none answered without asking.
	publishDenied = "denied"
	// publishMoved is a skill the hub holds commits of that it
	// lacks, published from another machine, while it holds commits or
	// edits of its own the remote lacks: the two diverged, and an update
	// has to take them in before it can be published. See the error.
	publishMoved = "moved"
	// publishBehind is a skill whose tip the hub's branch holds
	// in its history, with commits another machine published on top, and
	// which holds no edits: it has nothing to publish, and is not refused.
	publishBehind = "behind"
)

// phasePublish is the step a publish reports per skill, once the push
// answered or the skill was found to need none.
const phasePublish = "publish"

func newSkillPublishCommand(inv *invocation) *cobra.Command {
	var message, to string
	cmd := &cobra.Command{
		Use:         "publish [<name>...]",
		Short:       "Publish edits to the source or the hub",
		Annotations: map[string]string{annotationSection: "updates"},
		Long: "Publish the skills named, or with no name every hub skill the hub\n" +
			"holds: record the edits each directory holds as one commit on its branch,\n" +
			"then push the branches to the hub in one push. Edits stay on this\n" +
			"machine until you publish them. A bare publish never creates a branch: name a\n" +
			"skill to publish it for the first time, or to put back one another machine\n" +
			"removed; it names each skill it skipped. The commit's message names the skill and\n" +
			"the files it changes, unless -m gives one; with -m, the edits an update recorded\n" +
			"are published in that one commit too, unless a rename or an update from upstream\n" +
			"lies between. Files git ignores are never published. When the hub\n" +
			"holds changes another machine published, nothing is recorded or pushed: run\n" +
			"'agentx skill update <name>' to get them first, then publish again. A push the\n" +
			"hub's host declines, by a hook or a protected branch, is reported\n" +
			"with its reason, never forced, and a branch of the same name that is another\n" +
			"skill is never pushed over.\n\n" +
			"A skill installed from a shared source is published only when you name it on its\n" +
			"own: its edits become one commit, under your own git identity, on the branch of\n" +
			"the source it is installed from, changing its folder alone, and the commit is\n" +
			"pushed there. No hub is needed. When the source changed the skill\n" +
			"since it was installed, nothing is pushed: run 'agentx skill update <name>'\n" +
			"first, then publish again.\n\n" +
			"A skill made on this machine is published to a source with --to, or, on a\n" +
			"machine with no hub, to the Default, see 'agentx source default'. It goes to\n" +
			"skills/<name> there, and is a skill of that source from then on.",
		Example: examples(
			"agentx skill publish release-notes", "publish a hub skill",
			"agentx skill publish release-notes triage", "publish two, a new one included, in one push",
			"agentx skill publish release-notes -m \"Cover reverted PRs\"", "with your own commit message",
			"agentx skill publish", "every hub skill the hub holds",
			"agentx skill publish pdf", "push edits of a shared source's skill to it",
			"agentx skill publish release-notes --to you/skills", "publish a new skill to a source",
		),
		Args: cobra.ArbitraryArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			if cmd.Flags().Changed("message") && strings.TrimSpace(message) == "" {
				return fail(exitUsage, "-m needs a message", "say what the edits do, or leave -m out for the message agentx writes")
			}
			if err := checkMessage(message); err != nil {
				return err
			}
			if cmd.Flags().Changed("to") && to == "" {
				return fail(exitUsage, "--to needs a source", "")
			}
			return inv.publishTo(cmd.Context(), args, to, message)
		},
	}
	cmd.Flags().StringVar(&to, "to", "", "the source to publish a new skill to")
	cmd.Flags().StringVarP(&message, "message", "m", "", "the message of the commit that records the edits, in place of the one agentx writes; its first line is the subject")
	return cmd
}

// publishTo publishes the skills called named to where they go: with to, or
// on a machine with a Default and no hub, one new skill goes to that
// source, see publishFirst; every other publish is publish's.
func (inv *invocation) publishTo(ctx context.Context, named []string, to, message string) error {
	named = publishNames(named)
	if to != "" && len(named) != 1 {
		return fail(exitUsage, "--to publishes one skill at a time", "")
	}
	if len(named) != 1 {
		return inv.publish(ctx, named, message)
	}
	if to == "" {
		if _, _, hub, err := inv.hubSource(); err != nil {
			return err
		} else if hub {
			return inv.publish(ctx, named, message)
		}
	}
	shared, err := inv.publishable(ctx, named)
	switch {
	case err != nil:
		return err
	case shared && to == "":
		return inv.publishShared(ctx, named[0], message)
	}
	entry, ok, err := inv.publishTarget(ctx, to)
	switch {
	case err != nil:
		return err
	case !ok:
		return refuse(exitRefused, "no source to publish "+sanitised(named[0])+" to", "")
	}
	return inv.publishFirst(ctx, named[0], entry, message)
}

// checkMessage refuses, before anything is looked up, a message -m gives
// that ends in a trailer agentx writes itself, which agentx would not read
// back from the commit, exit code 1. Every commit of a publish carries the
// message as writeCommits splits it.
func checkMessage(message string) error {
	text := strings.TrimSpace(message)
	if text == "" {
		return nil
	}
	subject, body, _ := strings.Cut(text, "\n")
	if _, err := lineage.ForkMessage(subject, body, lineage.ForkTrailers{}); errors.Is(err, lineage.ErrForkTrailer) {
		return trailerInMessage()
	}
	return nil
}

// trailerInMessage is the usage error of a message -m gives that ends in a
// trailer agentx writes itself.
func trailerInMessage() error {
	return fail(exitUsage, "-m may not end in a trailer agentx writes itself: "+lineage.TrailerBase+", "+lineage.TrailerMachine+" or one of the Agentx-Origin- trailers",
		"leave those lines out of the message, or move them out of its last paragraph")
}

// publishCommand is the command line that publishes the skills called
// names, in their order, or with none a bare publish.
func publishCommand(names ...string) string {
	if len(names) == 1 {
		return skillCommand("publish", names[0])
	}
	words := []string{"agentx", "skill", "publish"}
	if slices.ContainsFunc(names, func(n string) bool { return strings.HasPrefix(n, "-") }) {
		words = append(words, "--")
	}
	for _, n := range names {
		words = append(words, shellWord(n))
	}
	return strings.Join(words, " ")
}

// publishNames is the skills a publish was given, each once, in name
// order, which is the order it reports them in. Pure.
func publishNames(args []string) []string {
	names := slices.Clone(args)
	slices.Sort(names)
	return slices.Compact(names)
}

// publishing is one skill of a publish: what was found of it and what the
// publish did with it.
type publishing struct {
	name    string
	outcome string
	commit  string
	edits   *committing // the edits its directory holds, nil when it holds its tip
	// fold is the commit that records, under the message -m gives, every
	// edit the skill holds that the hub lacks, recorded or not,
	// see foldable; nil when -m gives none or they cannot be folded. With
	// edits, it is edits itself.
	fold *committing
	// foldRefused is set when -m gives a message and the commits the
	// hub lacks cannot be folded, see foldable: they keep
	// their own commits.
	foldRefused bool
	recorded    bool // the edits were recorded on its branch
	judged      bool // its edits were judged; a skill whose directory cannot be judged is refused
	push        bool // its branch goes in the push
	f           *failure
}

// publish publishes the skills called named, each once, or with none every
// hub skill on this machine whose branch the hub holds, see
// remoteSelection, naming each one it skips: a bare publish never creates a
// branch there, and a named skill the hub holds no branch of is pushed as
// any other, its push creating the branch. Named skills are judged first
// from what this machine holds, see publishable, so a skill a publish
// cannot cover is refused before the hub is looked up, and the whole run
// with it; a managed skill of a shared source named alone is published to
// that source instead, see publishShared, and one named beside others is
// refused. Then the hub is fetched once, and each skill is judged against
// its branch there, as the fetch left it, see judgePublish. The edits of
// every skill that goes on are recorded, see recordEdits, after the fetch
// and every refusal, so a remote out of reach or one that moved on records
// nothing. Then every skill with something to push goes in one push, see
// pushForks, and a ref the remote rejects is reported by what its answer
// means, never forced. One progress event per skill follows, then its
// publish event, in name order, then the library_skill event of each skill
// whose edits were recorded. Last, the old name's branch of a skill renamed
// here, whose branch the push created, goes, see dropRenamed.
func (inv *invocation) publish(ctx context.Context, named []string, message string) error {
	named = publishNames(named)
	if len(named) > 0 {
		switch shared, err := inv.publishable(ctx, named); {
		case err != nil:
			return err
		case shared:
			return inv.publishShared(ctx, named[0], message)
		}
	}
	gitDir, entry, hub, err := inv.hubRemote(ctx)
	if err != nil {
		return err
	}
	if err := inv.finishJournals(ctx); err != nil {
		return err
	}
	if err := inv.fetchRemote(ctx, gitDir, hub, entry.URL); err != nil {
		return err
	}
	records, err := inv.forkRecords(ctx, gitDir)
	if err != nil {
		return err
	}
	tips, err := lineage.ListRemote(ctx, inv.git, gitDir, hub)
	if err != nil {
		return storeFailure(err)
	}
	names := named
	if len(named) == 0 {
		names = hubSkills(records)
	}
	for _, n := range named {
		if records[n].Kind != lineage.KindFork {
			// A journal finished above took the skill away.
			return inv.noLibrarySkill(n)
		}
	}
	remote, err := inv.walkRemoteForks(ctx, gitDir, hub, tips, records, names)
	if err != nil {
		return err
	}
	if len(named) == 0 {
		var skipped []string
		names, skipped = remoteSelection(records, remote)
		for _, n := range skipped {
			inv.out.warn(sanitised(n) + " is not published: run '" + publishCommand(n) + "' to publish it")
		}
		if len(names) == 0 && len(skipped) > 0 {
			are := " are"
			if len(skipped) == 1 {
				are = " is"
			}
			inv.summary = "published no skill; " + plural(len(skipped), "skill") + are + " not published"
			return nil
		}
	}
	if len(names) == 0 {
		inv.summary = "no skill to publish"
		inv.out.print("You have no hub skill to publish. Create one with ", inv.out.paint(label, "agentx skill new <name>"), " or ", inv.out.paint(label, "agentx skill fork <name>"), ".")
		return nil
	}
	// The writer reads the user's identity and their core.excludesFile in
	// one read of their configuration, before git reads any skill
	// directory, so the ignore rules every judgement uses come with it.
	w, err := inv.newForkWriter(ctx, gitDir)
	if err != nil {
		return err
	}
	list := make([]*publishing, 0, len(names))
	byName := map[string]*publishing{}
	var ready []*committing
	edited, allJudged, recordedBefore := false, true, false
	for _, n := range names {
		p, err := inv.judgePublish(ctx, gitDir, records[n], remote, message)
		if err != nil {
			return err
		}
		edited, allJudged = edited || p.edits != nil || p.fold != nil, allJudged && p.judged
		recordedBefore = recordedBefore || p.push && p.foldRefused
		switch {
		case p.push && p.fold != nil:
			ready = append(ready, p.fold)
		case p.push && p.edits != nil:
			ready = append(ready, p.edits)
		}
		list, byName[n] = append(list, p), p
	}
	// A skill whose directory could not be judged may hold edits: its
	// refusal says what is wrong, and -m is not said to be unused while
	// any skill of the run was not judged. Edits an update, a fork or a
	// rename recorded keep their own commits when they cannot be folded,
	// see foldable, and the warning says so.
	if message != "" && allJudged && !edited {
		what := "no skill has edits to record"
		switch {
		case len(named) == 1 && recordedBefore:
			what = "the edits of " + sanitised(named[0]) + " were already recorded in separate commits, which a rename or an update from upstream keeps"
		case len(named) == 1:
			what = sanitised(named[0]) + " has no edits to record"
		}
		inv.out.warn(what + ", so -m was not used")
	}
	if len(ready) > 0 {
		recorded, err := inv.recordEdits(ctx, w, gitDir, ready, message, publishWords, func(n string, f *failure) {
			p := byName[n]
			p.push, p.outcome, p.f = false, publishRefused, f
		})
		if err != nil {
			return err
		}
		for _, c := range recorded {
			byName[c.site.name].recorded = true
		}
	}
	var branches []string
	for _, p := range list {
		if p.push {
			branches = append(branches, strings.TrimPrefix(lineage.ForkRef(p.name), "refs/heads/"))
		}
	}
	if len(branches) > 0 {
		if err := inv.pushForks(ctx, gitDir, hub, entry.URL, named, list, branches); err != nil {
			return inv.pushFailed(ctx, list, named, err)
		}
	}
	err = inv.reportPublished(ctx, list, entry.URL)
	inv.dropRenamed(ctx, gitDir, hub, records, remote, list)
	return err
}

// pushFailed answers a push that failed, err, after edits may have been
// recorded: the library_skill event of each skill whose edits were, and,
// for a push git could not make at all, exit code 3, a hint that the next
// publish pushes them. The publish of the skills called named, or with
// none every hub skill.
func (inv *invocation) pushFailed(ctx context.Context, list []*publishing, named []string, err error) error {
	var recorded []string
	for _, p := range list {
		if p.recorded {
			recorded = append(recorded, p.name)
		}
	}
	if len(recorded) == 0 {
		return err
	}
	if rerr := inv.reportRecorded(ctx, recorded); rerr != nil {
		return rerr
	}
	again := publishCommand(named...)
	f := failureOf(err)
	if f.status == exitSource {
		f.hint += "; the edits were recorded, so run '" + again + "' again once the hub can be reached"
	}
	return f
}

// publishable judges the named skills, in name order, from what this
// machine holds, before the hub is looked up or fetched: a hub skill, a
// fork branch's, passes; a managed skill of a shared source is shared, and
// published to its source, see publishShared, with no hub needed, when it
// is the one skill named; and a skill a publish cannot cover refuses the
// whole run: one this machine does not hold, exit code 5, with the hint to
// install it when the hub held it at the last fetch, an unmanaged skill,
// exit code 6, which has no source to publish to, and a skill of a shared
// source named beside others, exit code 1, see sharedBesideOthers. The
// lineage is read once for every name.
func (inv *invocation) publishable(ctx context.Context, names []string) (shared bool, err error) {
	gitDir, exists, err := gitx.CheckStore(ctx, inv.git, inv.dirs.Home)
	if err != nil {
		return false, storeFailure(err)
	}
	// The records are read without the fork warnings, which the read after
	// finishJournals gives once any journal left is finished.
	records := map[string]lineage.Record{}
	if exists {
		if records, err = lineage.List(ctx, inv.git, gitDir); err != nil {
			return false, storeFailure(err)
		}
	}
	var others []string
	for _, name := range names {
		if rec, ok := records[name]; ok {
			if rec.Kind != lineage.KindFork {
				others = append(others, name)
			}
			continue
		}
		return false, inv.unpublishable(ctx, name)
	}
	switch {
	case len(others) == 0:
		return false, nil
	case len(names) == 1:
		return true, nil
	}
	return false, sharedBesideOthers(others)
}

// unpublishable is the refusal of a named skill that is no branch of the
// store: an unmanaged skill, exit code 6, or one the library does
// not hold, exit code 5, see publishable.
func (inv *invocation) unpublishable(ctx context.Context, name string) error {
	_, held := librarySkill(inv.dirs.Library, name)
	// published is whether the hub held a skill of the name at
	// the last fetch, read without fetching: a fork of the name made here
	// would be another skill of the name, which a publish refuses, so the
	// hint offers to install the one published instead.
	published := false
	if _, remote, set, err := inv.hubSource(); err == nil && set {
		published = inv.remoteHolds(ctx, remote, name)
	}
	switch {
	case held:
		hint := "make it a hub skill with '" + adoptCommand(name) + "', then publish it"
		if published {
			hint += "; or move " + quotedPath(inv.libraryPath(name)) + " aside and install the one you published with '" + hubAddCommand(name) + "'"
		}
		return fail(exitRefused, sanitised(name)+" is not managed, so it has no source to publish to", hint)
	case published:
		f := failureOf(inv.noLibrarySkill(name))
		f.hint = "it is one of your skills on the hub; install it with '" + hubAddCommand(name) + "'"
		return f
	}
	return inv.noLibrarySkill(name)
}

// sharedBesideOthers refuses, exit code 1, a publish that names the skills
// of shared sources called shared beside other skills: a skill of a shared
// source is pushed to its own source, one at a time, and a publish of
// several skills pushes hub skills to the hub. Pure.
func sharedBesideOthers(shared []string) *failure {
	if len(shared) == 1 {
		return refuse(exitUsage, sanitised(shared[0])+" is installed from a shared source, which a skill is published to only when it is named alone",
			"publish it on its own with '"+publishCommand(shared[0])+"', and the other skills without it")
	}
	quoted := make([]string, len(shared))
	for i, n := range shared {
		quoted[i] = sanitised(n)
	}
	return refuse(exitUsage, strings.Join(quoted, ", ")+" are installed from shared sources, which a skill is published to only when it is named alone",
		"publish each of them on its own with 'agentx skill publish <name>', and the other skills without them")
}

// judgePublish decides what the publish does with the skill whose branch
// is rec, see publish, before anything is written. Its edits are judged
// first, see judgeEdits; a skill whose directory cannot be judged is
// refused. Then its branch on the hub: a skill the remote
// holds no branch of, or an ancestor of its tip on, is pushed, its edits
// recorded first; one whose tip the remote holds already is pushed when it
// has edits, and otherwise up to date; one whose remote branch is another
// skill is refused, exit code 6; one whose tip the remote branch descends
// from is behind, and not pushed, when it has no edits; and one the remote
// holds commits of that it lacks while it holds commits or edits of its
// own is refused, outcome moved, exit code 6, since a publish never
// merges: what the hub holds that the skill lacks is an
// update's to take in, see updateRun.hubStep.
//
// With message, the -m of the run, a skill pushed onto the hub's branch,
// which its tip descends from, is folded when it can be, see foldable: what
// it holds that the remote lacks, the commits an update, a fork or a rename
// recorded for its edits included, becomes one commit on the remote's tip
// under that message.
func (inv *invocation) judgePublish(ctx context.Context, gitDir string, rec lineage.Record, remote remoteForks, message string) (*publishing, error) {
	n := rec.Name
	p := &publishing{name: n}
	edits, err := inv.judgeEdits(ctx, gitDir, rec)
	var f *failure
	switch {
	case errors.As(err, &f):
		p.outcome, p.f = publishRefused, f
		return p, nil
	case err != nil:
		return nil, err
	}
	p.edits, p.judged = edits, true
	theirs := remote.tips[n]
	switch theirs {
	case "":
		// A skill renamed here and published under an old name keeps its
		// rename's commit, which is never folded, see foldable.
		p.push = true
		p.foldRefused = strings.TrimSpace(message) != "" && rec.Fork != nil && publishedName(n, rec.Fork.Renamed, remote.tips) != ""
		return p, nil
	case rec.Commit:
		if edits != nil {
			p.push = true
		} else {
			p.outcome, p.commit = publishUpToDate, theirs
		}
		return p, nil
	}
	// Is the remote tip in the skill's history, or the skill's tip in the
	// remote's? Neither is a divergence.
	ahead, err := inv.isAncestor(ctx, gitDir, theirs, rec.Commit)
	behind := false
	if err == nil && !ahead {
		behind, err = inv.isAncestor(ctx, gitDir, rec.Commit, theirs)
	}
	switch {
	case err != nil:
		p.outcome, p.f = publishRefused, failureOf(storeFailure(err))
	case ahead: // the hub holds nothing the skill lacks
		p.push = true
		if strings.TrimSpace(message) != "" {
			if p.fold, p.foldRefused, err = inv.foldEdits(ctx, gitDir, rec, theirs, remote.walked[theirs].Base, edits); err != nil {
				return nil, err
			}
		}
	case behind && edits == nil: // the skill holds nothing the hub lacks
		p.outcome, p.commit = publishBehind, theirs
	default: // the remote moved on, and the skill holds commits or edits of its own
		p.outcome, p.f = publishMoved, movedRefusal(n)
	}
	return p, nil
}

// movedRefusal refuses to publish the skill called name while the hub holds
// commits of it that it lacks, published from another machine, and it holds
// commits or edits of its own the remote lacks: a publish never merges, and
// an update takes them in first.
func movedRefusal(name string) *failure {
	return refuse(exitRefused, "the hub holds changes to "+sanitised(name)+" that this machine lacks, published from another machine",
		"run '"+skillCommand("update", name)+"' to get them, then publish again")
}

// committing is one skill whose edits a publish records: where it is, what
// its skill folder held when it was judged, and the commit written of it,
// which the branch moves to once the mutation is applied.
type committing struct {
	site     forkSite
	captured string // the skill folder's fingerprint, taken before git read it
	root     string // the root tree of the commit: the tip's, with the skill's directory as git wrote it
	sub      string // the tree git wrote of the skill folder, which the commit holds at the skill's directory
	parent   string // the commit's one parent, the tip when ""; a fold's is the hub's tip, see foldEdits
	commit   string
}

// foldEdits is the commit that folds what the skill whose branch is rec
// holds that the hub lacks, the remote's branch being at
// theirs, an ancestor of its tip, into one commit on theirs, see foldable;
// nil when it cannot be folded, refused true, or the skill has no
// library entry here. edits are the skill's edits not yet
// recorded, nil when it holds its tip; the fold records them too, and is
// edits itself then.
func (inv *invocation) foldEdits(ctx context.Context, gitDir string, rec lineage.Record, theirs, base string, edits *committing) (fold *committing, refused bool, err error) {
	ok, err := inv.foldable(ctx, gitDir, theirs, rec.Commit, base)
	if err != nil || !ok {
		return nil, err == nil, err
	}
	if edits != nil {
		edits.parent = theirs
		return edits, false, nil
	}
	if !inv.forkPlaced(rec.Name) {
		return nil, false, nil
	}
	f, err := inv.forkSiteOf(ctx, gitDir, rec)
	if err != nil {
		return nil, false, err
	}
	j, err := inv.judgeSite(ctx, f, false)
	if err != nil || !j.clean {
		return nil, false, err
	}
	return &committing{site: f, captured: j.captured, root: rec.Tree, sub: f.sub, parent: theirs}, false, nil
}

// foldable reports whether the commits of tip the hub's tip
// theirs lacks can be folded into one: none of them may carry what a
// skill's history is read for, see lineage.Resolve, so that the history
// of the fold, theirs and the one commit on it, says what the skill's
// says. A commit with no parent, a rename's and one naming an origin do;
// so does a merge naming another base than base, the one theirs's history
// names, as an update from upstream that was never published writes. The
// commits recorded for edits, the merges of what another machine
// published and commits made with git do not.
func (inv *invocation) foldable(ctx context.Context, gitDir, theirs, tip, base string) (bool, error) {
	const recordEnd = "\x01"
	out, err := inv.git.Isolated(ctx, gitDir, "log", "--format=%P%x00%B"+recordEnd, theirs+".."+tip)
	if err != nil {
		return false, storeFailure(err)
	}
	for _, record := range strings.Split(out, recordEnd) {
		record = strings.TrimPrefix(record, "\n")
		if strings.TrimSpace(record) == "" {
			continue
		}
		parents, message, _ := strings.Cut(record, "\x00")
		t, err := lineage.ParseFork(message)
		if strings.TrimSpace(parents) == "" || err != nil || lineage.RenamedFrom(message) != "" || t.Origin != (lineage.Origin{}) || t.Base != "" && t.Base != base {
			return false, nil
		}
	}
	return true, nil
}

// judgeEdits judges the edits of the skill whose branch is rec: its skill
// folder has to be there, it is captured and compared with its tip, and a
// folder that holds its tip has nothing to record, nil, as has a skill
// with no library entry on this machine. A repository nested in it that
// the ignore rules do not cover is refused, since git would record it as
// a link rather than its files. The root tree of the commit is the tip's
// with the skill's directory as git wrote the folder, see forkRoot, so an
// entry beside it that a commit made with git put there stays.
func (inv *invocation) judgeEdits(ctx context.Context, gitDir string, rec lineage.Record) (*committing, error) {
	if !inv.forkPlaced(rec.Name) {
		return nil, nil
	}
	f, err := inv.forkSiteOf(ctx, gitDir, rec)
	if err != nil {
		return nil, err
	}
	j, err := inv.judgeSite(ctx, f, false)
	switch {
	case err != nil:
		return nil, err
	case len(j.exposed) > 0:
		return nil, nestedRepoRefusal(f.name, j.exposed)
	case j.clean:
		return nil, nil
	}
	root, err := inv.forkRoot(ctx, f, j.written)
	if err != nil {
		return nil, err
	}
	return &committing{site: f, captured: j.captured, root: root, sub: j.written}, nil
}

// recordEdits records the edits of every skill of ready as one commit
// each, written by the fork commit writer w: the skill folder as git
// records it over a throwaway index loaded from the tip, so under every
// ignore rule a skill has, as the tree of a commit whose one parent is the
// tip, with the message -m gives or one naming the skill and the files the
// commit changes, see commitSubject. Every commit is written before the
// lock, and nothing points at it until one journaled mutation moves each
// branch to its commit, see applyCommits. A skill that changed meanwhile
// is handed to drop and left out, refused in the words of the command
// that records, words; the rest are returned. Recording never pushes.
func (inv *invocation) recordEdits(ctx context.Context, w *forkWriter, gitDir string, ready []*committing, message string, words recordWords, drop func(string, *failure)) ([]*committing, error) {
	if err := inv.writeCommits(ctx, w, gitDir, ready, message); err != nil {
		return nil, err
	}
	return inv.applyCommits(ctx, gitDir, ready, words, drop)
}

// recordWords is how a command that records edits refuses a skill that
// changed meanwhile: what the skill was being, as in "so it was not
// published", and the hint that runs it again for the skill called name.
type recordWords struct {
	what  string
	again func(name string) string
}

// publishWords are a publish's recordWords.
var publishWords = recordWords{what: "published", again: func(name string) string {
	return "run '" + publishCommand(name) + "' again to publish it as it is now"
}}

// writeCommits writes the commit of every skill of ready, before the lock:
// one diff-tree reads what each changes against its tip, which the
// generated subject summarises, and the writer writes each commit with the
// tip as its one parent.
func (inv *invocation) writeCommits(ctx context.Context, w *forkWriter, gitDir string, ready []*committing, message string) error {
	var pairs strings.Builder
	for _, c := range ready {
		pairs.WriteString(c.site.rec.Tree + " " + c.root + "\n")
	}
	parent := func(c *committing) string {
		if c.parent != "" {
			return c.parent
		}
		return c.site.rec.Commit
	}
	out, err := inv.git.IsolatedInput(ctx, gitDir, strings.NewReader(pairs.String()), "diff-tree", "--stdin", "-r", "-z", "--no-renames", "--name-status")
	if err != nil {
		return storeFailure(err)
	}
	changes, err := parsePairDiffs(out)
	if err != nil {
		return storeFailure(err)
	}
	for _, c := range ready {
		prefix := c.site.dir + "/"
		files := []changedFile{}
		for _, f := range changes[c.site.rec.Tree+" "+c.root] {
			f.Path = strings.TrimPrefix(f.Path, prefix)
			files = append(files, f)
		}
		subject, body := commitSubject(c.site.name, files), ""
		if text := strings.TrimSpace(message); text != "" {
			subject, body, _ = strings.Cut(text, "\n")
		}
		c.commit, err = w.commit(ctx, c.root, []string{parent(c)}, forkMessage{subject: subject, body: body})
		switch {
		case err != nil && strings.TrimSpace(message) != "" && errors.Is(err, lineage.ErrForkTrailer):
			// Only a message the user gave can carry a trailer of agentx's;
			// the command refuses one before anything is looked up, see
			// checkMessage, so this is a backstop.
			return trailerInMessage()
		case err != nil:
			return storeFailure(err)
		}
	}
	return nil
}

// applyCommits moves, under the lock and in one journaled mutation, the
// branch of every skill of ready to its commit. Each skill is read again
// first: its branch has to hold the tip its commit was written on and its
// skill folder has to hold what it held when it was judged; a skill for
// which either changed is dropped and the rest recorded, rather than
// record something nobody judged. A branch moved after that read, by a
// commit made with git, refuses the mutation before it changes anything,
// and the run records nothing.
func (inv *invocation) applyCommits(ctx context.Context, gitDir string, ready []*committing, words recordWords, drop func(string, *failure)) ([]*committing, error) {
	var applied []*committing
	err := home.Mutate(ctx, inv.dirs.Home, inv.refs(ctx), func() error {
		refs := make([]string, 0, len(ready))
		for _, c := range ready {
			refs = append(refs, c.site.rec.Ref)
		}
		values, err := inv.git.Refs(ctx).RefValues(gitDir, refs)
		if err != nil {
			return storeFailure(err)
		}
		m := home.NewMutation(inv.dirs.Home)
		for _, c := range ready {
			f := c.site
			if live, err := home.State(f.folder); err != nil || live != c.captured || values[f.rec.Ref] != f.rec.Commit {
				drop(f.name, refuse(exitRefused, sanitised(f.name)+" changed while its edits were being recorded, so it was not "+words.what, words.again(f.name)))
				continue
			}
			m.Ref(gitDir, f.rec.Ref, f.rec.Commit, c.commit)
			applied = append(applied, c)
		}
		return m.Apply(inv.refs(ctx))
	})
	if errors.Is(err, home.ErrMovedBeforeApply) {
		moved := strings.TrimPrefix(home.MovedRef(err), lineage.ForkPrefix)
		return nil, fail(exitRefused, sanitised(moved)+" changed while its edits were being recorded, so nothing was "+words.what, "run the command again")
	}
	if err != nil {
		return nil, mutationFailure(err)
	}
	return applied, nil
}

// commitVerbs is what the generated subject says a commit does to a file.
var commitVerbs = map[string]string{diffAdded: "add", diffModified: "edit", diffDeleted: "delete"}

// commitSubject is the subject of the commit a publish, or an update or a
// fork that records a skill's edits first, records them as when -m gives
// none: the skill, the first two files the commit
// changes, by path, each with what it does to them, and how many more it
// changes, as in "notes: edit SKILL.md, add examples.md and 3 more files".
// Paths are sanitised, so the subject stays one line.
func commitSubject(name string, files []changedFile) string {
	var said []string
	for _, f := range files[:min(2, len(files))] {
		said = append(said, commitVerbs[f.Status]+" "+sanitised(f.Path))
	}
	var what string
	switch len(files) {
	case 0:
		what = "edit"
	case 1:
		what = said[0]
	case 2:
		what = said[0] + " and " + said[1]
	default:
		what = said[0] + ", " + said[1] + " and " + plural(len(files)-2, "more file")
	}
	return name + ": " + what
}

// startHub gives the hub, the git remote called remote at url, its
// main branch before the first push to it, see gitx.StartHub: only
// when the last fetch found no skill's branch there does it ask the hub
// whether it holds any branch. A remote git cannot reach is exit code 3.
func (inv *invocation) startHub(ctx context.Context, gitDir, remote, url string) error {
	tips, err := lineage.ListRemote(ctx, inv.git, gitDir, remote)
	if err != nil {
		return storeFailure(err)
	}
	if len(tips) > 0 {
		return nil
	}
	if err := inv.git.StartHub(ctx, gitDir, remote); err != nil {
		return unreachableRemote(url, err)
	}
	return nil
}

// pushForks pushes branches in one push to the hub, the git
// remote called remote at url, and reads what it answered for each, see
// gitx.ClassifyPush, then what its branches hold now. A push git could not
// make at all is exit code 3, as a fetch is. A branch the remote moved on
// since the fetch is moved, as judgePublish finds one, a branch the host
// declined, by a hook, a protected branch or a rule of its own, is exit
// code 6 naming the host's reason, and a push this machine's credentials
// may not make is exit code 3; none is ever pushed again with force. The
// hints name the run's command, the publish of the skills called named or
// with none of every hub skill, and not each skill, so that a
// push refused for all of them alike ends with the one hint that fits.
func (inv *invocation) pushForks(ctx context.Context, gitDir, remote, url string, named []string, list []*publishing, branches []string) error {
	if err := inv.startHub(ctx, gitDir, remote, url); err != nil {
		return err
	}
	statuses, stderr, exit, err := inv.git.Push(ctx, gitDir, remote, branches)
	if err != nil {
		return unreachableRemote(url, err)
	}
	if len(statuses) == 0 && exit != 0 {
		if class, reason := gitx.ClassifyPush(gitx.PushStatus{}, false, stderr, exit); class == gitx.PushUnreachable {
			return unreachableRemote(url, errors.New(reason))
		}
	}
	answered := map[string]gitx.PushStatus{}
	for _, s := range statuses {
		answered[strings.TrimPrefix(s.To, "refs/heads/")] = s
	}
	tips, err := lineage.ListRemote(ctx, inv.git, gitDir, remote)
	if err != nil {
		return storeFailure(err)
	}
	again := "run '" + publishCommand(named...) + "' again"
	for _, p := range list {
		if !p.push {
			continue
		}
		branch := strings.TrimPrefix(lineage.ForkRef(p.name), "refs/heads/")
		s, found := answered[branch]
		class, reason := gitx.ClassifyPush(s, found, gitx.StderrFor(stderr, branch, branches), exit)
		switch class {
		case gitx.PushPushed:
			p.outcome, p.commit = publishPushed, tips[p.name]
		case gitx.PushUpToDate:
			p.outcome, p.commit = publishUpToDate, tips[p.name]
		case gitx.PushMoved:
			p.outcome, p.f = publishMoved, movedRefusal(p.name)
		case gitx.PushDeclined:
			p.outcome, p.f = publishDeclined, refuse(exitRefused, "the hub declined "+branch+": "+sanitised(reason),
				"once the hub takes it, "+again)
		case gitx.PushDenied:
			p.outcome, p.f = publishDenied, refuse(exitSource, "the hub "+shownURL(url)+" did not let this machine push "+branch+": "+sanitised(reason),
				deniedHint(gitx.DeniedFix(reason))+", then "+again)
		default:
			p.outcome, p.f = publishRefused, refuse(exitSource, "whether the hub took "+branch+" is not known: "+sanitised(reason), again)
		}
	}
	return nil
}

// deniedHint is what a push the hub denied tells the user to
// do first, see gitx.DeniedFix.
func deniedHint(fix gitx.DenialFix) string {
	switch fix {
	case gitx.FixHostKey:
		return "trust the host's SSH key by connecting to it once with ssh, which adds it to known_hosts"
	case gitx.FixAuthorise:
		return "authorise your token or key for the organisation, or allow this machine's IP address"
	}
	return "check that the git credential helper (git config credential.helper) or SSH key you use for it may push there"
}

// reportPublished reports every skill of the publish, in name order: one
// progress event each, its publish event, naming url as its source, and
// its line, or for a skill behind the hub a warning; then the
// library_skill event of each skill whose edits were recorded, as the
// machine now has it, read from one rescan; and the result, which answers
// for every skill that was not published, see refusals.
func (inv *invocation) reportPublished(ctx context.Context, list []*publishing, url string) error {
	out := inv.out
	run := refusals{verb: "published", mixed: "run 'agentx skill list' to see the state of each skill, then publish the rest one at a time"}
	pushed := 0
	var recorded []string
	for i, p := range list {
		out.emit(progressEvent{event: newEvent("progress"), Phase: phasePublish, Subject: p.name, Current: i + 1, Total: len(list)})
		out.emit(publishEvent{event: newEvent("publish"), Name: p.name, Outcome: p.outcome, Commit: p.commit, Source: url})
		name := out.paint(heading, sanitised(p.name))
		switch p.outcome {
		case publishPushed:
			pushed++
			out.done("published " + name + " as " + short(p.commit))
		case publishUpToDate:
			out.print(name, " is up to date on the hub")
		case publishBehind:
			out.warnWith(behindMessage(p.name), "run '"+skillCommand("update", p.name)+"' to get them")
		}
		if p.recorded {
			recorded = append(recorded, p.name)
		}
		if p.f != nil {
			run.add(p.name, p.f)
			if len(list) > 1 {
				out.warn(namedReason(p.name, p.f.message))
			}
		}
	}
	if err := inv.reportRecorded(ctx, recorded); err != nil {
		return err
	}
	switch {
	case len(list) == 1 && pushed == 1:
		inv.summary = "published " + sanitised(list[0].name)
	case len(list) == 1 && list[0].outcome == publishUpToDate:
		inv.summary = sanitised(list[0].name) + " is up to date on the hub"
	case len(list) == 1 && list[0].outcome == publishBehind:
		inv.summary = behindMessage(list[0].name)
	default:
		inv.summary = "published " + strconv.Itoa(pushed) + " of " + plural(len(list), "skill")
	}
	if f := run.failure(len(list), len(list)-len(run.broken)); f != nil {
		return f
	}
	return nil
}

// reportRecorded emits the library_skill event of every skill of names,
// whose edits the publish recorded, as the machine now has it, after one
// rescan.
func (inv *invocation) reportRecorded(ctx context.Context, names []string) error {
	if len(names) == 0 {
		return nil
	}
	sort.Strings(names)
	inventory, err := inv.scan(ctx, "", false)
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

// behindMessage is the warning for the skill called name, which the
// hub is ahead of: it has nothing to publish.
func behindMessage(name string) string {
	return sanitised(name) + " has nothing to publish; the hub holds changes published from another machine"
}
