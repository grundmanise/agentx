package cli

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"slices"
	"sort"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
	"github.com/grundmanise/agentx/apps/cli/internal/weburl"
)

// The cloud machine's snapshot lives on the hub, on the branch
// machines/cloud, whose tree holds one file, the snapshot, see
// gitx.SnapshotFile (ADR 0011). It holds only what a cloud session applies,
// see cloudSnapshot: a computer keeps its snapshots in files of its own.
// Every write is a command the user runs: export naming the cloud machine
// writes this machine's skills there, and skill place and skill remove
// naming it change one entry. Each writes one commit on the tip the branch
// was read at and pushes it leased on that tip, never forced, so that a
// write over another writer's change is refused and the writer reads the
// branch again. Import naming the cloud machine reads the branch, fetching
// that one ref and nothing else, which a read-only credential can do. A
// fetch of the hub's skills never fetches it.

// cloudMachine is the machine id of the cloud machine: a fixed name, not
// one derived on a computer, so that every cloud virtual machine reads the
// same branch, whoever runs it.
const cloudMachine = "cloud"

// cloudOnly holds the --machine of every command that takes one to the
// cloud machine. A computer's disk is its state, so its skills are placed
// and removed there, and its snapshot is a file there, never a branch.
func cloudOnly(id string) error {
	if id == cloudMachine {
		return nil
	}
	return fail(exitUsage, "--machine accepts only "+cloudMachine+": a computer keeps its skills and its snapshots on its own disk",
		"run the command on that computer without --machine, or give --machine "+cloudMachine)
}

// machineBranch is a machine's branch on the hub as one read
// found it: the store, the hub's git remote and URL, the
// machine id, and the commit the branch held, "" when the remote holds no
// such branch. A tip is in the store, fetched into its
// gitx.MachineTracking ref.
type machineBranch struct {
	gitDir, remote, url, id string
	tip                     string
}

// name is the branch's short name, as every line names it.
func (b machineBranch) name() string { return gitx.MachineBranch(b.id) }

// readMachineBranch reads the branch of the machine id on the hub,
// refusing, exit code 6, a machine with no hub set: one ls-remote of that
// ref, then, when the remote holds it, one fetch of that ref alone. A
// remote git cannot reach is exit code 3.
func (inv *invocation) readMachineBranch(ctx context.Context, id string) (machineBranch, error) {
	gitDir, entry, remote, err := inv.hubRemote(ctx)
	if err != nil {
		return machineBranch{}, err
	}
	b := machineBranch{gitDir: gitDir, remote: remote, url: entry.URL, id: id}
	if b.tip, err = inv.git.MachineTip(ctx, gitDir, remote, id); err != nil {
		return machineBranch{}, unreachableRemote(entry.URL, err)
	}
	if b.tip == "" {
		return b, nil
	}
	if err := inv.git.FetchMachine(ctx, gitDir, remote, id); err != nil {
		return machineBranch{}, unreachableRemote(entry.URL, err)
	}
	return b, nil
}

// branchSnapshot reads the snapshot the tip of b holds and refuses
// anything import would refuse of a file, see decodeSnapshot, and a tip
// whose tree holds no snapshot file, exit code 6. A branch with no tip
// holds no snapshot: found is false.
func (inv *invocation) branchSnapshot(ctx context.Context, b machineBranch) (snap snapshot, found bool, err error) {
	if b.tip == "" {
		return snapshot{}, false, nil
	}
	data, size, held, err := inv.git.SnapshotAt(ctx, b.gitDir, b.tip, documentLimit)
	switch {
	case err != nil:
		return snapshot{}, false, storeFailure(err)
	case !held:
		return snapshot{}, false, fail(exitRefused, b.name()+" on the hub holds no "+gitx.SnapshotFile,
			"write a snapshot to it with 'agentx snapshot save --machine "+b.id+"'")
	case size > documentLimit:
		return snapshot{}, false, fail(exitRefused,
			fmt.Sprintf("%s on the hub holds a snapshot larger than %d bytes, which is more than any machine's settings and skills come to", b.name(), documentLimit),
			"write a snapshot to it with 'agentx snapshot save --machine "+b.id+"'")
	}
	snap, err = decodeSnapshot(b.name(), data)
	if f := (*failure)(nil); errors.As(err, &f) && f.hint == notAnExportHint {
		f.hint = "write a snapshot to it with 'agentx snapshot save --machine " + b.id + "'"
	}
	return snap, err == nil, err
}

// importMachine is the snapshot import --machine reads, and the name its
// lines give it, the branch's: it is what the rest of the import reads, as
// the snapshot of a file is. A machine whose branch the hub
// does not hold is exit code 5.
func (inv *invocation) importMachine(ctx context.Context, id string) (snapshot, string, error) {
	b, err := inv.readMachineBranch(ctx, id)
	if err != nil {
		return snapshot{}, "", err
	}
	snap, found, err := inv.branchSnapshot(ctx, b)
	if err != nil {
		return snapshot{}, "", err
	}
	if !found {
		return snapshot{}, "", fail(exitNotFound, "the hub holds no "+b.name(),
			"write a snapshot there with 'agentx snapshot save --machine "+id+"' on the machine it is to come from")
	}
	return snap, b.name(), nil
}

// pushSnapshot writes snap, in the form the cloud machine's branch holds,
// see cloudSnapshot, as the one file of a commit on the tip of b and
// pushes it to b's branch, leased on that tip, "" for a branch that must
// not exist yet, and never forced. A snapshot the tip holds already is
// written nowhere: commit is the tip then and pushed false. subject is the
// commit's subject and op the operation its trailers record, given an id
// of its own here, so that the branch's history names every change by
// kind, skill and the configurations it was asked for, as the command
// with its arguments, and each has an id the account service's
// operations share the shape of; the writer's identity and machine are
// those of every commit agentx writes, see forkWriter. again is the
// command the hints of a refused push name.
//
// A branch another writer moved since it was read is exit code 6, the hint
// saying to run the command again, which reads it again; a push the host
// declined is exit code 6; one this machine may not make is exit code 3,
// which a read-only credential is, and so is a push git could not make or
// whose answer is not known.
func (inv *invocation) pushSnapshot(ctx context.Context, b machineBranch, snap snapshot, subject string, op lineage.OperationTrailers, again string) (commit string, pushed bool, err error) {
	data, err := json.MarshalIndent(cloudSnapshot(snap), "", "  ")
	if err != nil {
		return "", false, fail(exitInternal, err.Error(), "")
	}
	tree, err := inv.git.SnapshotTree(ctx, b.gitDir, append(data, '\n'))
	if err != nil {
		return "", false, storeFailure(err)
	}
	var parents []string
	if b.tip != "" {
		held, err := inv.git.TreeOf(ctx, b.gitDir, b.tip)
		if err != nil {
			return "", false, storeFailure(err)
		}
		if held == tree {
			return b.tip, false, nil
		}
		parents = []string{b.tip}
	}
	w, err := inv.newForkWriter(ctx, b.gitDir)
	if err != nil {
		return "", false, err
	}
	op.ID = lineage.NewOperationID()
	commit, err = w.commitOperation(ctx, tree, parents, subject, op)
	if err != nil {
		return "", false, storeFailure(err)
	}
	if b.tip == "" {
		if err := inv.git.StartHub(ctx, b.gitDir, b.remote); err != nil {
			return "", false, unreachableRemote(b.url, err)
		}
	}
	branch := b.name()
	s, found, stderr, exit, err := inv.git.PushBranch(ctx, b.gitDir, b.remote, commit, branch, b.tip)
	if err != nil {
		return "", false, unreachableRemote(b.url, err)
	}
	class, reason := gitx.ClassifyPush(s, found, stderr, exit)
	run := "run '" + again + "' again"
	switch {
	case class == gitx.PushPushed, class == gitx.PushUpToDate:
		inv.warnPublicHub(ctx, b)
		return commit, true, nil
	case class == gitx.PushMoved:
		return "", false, fail(exitRefused, branch+" on the hub changed since it was read, so nothing was pushed",
			run+": it reads "+branch+" again first")
	case class == gitx.PushDeclined:
		return "", false, fail(exitRefused, "the hub declined "+branch+": "+sanitised(reason),
			"once the hub takes it, "+run)
	case class == gitx.PushDenied:
		return "", false, fail(exitSource, "the hub "+shownURL(b.url)+" did not let this machine push "+branch+": "+sanitised(reason),
			deniedHint(gitx.DeniedFix(reason))+", then "+run)
	case found || exit == 0:
		return "", false, fail(exitSource, "whether the hub took "+branch+" is not known: "+sanitised(reason), run)
	}
	return "", false, unreachableRemote(b.url, errors.New(reason))
}

// exportToMachine writes this machine's skills and their placements to the
// cloud machine's branch on the hub, as cloudSnapshot reduces its
// snapshot, to seed the cloud machine with them. The hub is required, and
// read before the scan, so that a machine with none is refused before
// anything is read.
func (inv *invocation) exportToMachine(ctx context.Context, id string) error {
	if _, _, ok, err := inv.hubSource(); err != nil || !ok {
		if err == nil {
			err = noRemoteRefusal()
		}
		return err
	}
	snap, err := inv.snapshot(ctx)
	if err != nil {
		return err
	}
	b, err := inv.readMachineBranch(ctx, id)
	if err != nil {
		return err
	}
	if held, found, err := inv.branchSnapshot(ctx, b); err == nil && found {
		keepSourceCommits(snap.Skills, held)
	}
	commit, pushed, err := inv.pushSnapshot(ctx, b, snap, "Save cloud snapshot", lineage.OperationTrailers{Operation: lineage.OperationExport}, "agentx snapshot save --machine "+id)
	if err != nil {
		return err
	}
	inv.out.emit(exportEvent{event: newEvent("export"), Machine: id, Commit: commit, Skills: len(snap.Skills)})
	out := inv.out
	where := b.name() + " on the hub"
	done := "saved the snapshot of the settings and " + plural(len(snap.Skills), "skill") + " to " + where + " at " + short(commit)
	if !pushed {
		done = where + " holds this snapshot already, at " + short(commit) + ", so nothing was pushed"
	}
	out.done(done)
	inv.summary = done
	return nil
}

// keepSourceCommits gives each entry of skills the source commit held
// names for the same version of the same skill, so that a machine that
// found that version at another commit of the source saves no change.
func keepSourceCommits(skills []snapshotSkill, held snapshot) {
	for i := range skills {
		e := &skills[i]
		if e.Subpath == nil || e.SourceHash == "" {
			continue
		}
		h := snapshotEntry(held, e.Name)
		if h != nil && h.SourceCommit != "" && h.Source == e.Source && h.Subpath != nil && *h.Subpath == *e.Subpath && h.SourceHash == e.SourceHash {
			e.SourceCommit = h.SourceCommit
		}
	}
}

// machineSkillEvent reports what skill place or skill remove naming a
// machine left of one skill's entry in that machine's snapshot.
type machineSkillEvent struct {
	event
	Machine    string   `json:"machine"`    // the machine id, cloud
	Name       string   `json:"name"`       // the skill's name
	Placements []string `json:"placements"` // the configurations the entry places it in now, sorted; [] for an entry with none or none left
	Removed    bool     `json:"removed"`    // the entry is gone from the snapshot
	Commit     string   `json:"commit"`     // the tip of the machine's branch now: the commit pushed, or the one that held this already
}

// placeOnMachine is skill place naming the cloud machine: it commits the
// skill's entry, which follows the latest version, with the configurations
// to names, or every one this machine enables, added to its placements, to
// the cloud machine's snapshot, and changes nothing on this machine's
// disk. The entry is the skill as this machine's library knows it, or, for
// a skill this machine does not hold, as the snapshot already lists it. A
// branch the hub does not hold yet is born with this machine's hub, as a
// snapshot always holds the settings an apply needs. With asCopy, the
// configurations it places the skill in are recorded in the snapshot's
// copy_mode, as skill place --copy records them in this machine's, but for
// a universal client, which holds no copy.
func (inv *invocation) placeOnMachine(ctx context.Context, id, name string, to []string, asCopy, force bool) error {
	if err := cloudOnly(id); err != nil {
		return err
	}
	if force {
		return fail(exitUsage, "--force replaces what is in the way on this machine's disk, and --machine changes none",
			"drop it to place the skill on the "+cloudMachine+" machine")
	}
	for _, c := range to {
		if !configurationID(c) {
			return fail(exitUsage, clipped(sanitised(c))+" is not a configuration id", "give a configuration id, such as claude-code")
		}
		// The cloud machine's configurations are not detected here, so an id
		// is held to the registry instead: a typo, or the reserved
		// universal, would otherwise be pushed as a placement no client
		// ever reads.
		if _, ok := scan.Lookup(c); !ok {
			return fail(exitNotFound, fmt.Sprintf("configuration %q is not one agentx knows", c),
				"give the configuration id of an agent client, such as claude-code")
		}
	}
	if why := nameRefusal(name); why != "" {
		return fail(exitUsage, fmt.Sprintf("%q %s", clipped(name), why), "give the name of a skill")
	}
	here, err := inv.loadSettings()
	if err != nil {
		return err
	}
	ids := slices.Clone(to)
	if len(ids) == 0 {
		for _, t := range inv.detectedTargets() {
			if !containsString(here.DisabledConfigurations, t.id) {
				ids = append(ids, t.id)
			}
		}
		if len(ids) == 0 {
			return fail(exitRefused, "no configuration is enabled on this machine, so there is none to place "+name+" in",
				"name the configurations with --to")
		}
	}
	sc, err := inv.skillContext(ctx)
	if err != nil {
		return err
	}
	b, err := inv.readMachineBranch(ctx, id)
	if err != nil {
		return err
	}
	snap, found, err := inv.branchSnapshot(ctx, b)
	if err != nil {
		return err
	}
	if !found {
		hub, _ := hubEntry(here) // set, or readMachineBranch had refused
		snap.Settings = home.DefaultSettings()
		snap.Settings.SetSource(hub)
	}
	entry, err := inv.machineEntry(sc, snap, name)
	if err != nil {
		return err
	}
	placeInSnapshot(&snap, entry, ids)
	if asCopy {
		if err := editCopies(&snap, func(e *settingsEdit) {
			e.addCopies(name, slices.DeleteFunc(slices.Clone(ids), cloudUniversal))
		}); err != nil {
			return err
		}
	}
	placed := snapshotEntry(snap, name)
	command := skillCommand("place", name, append(placeFlags(to, asCopy), "--machine", id)...)
	op := lineage.OperationTrailers{Operation: lineage.OperationPlace, Skill: name, Configurations: slices.Compact(slices.Sorted(slices.Values(ids))), Copy: asCopy}
	commit, pushed, err := inv.pushSnapshot(ctx, b, snap, "Place "+name+" in "+strings.Join(placed.Placements, ", "), op, command)
	if err != nil {
		return err
	}
	inv.out.emit(machineSkillEvent{event: newEvent("machine_skill"), Machine: id, Name: name, Placements: placed.Placements, Commit: commit})
	done := "placed " + name + " on the " + id + " machine in " + strings.Join(placed.Placements, ", ")
	return inv.reportMachine(b, done, commit, pushed)
}

// removeFromMachine is skill remove naming the cloud machine: it takes the
// configurations from names out of the skill's entry in the cloud
// machine's snapshot, and out of its copy_mode, or, without from or with
// --from universal, deletes the entry and its copy_mode, and changes
// nothing on this machine's disk. A universal
// client named in from is refused, as on a computer: it sees every skill
// the snapshot lists, so it cannot lose one alone.
func (inv *invocation) removeFromMachine(ctx context.Context, id, name string, from []string, remote bool) error {
	if err := cloudOnly(id); err != nil {
		return err
	}
	if remote {
		return fail(exitUsage, "--remote and --machine cannot both be given",
			"--remote deletes a hub skill's branches on the hub; drop it to change the "+cloudMachine+" machine")
	}
	for _, c := range namedConfigurations(from) {
		if !configurationID(c) {
			return fail(exitUsage, clipped(sanitised(c))+" is not a configuration id", "give a configuration id, such as claude-code, or universal")
		}
	}
	if err := cloudRemoval(name, from, cloudUniversal); err != nil {
		return err
	}
	b, err := inv.readMachineBranch(ctx, id)
	if err != nil {
		return err
	}
	snap, _, err := inv.branchSnapshot(ctx, b)
	if err != nil {
		return err
	}
	whole, ok := removeFromSnapshot(&snap, name, namedConfigurations(from))
	if !ok {
		return fail(exitNotFound, "the "+id+" machine has no skill called "+sanitised(name),
			"the "+id+" machine has the skills its snapshot on "+b.name()+" lists")
	}
	if err := editCopies(&snap, func(e *settingsEdit) {
		if whole {
			e.dropSkill(name)
		} else {
			e.dropCopies(name, namedConfigurations(from))
		}
	}); err != nil {
		return err
	}
	subject, done := "Remove "+name, "took "+name+" off the "+id+" machine"
	placements := []string{}
	op := lineage.OperationTrailers{Operation: lineage.OperationRemove, Skill: name}
	if !whole {
		named := strings.Join(namedConfigurations(from), ", ")
		subject, done = "Remove "+name+" from "+named, "removed "+name+" from "+named+" on the "+id+" machine"
		placements = snapshotEntry(snap, name).Placements
		op.Configurations = slices.Compact(slices.Sorted(slices.Values(namedConfigurations(from))))
	}
	command := skillCommand("remove", name, append(fromFlags(from), "--machine", id)...)
	commit, pushed, err := inv.pushSnapshot(ctx, b, snap, subject, op, command)
	if err != nil {
		return err
	}
	inv.out.emit(machineSkillEvent{event: newEvent("machine_skill"), Machine: id, Name: name, Placements: placements, Removed: whole, Commit: commit})
	return inv.reportMachine(b, done, commit, pushed)
}

// reportMachine prints what a place or remove naming a machine did, done,
// and the commit it pushed, or that the branch held it already.
func (inv *invocation) reportMachine(b machineBranch, done, commit string, pushed bool) error {
	line := done + ": pushed " + short(commit) + " to " + b.name()
	if !pushed {
		line = done + ": " + b.name() + " holds this already, at " + short(commit) + ", so nothing was pushed"
	}
	inv.out.done(line)
	inv.summary = line
	return nil
}

// editCopies changes the copy_mode of snap's settings with the helpers
// that change this machine's, so that it keeps the same meaning and form.
func editCopies(snap *snapshot, change func(*settingsEdit)) error {
	modes, err := snap.Settings.CopyModes()
	if err != nil {
		return fail(exitInternal, err.Error(), "")
	}
	e := &settingsEdit{s: snap.Settings, modes: modes}
	change(e)
	if err := e.s.SetCopyModes(e.modes); err != nil {
		return fail(exitInternal, err.Error(), "")
	}
	snap.Settings = e.s
	return nil
}

// fromFlags are the --from a run of skill remove was given, as a command a
// hint names repeats them.
func fromFlags(from []string) []string {
	var flags []string
	for _, id := range from {
		flags = append(flags, "--from", shellWord(id))
	}
	return flags
}

// cloudUniversal reports whether the configuration id names a client that
// reads the library on the cloud machine, which sees every skill the
// library holds. The cloud machine's disk is not this one's, so the answer
// is the registry's alone: a client whose skills directories name the
// library, at the default place, of a home made fresh. A symlink or an
// AGENTX_LIBRARY on this machine changes nothing. A client the registry
// does not know is not one.
func cloudUniversal(id string) bool {
	c, ok := scan.Lookup(id)
	if !ok {
		return false
	}
	d := home.Dirs{User: cloudUser, Library: filepath.Join(cloudUser, ".agents", "skills")}
	return slices.Contains(scan.SkillsDirs(c, d), d.Library)
}

// cloudUser is the home cloudUniversal reads the registry in: any path
// will do, since only where the library is beside it matters.
const cloudUser = "/home/cloud"

// cloudRemoval refuses a removal from the cloud machine that cannot be
// made, before anything is read: --from naming a universal client, which
// sees every skill the snapshot lists and cannot lose one alone, and
// --from universal beside a configuration, as on a computer, see
// removalTargets. Pure but for universal.
func cloudRemoval(name string, from []string, universal func(string) bool) error {
	named := namedConfigurations(from)
	var reads []string
	for _, id := range named {
		if universal(id) && !slices.Contains(reads, id) {
			reads = append(reads, id)
		}
	}
	sort.Strings(reads)
	if len(reads) > 0 {
		return fail(exitRefused, universalRefusal(reads, name),
			"take "+name+" off the "+cloudMachine+" machine with '"+skillCommand("remove", name, "--machine", cloudMachine)+"'")
	}
	if len(named) > 0 && len(named) < len(from) {
		return fail(exitUsage, "--from universal and --from "+named[0]+" cannot both be given",
			"--from universal asks for the removal without --from; drop it to remove only the configurations you name")
	}
	return nil
}

// machineEntry is the entry skill place writes for the skill called name:
// one that follows the latest version, naming the skill as this machine's
// library knows it, its source and subpath for a skill of a shared source,
// the hub and its fork id for a hub skill, or, when this
// machine holds no such skill, as snap already lists it. Its placements
// are left to placeInSnapshot. An unmanaged skill, which no machine can
// install, is refused, exit code 6, and a hub skill the hub
// does not hold is warned of, since the cloud machine cannot install it
// until it is published.
func (inv *invocation) machineEntry(sc skillContext, snap snapshot, name string) (snapshotSkill, error) {
	rec, ok := sc.records[name]
	switch {
	case !ok:
		if e := snapshotEntry(snap, name); e != nil {
			return following(*e), nil
		}
		if _, held := librarySkill(inv.dirs.Library, name); held {
			return snapshotSkill{}, fail(exitRefused, name+" is not managed by agentx, so the "+cloudMachine+" machine has nowhere to install it from",
				"make it a hub skill with '"+adoptCommand(name)+"' and publish it, then place it again")
		}
		return snapshotSkill{}, inv.noLibrarySkill(name)
	case rec.Kind == lineage.KindFork:
		e := snapshotSkill{Name: name, Kind: lineage.KindManaged, Source: sc.hub, Placements: []string{}}
		if rec.Fork != nil {
			e.ForkID = rec.Fork.ID
		}
		if sc.publishedRead && sc.published[name] == "" {
			inv.out.warn(name + " is not published to the hub, so the " + cloudMachine + " machine cannot install it until you run '" + publishCommand(name) + "'")
		}
		return e, nil
	case !rec.HasImport:
		return snapshotSkill{}, fail(exitRefused, sanitised(rec.Ref)+" names no source it was imported from, so the "+cloudMachine+" machine has nowhere to install "+name+" from",
			"install "+name+" again with 'agentx skill add <source>'")
	}
	return snapshotSkill{Name: name, Kind: lineage.KindManaged, Source: rec.Import.Source, Subpath: ptr(rec.Import.Path), Placements: []string{}}, nil
}

// following is e as an entry that follows the latest version: its version
// and its upstream left out, which only an export writes.
func following(e snapshotSkill) snapshotSkill {
	return snapshotSkill{Name: e.Name, Kind: e.Kind, ForkID: e.ForkID, Source: e.Source, Subpath: e.Subpath, Placements: slices.Clone(e.Placements)}
}

// snapshotEntry is the entry of snap for the skill called name, nil when it
// lists none.
func snapshotEntry(snap snapshot, name string) *snapshotSkill {
	for i := range snap.Skills {
		if snap.Skills[i].Name == name {
			return &snap.Skills[i]
		}
	}
	return nil
}

// placeInSnapshot sets the entry of snap for entry's skill to entry, as
// one that follows, with the placements of the entry snap held, if any,
// and ids, each once, sorted. The skills stay sorted by name, as an export
// writes them. Pure.
func placeInSnapshot(snap *snapshot, entry snapshotSkill, ids []string) {
	entry = following(entry)
	placements := slices.Clone(ids)
	if held := snapshotEntry(*snap, entry.Name); held != nil {
		placements = append(placements, held.Placements...)
	}
	sort.Strings(placements)
	entry.Placements = slices.Compact(placements)
	if held := snapshotEntry(*snap, entry.Name); held != nil {
		*held = entry
	} else {
		snap.Skills = append(snap.Skills, entry)
	}
	sort.SliceStable(snap.Skills, func(i, j int) bool { return snap.Skills[i].Name < snap.Skills[j].Name })
}

// removeFromSnapshot takes the configurations from out of the entry of snap
// for the skill called name, leaving the entry with what remains, or, with
// no from, deletes the entry; whole says which. ok is false when snap
// lists no such skill. An entry with configurations taken out follows, as
// every entry these commands write does. Pure.
func removeFromSnapshot(snap *snapshot, name string, from []string) (whole, ok bool) {
	held := snapshotEntry(*snap, name)
	if held == nil {
		return len(from) == 0, false
	}
	if len(from) == 0 {
		snap.Skills = slices.DeleteFunc(snap.Skills, func(e snapshotSkill) bool { return e.Name == name })
		return true, true
	}
	kept := following(*held)
	kept.Placements = slices.DeleteFunc(kept.Placements, func(id string) bool { return slices.Contains(from, id) })
	if !slices.Equal(kept.Placements, held.Placements) {
		*held = kept
	}
	return false, true
}

// cloudSnapshot is snap in the form the cloud machine's branch holds: its
// skills, with their placements, and of its settings only what an apply of
// them reads, the hub, by its URL alone, the pin of each source a skill
// comes from that is pinned, copy_configurations and copy_mode, the rest
// those of a fresh home. Every other part is written
// empty, so nothing that describes the machine it was taken on, or what it
// runs, reaches the hub. Pure.
func cloudSnapshot(snap snapshot) snapshot {
	s := home.DefaultSettings()
	if hub, ok := hubEntry(snap.Settings); ok {
		s.SetSource(home.Source{URL: hub.URL, Hub: true})
	}
	for _, e := range snap.Skills {
		if i := snap.Settings.FindSource(e.Source); e.Source != "" && i >= 0 {
			if src := snap.Settings.Sources[i]; !src.Hub && src.Pin != "" {
				s.SetSource(home.Source{URL: src.URL, Pin: src.Pin})
			}
		}
	}
	s.CopyConfigurations = slices.Clone(snap.Settings.CopyConfigurations)
	s.CopyMode = snap.Settings.CopyMode
	home.Normalise(&s)
	skills := slices.Clone(snap.Skills)
	if skills == nil {
		skills = []snapshotSkill{}
	}
	return snapshot{
		SchemaVersion:  snapshotSchemaVersion,
		Settings:       s,
		Configurations: []snapshotConfiguration{},
		Skills:         skills,
		MCPServers:     []snapshotServer{},
		Plugins:        []snapshotPlugin{},
	}
}

// warnPublicHub warns that the hub at b's URL, which a browser reaches,
// can be read without credentials, so that what b's branch now holds is
// public. A hub at a path or a file URL is no one's but this machine's,
// and a hub that cannot be read without credentials, or not reached at
// all, gets no warning.
func (inv *invocation) warnPublicHub(ctx context.Context, b machineBranch) {
	web := weburl.Of(b.url)
	if web == "" || !inv.git.ReadableWithoutCredentials(ctx, web) {
		return
	}
	inv.out.warn("the hub " + shownURL(b.url) + " can be read without credentials, so anyone can see the skills of the " + cloudMachine + " machine on " + b.name())
}
