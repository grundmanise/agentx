package cli

import (
	"context"
	"errors"
	"fmt"
	"os"
	"slices"
	"strings"
	"time"

	"github.com/spf13/cobra"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
)

// progressEvent is one finished step of a run that does several, so that a
// caller can follow a long command. Subject names what the step was about
// and Current counts the steps done, this one included. A fetch run also
// emits one before its first step, Current 0 and no Subject, see
// fetchSources.
type progressEvent struct {
	event
	Phase   string `json:"phase"`
	Subject string `json:"subject,omitempty"`
	Current int    `json:"current"`
	Total   int    `json:"total,omitempty"` // absent when the run does not know it in advance
}

// fetchTarget is one source a fetch run covers: what to fetch, and the
// settings entry it was resolved from, which carries the pin and the alias
// the event repeats.
type fetchTarget struct {
	src   source.Source
	entry home.Source
}

func newSourceFetchCommand(inv *invocation) *cobra.Command {
	var all bool
	cmd := &cobra.Command{
		Use:         "fetch [<url|id>...]",
		Short:       "Fetch sources again and report what moved",
		Annotations: map[string]string{annotationSection: "sources"},
		Example: examples(
			"agentx source fetch anthropics/skills", "fetch one source again",
			"agentx source fetch --all", "fetch every source of this machine",
		),
		Long: "Fetch added sources again and report what moved. Name one or more sources by URL\n" +
			"or id, or pass --all to fetch every source of this machine. A path in a URL is\n" +
			"ignored: a fetch covers the whole source, whatever part of it you name.",
		Args: cobra.ArbitraryArgs,
		RunE: func(cmd *cobra.Command, args []string) error { return inv.sourceFetch(cmd.Context(), args, all) },
	}
	cmd.Flags().BoolVar(&all, "all", false, "fetch every source of this machine")
	return cmd
}

// sourceFetch re-fetches the named sources, or every one of them, in
// parallel and outside the lock, then records what moved in one settings
// write. It is the manual refresh of a source no skill was installed from,
// which skill check-updates does not fetch and the serve child fetches only
// in the update check it runs at start.
func (inv *invocation) sourceFetch(ctx context.Context, args []string, all bool) error {
	targets, err := inv.sourcesToFetch(ctx, args, all)
	if err != nil {
		return err
	}
	if len(targets) == 0 { // --all on a machine that has no source
		inv.out.print("No sources. Add one with ", inv.out.paint(label, "agentx source add <url>"), ".")
		return nil
	}
	gitDir, _, err := gitx.OpenStore(ctx, inv.git, inv.dirs.Home)
	if err != nil {
		return storeFailure(err)
	}
	// Each source that fetched is checked again in the worker that fetched
	// it: a fetch the user asked for is the moment to find out whether
	// what this machine may do there has changed.
	checks := make([]sourceCheck, len(targets))
	results, stamps, err := inv.fetchSources(ctx, gitDir, targets, false, true, func(i int) {
		checks[i] = inv.checkSource(ctx, targets[i].entry)
	}, nil)
	if err != nil {
		return err
	}
	err = inv.reportFetched(ctx, gitDir, targets, results, stamps, checks)
	if err == nil {
		for i, res := range results {
			if res.Err == nil && !checks[i].ok {
				// Every fetch finished and is recorded, but a stop cut this
				// check short and it answered nothing, so the run did not
				// do all it was asked and answers for the stop.
				return interruptedFailure()
			}
		}
	}
	return err
}

// fetchSources fetches targets, sources the settings hold, in parallel and
// outside the lock, and returns one result per target in the order given.
// It is the one fetch of an added source: source fetch runs it, and so do
// skill check-updates and the update check of the serve child. What it
// refuses is what is not one source's to answer for, a lock it could not
// take or a journal it could not recover; a source that could not be
// fetched is its result's error, and turning that into a refusal is the
// caller's, so that the serve child, which never exits for one, runs the
// same fetch. wait takes the lock as the serve child does, waiting for a
// holder rather than giving up, and progress reports one progress event
// with current 0 before the first fetch starts, then one per source as its
// fetch ends. then, when it is not nil, runs in the worker of
// each target that fetched, with its index, before its progress event, see
// source.FetchAll. beforeHub, when it is not nil, runs once every shared
// source is fetched and before the hub is, with the results so far; an
// error it returns ends the run.
//
// The lock is taken before the network and released again: an unfinished
// mutation journal is recovered, and a run that could not write the
// settings at the end refuses now rather than after fetching everything.
// The fetches themselves never hold it, so that a slow network cannot
// block a scan.
//
// The remotes are brought back in line with the settings here too. The
// settings hold the pin and the remote is derived from them, so a run
// interrupted between the two leaves a remote recording a ref the settings
// do not name. The remotes are read in one git process and only one that
// disagrees or is missing is written, which changes no pin: that is what the settings
// say, and only source add sets it. The repository of each shared source
// is stamped under that same hold, see source.RepoStamp, and the stamps
// are returned by source id, so that the end of the run, finding a source
// removed meanwhile, removes the repository it fetched into and not one an
// add of the same source made since.
func (inv *invocation) fetchSources(ctx context.Context, gitDir string, targets []fetchTarget, wait, progress bool, then func(i int), beforeHub func([]source.Result) error) ([]source.Result, map[string]os.FileInfo, error) {
	stamps := map[string]os.FileInfo{}
	if err := inv.holdLock(ctx, wait, false, func() error {
		if err := inv.alignRemotes(ctx, gitDir, targets); err != nil {
			return err
		}
		for _, t := range targets {
			if !t.entry.Hub {
				stamps[t.src.ID()] = source.RepoStamp(inv.dirs.Home, t.src.ID())
			}
		}
		return nil
	}); err != nil {
		return nil, nil, storeFailure(err)
	}
	// Shared sources are fetched in parallel, without blobs, see
	// source.FetchAll; the hub whole, once those are done, see
	// fetchForks. results keeps the order of targets, and then and the
	// progress events count both alike.
	var srcs []source.Source
	var shared, forks []int
	for i, t := range targets {
		if t.entry.Hub {
			forks = append(forks, i)
			continue
		}
		shared = append(shared, i)
		srcs = append(srcs, t.src)
	}
	var done func(source.Source, int)
	if progress {
		// The count before the first fetch starts, so that a caller shows
		// the total at once and not only as the fetches end: with one
		// source, the first event after this is already the last.
		inv.out.emit(progressEvent{event: newEvent("progress"), Phase: phaseFetch, Current: 0, Total: len(targets)})
		done = func(s source.Source, finished int) {
			inv.out.emit(progressEvent{event: newEvent("progress"), Phase: phaseFetch, Subject: s.URL, Current: finished, Total: len(targets)})
		}
	}
	var sharedThen func(int)
	if then != nil {
		sharedThen = func(j int) { then(shared[j]) }
	}
	results := make([]source.Result, len(targets))
	for j, res := range source.FetchAll(ctx, inv.git, inv.dirs.Home, srcs, sharedThen, done) {
		results[shared[j]] = res
	}
	if beforeHub != nil {
		if err := beforeHub(results); err != nil {
			return nil, nil, err
		}
	}
	for k, i := range forks {
		t := targets[i]
		results[i] = source.Result{Source: t.src}
		remote := source.RemoteName(t.src.ID())
		before, held := inv.hubSkillNames(ctx, gitDir, remote)
		if err := inv.fetchForks(ctx, gitDir, remote, false); err != nil {
			results[i].Err = fmt.Errorf("%w: %v", source.ErrUnreachable, err)
		} else {
			if after, ok := inv.hubSkillNames(ctx, gitDir, remote); ok {
				results[i].Listing = hubListing(before, after, held)
			}
			if then != nil {
				then(i)
			}
		}
		if done != nil { // failed or not, as for a shared source
			done(t.src, len(srcs)+k+1)
		}
	}
	return results, stamps, nil
}

// holdLock runs fn under the exclusive lock of agentx home, the way the
// command asked for it: signal rewrites the version file afterwards, as the
// last step of a mutation does, and wait waits for a holder until ctx is
// done rather than giving up at once, which is the serve child's way and
// no command's.
func (inv *invocation) holdLock(ctx context.Context, wait, signal bool, fn func() error) error {
	u := inv.refs(ctx)
	switch {
	case wait && signal:
		return home.MutateWaiting(ctx, inv.dirs.Home, u, fn)
	case wait:
		return home.MutateQuietWaiting(ctx, inv.dirs.Home, u, fn)
	case signal:
		return home.Mutate(inv.dirs.Home, u, fn)
	}
	return home.MutateQuiet(inv.dirs.Home, u, fn)
}

// alignRemotes rewrites the remote of every target that is not the one its
// settings entry wants, see source.RemoteOf: a URL, a refspec recording
// another pin, or promisor settings a run cut short left out. It runs under
// the lock, since git config fails rather than waits for its own lock file,
// and reads every remote in one git process, so a run whose remotes are
// right costs one.
//
// A shared source keeps its remote in a repository of its own, see
// source.RepoDir, and the hub in the store. A source the settings name and
// this machine has no remote for, as settings written on another machine or
// by hand leave it, gets its repository and its remote here, so the fetch
// that follows brings it onto this machine. The hub's forks are fetched
// whole from the repository; one written over a remote never fetched whole
// is fetched with --refetch the first time, see awaitWholeFetch.
func (inv *invocation) alignRemotes(ctx context.Context, gitDir string, targets []fetchTarget) error {
	remotes := source.Remotes(ctx, inv.git, gitDir)
	for _, t := range targets {
		dir, held := gitDir, remotes
		if !t.entry.Hub {
			var err error
			if dir, err = source.OpenRepo(ctx, inv.git, inv.dirs.Home, t.src.ID()); err != nil {
				return err
			}
			held = source.Remotes(ctx, inv.git, dir)
		}
		if remote := held[t.src.ID()]; remote == source.RemoteOf(t.entry) {
			continue
		}
		if err := source.Configure(ctx, inv.git, dir, t.entry); err != nil {
			return err
		}
		if t.entry.Hub {
			inv.awaitWholeFetch(remotes, t.entry)
		}
	}
	return nil
}

// reportFetched records the sources that fetched in one settings write,
// with what checks, one per target, found out about each, then reports
// every result in the order the command named them, so that the parallel
// work leaves no trace in the output. A source that failed is one warning
// naming it; the run then refuses, naming them all.
func (inv *invocation) reportFetched(ctx context.Context, gitDir string, targets []fetchTarget, results []source.Result, stamps map[string]os.FileInfo, checks []sourceCheck) error {
	now := time.Now().UTC().Format(time.RFC3339)
	fetched := make(map[string]bool, len(results))
	checked := make(map[string]sourceCheck, len(results))
	var failed []source.Result
	for i, res := range results {
		if res.Err == nil {
			fetched[res.Source.URL] = true
			checked[res.Source.URL] = checks[i]
		} else {
			failed = append(failed, res)
		}
	}
	written := map[string]home.Source{}
	if len(fetched) > 0 {
		// One write for the whole run, under the lock, on the settings as
		// they are now; see stampFetched.
		if err := home.Mutate(inv.dirs.Home, inv.refs(ctx), func() error {
			s, err := inv.loadSettings()
			if err != nil {
				return err
			}
			inv.recordArrivals(s, results)
			m := home.NewMutation(inv.dirs.Home)
			if err := inv.stampFetched(ctx, m, gitDir, s, fetched, stamps, checked, now); err != nil {
				m.Discard()
				return err
			}
			for _, entry := range s.Sources {
				written[entry.URL] = entry
			}
			return m.Apply(inv.refs(ctx))
		}); err != nil {
			return err
		}
	}
	if len(failed) > 0 {
		// A source removed while the run fetched took its repository with
		// it, which is what failed its fetch: it is gone, not failing, and
		// what the fetch wrote into the repository on its way out goes too.
		s, err := inv.loadSettings()
		if err != nil {
			return err
		}
		var kept, gone []source.Result
		for _, res := range failed {
			if s.FindSource(res.Source.URL) >= 0 {
				kept = append(kept, res)
			} else {
				gone = append(gone, res)
			}
		}
		failed = kept
		if len(gone) > 0 {
			if err := home.MutateQuiet(inv.dirs.Home, inv.refs(ctx), func() error {
				s, err := inv.loadSettings()
				if err != nil {
					return err
				}
				for _, res := range gone {
					if s.FindSource(res.Source.URL) < 0 {
						if err := source.RemoveRepoOf(inv.dirs.Home, res.Source.ID(), stamps[res.Source.ID()]); err != nil {
							return err
						}
					}
				}
				return nil
			}); err != nil {
				inv.out.debugf("the repositories of sources removed during the fetch stay behind: %v", err)
			}
		}
	}
	for i, res := range results {
		if res.Err != nil {
			if slices.ContainsFunc(failed, func(f source.Result) bool { return f.Source.URL == res.Source.URL }) {
				message, _ := fetchFailure(res)
				inv.out.warn(message)
			}
			continue
		}
		if !fetched[res.Source.URL] {
			continue // removed while this run fetched
		}
		entry, listing, check := written[res.Source.URL], res.Listing, checks[i]
		check.report(inv, res.Source.URL)
		ev := entryEvent(entry)
		ev.AccessReason = check.reason()
		if entry.Hub {
			n, _, err := inv.forkCount(ctx, gitDir, entry, source.RemoteName(res.Source.ID()))
			if err != nil {
				return storeFailure(err)
			}
			ev.Skills = &n
			inv.out.emit(ev)
			inv.out.done("re-fetched " + inv.out.paint(heading, entry.URL) + ": " + inv.out.paint(noteStyle, plural(n, "skill")))
			continue
		}
		n := len(listing.Skills)
		ev.Commit, ev.Previous, ev.Skills = listing.Commit, movedFrom(listing), &n
		inv.out.emit(ev)
		inv.out.done(inv.addLine(false, res.Source, listing) + ": " + inv.out.paint(noteStyle, plural(n, "skill")))
	}
	if len(failed) == 0 {
		return nil
	}
	return fetchRefusal(failed, len(results))
}

// stampFetched stages the settings write that ends a fetch run, under the
// lock the caller holds, on s as the settings are now: last_fetched, now,
// for every source of fetched, which are the canonical URLs of the sources
// that fetched, and what checked, by the same URLs, found out about those
// it checked; nil checks none. s is updated in place, so that the caller
// reports the entries as written. A source removed while the run fetched is not written back,
// and is taken out of fetched, so that nothing says a source is present and
// fresh once it is gone, and its repository goes when it is the one stamps
// names, see fetchSources. The file is written whatever it holds, as one
// write of the whole run.
func (inv *invocation) stampFetched(ctx context.Context, m *home.Mutation, gitDir string, s home.Settings, fetched map[string]bool, stamps map[string]os.FileInfo, checked map[string]sourceCheck, now string) error {
	var removed []string
	for url := range fetched {
		if i := s.FindSource(url); i >= 0 {
			s.Sources[i].LastFetched = now
			checked[url].apply(&s.Sources[i])
		} else {
			delete(fetched, url)
			removed = append(removed, url)
		}
	}
	// A fetch that finished after the removal put the source back, its
	// repository or, for the hub, its remote-tracking branches. Take it
	// away again under this same lock, so that a removal a fetch raced
	// still leaves nothing of the source.
	for _, url := range removed {
		if err := source.RemoveRepoOf(inv.dirs.Home, source.ID(url), stamps[source.ID(url)]); err != nil {
			return err
		}
		if err := source.Remove(ctx, inv.git, gitDir, source.ID(url)); err != nil {
			return err
		}
	}
	b, err := home.MarshalSettings(s)
	if err != nil {
		return err
	}
	return m.ReplaceFile(home.SettingsPath(inv.dirs.Home), b)
}

// fetchRefusal is how a run ends when a source it named could not be
// fetched. One run over several sources has one exit code, and it is the
// code every failure agrees on: fetching one source answers exactly as
// adding or listing that source would, and a run whose sources all failed
// the same way answers for that cause rather than flattening a vanished
// pin or a broken store into "unreachable". Only a run whose causes
// disagree, where no one code is true of them all, is the source-level
// refusal. Every failed source is named, so that the result event says
// which.
func fetchRefusal(failed []source.Result, total int) error {
	urls := make([]string, len(failed))
	for i, res := range failed {
		urls[i] = res.Source.URL
	}
	st := commonStatus(failed)
	if len(failed) == 1 {
		_, hint := fetchFailure(failed[0])
		return fail(st, "could not fetch "+urls[0], hint)
	}
	return fail(st, fmt.Sprintf("could not fetch %d of %s: %s", len(failed), plural(total, "source"), strings.Join(urls, ", ")),
		"the warnings name each failure; "+refusalHint(st))
}

// commonStatus is the exit status every failure of a run carries, and the
// source-level one when they carry more than one between them.
func commonStatus(failed []source.Result) status {
	var common status
	for i, res := range failed {
		var f *failure
		if !errors.As(sourceFailure(res.Err, res.Source), &f) {
			return exitSource // a lock or a recovery, which is not one source's
		}
		if i > 0 && f.status != common {
			return exitSource
		}
		common = f.status
	}
	return common
}

// refusalHint is what a run of several sources that failed the same way
// says to do about it, where a run over one repeats that source's own hint.
func refusalHint(st status) string {
	switch st {
	case exitNotFound:
		return "run 'agentx source list' to see what each source is pinned to and what this machine holds of it"
	case exitStore:
		return "run 'agentx doctor' and check the store it names"
	}
	return "check that you can reach every source and that a private one has a git credential helper (git config credential.helper) or an SSH key"
}

// fetchFailure is what one failed source says: the message and hint the
// exit code table would give it on its own, so that a warning names the
// same cause an add would have failed with, credential-free.
func fetchFailure(res source.Result) (message, hint string) {
	f := fetchRefused(res)
	return f.message, f.hint
}

// fetchRefused is fetchFailure as the refusal the fetch of that source
// alone would end with, its exit code included: the source-level one for
// an error the exit code table does not map.
func fetchRefused(res source.Result) *failure {
	var f *failure
	if !errors.As(sourceFailure(res.Err, res.Source), &f) {
		return refuse(exitSource, res.Source.URL+": "+res.Err.Error(), "")
	}
	message := f.message
	if !strings.Contains(message, res.Source.URL) {
		// A local git failure is mapped by the exit code table alone, which
		// knows no URL. In a run over several sources a warning that names
		// none says nothing about which source it is about, and the refusal
		// promises that the warnings name each failure.
		message = res.Source.URL + ": " + message
	}
	return refuse(f.status, message, f.hint)
}

// sourcesToFetch resolves the command line to the sources to fetch: every
// argument against the settings, or every source of the machine with
// --all. Each source is resolved before anything is fetched, so an
// argument that names none refuses the run before it touches the network.
func (inv *invocation) sourcesToFetch(ctx context.Context, args []string, all bool) ([]fetchTarget, error) {
	switch {
	case all && len(args) > 0:
		return nil, fail(exitUsage, "source fetch takes sources or --all, not both",
			"name the sources to fetch as <url|id>, or run 'agentx source fetch --all' to fetch every source")
	case !all && len(args) == 0:
		return nil, fail(exitUsage, "no source to fetch",
			"name one or more sources as <url|id>, or run 'agentx source fetch --all' to fetch every source")
	}
	s, err := inv.loadSettings()
	if err != nil {
		return nil, err
	}
	if all {
		targets := make([]fetchTarget, 0, len(s.Sources))
		for _, entry := range s.Sources {
			targets = append(targets, target(entry))
		}
		return targets, nil
	}
	var targets []fetchTarget
	seen := map[string]bool{}
	for _, arg := range args {
		src, entry, err := inv.findSource(ctx, arg)
		if err != nil {
			return nil, err
		}
		if src = inv.linkPin(ctx, src, entry); src.Ref != "" && src.Ref != entry.Pin {
			return nil, pinMismatch(src, entry)
		}
		if seen[entry.URL] { // named twice, by URL and by id, or by two forms of one URL
			continue
		}
		seen[entry.URL] = true
		targets = append(targets, target(entry))
	}
	return targets, nil
}

// sharedSources are the entries of sources the update check covers, and
// serve's search index as shared sources: every one but the hub, which
// holds no skill on one branch to check or list; the index lists its
// forks by their branches instead. Its forks are fetched whole by the
// commands that read them, see fetchForks; fetching it as a shared source
// would bring its objects in without their blobs, which its forks' history
// then lacks.
func sharedSources(sources []home.Source) []home.Source {
	var shared []home.Source
	for _, entry := range sources {
		if !entry.Hub {
			shared = append(shared, entry)
		}
	}
	return shared
}

// target is the fetch of one settings entry: the whole source at the pin
// the settings hold. A subpath the argument carried is dropped here, since
// a fetch covers the source whatever part of it was named.
func target(entry home.Source) fetchTarget {
	return fetchTarget{src: source.Source{URL: entry.URL, Ref: entry.Pin}, entry: entry}
}

// hubSkillNames is the names of the skills the hub's remote-tracking
// branches hold, sorted, and whether the last fetch of the hub left any
// remote-tracking branch to read: false for a hub never fetched, or one
// the store cannot list.
func (inv *invocation) hubSkillNames(ctx context.Context, gitDir, remote string) ([]string, bool) {
	if _, first := inv.unfetched.Load(remote); first {
		return nil, false
	}
	tips, err := lineage.ListRemote(ctx, inv.git, gitDir, remote)
	if err != nil {
		inv.out.debugf("the hub's branches could not be listed: %v", err)
		return nil, false
	}
	names := make([]string, 0, len(tips))
	for name := range tips {
		names = append(names, name)
	}
	slices.Sort(names)
	return names, true
}

// hubListing is what a fetch of the hub found, for recordArrivals: every
// skill of after, the hub's skills once fetched, in Whole, and in Appeared
// those before did not hold. A hub not read before the fetch, held false,
// has no skill that appeared. Pure.
func hubListing(before, after []string, held bool) source.Listing {
	l := source.Listing{Whole: []source.Skill{}}
	for _, name := range after {
		sk := source.Skill{Name: name, Subpath: name}
		l.Whole = append(l.Whole, sk)
		if held && !slices.Contains(before, name) {
			l.Appeared = append(l.Appeared, sk)
		}
	}
	return l
}
