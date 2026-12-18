package cli

import (
	"context"
	"errors"
	"io"
	"slices"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
)

// The actions an import takes for one skill entry of a snapshot, which its
// import_skill event reports, in the order the result counts them.
const (
	importInstalled = "installed" // the machine lacked it: installed, and placed as the snapshot records
	importUpdated   = "updated"   // moved forward to the version the snapshot names, or the latest for an entry that follows
	importPlaced    = "placed"    // at its version already, and placed in a configuration it was missing from
	importUnplaced  = "unplaced"  // at its version already, and taken out of configurations only
	importKept      = "kept"      // left as it is: at that version, or ahead of it, and placed as recorded
	importSkipped   = "skipped"   // not applied, for the reason the event carries
)

// importActions are the actions, in the order the result counts them.
var importActions = []string{importInstalled, importUpdated, importPlaced, importUnplaced, importKept, importSkipped}

// applySnapshot applies doc, a snapshot read and validated whole, to this
// machine; origin names where it was read from, as the question and the
// report name it. It is the one step after reading a snapshot, whatever it
// was read from.
//
// What the machine holds of each entry is read first, and is what each
// import_skill event's state and local_commit report. Then the command asks
// once, see confirmImport, before it writes or fetches anything, and only a
// yes goes on: the settings are replaced, the sources of the settings this
// machine has not added are added, and every skill entry is applied, see
// applyRun. Each change is made by the command that makes it on its own
// – skill add, skill update, skill place and skill remove – each one
// journaled mutation, so a run stopped part way leaves at most one
// unfinished journal, which the next command finishes as it finishes any
// other, and a second run applies the rest.
func (inv *invocation) applySnapshot(ctx context.Context, origin string, doc snapshot, yes bool, in io.Reader) error {
	here, err := inv.loadSettings()
	if err != nil {
		return err
	}
	hub := documentHub(doc.Settings)
	records, err := inv.lineageRecords(ctx)
	if err != nil {
		return err
	}
	remote, err := inv.remoteTips(ctx)
	if err != nil {
		return err
	}
	states := restoreStates(doc.Skills, records, remote, hub)
	if err := inv.confirmImport(origin, doc, in, yes); err != nil {
		return err
	}
	forgetAccess(&doc.Settings)
	keepHubRemote(&doc.Settings, here)
	if err := home.Mutate(inv.dirs.Home, inv.refs(ctx), func() error {
		now, err := inv.loadSettings()
		if err != nil {
			return err
		}
		doc.Settings.Telemetry = now.Telemetry       // consent is this machine's own
		doc.Settings.SkillsFolder = now.SkillsFolder // a path of this machine's own
		// What turning a configuration off took out on this machine, for
		// the configurations the snapshot keeps off.
		doc.Settings.DisabledPlacements = nil
		for id, names := range now.DisabledPlacements {
			if slices.Contains(doc.Settings.DisabledConfigurations, id) {
				if doc.Settings.DisabledPlacements == nil {
					doc.Settings.DisabledPlacements = map[string][]string{}
				}
				doc.Settings.DisabledPlacements[id] = names
			}
		}
		return home.SaveSettings(inv.dirs.Home, doc.Settings)
	}); err != nil {
		return mutationFailure(err)
	}
	inv.emitSettings(doc.Settings)
	adding, err := inv.unadded(ctx, doc.Settings)
	if err != nil {
		return err
	}
	run := newApplyRun(inv, hub, adding)
	if err := run.apply(ctx, states); err != nil {
		return err
	}
	for _, st := range states {
		inv.out.emit(st)
	}
	inv.printImported(states, doc.Settings, run)
	inv.summary = importSummary(states, run)
	return nil
}

// applyRun is one import's application of the skill entries of a snapshot,
// one entry after the other, in the order the snapshot holds them:
//
//   - A skill of a shared source is read at the commit of the source the
//     run fetched. A skill this machine lacks is installed at that version
//     when the entry follows, or when it is the version an exact entry
//     names, by its content hash; otherwise it is read at the source commit
//     the entry names, fetched by its id, and installed when that commit
//     holds the version. One this machine holds is kept when it is the
//     version the entry names or the fetched commit's, and otherwise
//     updated to the fetched commit's version by skill update, when the
//     entry follows or names that version. An exact entry whose version no
//     such commit holds is skipped.
//   - A hub skill this machine lacks is installed from the hub, at its
//     branch there, which must hold the commit an exact entry names. One
//     this machine holds moves forward only: to the version the entry
//     names, or the latest for one that follows, when that descends from
//     the one here, by skill update. It is kept when it is that version,
//     or descends from it.
//   - A skill whose histories diverged, that holds edits, whose merge is
//     pending, or that the machine holds as another skill is left as it
//     is, and skipped with the reason. Every skill installed or kept is
//     placed in the configurations the snapshot records.
//   - Then its placements are set to the recorded ones in the
//     configurations detected here, by skill place and skill remove --from.
//     A configuration of the snapshot this machine has not detected is
//     passed over, and so is a client that sees what Universal places.
//   - An unmanaged skill has no source to install it from: one the library
//     holds is placed, and any other is skipped.
//
// Before any entry is applied, every source an entry needs is fetched once,
// and then every other source of the settings this machine has not added,
// see unadded, is added by the steps of source add, so that the user never
// has to add a source of the settings again by hand.
//
// A skill the snapshot does not list is kept, and MCP servers and
// plugins are not applied.
type applyRun struct {
	inv     *invocation
	hub     string // the hub the snapshot's settings set, which the snapshot is read against
	gitDir  string
	records map[string]lineage.Record    // the branches of the store by name, before the run
	library map[string]scan.LibrarySkill // the library before the run
	held    map[string]librarySkillEvent // what the library holds of each entry before the run
	targets []placeTarget                // every detected configuration a placement can be made in
	reads   map[string][]string          // the skills directories each detected configuration reads, by id
	sources map[string]*sharedFetch      // the shared sources the run fetched, by canonical URL
	fetched map[string]bool              // the canonical URLs of the sources the run fetched, the hub included
	// The hub as the run fetched it: its git remote, the tip of
	// each hub skill it holds, and why it could not be fetched,
	// which every entry of a hub skill is skipped for.
	remote  string
	tips    map[string]string
	missing *failure
	// The source commits entries name that the run fetched by id, by source
	// repository and commit, and the
	// deletions of the refs that hold them, run when the run ends.
	pinned map[string]bool
	drops  []func()
	// The sources of the settings this machine had not added when they were
	// written, see unadded, by canonical URL, and what became of each: the
	// source event of its add, or why it could not be added. done counts the
	// adds that ended, and total all of them, for the progress events.
	adding map[string]bool
	added  map[string]sourceEvent
	failed map[string]*failure
	done   int
	total  int
}

// newApplyRun is the application of a snapshot whose settings set the
// hub at the URL hub, adding the sources in adding.
func newApplyRun(inv *invocation, hub string, adding []home.Source) *applyRun {
	r := &applyRun{inv: inv, hub: hub, fetched: map[string]bool{}, sources: map[string]*sharedFetch{}, pinned: map[string]bool{},
		adding: map[string]bool{}, added: map[string]sourceEvent{}, failed: map[string]*failure{}, total: len(adding)}
	for _, src := range adding {
		r.adding[src.URL] = true
	}
	return r
}

// sharedFetch is one shared source as the run fetched it, once, before any
// skill was applied.
type sharedFetch struct {
	src     source.Source
	entry   home.Source
	listing source.Listing
	err     *failure // why it could not be fetched, which every entry of it is skipped for
}

// apply applies every entry of states and fills in what was done: the
// action, the reason of a skip, and the placements after the run.
func (r *applyRun) apply(ctx context.Context, states []importSkillEvent) error {
	inv := r.inv
	defer func() {
		for _, drop := range r.drops {
			drop()
		}
	}()
	if len(states) > 0 {
		if err := r.read(ctx, states); err != nil {
			return err
		}
		if err := r.fetch(ctx, states); err != nil {
			return err
		}
	}
	if err := r.addRest(ctx); err != nil {
		return err
	}
	if len(states) == 0 {
		return nil
	}
	for i := range states {
		if err := r.entry(ctx, &states[i]); err != nil {
			return err
		}
	}
	// The placements each event reports are the ones the machine has now,
	// read by one scan of it, as an export reads them.
	inventory, err := inv.scan(ctx, lockWait, "", false)
	if err != nil {
		return err
	}
	s, err := inv.loadSettings()
	if err != nil {
		return err
	}
	modes, err := inv.copyModes(s)
	if err != nil {
		return err
	}
	library := librarySkills(inv.dirs.Library)
	for i := range states {
		st := &states[i]
		st.Placements = []string{}
		if lib, ok := library[st.Name]; ok {
			st.Placements = placementIDs(inv.placements(inventory, lib, modes))
		}
	}
	return nil
}

// read reads what the machine holds before anything is applied: the
// lineage, the library, and the placements and state of every library
// skill an entry names, from one scan.
func (r *applyRun) read(ctx context.Context, states []importSkillEvent) error {
	inv := r.inv
	sc, err := inv.skillContext(ctx)
	if err != nil {
		return err
	}
	inventory, err := inv.scan(ctx, lockWait, "", false)
	if err != nil {
		return err
	}
	r.gitDir = gitx.StorePath(inv.dirs.Home)
	r.records = sc.records
	r.library = librarySkills(inv.dirs.Library)
	r.held = map[string]librarySkillEvent{}
	for _, st := range states {
		if lib, ok := r.library[st.Name]; ok {
			r.held[st.Name] = sc.librarySkillEventFor(ctx, inv, inventory, lib, nil)
		}
	}
	r.targets = inv.detectedTargets()
	r.reads = map[string][]string{}
	for _, c := range scan.Detect(inv.dirs) {
		r.reads[c.Slug()] = scan.SkillsDirs(c, inv.dirs)
	}
	return nil
}

// fetch fetches, once each and before any skill is applied, every source an
// entry needs: the shared source of each entry of one that this machine
// lacks, that follows or that is held at another commit, as skill add
// --fetch fetches it, and the hub for such an entry of a hub skill,
// as skill add with no source fetches it. An entry held at the commit it
// names needs no source, so a second import of an unchanged snapshot
// reaches no remote. A source that cannot be fetched skips its entries; it
// costs no other.
func (r *applyRun) fetch(ctx context.Context, states []importSkillEvent) error {
	hub := false
	for _, st := range states {
		e := st.snapshotSkill
		if e.Kind == lineage.KindUnmanaged || r.gone(e) != nil {
			continue
		}
		if rec, ok := r.records[e.Name]; ok && e.Commit != "" && rec.Commit == e.Commit {
			continue
		}
		if hubRecord(e, r.hub) {
			hub = true
			continue
		}
		if _, ok := r.sources[e.Source]; ok {
			continue
		}
		fx, err := r.fetchShared(ctx, e.Source)
		if err != nil {
			return err
		}
		r.sources[e.Source] = fx
	}
	if hub {
		return r.fetchHub(ctx)
	}
	return nil
}

// fetchShared adds or fetches the shared source at url, at the pin the
// settings hold for it, as skill add --fetch does: a source the settings
// do not hold is added, and one an import of settings wrote, which this
// machine never fetched, is added for the first time.
func (r *applyRun) fetchShared(ctx context.Context, url string) (*sharedFetch, error) {
	inv := r.inv
	s, err := inv.loadSettings()
	if err != nil {
		return nil, err
	}
	fx := &sharedFetch{src: source.Source{URL: url}}
	if i := s.FindSource(url); i >= 0 {
		fx.src.Ref = s.Sources[i].Pin
	}
	fx.err, err = r.reach(ctx, url, func() error {
		var err error
		fx.listing, fx.entry, err = inv.addSource(ctx, fx.src)
		return err
	})
	if err != nil {
		return nil, err
	}
	return fx, nil
}

// fetchHub fetches the hub, as skill add with no source does,
// and reads the tip of each hub skill it holds. A hub
// this machine has not added, see unadded, is added instead, as source add
// --hub adds it, which fetches it as well.
func (r *applyRun) fetchHub(ctx context.Context) error {
	inv := r.inv
	entry, remote, ok, err := inv.hubSource()
	if err != nil {
		return err
	}
	if !ok {
		r.missing = noRemoteRefusal()
		return nil
	}
	r.missing, err = r.reach(ctx, entry.URL, func() error {
		gitDir := gitx.StorePath(inv.dirs.Home)
		if r.adding[entry.URL] {
			if err := inv.addHub(ctx, entry.URL); err != nil {
				return err
			}
		} else {
			var err error
			if gitDir, entry, remote, err = inv.hubRemote(ctx); err != nil {
				return err
			}
			if err := inv.fetchRemote(ctx, gitDir, remote, entry.URL); err != nil {
				return err
			}
		}
		if err := home.SyncExclude(gitDir, inv.systemFilesIgnored()); err != nil {
			return storeFailure(err)
		}
		tips, err := lineage.ListRemote(ctx, inv.git, gitDir, remote)
		if err != nil {
			return storeFailure(err)
		}
		r.gitDir, r.remote, r.tips = gitDir, remote, tips
		return nil
	})
	return err
}

// addRest adds, once the entries' sources are fetched, every source of the
// settings this machine had not added, see unadded, that no entry needed:
// a shared source by the steps of source add, at the pin the settings
// hold, and the hub by those of source add --hub. A source
// fetched for an entry, or that could not be, is not reached again.
func (r *applyRun) addRest(ctx context.Context) error {
	inv := r.inv
	s, err := inv.loadSettings()
	if err != nil {
		return err
	}
	for _, src := range s.Sources {
		if _, failed := r.failed[src.URL]; !r.adding[src.URL] || failed || r.fetched[src.URL] {
			continue
		}
		var err error
		if src.Hub {
			_, err = r.reach(ctx, src.URL, func() error { return inv.addHub(ctx, src.URL) })
		} else {
			_, err = r.reach(ctx, src.URL, func() error {
				_, _, err := inv.addSource(ctx, source.Source{URL: src.URL, Ref: src.Pin})
				return err
			})
		}
		if err != nil {
			return err
		}
	}
	return nil
}

// reach runs step, the steps of the command that adds or fetches the
// source at url, quietly, see quietly, and returns why the source could not
// be reached, nil when it was; an error is the run's, a stop included. A
// source the run adds, see unadded, is reported as source add reports it,
// by the source event its add emitted, and one that could not be added is a
// warning with the reason: it costs no other source and no skill, and the
// run goes on. Either way its add ends with a progress event of phase
// fetch, so the last one the run emits counts up to its total.
func (r *applyRun) reach(ctx context.Context, url string, step func() error) (*failure, error) {
	out := r.inv.out
	var ev *sourceEvent
	err := r.inv.quietlyCatching(func(e any) {
		if s, ok := e.(sourceEvent); ok {
			ev = &s
		}
	}, step)
	f, skip := skipped(ctx, err)
	if err != nil && !skip {
		return nil, err
	}
	if f == nil {
		r.fetched[url] = true
	}
	if !r.adding[url] {
		return f, nil
	}
	switch {
	case f != nil:
		r.failed[url] = f
		out.warn("could not add a source of the imported settings: " + f.message)
	case ev != nil:
		r.added[url] = *ev
		out.emit(*ev)
	}
	r.done++
	out.emit(progressEvent{event: newEvent("progress"), Phase: phaseFetch, Subject: shownURL(url), Current: r.done, Total: r.total})
	return f, nil
}

// entry applies one entry and records what was done. A step that refuses
// skips the entry with the refusal's message as its reason, and the run
// goes on; a stop, or an error that is no refusal, ends the run.
func (r *applyRun) entry(ctx context.Context, st *importSkillEvent) error {
	e := st.snapshotSkill
	if f := r.gone(e); f != nil {
		st.Action, st.Reason = importSkipped, f.message
		return nil
	}
	var action string
	var err error
	switch {
	case e.Kind == lineage.KindUnmanaged:
		action, err = r.unmanaged(ctx, e)
	case hubRecord(e, r.hub):
		action, err = r.hubSkill(ctx, e)
	default:
		action, err = r.sharedSkill(ctx, e)
	}
	if f, ok := skipped(ctx, err); ok {
		st.Action, st.Reason = importSkipped, f.message
		return nil
	} else if err != nil {
		return err
	}
	st.Action = action
	return nil
}

// skipped reports whether err is a refusal that skips one entry, or one
// source, rather than ending the run: any failure but a stop.
func skipped(ctx context.Context, err error) (*failure, bool) {
	var f *failure
	if err == nil || ctx.Err() != nil || !errors.As(err, &f) || f.status == exitInterrupted {
		return nil, false
	}
	return f, true
}

// gone skips an entry of a skill the store holds a branch of and the
// library holds no skill directory of, its directory or its fork's skill
// folder, deleted by hand: such a skill is not at its version and placed,
// so it is not kept, and the way back is the one skill list names. nil for
// any other entry.
func (r *applyRun) gone(e snapshotSkill) *failure {
	rec, ok := r.records[e.Name]
	if _, held := r.held[e.Name]; e.Kind == lineage.KindUnmanaged || !ok || held {
		return nil
	}
	if rec.Kind == lineage.KindFork {
		return skip(e.Name + " is a hub skill, and the library holds no skill directory for it; check it out again from its branch with '" + skillCommand("place", e.Name) + "'")
	}
	what, wayOut := skillContext{records: r.records}.absentNotice(r.inv, e.Name)
	return skip(what + "; " + wayOut)
}

// skip is the refusal that skips an entry for why.
func skip(why string) *failure { return refuse(exitRefused, why, "") }

// unmanaged applies an unmanaged entry: it has no source to install it
// from, so only a skill of that name the library holds, unmanaged too, is
// placed.
func (r *applyRun) unmanaged(ctx context.Context, e snapshotSkill) (string, error) {
	if _, ok := r.library[e.Name]; !ok {
		return "", skip(e.Name + " was created by hand, so there is no source to install it from")
	}
	if _, managed := r.records[e.Name]; managed {
		return "", skip("the snapshot lists " + e.Name + " as created by hand, and the one on this machine comes from a source")
	}
	return r.place(ctx, e, importKept)
}

// hubSkill applies an entry of a hub skill, see applyRun.
func (r *applyRun) hubSkill(ctx context.Context, e snapshotSkill) (string, error) {
	if r.missing != nil {
		return "", r.missing
	}
	tip := r.tips[e.Name]
	rec, ok := r.records[e.Name]
	if !ok || rec.Kind != lineage.KindFork {
		return r.installOwn(ctx, e, tip)
	}
	local := rec.Commit
	if e.Commit != "" && (e.Commit == local || r.ancestor(ctx, e.Commit, local)) {
		return r.place(ctx, e, importKept) // at the version the entry names, or ahead of it
	}
	if e.Commit == "" && (tip == "" || tip == local || r.ancestor(ctx, tip, local)) {
		return r.place(ctx, e, importKept) // the latest version is here already
	}
	if e.Commit != "" && !r.remoteHolds(ctx, e.Commit, tip) {
		return "", skip("the hub's skills/" + e.Name + " does not hold the version the snapshot names")
	}
	target := e.Commit
	if target == "" {
		target = tip
	}
	if !r.ancestor(ctx, local, target) {
		return "", skip(e.Name + " on this machine and the version the snapshot names have diverged; merge them with '" + skillCommand("update", e.Name) + "'")
	}
	// The update fast-forwards the branch to the hub's tip, which
	// holds the version the entry names.
	if f := r.movable(e.Name, rec); f != nil {
		return "", f
	}
	if err := r.inv.quietly(func() error { return r.inv.skillUpdate(ctx, []string{e.Name}) }); err != nil {
		return "", err
	}
	if now, err := r.branchAt(ctx, lineage.ForkRef(e.Name)); err != nil || now != tip {
		return "", skip(e.Name + " could not be moved forward to the hub's version; run '" + skillCommand("update", e.Name) + "'")
	}
	return r.place(ctx, e, importUpdated)
}

// installOwn installs a hub skill this machine lacks from the
// hub, whose branch of it is at tip, as skill add --name does,
// placing it in the configurations the snapshot records.
func (r *applyRun) installOwn(ctx context.Context, e snapshotSkill, tip string) (string, error) {
	switch {
	case tip == "":
		return "", skip("the hub holds no skill called " + e.Name)
	case e.Commit != "" && !r.remoteHolds(ctx, e.Commit, tip):
		return "", skip("the hub's skills/" + e.Name + " does not hold the version the snapshot names")
	}
	targets := r.placeInto(e.Placements)
	err := r.inv.quietly(func() error {
		return r.inv.installOne(ctx, r.gitDir, r.remote, e.Name, targets, nil, false)
	})
	return importInstalled, err
}

// sharedSkill applies an entry of a skill of a shared source, see
// applyRun.
func (r *applyRun) sharedSkill(ctx context.Context, e snapshotSkill) (string, error) {
	inv := r.inv
	rec, ok := r.records[e.Name]
	switch {
	case ok && rec.Kind == lineage.KindFork:
		return "", skip(e.Name + " on this machine is a hub skill, and the snapshot lists a skill of " + e.Source)
	case ok && (!rec.HasImport || rec.Import.Source != e.Source || rec.Import.Dir() != lineage.UpstreamDir(e.Source, subpathOf(e))):
		return "", skip(e.Name + " on this machine is another skill than the one the snapshot names: it comes from another source or directory")
	case ok && e.Commit != "" && (rec.Commit == e.Commit || rec.Import.Hash == e.SourceHash):
		return r.place(ctx, e, importKept)
	}
	fx := r.sources[e.Source]
	if fx.err != nil {
		return "", fx.err
	}
	unheld := skip(e.Source + underPath(subpathOf(e)) + " does not hold the version of " + e.Name + " the snapshot names")
	tip := fx.listing.Commit
	sk, found := r.listed(fx, e)
	switch {
	case !found && ok && e.Commit == "":
		return r.place(ctx, e, importKept) // its source holds it no longer, so there is nothing newer
	case !found && (ok || e.SourceCommit == ""):
		return "", unheld
	}
	var next lineage.Import
	if found {
		v, err := r.readVersion(ctx, fx.src, tip, sk)
		switch {
		case err == nil:
			next = v
		case ctx.Err() != nil || ok || e.Commit == "" || e.SourceCommit == "" || e.SourceCommit == tip:
			return "", err
		}
	}
	switch {
	case ok && next.Hash == rec.Import.Hash:
		return r.place(ctx, e, importKept)
	case e.Commit == "" || next.Hash == e.SourceHash:
	case ok || e.SourceCommit == "" || e.SourceCommit == tip:
		return "", unheld
	default:
		at, err := r.atCommit(ctx, fx, e)
		if err != nil {
			return "", err
		}
		if at == nil {
			return "", unheld
		}
		tip, sk = e.SourceCommit, *at
		if next, err = r.readVersion(ctx, fx.src, tip, sk); err != nil {
			return "", err
		}
		if next.Hash != e.SourceHash {
			return "", unheld
		}
	}
	if !ok {
		targets := r.placeInto(e.Placements)
		return importInstalled, inv.quietly(func() error {
			return inv.installSkills(ctx, r.gitDir, fx.src, fx.entry.LastFetched, tip, []source.Skill{sk}, targets, false)
		})
	}
	if f := r.movable(e.Name, rec); f != nil {
		return "", f
	}
	commit, err := r.pinCandidate(ctx, fx.src, rec, tip, sk)
	if err != nil {
		return "", err
	}
	if err := inv.quietly(func() error { return inv.skillUpdate(ctx, []string{e.Name}) }); err != nil {
		return "", err
	}
	if now, err := r.branchAt(ctx, lineage.ManagedRef(e.Name)); err != nil || now != commit {
		return "", skip(e.Name + " could not be updated to the version the snapshot names; run '" + skillCommand("update", e.Name) + "'")
	}
	return r.place(ctx, e, importUpdated)
}

// atCommit is the skill an exact entry of a shared source names at the
// source commit the entry names, fetched by its id from the source of fx
// once per run, and nil when that commit holds no directory at the entry's
// subpath. The ref that holds the fetched commit goes when the run ends.
func (r *applyRun) atCommit(ctx context.Context, fx *sharedFetch, e snapshotSkill) (*source.Skill, error) {
	inv := r.inv
	repo := inv.sourceRepo(fx.src.URL)
	key := repo + "\x00" + e.SourceCommit
	if !r.pinned[key] {
		drop, err := source.FetchCommits(ctx, inv.git, repo, fx.src, []string{e.SourceCommit})
		if err != nil {
			return nil, sourceFailure(err, fx.src)
		}
		r.drops = append(r.drops, drop)
		r.pinned[key] = true
	}
	subpath := subpathOf(e)
	dir := e.SourceCommit + "^{tree}"
	if subpath != "" {
		dir = e.SourceCommit + ":" + subpath
	}
	// The commit is an object id, which validEntries checked, so nothing
	// here can be read as an option.
	out, status, err := inv.git.IsolatedStatus(ctx, repo, 128, "rev-parse", dir)
	if err != nil {
		return nil, storeFailure(err)
	}
	tree := strings.TrimSpace(out)
	if status != 0 || tree == "" {
		return nil, nil
	}
	return &source.Skill{Subpath: subpath, Name: e.Name, Tree: tree}, nil
}

// listed is the skill an entry of a shared source names in the listing of
// the commit the run fetched, at its subpath or, when its source moved it,
// in another directory of its name, see sourceSkill, under the entry's
// library name, whatever the upstream calls it now. found is false when
// that commit holds it in neither.
func (r *applyRun) listed(fx *sharedFetch, e snapshotSkill) (sk source.Skill, found bool) {
	sk, found = sourceSkill(fx.listing, lineage.Import{Source: e.Source, Path: subpathOf(e)})
	sk.Name = e.Name
	return sk, found
}

// readVersion reads the version of sk at tip, as an install of it would,
// for the lineage its import commit would carry, content hash and all.
func (r *applyRun) readVersion(ctx context.Context, src source.Source, tip string, sk source.Skill) (lineage.Import, error) {
	inv := r.inv
	var imp lineage.Import
	err := inv.quietly(func() error {
		b := newBatch(inv, 1)
		versions, err := inv.readVersions(ctx, b, inv.sourceRepo(src.URL), src, tip, []source.Skill{sk})
		if err != nil {
			return err
		}
		if len(versions) == 0 {
			return b.abandon()
		}
		imp = versions[0].imp
		return nil
	})
	return imp, err
}

// subpathOf is the folder of its source an entry of a shared source names,
// "" for the root.
func subpathOf(e snapshotSkill) string {
	if e.Subpath == nil {
		return ""
	}
	return *e.Subpath
}

// movable refuses to move forward a skill that holds what an update would
// merge rather than replace, which an import never does: edits not yet
// published, a merge pending, or, for a hub skill, an update from its
// upstream besides.
func (r *applyRun) movable(name string, rec lineage.Record) *failure {
	ev := r.held[name]
	switch {
	case ev.PendingMerge:
		return skip("a merge of " + name + " is pending; finish it with '" + skillCommand("update", name) + "'")
	case ev.State == stateModified:
		return skip(name + " holds edits not yet published, which an import never merges; take the newer version in with '" + skillCommand("update", name) + "'")
	}
	if _, ok := rec.ForkCandidate(); ok {
		return skip(name + " has an update from its upstream as well; take both in with '" + skillCommand("update", name) + "'")
	}
	return nil
}

// pinCandidate writes the import commit of the version of sk at tip and
// pins it as the update candidate of the managed skill rec, as an update
// check pins the version it found, so that skill update applies exactly
// that version. It returns the import commit.
func (r *applyRun) pinCandidate(ctx context.Context, src source.Source, rec lineage.Record, tip string, sk source.Skill) (string, error) {
	inv := r.inv
	commit := ""
	err := inv.quietly(func() error {
		b := newBatch(inv, 1)
		versions, err := inv.readVersions(ctx, b, inv.sourceRepo(src.URL), src, tip, []source.Skill{sk})
		if err != nil {
			return err
		}
		if len(versions) == 0 {
			return b.abandon()
		}
		run := lineage.NewRun()
		if err := inv.writeImports(ctx, b, r.gitDir, run, versions); err != nil {
			return err
		}
		commit = versions[0].commit
		if rec.CandidateCommit() == commit {
			inv.dropImporting(ctx, r.gitDir, run, len(versions))
			return nil
		}
		journaled := false
		err = home.Mutate(inv.dirs.Home, inv.refs(ctx), func() error {
			m := home.NewMutation(inv.dirs.Home)
			m.Ref(r.gitDir, lineage.CandidateRef(rec.Name), rec.CandidateCommit(), commit)
			err := m.Apply(inv.refs(ctx))
			journaled = m.Journaled()
			return err
		})
		if !journaled || err == nil {
			// Recovery of a journal that could not be finished needs the
			// commit the staging ref holds; otherwise the candidate ref holds
			// it by now, or no ref ever will.
			inv.dropImporting(ctx, r.gitDir, run, len(versions))
		}
		if err != nil {
			return mutationFailure(err)
		}
		return nil
	})
	return commit, err
}

// place sets the placements of a skill the library holds to the ones the
// entry records, in the configurations detected here: it takes the skill
// out of each configuration whose own place holds it and the entry does
// not name, with skill remove --from, then places it in each named one
// that lacks it, with skill place --to, see placeInto. A client that reads
// the library is left as it is either way. did is what was done before,
// which a skill kept as it was turns into placed or unplaced when its
// placements changed.
func (r *applyRun) place(ctx context.Context, e snapshotSkill, did string) (string, error) {
	inv := r.inv
	ev, ok := r.held[e.Name]
	if !ok {
		return did, nil
	}
	own := map[string]bool{} // the configurations whose own place holds the skill
	for _, t := range r.targets {
		for _, p := range ev.Placements {
			if p.Configuration == t.id && p.Path == t.ownPlace(e.Name) {
				own[t.id] = true
			}
		}
	}
	var add, drop []string
	for _, t := range r.placeInto(e.Placements) {
		if !own[t.id] {
			add = append(add, t.id)
		}
	}
	for _, t := range r.targets {
		if own[t.id] && !slices.Contains(e.Placements, t.id) {
			drop = append(drop, t.id)
		}
	}
	if len(drop) > 0 {
		if err := inv.quietly(func() error { return inv.skillRemove(ctx, e.Name, drop, false) }); err != nil {
			return "", err
		}
	}
	if len(add) > 0 {
		if err := inv.quietly(func() error { return inv.skillPlace(ctx, e.Name, add, false, false) }); err != nil {
			return "", err
		}
	}
	switch {
	case did != importKept:
	case len(add) > 0:
		did = importPlaced
	case len(drop) > 0:
		did = importUnplaced
	}
	return did, nil
}

// placeInto is the configurations a skill is placed in for want, the ones a
// snapshot records: each detected one want names, but a client that reads
// the skills directory of another one want names, which sees the skill
// there.
func (r *applyRun) placeInto(want []string) []placeTarget {
	var into []placeTarget
	for _, t := range r.targets {
		if !slices.Contains(want, t.id) {
			continue
		}
		seen := slices.ContainsFunc(r.targets, func(o placeTarget) bool {
			return o.id != t.id && slices.Contains(want, o.id) && slices.Contains(r.reads[t.id], o.dir)
		})
		if !seen {
			into = append(into, t)
		}
	}
	return into
}

// ancestor reports whether the commit a is b or one b descends from, as
// git merge-base --is-ancestor says in the store. A commit the repo
// does not hold descends from nothing.
func (r *applyRun) ancestor(ctx context.Context, a, b string) bool {
	if a == b {
		return true
	}
	_, status, err := r.inv.git.IsolatedStatus(ctx, r.gitDir, 128, "merge-base", "--is-ancestor", a, b)
	return err == nil && status == 0
}

// remoteHolds reports whether the hub's branch of a skill, at
// tip, holds commit.
func (r *applyRun) remoteHolds(ctx context.Context, commit, tip string) bool {
	return tip != "" && r.ancestor(ctx, commit, tip)
}

// branchAt is the commit ref points at in the store, "" for none.
func (r *applyRun) branchAt(ctx context.Context, ref string) (string, error) {
	out, err := r.inv.git.Isolated(ctx, r.gitDir, "for-each-ref", "--format=%(objectname)", ref)
	return strings.TrimSpace(out), err
}

// quietly runs step, the work of another command inside this one, with
// what that command would print or emit held back, since the import reports
// each skill once, in its own words; its warnings still reach stderr, as
// they would on their own. What the step says the run did is not this
// run's either, so the summary is kept as it was.
func (inv *invocation) quietly(step func() error) error {
	return inv.quietlyCatching(nil, step)
}

// quietlyCatching is quietly, with every event the step emits handed to
// catch, in either mode, so that the run can report what the step did in
// its own way.
func (inv *invocation) quietlyCatching(catch func(ev any), step func() error) error {
	loud, summary := inv.out, inv.summary
	inv.out = &writer{stdout: io.Discard, stderr: loud.stderr, env: loud.env, json: loud.json, verbose: loud.verbose, color: loud.color, caught: catch}
	defer func() { inv.out, inv.summary = loud, summary }()
	return step()
}
