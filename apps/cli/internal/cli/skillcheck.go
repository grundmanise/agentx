package cli

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/spf13/cobra"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
	"github.com/grundmanise/agentx/apps/cli/internal/treeid"
)

// checkUpdatesCommand is the command every hint names to look for updates
// again.
const checkUpdatesCommand = "agentx skill check-updates"

func newSkillCheckUpdatesCommand(inv *invocation) *cobra.Command {
	return &cobra.Command{
		Use:         "check-updates",
		Short:       "Look for upstream updates and other machines' edits",
		Annotations: map[string]string{annotationSection: "updates"},
		Long: "Fetch every added source a managed skill came from, a forked skill's upstream\n" +
			"included, and report which skills have a newer upstream version, with the files\n" +
			"each one changes; skills from a source you removed are skipped. A forked skill is\n" +
			"compared by the upstream version it was last forked or updated from, whatever its\n" +
			"own commits changed. With a hub set, hub skills placed here are\n" +
			"also compared with what your other machines published to it. Nothing is applied:\n" +
			"apply an update with 'agentx skill update <name>', or read an upstream one first\n" +
			"with 'agentx skill diff <name> --update'.",
		Example: examples(
			"agentx skill check-updates", "fetch every source and report what is newer",
			"agentx skill check-updates && agentx skill update --all", "then apply every update",
		),
		Args: cobra.NoArgs,
		RunE: func(cmd *cobra.Command, args []string) error { return inv.skillCheckUpdates(cmd.Context()) },
	}
}

// updateAvailableEvent is one managed skill whose source, or for a forked
// skill whose upstream, holds a newer version than its base version, or
// whose branch another machine published to the hub: where it
// is published to and where it came from, the version it
// is at, a fork's being the last import merged into it, the version the
// check pinned as its candidate and every file that version changes, each
// path relative to the skill's directory.
type updateAvailableEvent struct {
	event
	Name                  string        `json:"name"`
	Kind                  string        `json:"kind"`
	Source                string        `json:"source,omitempty"`           // where the skill is published to
	Subpath               *string       `json:"subpath,omitempty"`          // the directory there, for a skill of a shared source
	Upstream              string        `json:"upstream,omitempty"`         // where a forked skill came from, which the update comes from
	UpstreamSubpath       *string       `json:"upstream_subpath,omitempty"` // the directory there
	SourceHash            string        `json:"source_hash"`
	Candidate             string        `json:"candidate"`
	CandidateHash         string        `json:"candidate_hash"`
	CandidateUpstreamTime string        `json:"candidate_upstream_time,omitempty"` // when another machine published the update, RFC 3339 in UTC: the hub tip's committer time; absent for a newer upstream version and for a hub tip that is an import commit
	Files                 []changedFile `json:"files"`
	UpstreamName          string        `json:"upstream_name,omitempty"` // present when the upstream names the skill otherwise

	local string // a hub update's: the commit the skill's branch holds here
}

// fromHub reports whether ev is what the hub holds for a hub skill,
// which another machine published, rather than a newer upstream version: it
// names the hub as its source and carries none of the upstream fields.
func (ev updateAvailableEvent) fromHub() bool { return ev.local != "" }

// versions are the two versions an update goes from and to, as a line of
// text names them: the content hashes for an upstream update, the skill's
// own branch here and the hub's for one published from another machine.
func (ev updateAvailableEvent) versions() (from, to string) {
	if ev.fromHub() {
		return ev.local, ev.Candidate
	}
	return ev.SourceHash, ev.CandidateHash
}

// changedFile is one file a change of a skill touches, an update or a
// commit, with what the change does to it, in the words of a diff event.
type changedFile struct {
	Path   string `json:"path"`
	Status string `json:"status"`
}

// verdict is what a check found for one managed skill in the source commit
// it fetched.
type verdict int

const (
	verdictCurrent verdict = iota // the source holds the base version, as an import would take it
	verdictUpdate                 // the source holds another version, which the candidate pins
	verdictRemoved                // the source holds no skill at the skill's subpath, nor one of its directory name
	verdictPresent                // the source holds the skill, but its newer version was not read or cannot be imported
)

// finding is one managed skill's verdict, with what the check writes for it
// under the lock: nothing for a skill whose branch no longer names tip, the
// import commit the comparison was made against, since that skill was
// compared with something it no longer is.
type finding struct {
	name      string
	source    string // the canonical URL of the source the skill came from
	tip       string
	verdict   verdict
	v         *imported // verdictUpdate: the version the candidate is the import commit of
	candidate string    // verdictUpdate: that commit
	marker    string    // verdictRemoved: the source commit that holds no skill at the subpath, nor one of its directory name
}

// checkFailure is one thing a check could not check: a source it could not
// fetch or read, with the managed skills that came from it, or one skill
// whose newer version cannot be imported.
type checkFailure struct {
	source string   // the canonical URL of the source, the one the skill came from for a skill's failure
	skill  bool     // the failure is the one skill's that skills names, not its source's
	fetch  bool     // the source could not be fetched at all
	skills []string // the skills left unchecked, by name; none for a source no managed skill came from
	f      *failure
}

// warning is the line a failure is reported with, naming what it left
// unchecked: the source and its skills, or the skill. A source no managed
// skill came from, which only the serve child fetches, leaves no skill
// unchecked and is named alone.
func (cf checkFailure) warning() string {
	switch {
	case cf.skill:
		return cf.skills[0] + ": " + cf.f.message
	case len(cf.skills) == 0:
		return cf.f.message
	}
	return cf.f.message + "; not checked: " + strings.Join(cf.skills, ", ")
}

// removedSkill is a managed skill whose source no longer holds it, with the
// source commit that does not.
type removedSkill struct {
	name, source, subpath, commit string
}

// checkReport is what one update check found and did, for skill
// check-updates to print and for the serve child to emit.
type checkReport struct {
	// idle is a check with nothing to fetch: no managed skill or fork comes
	// from a source this machine has, no source at all for the serve child,
	// or every one the check set out to fetch was removed while it ran. A
	// serve child whose settings name sources it has no store for is
	// not idle, each of them being a failure.
	idle      bool
	refreshed map[string]bool // the sources that were fetched and that the settings still hold, by canonical URL
	checked   int             // the managed skills the check recorded a verdict for
	updates   []updateAvailableEvent
	removed   []removedSkill
	failures  []checkFailure
	notes     []string // what a candidate the check moved leaves out or calls otherwise
	// hubFailed is set when the check set out to reach the hub and
	// could not.
	hubFailed bool
	// recorded is when the check ended well, as it wrote it, see
	// home.SetChecked: the zero time for a check that did not.
	recorded time.Time
	// unchanged is the hub check of the serve child that found the hub
	// holding what the last fetch of it left, see checkHubRemote: nothing
	// was fetched and nothing is written yet.
	unchanged bool
}

// skillCheckUpdates is agentx skill check-updates: the update check,
// printed, and every source or skill it could not check turned into the
// refusal a run over several sources answers with. What it could check is
// reported and pinned all the same.
func (inv *invocation) skillCheckUpdates(ctx context.Context) error {
	rep, err := inv.checkUpdates(ctx, false, "")
	if err != nil {
		return err
	}
	out := inv.out
	if rep.idle {
		inv.summary = "nothing to check: no managed skill comes from a source added on this machine"
		out.print("Nothing to check: no managed skill comes from a source added on this machine.")
		return nil
	}
	for _, cf := range rep.failures {
		out.warn(cf.warning())
	}
	for _, note := range rep.notes {
		out.warn(note)
	}
	for _, ev := range rep.updates {
		out.emit(ev)
	}
	inv.printCheck(rep)
	inv.summary = rep.summary()
	if len(rep.failures) > 0 {
		return checkRefusal(rep.failures)
	}
	return nil
}

// summary is the line that says what the check found, the one its text
// output starts with.
func (rep checkReport) summary() string {
	line := fmt.Sprintf("checked %s from %s: ", plural(rep.checked, "skill"), plural(len(rep.refreshed), "source"))
	switch n := len(rep.updates); n {
	case 0:
		line += "no update available"
	case 1:
		line += "1 update available"
	default:
		line += fmt.Sprintf("%d updates available", n)
	}
	if n := len(rep.removed); n > 0 {
		line += fmt.Sprintf(", %d upstream removed", n)
	}
	return line
}

// printCheck writes the text of a check: the summary, then one line per
// skill with an update, the files it changes under it, and one line per
// skill whose upstream removed it. A check that fetched no source because
// every fetch failed has no summary to give, and says so through its
// warnings alone.
func (inv *invocation) printCheck(rep checkReport) {
	out := inv.out
	if len(rep.refreshed) > 0 || len(rep.failures) == 0 {
		out.done(rep.summary())
	}
	for _, ev := range rep.updates {
		state := updateAvailable
		if ev.fromHub() {
			state = publishedElsewhere
		}
		from, to := ev.versions()
		out.print("  ", out.paint(heading, sanitised(ev.Name)), "  ", out.paint(warnStyle, state), "  ",
			short(from), " -> ", short(to), "  ", out.paint(noteStyle, plural(len(ev.Files), "file")))
		t := &table{}
		for _, f := range ev.Files {
			t.add(c("    "+f.Status, muted), c(quotedPath(f.Path), plain))
		}
		out.render(t, "")
	}
	for _, r := range rep.removed {
		where := r.source
		if r.subpath != "" {
			where += "/" + r.subpath
		}
		out.print("  ", out.paint(heading, sanitised(r.name)), "  ", out.paint(warnStyle, driftUpstreamRemoved), "  ",
			sanitised(where), " at ", short(r.commit))
	}
	if len(rep.updates) > 0 {
		out.print("Apply an update with ", out.paint(label, "agentx skill update <name>"),
			", or read it first with ", out.paint(label, "agentx skill diff <name> --update"), ".")
	}
}

// checkRefusal is how a check ends when something it set out to check could
// not be: the code every failure agrees on, as a fetch of several sources
// answers, and the source-level refusal when they disagree. It names every
// source with the skills it left unchecked, and every skill. The hint a
// fetch of several sources gives goes with it only when every failure is a
// source's, since a skill refused is none of what that hint says to check.
func checkRefusal(failures []checkFailure) error {
	st := failures[0].f.status
	sources := true
	for _, cf := range failures {
		if cf.f.status != st {
			st = exitSource
		}
		sources = sources && !cf.skill
	}
	if len(failures) == 1 {
		return fail(st, "could not check "+failures[0].warning(), failures[0].f.hint)
	}
	named := make([]string, len(failures))
	for i, cf := range failures {
		named[i] = cf.skills[0]
		if !cf.skill {
			named[i] = cf.source + " (" + strings.Join(cf.skills, ", ") + ")"
		}
	}
	hint := "the warnings name each failure"
	switch st {
	case exitSource, exitNotFound, exitStore: // what a run of several sources that failed that way says
		if sources {
			hint += "; " + refusalHint(st)
		}
	}
	return fail(st, "could not check "+strings.Join(named, ", "), hint)
}

// checkUpdates is the update check, which skill check-updates runs and the
// serve child runs once at start. It fetches every source a managed skill
// came from, in the user's git environment and outside the lock, compares
// each skill's base version with what its source holds now by tree id,
// writes the import commit of every newer version outside the lock, then
// records what it found in one mutation: the candidate and upstream-removed
// refs and last_fetched. Nothing is applied to the library.
//
// The hub is checked too, see hubDue and checkHub: hub skills
// placed here against what their other machines published. It is one more
// target of the same fetch, fetched once the shared sources are fetched and
// compared, and counted with them, see fetchSources; its last_fetched is
// stamped with the others' and a fetch of it that fails is a failure in the
// report as a shared source's is. An update found there is reported only
// for a skill whose branch, read again under the lock, is still the commit
// it was compared with.
//
// A check that ended well records when, see home.SetChecked, which an
// inventory carries as updates_checked: one that fetched a source the
// settings hold and reached the hub when it set out to. It is written
// under the lock that records the rest, see recordCheck, which is taken as
// soon as the fetch of the hub has ended: that fetch moved the
// remote-tracking branches an inventory reads, a scan waits for the hold,
// and so one inventory carries what the check found and its time. The
// comparison with the hub follows the hold, see checkHub: it writes
// nothing, and only says what the report names.
//
// serving is the serve child's check, which differs in three ways. It
// fetches every source of the settings, a source no skill was installed
// from included, so that its one check refreshes them all in this pass,
// each fetched once, and the source index serve answers searches from
// follows them; on a machine with no store, where nothing can be
// fetched, each is reported as not fetched rather than passed over. It
// takes the lock as the serve child does, waiting for a holder. And it
// reports no progress, where skill check-updates reports a progress event
// per source.
//
// A source the settings no longer hold is not fetched and its skills are
// left as they are, candidate and marker included: nothing names it to
// fetch, and adding it again is the user's to decide. A source that could
// not be fetched, and a skill whose newer version cannot be imported, are
// failures in the report and cost nothing else: every other source is still
// fetched, compared and recorded.
//
// only, when it is not "", is the canonical URL of the one source the
// check covers, as a publish to that source runs it, see publishShared:
// that source alone is fetched, whether or not a skill of it is held, and
// the hub is neither fetched nor checked, so it can neither
// fail nor slow that run. The hub's URL is the hub
// alone, as the serve child's periodic check runs it, see
// serveChecks.hub: it is fetched whether or not a hub skill
// is placed here, no shared source is, and a machine with no store
// is idle. "" is every source, as above.
func (inv *invocation) checkUpdates(ctx context.Context, serving bool, only string) (checkReport, error) {
	var rep checkReport
	s, err := inv.loadSettings()
	if err != nil {
		return rep, err
	}
	if len(s.Sources) == 0 { // nothing can be checked or refreshed, and nothing is spawned to find that out
		rep.idle = true
		return rep, nil
	}
	hub, _ := hubEntry(s)
	hubOnly := only != "" && only == hub.URL
	gitDir, exists, err := gitx.CheckStore(ctx, inv.git, inv.dirs.Home)
	if err != nil {
		return rep, storeFailure(err)
	}
	if !exists && (!serving || hubOnly) { // no managed skill, and nothing a source was fetched into
		rep.idle = true
		return rep, nil
	}
	if !exists {
		if gitDir, _, err = gitx.OpenStoreWaiting(ctx, inv.git, inv.dirs.Home); err != nil {
			return rep, storeFailure(err)
		}
	}
	records, hubSkills, err := inv.checkLineage(ctx, gitDir)
	if err != nil {
		return rep, err
	}
	bySource := inv.checkable(records, s)
	var targets []fetchTarget
	for _, entry := range sharedSources(s.Sources) {
		switch {
		case only != "" && entry.URL != only:
		case serving || only != "" || len(bySource[entry.URL]) > 0:
			targets = append(targets, target(entry))
		}
	}
	var acc hubCheck
	if only == "" || hubOnly {
		if acc, err = inv.hubDue(hubSkills, hubOnly); err != nil {
			return rep, err
		}
	}
	if acc.entry.URL != "" { // fetched last, counted with the shared sources
		targets = append(targets, target(acc.entry))
	}
	if len(targets) == 0 {
		rep.idle = true
		return rep, nil
	}
	run := &checkRun{inv: inv, gitDir: gitDir, owners: map[*imported][]lineage.Record{}}
	fetched := map[string]bool{}
	importing := lineage.NewRun()
	// The shared sources are compared, and their candidates written, before
	// the hub is fetched, so that nothing stands between the fetch that
	// moves the hub's remote-tracking branches and the hold of the lock
	// that records the check, see recordCheck.
	compared := func(results []source.Result) error {
		for i, res := range results {
			if targets[i].entry.Hub {
				continue
			}
			recs := bySource[res.Source.URL] // none for a source only the serve child fetches
			if res.Err != nil {
				// What the fetch of that source alone would fail with; a lock or
				// a recovery is no one source's, and fetchSources has refused
				// those already.
				run.failures = append(run.failures, checkFailure{source: res.Source.URL, fetch: true, skills: skillNamesOf(recs), f: fetchRefused(res)})
				continue
			}
			fetched[res.Source.URL] = true
			run.compare(ctx, res, recs)
		}
		return run.writeCandidates(ctx, importing)
	}
	results, stamps, err := inv.fetchSources(ctx, gitDir, targets, serving, !serving, nil, compared)
	if err != nil {
		return rep, err
	}
	var hubResult *source.Result
	unreached := "" // the hub, when the check set out to fetch it and could not
	if acc.entry.URL != "" {
		hubResult = &results[len(results)-1]
		if hubResult.Err == nil {
			fetched[acc.entry.URL] = true // stamped with the shared sources, under the one lock the check takes
		} else {
			unreached = acc.entry.URL
		}
	}
	timed := only == "" || hubOnly // a check of one shared source, which a publish to it runs, records no time
	live, hubLive, added, moved, recorded, journaled, err := inv.recordCheck(ctx, gitDir, serving, timed, unreached, run.findings, results, fetched, stamps, records)
	if !journaled || err == nil {
		// Recovery of a journal that could not be finished needs the
		// commits the staging refs hold; otherwise they are what the
		// candidate refs hold by now, or what no ref will ever hold.
		inv.dropImporting(ctx, gitDir, importing, len(run.versions))
	}
	if err != nil {
		return rep, err
	}
	rep.recorded = recorded
	if hubResult != nil {
		if err := inv.checkHub(ctx, gitDir, &acc, *hubResult); err != nil {
			return rep, err
		}
	}
	// A source removed while the check ran is not one it checked, and
	// neither is a fetch or a read of it that failed: the removal takes the
	// source's remote and staging refs away, which is often what made it
	// fail, and the check leaves the skills of a removed source alone.
	rep.refreshed = map[string]bool{}
	for url := range fetched {
		if added[url] {
			rep.refreshed[url] = true
		}
	}
	for _, cf := range append(acc.failures, run.failures...) {
		if added[cf.source] {
			rep.failures = append(rep.failures, cf)
		}
	}
	rep.hubFailed = acc.entry.URL != "" && !acc.fetched && added[acc.entry.URL]
	if len(rep.refreshed) == 0 && len(rep.failures) == 0 { // every source it set out to check was removed meanwhile
		rep.idle = true
		return rep, nil
	}
	checked := map[string]bool{} // the skills the check recorded a verdict for
	for _, fd := range run.findings {
		rec, ok := live[fd.name]
		if !ok || rec.Commit != fd.tip || !added[fd.source] {
			continue // the branch moved, or the source went, while the check ran: it recorded nothing for the skill
		}
		if fd.verdict == verdictPresent {
			continue // a failure names the skill as not checked; the write only cleared its marker
		}
		checked[fd.name] = true
		if fd.verdict == verdictRemoved && rec.Kind == lineage.KindManaged {
			rep.removed = append(rep.removed, removedSkill{name: fd.name, source: rec.Import.Source, subpath: rec.Import.Path, commit: fd.marker})
		}
		if fd.verdict == verdictUpdate && moved[fd.name] {
			for _, d := range fd.v.dropped {
				rep.notes = append(rep.notes, path.Join(fd.v.skill.Subpath, d)+" is not a regular file and is left out of the update of "+fd.name)
			}
		}
	}
	rep.checked = len(checked)
	if acc.fetched && added[acc.entry.URL] { // a skill both sources checked is counted once
		for _, name := range acc.skills {
			if _, ok := hubLive[name]; ok && !checked[name] {
				rep.checked++
			}
		}
	}
	var announced []lineage.Record
	for name := range checked {
		rec := live[name]
		if _, ok := rec.AtCandidate(); ok {
			announced = append(announced, rec)
		}
	}
	sort.Slice(announced, func(i, j int) bool { return announced[i].Name < announced[j].Name })
	sort.Slice(rep.removed, func(i, j int) bool { return rep.removed[i].name < rep.removed[j].name })
	if rep.updates, err = inv.describeCandidates(ctx, gitDir, hub.URL, announced); err != nil {
		return rep, err
	}
	for _, ev := range rep.updates {
		if ev.UpstreamName != "" && moved[ev.Name] {
			rep.notes = append(rep.notes, renameWarning(ev.Name, ev.UpstreamName))
		}
	}
	if acc.fetched && added[acc.entry.URL] {
		for _, ev := range acc.updates {
			// The branch moved, by an update that took the remote's commits
			// in, or the skill went, while the check ran: what it found is
			// no longer what the branch here lacks.
			if rec, ok := hubLive[ev.Name]; ok && rec.Commit == ev.local {
				rep.updates = append(rep.updates, ev)
			}
		}
		sort.SliceStable(rep.updates, func(i, j int) bool { return rep.updates[i].Name < rep.updates[j].Name })
	}
	return rep, nil
}

// hubCheck is what an update check found on the hub for hub skills
// placed on this machine, see hubDue and checkHub.
type hubCheck struct {
	entry    home.Source      // the hub's entry; its URL is "" when nothing is checked there
	placed   []lineage.Record // the skills compared with it, by name
	fetched  bool             // the fetch of it succeeded
	skills   []string         // the skills it checked, by name: placed but those failures name
	updates  []updateAvailableEvent
	failures []checkFailure // the fetch that failed, with the skills it left unchecked, or a skill it could not compare
}

// hubDue is what checkHub will check, read before anything is
// fetched: hub skills, the forks of hubSkills placed on this machine,
// and the hub's entry, whose fetch is then one target of the
// check's, after the shared sources, see fetchSources. Nothing is due when
// no hub is set, or, unless always, none of those skills is
// placed here: a check of the hub alone fetches it all the same,
// so that its remote-tracking branches hold what it holds.
func (inv *invocation) hubDue(hubSkills map[string]lineage.Record, always bool) (hubCheck, error) {
	var ac hubCheck
	entry, _, ok, err := inv.hubSource()
	if err != nil || !ok {
		return ac, err
	}
	for name, rec := range hubSkills {
		if inv.forkPlaced(name) {
			ac.placed = append(ac.placed, rec)
		}
	}
	if len(ac.placed) == 0 && !always {
		return ac, nil
	}
	sort.Slice(ac.placed, func(i, j int) bool { return ac.placed[i].Name < ac.placed[j].Name })
	ac.entry = entry
	return ac, nil
}

// checkHub is the update check of hub skills placed on this
// machine, see hubDue, against what the hub holds of them,
// which is what their other machines published, once the fetch of it, res,
// has ended. A fetch that failed is the failure of an unreachable source,
// naming every skill it left unchecked, and costs the check nothing else.
//
// A skill whose remote branch holds a commit its branch here lacks is an
// update: one merge-base per such skill, none for a skill whose remote
// branch is its tip or that the remote holds no branch of, then one read of
// every tree and one diff-tree of what the remote changed since the commit
// both share, the skill's directory left off each path. A remote branch
// that this one already holds, as one this machine published to and moved
// on from does, is none. One that shares no commit with it, as another
// machine that created a skill of the same name publishes, is an update
// that changes every file it holds, compared with the empty tree, which
// skill update merges with no merge base. A skill that cannot be
// compared, a merge-base that fails or a branch whose directory cannot be
// told, is a failure naming that skill alone. The event names the hub as
// its source and the remote branch's tip as its candidate, and leaves every
// upstream field empty: that is what tells it from an upstream's newer
// version. Nothing is written for it: the fetch's remote-tracking branches
// are what skill update takes in, and the caller stamps the hub's
// last_fetched with the shared sources'.
func (inv *invocation) checkHub(ctx context.Context, gitDir string, ac *hubCheck, res source.Result) error {
	url := ac.entry.URL
	if res.Err != nil {
		ac.failures = append(ac.failures, checkFailure{source: url, fetch: true, skills: skillNamesOf(ac.placed), f: uncheckedHub(url, res.Err)})
		return nil
	}
	ac.fetched = true
	tips, err := lineage.ListRemoteTips(ctx, inv.git, gitDir, source.RemoteName(source.ID(url)))
	if err != nil {
		return storeFailure(err)
	}
	unchecked := func(rec lineage.Record, err error) error {
		var f *failure
		if !errors.As(err, &f) {
			return err // a lock or a recovery, no one skill's
		}
		ac.failures = append(ac.failures, checkFailure{source: url, skill: true, skills: []string{rec.Name}, f: f})
		return nil
	}
	type published struct {
		rec            lineage.Record
		dir, base, tip string
		when           string // the tip's committer time, when the other machine recorded it
	}
	var behind []published
	for _, rec := range ac.placed {
		tip := tips[rec.Name].Commit
		if tip == "" || tip == rec.Commit {
			ac.skills = append(ac.skills, rec.Name)
			continue
		}
		base, err := mergeBase(ctx, inv.git, gitDir, rec.Commit, tip)
		if err != nil {
			if err := unchecked(rec, storeFailure(err)); err != nil {
				return err
			}
			continue
		}
		if base == tip { // nothing the branch here lacks
			ac.skills = append(ac.skills, rec.Name)
			continue
		}
		if base == "" { // no commit in common
			base = treeid.EmptyTree
		}
		dir, _, err := inv.forkDir(ctx, gitDir, rec)
		if err != nil {
			if err := unchecked(rec, err); err != nil {
				return err
			}
			continue
		}
		ac.skills = append(ac.skills, rec.Name)
		behind = append(behind, published{rec: rec, dir: dir, base: base, tip: tip, when: tips[rec.Name].Time})
	}
	if len(behind) == 0 {
		return nil
	}
	args := []string{"rev-parse"}
	for _, p := range behind {
		args = append(args, p.base+"^{tree}", p.tip+"^{tree}")
	}
	out, err := inv.git.Isolated(ctx, gitDir, args...)
	if err != nil {
		return storeFailure(err)
	}
	trees := strings.Fields(out)
	if len(trees) != 2*len(behind) {
		return storeFailure(fmt.Errorf("git rev-parse answered %d of %d trees", len(trees), 2*len(behind)))
	}
	var pairs strings.Builder
	for i := range behind {
		pairs.WriteString(trees[2*i] + " " + trees[2*i+1] + "\n")
	}
	out, err = inv.git.IsolatedInput(ctx, gitDir, strings.NewReader(pairs.String()), "diff-tree", "--stdin", "-r", "-z", "--no-renames", "--name-status")
	if err != nil {
		return storeFailure(err)
	}
	changes, err := parsePairDiffs(out)
	if err != nil {
		return storeFailure(err)
	}
	for i, p := range behind {
		ev := updateAvailableEvent{
			event: newEvent("update_available"), Name: p.rec.Name, Kind: eventKind(p.rec.Kind), Source: url,
			Candidate: p.tip, CandidateUpstreamTime: p.when, Files: []changedFile{}, local: p.rec.Commit,
		}
		for _, f := range changes[trees[2*i]+" "+trees[2*i+1]] {
			f.Path = strings.TrimPrefix(f.Path, p.dir+"/")
			ev.Files = append(ev.Files, f)
		}
		sort.Slice(ev.Files, func(i, j int) bool { return ev.Files[i].Path < ev.Files[j].Path })
		ac.updates = append(ac.updates, ev)
	}
	return nil
}

// uncheckedHub is unreachableRemote as a check reports it, in the shape
// of a shared source's failure, the remote named first, so that the
// refusal reads "could not check the hub <url>: ...". err is
// the fetch's, as fetchSources wraps it.
func uncheckedHub(url string, err error) *failure {
	f := unreachableRemote(url, err)
	reason := strings.TrimPrefix(err.Error(), source.ErrUnreachable.Error()+": ")
	return refuse(f.status, "the hub "+shownURL(url)+": cannot reach it: "+trimGit(reason), f.hint)
}

// checkLineage is the lineage an update check works from, read in the one
// for-each-ref a listing reads: every managed skill's import branch, and
// for every fork with a base version the record of that version, see
// lineage.Record.ForkBase, so that a fork is checked exactly as a managed
// skill at its base would be. A fork's base is the import commit its
// history names, read in one walk of the forks' histories, which serve
// keeps by tip. A fork with no base, a skill made by skill new or a fork of an
// unmanaged or a plugin's skill, has no upstream to check and is left out,
// as is one whose history does not say which import is its base.
//
// hubSkills are the hub skills, every fork, by name, each with its branch and its tip
// as the store holds them, which is what the hub's branch of it is
// compared with, see checkHub.
func (inv *invocation) checkLineage(ctx context.Context, gitDir string) (records, hubSkills map[string]lineage.Record, err error) {
	records, err = inv.listLineage(ctx, gitDir)
	if err == nil {
		err = lineage.ReadForks(ctx, inv.git, gitDir, records, inv.forkWalks)
	}
	if err != nil {
		return nil, nil, storeFailure(fmt.Errorf("store %s: %w", gitDir, err))
	}
	hubSkills = map[string]lineage.Record{}
	for name, rec := range records {
		if rec.Kind != lineage.KindFork {
			continue
		}
		hubSkills[name] = rec
		if base, ok := rec.ForkBase(); ok {
			records[name] = base
		} else {
			delete(records, name)
		}
	}
	return records, hubSkills, nil
}

// checkable are the skills an update check covers, by the canonical URL of
// their source, each source's by name: every managed skill whose lineage
// agentx can read, and every fork with a base version, see checkLineage,
// whose source the settings hold and whose directory the library holds. A
// fork is compared by its base version, the last import merged into it,
// whatever its own commits changed since: an update is a newer version of
// the upstream, and merging it is what keeps those commits. One whose
// source was removed is left as it is, since nothing names its source to
// fetch; one whose directory is gone has nothing to update, and skill list
// names it in a warning instead.
func (inv *invocation) checkable(records map[string]lineage.Record, s home.Settings) map[string][]lineage.Record {
	added := sourceURLs(s)
	bySource := map[string][]lineage.Record{}
	for _, rec := range records {
		if !rec.HasImport || !added[rec.Import.Source] || !inv.holdsSkill(rec.Name) {
			continue
		}
		bySource[rec.Import.Source] = append(bySource[rec.Import.Source], rec)
	}
	for _, recs := range bySource {
		sort.Slice(recs, func(i, j int) bool { return recs[i].Name < recs[j].Name })
	}
	return bySource
}

// holdsSkill reports whether the library holds a skill directory called
// name, one with a SKILL.md, the rule a listing lists a skill by. It reads
// one file's metadata and runs no git.
func (inv *invocation) holdsSkill(name string) bool {
	info, err := os.Stat(filepath.Join(inv.libraryPath(name), "SKILL.md"))
	return err == nil && info.Mode().IsRegular()
}

// skillNamesOf are the names of recs, in their order.
func skillNamesOf(recs []lineage.Record) []string {
	out := make([]string, len(recs))
	for i, rec := range recs {
		out[i] = rec.Name
	}
	return out
}

// checkRun is what one check collects between its fetches and its locked
// write: what it found for each skill, the versions it writes candidates
// for with the skills each one is for, and what it could not check.
type checkRun struct {
	inv      *invocation
	gitDir   string
	findings []finding
	versions []*imported
	owners   map[*imported][]lineage.Record
	failures []checkFailure
}

// compare decides what the commit a fetch brought holds for every managed
// skill of that source, by tree id and never by reading a file.
//
// A skill is looked for where its source holds it now, see sourceSkill:
// at its subpath, else in another directory of its name. A skill the
// commit holds in neither is upstream removed. One whose directory's tree
// is the base version's, the tree the import branch holds under the
// upstream's directory name, is
// current: the listing of the fetch carries every skill directory's tree,
// and the lineage the tree of every branch, so this costs no git at all,
// however many skills the source has.
//
// The others are read the way an install reads them, the whole commit
// listed once for all of them, and the import tree
// each would get is computed in process: a directory whose only difference
// is what an import leaves out, a symlink or a submodule, has the base
// version's import tree, and is current too. What is left differs in what
// an import keeps, and its files are read, fetching the blobs this machine
// does not hold in one batch, so that the candidate is the import commit an
// install of that version writes.
func (c *checkRun) compare(ctx context.Context, res source.Result, recs []lineage.Record) {
	listing, src := res.Listing, res.Source
	bySubpath := map[string][]lineage.Record{}
	var differing []source.Skill
	for _, rec := range recs {
		sk, ok := sourceSkill(listing, rec.Import)
		switch {
		case !ok:
			c.found(rec, verdictRemoved, func(fd *finding) { fd.marker = listing.Commit })
		case treeid.Wrap(rec.Import.Dir(), sk.Tree) == rec.Tree:
			c.found(rec, verdictCurrent, nil)
		default:
			if _, seen := bySubpath[sk.Subpath]; !seen {
				differing = append(differing, source.Skill{Subpath: sk.Subpath, Name: rec.Name, Tree: sk.Tree})
			}
			bySubpath[sk.Subpath] = append(bySubpath[sk.Subpath], rec)
		}
	}
	if len(differing) == 0 {
		return
	}
	// A read that fails leaves every skill it was reading for unchecked,
	// and the source's other skills stand: their verdicts need nothing it
	// would have read. The source still holds every skill it was reading
	// for, so none of them is upstream removed any longer.
	unchecked := func(subpaths []string, err error) {
		var f *failure
		if !errors.As(err, &f) {
			f = refuse(exitStore, err.Error(), "run 'agentx doctor' and check the store it names")
		}
		var left []string
		for _, p := range subpaths {
			for _, rec := range bySubpath[p] {
				c.found(rec, verdictPresent, nil)
			}
			left = append(left, skillNamesOf(bySubpath[p])...)
		}
		sort.Strings(left)
		c.failures = append(c.failures, checkFailure{source: src.URL, skills: left, f: f})
	}
	versions, missing, err := c.inv.listVersions(ctx, c.inv.sourceRepo(src.URL), src, listing.Commit, differing)
	if err != nil {
		var subpaths []string
		for _, sk := range differing {
			subpaths = append(subpaths, sk.Subpath)
		}
		unchecked(subpaths, err)
		return
	}
	var wanted []*imported
	for _, v := range versions {
		tree := v.version().ImportTree()
		var stale []lineage.Record
		for _, rec := range bySubpath[v.skill.Subpath] {
			if tree == rec.Tree {
				c.found(rec, verdictCurrent, nil)
			} else {
				stale = append(stale, rec)
			}
		}
		if len(stale) == 0 {
			continue
		}
		if f := c.inv.importable(v, src); f != nil {
			c.refused(stale, f)
			continue
		}
		c.owners[v] = stale
		wanted = append(wanted, v)
	}
	if len(wanted) == 0 {
		return
	}
	ready, err := c.inv.fillVersions(ctx, c.inv.sourceRepo(src.URL), src, wanted, missing, func(v *imported, f *failure) {
		if f != nil {
			c.refused(c.owners[v], f)
		}
	})
	if err != nil {
		var subpaths []string
		for _, v := range wanted {
			subpaths = append(subpaths, v.skill.Subpath)
		}
		unchecked(subpaths, err)
		return
	}
	c.versions = append(c.versions, ready...)
}

// sourceSkill is the skill of listing that the import imp names: the one
// at imp's subpath while a skill is there, else, when its source moved it,
// the first skill of the listing, in its order, whose directory has the
// name of imp's. Its Name is the listing's, and a skill found among the
// listing's trees alone, under a directory a listing leaves out, has
// none. found is false when the listing holds neither.
func sourceSkill(listing source.Listing, imp lineage.Import) (sk source.Skill, found bool) {
	for _, sk := range listing.Skills {
		if sk.Subpath == imp.Path {
			return sk, true
		}
	}
	if tree, ok := listing.Trees[imp.Path]; ok {
		return source.Skill{Subpath: imp.Path, Tree: tree}, true
	}
	dir := imp.Dir()
	for _, sk := range listing.Skills {
		if lineage.UpstreamDir(imp.Source, sk.Subpath) == dir {
			return sk, true
		}
	}
	return source.Skill{}, false
}

// found records the verdict for one skill against the tip it was compared
// with; set fills in what the verdict needs besides.
func (c *checkRun) found(rec lineage.Record, v verdict, set func(*finding)) {
	fd := finding{name: rec.Name, source: rec.Import.Source, tip: rec.Commit, verdict: v}
	if set != nil {
		set(&fd)
	}
	c.findings = append(c.findings, fd)
}

// refused records that the newer version of every skill of recs cannot be
// imported, for the reason f gives. Nothing about that version is recorded
// for them, and a candidate an earlier check pinned stays where it is; the
// source holds each of them all the same, so an upstream-removed marker
// goes.
func (c *checkRun) refused(recs []lineage.Record, f *failure) {
	for _, rec := range recs {
		c.found(rec, verdictPresent, nil)
		c.failures = append(c.failures, checkFailure{source: rec.Import.Source, skill: true, skills: []string{rec.Name}, f: f})
	}
}

// writeCandidates writes the import commit of every newer version the check
// found, all of them through one fast-import onto the staging refs of run,
// outside the lock, as an install writes its own. Each one is then the
// verdict of every skill it is newer than.
func (c *checkRun) writeCandidates(ctx context.Context, run string) error {
	if len(c.versions) == 0 {
		return nil
	}
	if err := c.inv.writeVersions(ctx, c.gitDir, run, c.versions); err != nil {
		return err
	}
	for _, v := range c.versions {
		for _, rec := range c.owners[v] {
			c.found(rec, verdictUpdate, func(fd *finding) { fd.v, fd.candidate = v, v.commit })
		}
	}
	return nil
}

// recordCheck writes what the check found in one mutation under the lock,
// the only hold of it after the network, and returns the lineage as the
// mutation left it, hub skills as that read found them, see
// checkLineage, the sources the settings hold once the fetches are done,
// and the skills whose candidate it moved. When every fetch failed it reads
// no lineage and returns no hub skills.
//
// The lineage is read again under the lock. A skill whose branch no longer
// names the import commit it was compared with, or that is gone, gets
// nothing: it was compared with something it no longer is. A fork's is the
// base its history names, read again with it, so a fork whose base an
// update moved meanwhile gets nothing either, while one its own commits
// moved is checked all the same. A fork gets no upstream-removed marker.
// Every other skill gets its candidate ref and its upstream-removed
// marker, each written, moved or deleted with the value it holds now as
// its expected old value, so that a ref something else moved is refused
// rather than overwritten: an update of the skill's own, or a removal,
// deletes the candidate with its value just the same. The settings get
// last_fetched for every source that fetched, and the write bumps the
// version file once; the skills that appeared in the shared sources of
// results are recorded under the same hold, see recordArrivals. With timed, the time of a check that fetched a source
// the settings still hold, and reached the hub when it set out to, is
// written before the lock is released, see home.SetChecked, and returned
// as recorded: unreached is the hub's URL when its fetch failed, and ""
// otherwise.
func (inv *invocation) recordCheck(
	ctx context.Context, gitDir string, wait, timed bool, unreached string, findings []finding, results []source.Result, fetched map[string]bool, stamps map[string]os.FileInfo, records map[string]lineage.Record,
) (
	live, hubSkills map[string]lineage.Record, added, moved map[string]bool, recorded time.Time, journaled bool, err error,
) {
	live, moved = records, map[string]bool{}
	if len(fetched) == 0 {
		// Every fetch failed: nothing was compared, and there is nothing to
		// write. The sources the settings hold are read again all the same,
		// a plain read of a file only ever replaced whole, so that a source
		// removed while its fetch ran is not reported as one that failed.
		s, err := inv.loadSettings()
		if err != nil {
			return nil, nil, nil, nil, recorded, false, err
		}
		return live, nil, sourceURLs(s), moved, recorded, false, nil
	}
	err = inv.holdLock(ctx, wait, true, func() error {
		var err error
		if live, hubSkills, err = inv.checkLineage(ctx, gitDir); err != nil {
			return err
		}
		s, err := inv.loadSettings()
		if err != nil {
			return err
		}
		inv.recordArrivals(s, results)
		at := time.Now()
		m := home.NewMutation(inv.dirs.Home)
		stamped := make(map[string]bool, len(fetched))
		for url := range fetched {
			stamped[url] = true
		}
		if err := inv.stampFetched(ctx, m, gitDir, s, stamped, stamps, nil, at.UTC().Format(time.RFC3339)); err != nil {
			m.Discard()
			return err
		}
		added = sourceURLs(s)
		sort.Slice(findings, func(i, j int) bool { return findings[i].name < findings[j].name })
		for _, fd := range findings {
			rec, ok := live[fd.name]
			if !ok || rec.Commit != fd.tip || !added[fd.source] {
				continue
			}
			candidate, marker := rec.CandidateCommit(), rec.UpstreamRemoved
			setCandidate, setMarker := "", ""
			switch fd.verdict {
			case verdictUpdate:
				setCandidate = fd.candidate
			case verdictRemoved:
				setMarker = fd.tip
			case verdictPresent: // the candidate stays as it is, whatever else was found for the skill
				setCandidate = candidate
			}
			if rec.Kind == lineage.KindFork {
				// A fork's upstream is only where newer versions come from,
				// so its removal there marks nothing: the fork just has no
				// update, and a candidate pinned earlier goes, as for a skill
				// found current.
				setMarker = marker
			}
			if candidate != setCandidate {
				m.Ref(gitDir, lineage.CandidateRef(fd.name), candidate, setCandidate)
				rec.Candidate = nil
				if setCandidate != "" {
					rec.Candidate = &lineage.Candidate{Commit: setCandidate, Tree: fd.v.tree, Import: fd.v.imp, HasImport: true}
					moved[fd.name] = true
				}
			}
			if marker != setMarker {
				m.Ref(gitDir, lineage.UpstreamRemovedRef(fd.name), marker, setMarker)
				rec.UpstreamRemoved = setMarker
			}
			live[fd.name] = rec
		}
		applied := m.Apply(inv.refs(ctx))
		journaled = m.Journaled()
		if applied != nil || !timed || added[unreached] || len(stamped) == 0 {
			return applied
		}
		if err := home.SetChecked(inv.dirs.Home, at); err != nil {
			return err
		}
		recorded = at
		return nil
	})
	if err != nil {
		return nil, nil, nil, nil, recorded, journaled, mutationFailure(err)
	}
	return live, hubSkills, added, moved, recorded, journaled, nil
}

// describeCandidates builds the update_available event of every record,
// each holding a candidate, in the order given: the two versions, and what
// the candidate does to each file of the base version. Both reads cover
// every candidate at once, so that a check that finds a hundred updates
// costs what one that finds one costs: one diff-tree reading every pair of
// trees from its standard input, each base version's against its
// candidate's, and one cat-file of every candidate's SKILL.md, whose name
// is the one an install of that version would take, and of a fork's base
// version's.
func (inv *invocation) describeCandidates(ctx context.Context, gitDir, hub string, recs []lineage.Record) ([]updateAvailableEvent, error) {
	if len(recs) == 0 {
		return nil, nil
	}
	var pairs, blobs strings.Builder
	seen := map[string]bool{}
	for _, rec := range recs {
		if pair := rec.Tree + " " + rec.Candidate.Tree; !seen[pair] {
			seen[pair] = true
			pairs.WriteString(pair + "\n")
		}
		blobs.WriteString(rec.Candidate.Commit + ":" + rec.Candidate.Import.Dir() + "/SKILL.md\n")
	}
	// A fork keeps the name it was forked under whatever its SKILL.md says,
	// and its SKILL.md takes the upstream's through the merge, so the
	// upstream renames it only when the candidate names it otherwise than
	// the base version did: the base's SKILL.md is read in the same batch.
	baseAt, n := map[int]int{}, len(recs)
	for i, rec := range recs {
		if rec.Kind == lineage.KindFork {
			blobs.WriteString(rec.Commit + ":" + rec.Import.Dir() + "/SKILL.md\n")
			baseAt[i], n = n, n+1
		}
	}
	out, err := inv.git.IsolatedInput(ctx, gitDir, strings.NewReader(pairs.String()), "diff-tree", "--stdin", "-r", "-z", "--no-renames", "--name-status")
	if err != nil {
		return nil, storeFailure(err)
	}
	changes, err := parsePairDiffs(out)
	if err != nil {
		return nil, storeFailure(err)
	}
	out, err = inv.git.IsolatedInput(ctx, gitDir, strings.NewReader(blobs.String()), "cat-file", "--batch")
	if err != nil {
		return nil, storeFailure(err)
	}
	bodies, err := batchInOrder(out, n)
	if err != nil {
		return nil, storeFailure(err)
	}
	events := make([]updateAvailableEvent, len(recs))
	for i, rec := range recs {
		c := rec.Candidate
		ev := updateAvailableEvent{
			event: newEvent("update_available"), Name: rec.Name, SourceHash: rec.Import.Hash,
			Candidate: c.Commit, CandidateHash: c.Import.Hash, Files: []changedFile{},
		}
		ev.Kind, ev.Source, ev.Subpath, ev.Upstream, ev.UpstreamSubpath = skillOrigin(rec, hub)
		prefix := rec.Import.Dir() + "/"
		for _, f := range changes[rec.Tree+" "+c.Tree] {
			f.Path = strings.TrimPrefix(f.Path, prefix)
			ev.Files = append(ev.Files, f)
		}
		sort.Slice(ev.Files, func(i, j int) bool { return ev.Files[i].Path < ev.Files[j].Path })
		name, _, _ := scan.SkillFrontmatter(bodies[i])
		was := rec.Name
		if j, ok := baseAt[i]; ok {
			was, _, _ = scan.SkillFrontmatter(bodies[j])
			if was == "" {
				was = rec.Import.Dir()
			}
		}
		ev.UpstreamName = upstreamRename(was, name, c.Import.Dir())
		events[i] = ev
	}
	return events, nil
}

// upstreamRename is the name an install of a newer version would give the
// skill called name, when it is not name, and "" otherwise: the name the
// frontmatter of the version's SKILL.md gives, else dir, the upstream's own
// directory name. The skill keeps its library name, its branch and its
// placements whatever the version calls it, and its SKILL.md is never
// rewritten.
func upstreamRename(name, frontmatter, dir string) string {
	if frontmatter == "" {
		frontmatter = dir
	}
	if frontmatter == name {
		return ""
	}
	return frontmatter
}

// renameWarning is the warning for an update that names the skill called
// name otherwise, upstream: the check gives it when it finds the update,
// and the update once it applied it.
func renameWarning(name, upstream string) string {
	return fmt.Sprintf("%s: the update names the skill %q; updating it keeps the name %s", name, upstream, name)
}

// parsePairDiffs reads what diff-tree --stdin -z --name-status prints for
// pairs of trees: for each pair its two ids on a line of their own, then a
// status and a path per file, each ended by a NUL. A status is a capital
// letter and an object id starts with a lower-case hex digit, which is how
// the next pair is told from the next file.
func parsePairDiffs(out string) (map[string][]changedFile, error) {
	changes := map[string][]changedFile{}
	for out != "" {
		pair, rest, ok := strings.Cut(out, "\n")
		if !ok || strings.Count(pair, " ") != 1 {
			return nil, fmt.Errorf("git diff-tree: cannot read the pair of trees at %q", pair)
		}
		out = rest
		files := []changedFile{}
		for out != "" && !isHexDigit(out[0]) {
			status, rest, ok := strings.Cut(out, "\x00")
			if !ok {
				return nil, fmt.Errorf("git diff-tree: truncated status at %q", out)
			}
			file, rest, ok := strings.Cut(rest, "\x00")
			if !ok {
				return nil, fmt.Errorf("git diff-tree: truncated path after status %q", status)
			}
			f := changedFile{Path: file, Status: diffModified}
			switch status {
			case "A":
				f.Status = diffAdded
			case "D":
				f.Status = diffDeleted
			}
			files = append(files, f)
			out = rest
		}
		changes[pair] = files
	}
	return changes, nil
}

func isHexDigit(b byte) bool { return b >= '0' && b <= '9' || b >= 'a' && b <= 'f' }

// batchInOrder reads cat-file --batch output for n requests into their
// bodies, in the order they were asked for: an object that is missing,
// which names no object this request could find, has an empty body.
func batchInOrder(out string, n int) ([]string, error) {
	bodies := make([]string, 0, n)
	for out != "" {
		header, rest, ok := strings.Cut(out, "\n")
		if !ok {
			return nil, fmt.Errorf("git cat-file: truncated output at %q", header)
		}
		fields := strings.Fields(header)
		size := -1
		if len(fields) == 3 {
			if v, err := strconv.Atoi(fields[2]); err == nil {
				size = v
			}
		}
		if size < 0 { // "<name> missing", or another answer that carries no object
			bodies = append(bodies, "")
			out = rest
			continue
		}
		if size > len(rest) {
			return nil, fmt.Errorf("git cat-file: truncated object %s", fields[0])
		}
		bodies = append(bodies, rest[:size])
		out = strings.TrimPrefix(rest[size:], "\n")
	}
	if len(bodies) != n {
		return nil, fmt.Errorf("git cat-file answered %d of %d requests", len(bodies), n)
	}
	return bodies, nil
}
