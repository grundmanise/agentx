package cli

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/agentconfig"
	"github.com/grundmanise/agentx/apps/cli/internal/agenthistory"
	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
	"github.com/grundmanise/agentx/apps/cli/internal/treeid"
)

// setupChangeEvent is one thing an applied setup changed on this machine, or
// could not.
type setupChangeEvent struct {
	event
	Kind   string `json:"kind"`             // skill, file, servers or agent
	Name   string `json:"name"`             // the skill, the path of the file, or the agent
	Agent  string `json:"agent,omitempty"`  // the agent of a file
	Action string `json:"action"`           // added, replaced, placed, removed or skipped
	Reason string `json:"reason,omitempty"` // why it was skipped
}

const (
	setupAdded    = "added"
	setupReplaced = "replaced"
	setupPlaced   = "placed"
	setupRemoved  = "removed"
	setupSkipped  = "skipped"
)

// setupBefore is the file that holds the setup this machine had before the
// last one was applied, for agentx sync undo.
func (inv *invocation) setupBefore() string {
	return filepath.Join(inv.dirs.Home, "setup-before.json")
}

// applySetup makes this machine as doc describes, after it asked once and
// kept the setup this machine has now for an undo. Skills only this machine
// has stay, unless exact, which an undo is. What one skill, source or file
// refuses is reported and costs nothing else.
func (inv *invocation) applySetup(ctx context.Context, whose string, doc setup, exact, yes bool, in io.Reader) error {
	if err := inv.confirmSetup(whose, in, yes); err != nil {
		return err
	}
	before, err := inv.setup(ctx)
	if err != nil {
		return err
	}
	b, err := marshalSetup(before)
	if err != nil {
		return err
	}
	kept, keptErr := os.ReadFile(inv.setupBefore())
	if err := home.WriteFile(inv.setupBefore(), b, 0o600); err != nil {
		return fail(exitInternal, err.Error(), "")
	}
	run := &setupRun{inv: inv, doc: doc, before: map[string]setupSkill{}}
	for _, sk := range before.Skills {
		run.before[sk.Name] = sk
	}
	if err := run.settings(ctx, exact); err != nil {
		return err
	}
	if err := run.skills(ctx, exact); err != nil {
		return err
	}
	if err := run.sets(ctx); err != nil {
		return err
	}
	if err := run.agents(ctx); err != nil {
		return err
	}
	after, err := inv.setup(ctx)
	if err != nil {
		return err
	}
	if now, err := marshalSetup(after); err == nil && bytes.Equal(now, b) {
		// Nothing changed, so there is nothing new to go back to.
		if keptErr != nil {
			_ = os.Remove(inv.setupBefore())
		} else if err := home.WriteFile(inv.setupBefore(), kept, 0o600); err != nil {
			return fail(exitInternal, err.Error(), "")
		}
	}
	inv.printSetupChanges(whose, run.changes)
	return nil
}

// confirmSetup asks once before anything is changed, where a person is
// there to answer, and refuses where it cannot ask.
func (inv *invocation) confirmSetup(whose string, in io.Reader, yes bool) error {
	if yes {
		return nil
	}
	what := "the settings, skills, sets, instructions and agent configuration of this machine with " + whose
	if inv.out.json || !isTerminal(in) || !isTerminal(inv.out.stdout) {
		return fail(exitRefused, "this replaces "+what+", so it needs --yes where it cannot ask", "")
	}
	inv.out.prompt("Replace " + what + "? [y/N] ")
	answer, _ := bufio.NewReader(in).ReadString('\n')
	switch strings.ToLower(strings.TrimSpace(answer)) {
	case "y", "yes":
		return nil
	}
	return fail(exitRefused, "nothing was changed", "")
}

// setupRun is one setup as it is applied.
type setupRun struct {
	inv     *invocation
	doc     setup
	before  map[string]setupSkill // what this machine had, by name
	wanted  home.Settings         // the settings this machine gets
	apply   *applyRun
	states  map[string]librarySkillEvent // the library before the run
	changes []setupChangeEvent
}

func (r *setupRun) changed(kind, name, agent, action, reason string) {
	ev := setupChangeEvent{event: newEvent("setup_change"), Kind: kind, Name: name, Agent: agent, Action: action, Reason: reason}
	r.changes = append(r.changes, ev)
	r.inv.out.emit(ev)
}

// settings replaces the settings but for what is this machine's own, and
// keeps the source and the copies of each skill that stays.
func (r *setupRun) settings(ctx context.Context, exact bool) error {
	inv := r.inv
	return setupFailure(home.Mutate(ctx, inv.dirs.Home, inv.refs(ctx), func() error {
		now, err := inv.loadSettings()
		if err != nil {
			return err
		}
		s := r.doc.Settings
		s.Telemetry, s.SkillsFolder, s.Label = now.Telemetry, now.SkillsFolder, now.Label
		keepReach(&s, now)
		for i, src := range s.Sources {
			if j := now.FindSource(src.URL); j >= 0 {
				s.Sources[i].LastFetched = now.Sources[j].LastFetched
			}
		}
		modes, err := inv.copyModes(s)
		if err != nil {
			return err
		}
		here, err := inv.copyModes(now)
		if err != nil {
			return err
		}
		for name, sk := range r.before {
			if exact || slices.ContainsFunc(r.doc.Skills, func(e setupSkill) bool { return e.Name == name }) {
				continue
			}
			if len(here[name]) > 0 {
				modes[name] = here[name]
			}
			if i := now.FindSource(sk.Source); i >= 0 && s.FindSource(sk.Source) < 0 {
				s.Sources = append(s.Sources, now.Sources[i])
			}
		}
		if err := s.SetCopyModes(modes); err != nil {
			return err
		}
		r.wanted = s
		return home.SaveSettings(inv.dirs.Home, s)
	}))
}

// copyMode puts back the copies the setup records: a skill that is taken
// off the machine and installed again loses them in between.
func (r *setupRun) copyMode(ctx context.Context) error {
	inv := r.inv
	return setupFailure(home.MutateQuiet(ctx, inv.dirs.Home, inv.refs(ctx), func() error {
		s, err := inv.loadSettings()
		if err != nil {
			return err
		}
		s.CopyMode = r.wanted.CopyMode
		return home.SaveSettings(inv.dirs.Home, s)
	}))
}

// skills brings every skill of the setup to what the setup has of it, adds
// the sources no skill needed, and, when exact, takes every other skill off
// the machine.
func (r *setupRun) skills(ctx context.Context, exact bool) error {
	inv := r.inv
	adding, err := inv.unadded(ctx, r.wanted)
	if err != nil {
		return err
	}
	r.apply = newApplyRun(inv, adding)
	defer func() {
		for _, drop := range r.apply.drops {
			drop()
		}
	}()
	if err := r.apply.read(ctx, nil); err != nil {
		return err
	}
	if r.states, err = inv.skillStates(ctx); err != nil {
		return err
	}
	for _, e := range r.doc.Skills {
		action, err := r.skill(ctx, e)
		if f, ok := skipped(ctx, err); ok {
			r.changed("skill", e.Name, "", setupSkipped, f.message)
			continue
		} else if err != nil {
			return err
		}
		if action != "" {
			r.changed("skill", e.Name, "", action, "")
		}
	}
	if err := r.apply.addRest(ctx); err != nil {
		return err
	}
	if exact {
		for _, name := range slices.Sorted(maps.Keys(r.before)) {
			if slices.ContainsFunc(r.doc.Skills, func(e setupSkill) bool { return e.Name == name }) {
				continue
			}
			if err := r.remove(ctx, name); err != nil {
				f, ok := skipped(ctx, err)
				if !ok {
					return err
				}
				r.changed("skill", name, "", setupSkipped, f.message)
				continue
			}
			r.changed("skill", name, "", setupRemoved, "")
		}
	}
	return r.copyMode(ctx)
}

// skill brings one skill to what the setup has of it: its version, its files
// and its placements. It returns "" when nothing had to change.
func (r *setupRun) skill(ctx context.Context, e setupSkill) (string, error) {
	here, held := r.before[e.Name]
	sameSkill := held && here.Kind == e.Kind && here.Source == e.Source && subpathOf(here.snapshotSkill) == subpathOf(e.snapshotSkill)
	sameVersion := sameSkill && here.SourceHash == e.SourceHash
	switch {
	case sameVersion && reflect.DeepEqual(here.Files, e.Files):
		changed, err := r.place(ctx, e, false)
		if changed {
			return setupPlaced, err
		}
		return "", err
	case sameVersion && len(e.Files) > 0:
		if _, err := r.unplace(ctx, e, true); err != nil {
			return "", err
		}
		if err := r.write(e); err != nil {
			return "", err
		}
		_, err := r.place(ctx, e, true)
		return setupReplaced, err
	}
	action := setupAdded
	if held {
		action = setupReplaced
	}
	if e.Source == "" {
		if held {
			if err := r.remove(ctx, e.Name); err != nil {
				return "", err
			}
		}
		return action, r.create(ctx, e)
	}
	// The version is read before the one here goes.
	fx, tip, sk, err := r.version(ctx, e.snapshotSkill)
	if err != nil {
		return "", err
	}
	if held {
		if err := r.remove(ctx, e.Name); err != nil {
			return "", err
		}
	}
	if err := r.inv.quietly(func() error {
		return r.inv.installSkills(ctx, r.apply.gitDir, fx.src, fx.entry.LastFetched, tip, []source.Skill{sk}, r.apply.placeInto(e.Placements), false)
	}); err != nil {
		return "", err
	}
	if len(e.Files) == 0 {
		return action, nil
	}
	return action, r.write(e)
}

// version finds the version of a source the entry names: at the commit the
// run fetched, else at the one the entry names.
func (r *setupRun) version(ctx context.Context, e snapshotSkill) (*fetchedSource, string, source.Skill, error) {
	fx, ok := r.apply.sources[e.Source]
	if !ok {
		var err error
		if fx, err = r.apply.fetchSource(ctx, e.Source); err != nil {
			return nil, "", source.Skill{}, err
		}
		r.apply.sources[e.Source] = fx
	}
	if fx.err != nil {
		return nil, "", source.Skill{}, fx.err
	}
	is := func(tip string, sk source.Skill) bool {
		v, err := r.apply.readVersion(ctx, fx.src, tip, sk)
		return err == nil && v.Hash == e.SourceHash
	}
	if sk, found := r.apply.listed(fx, e); found && is(fx.listing.Commit, sk) {
		return fx, fx.listing.Commit, sk, nil
	}
	if e.SourceCommit != "" && e.SourceCommit != fx.listing.Commit {
		sk, err := r.apply.atCommit(ctx, fx, e)
		if err != nil {
			return nil, "", source.Skill{}, err
		}
		if sk != nil && is(e.SourceCommit, *sk) {
			return fx, e.SourceCommit, *sk, nil
		}
	}
	return nil, "", source.Skill{}, skip(shownURL(e.Source) + underPath(subpathOf(e)) + " does not hold this version of " + e.Name)
}

// remove takes the skill off the machine, with the way it is there.
func (r *setupRun) remove(ctx context.Context, name string) error {
	if err := r.inv.quietly(func() error { return r.inv.skillRemove(ctx, name, nil, false) }); err != nil {
		return err
	}
	delete(r.states, name)
	return r.copyMode(ctx)
}

// create makes the skill, which no source has, from the files the setup
// carries: a skill of this machine's own, or one created by hand.
func (r *setupRun) create(ctx context.Context, e setupSkill) error {
	inv := r.inv
	if e.Kind == lineage.KindUnmanaged {
		if err := inv.newSkillRoom(inv.libraryPath(e.Name)); err != nil {
			return err
		}
		if err := os.MkdirAll(inv.libraryPath(e.Name), 0o755); err != nil {
			return libraryFailure(inv.dirs.Library, err)
		}
		if err := r.write(e); err != nil {
			return err
		}
		_, err := r.place(ctx, e, false)
		return err
	}
	gitDir, _, err := gitx.OpenStore(ctx, inv.git, inv.dirs.Home)
	if err != nil {
		return storeFailure(err)
	}
	if err := home.SyncExclude(gitDir, inv.systemFilesIgnored()); err != nil {
		return storeFailure(err)
	}
	w, err := inv.newForkWriter(ctx, gitDir)
	if err != nil {
		return err
	}
	edits := make([]gitx.TreeEdit, len(e.Files))
	for i, f := range e.Files {
		edits[i] = gitx.TreeEdit{Path: e.Name + "/" + f.Path, Mode: treeid.FileMode, Content: f.content()}
		switch {
		case f.Link != "":
			edits[i].Mode = treeid.SymlinkMode
		case f.Executable:
			edits[i].Mode = treeid.ExecutableMode
		}
	}
	tree, err := inv.git.EditTree(ctx, gitDir, "", edits)
	if err != nil {
		return storeFailure(err)
	}
	commit, err := w.commit(ctx, tree, nil, forkMessage{subject: creationSubject(e.Name)})
	if err != nil {
		return storeFailure(err)
	}
	var done placements
	return setupFailure(home.Mutate(ctx, inv.dirs.Home, inv.refs(ctx), func() error {
		if err := inv.createFork(ctx, gitDir, e.Name, e.Name, commit, e.Name, r.apply.placeInto(e.Placements), nil, &done); err != nil {
			return err
		}
		inv.recordInstalls([]home.Install{home.OwnInstall(e.Name)}, nil)
		return nil
	}))
}

func (f setupSkillFile) content() []byte {
	switch {
	case f.Link != "":
		return []byte(f.Link)
	case f.Data != nil:
		return f.Data
	}
	return []byte(f.Text)
}

// write gives the skill folder in the library the files the setup carries,
// and no others.
func (r *setupRun) write(e setupSkill) error {
	dir, err := filepath.EvalSymlinks(r.inv.libraryPath(e.Name))
	if err != nil {
		return libraryFailure(r.inv.dirs.Library, err)
	}
	old, err := readSetupSkill(dir)
	if err != nil {
		return libraryFailure(dir, err)
	}
	at := func(f setupSkillFile) string { return filepath.Join(dir, filepath.FromSlash(f.Path)) }
	for _, f := range old {
		if slices.ContainsFunc(e.Files, func(to setupSkillFile) bool { return reflect.DeepEqual(to, f) }) {
			continue
		}
		if err := os.Remove(at(f)); err != nil {
			return libraryFailure(dir, err)
		}
		for up := filepath.Dir(at(f)); up != dir && os.Remove(up) == nil; up = filepath.Dir(up) {
		}
	}
	for _, f := range e.Files {
		if slices.ContainsFunc(old, func(is setupSkillFile) bool { return reflect.DeepEqual(is, f) }) {
			continue
		}
		if err := os.MkdirAll(filepath.Dir(at(f)), 0o755); err != nil {
			return libraryFailure(dir, err)
		}
		perm := fs.FileMode(0o644)
		if f.Executable {
			perm = 0o755
		}
		if f.Link != "" {
			err = os.Symlink(f.Link, at(f))
		} else {
			err = writeSynced(at(f), f.content(), perm)
		}
		if err != nil {
			return libraryFailure(dir, err)
		}
	}
	return nil
}

// own is how each configuration whose own place holds the skill holds it.
func (r *setupRun) own(name string) map[string]string {
	own := map[string]string{}
	for _, t := range r.apply.targets {
		for _, p := range r.states[name].Placements {
			if p.Configuration == t.id && p.Path == t.ownPlace(name) {
				own[t.id] = p.Mode
			}
		}
	}
	return own
}

func (r *setupRun) copies(name, id string) bool {
	modes, _ := r.wanted.CopyModes()
	return slices.Contains(modes[name], id)
}

// unplace takes the skill out of each configuration the setup does not have
// it in, or has it in another way, and, with stale, out of each that holds a
// copy, which the files about to be written would leave behind.
func (r *setupRun) unplace(ctx context.Context, e setupSkill, stale bool) (bool, error) {
	var drop []string
	for id, mode := range r.own(e.Name) {
		isCopy := mode == modeCopy
		if !slices.Contains(e.Placements, id) || isCopy != r.copies(e.Name, id) || stale && isCopy {
			drop = append(drop, id)
		}
	}
	if len(drop) == 0 {
		return false, nil
	}
	slices.Sort(drop)
	err := r.inv.quietly(func() error { return r.inv.skillRemove(ctx, e.Name, drop, false) })
	if err != nil {
		return false, err
	}
	st := r.states[e.Name]
	st.Placements = slices.DeleteFunc(slices.Clone(st.Placements), func(p placementEvent) bool { return slices.Contains(drop, p.Configuration) })
	r.states[e.Name] = st
	return true, r.copyMode(ctx)
}

// place sets the placements of a skill the library holds to the ones the
// setup has, in the agents of this machine.
func (r *setupRun) place(ctx context.Context, e setupSkill, changed bool) (bool, error) {
	dropped, err := r.unplace(ctx, e, false)
	if err != nil {
		return false, err
	}
	own := r.own(e.Name)
	add := map[bool][]string{}
	for _, t := range r.apply.placeInto(e.Placements) {
		if _, ok := own[t.id]; !ok {
			asCopy := r.copies(e.Name, t.id)
			add[asCopy] = append(add[asCopy], t.id)
		}
	}
	for asCopy, ids := range add {
		if err := r.inv.quietly(func() error { return r.inv.skillPlace(ctx, e.Name, ids, asCopy, false) }); err != nil {
			return false, err
		}
	}
	return changed || dropped || len(add) > 0, nil
}

// sets replaces the sets. A skill known by the machine it is on, as one
// created by hand is, is known here by this machine.
func (r *setupRun) sets(ctx context.Context) error {
	inv := r.inv
	inventory, err := inv.scan(ctx, "", false)
	if err != nil {
		return err
	}
	here := inventory.Machine.ID
	inventory.Machine.ID = r.doc.Machine.ID
	file := home.SetsFile{Sets: r.doc.Sets, Disabled: r.doc.Disabled}
	all := slices.Clone(file.Sets)
	for _, d := range file.Disabled {
		all = append(all, home.Set{Skills: []home.SetSkill{d.SetSkill}})
	}
	to := map[string]string{}
	for _, move := range movesToMachine(all, inventory, here) {
		to[move.From] = move.To.ID
	}
	for i := range file.Sets {
		for j, sk := range file.Sets[i].Skills {
			if id, ok := to[sk.ID]; ok {
				file.Sets[i].Skills[j].ID = id
			}
		}
	}
	for i, d := range file.Disabled {
		if id, ok := to[d.ID]; ok {
			file.Disabled[i].ID = id
		}
	}
	return setupFailure(home.Mutate(ctx, inv.dirs.Home, inv.refs(ctx), func() error {
		return home.SaveSets(inv.dirs.Home, file)
	}))
}

// agents gives every agent both machines have the files the setup has of it.
// What the files were before is in the history of each agent, as any change.
func (r *setupRun) agents(ctx context.Context) error {
	inv := r.inv
	known := inv.knownAgents()
	return setupFailure(home.Mutate(ctx, inv.dirs.Home, inv.refs(ctx), func() error {
		if err := inv.recordChanges(known, agenthistory.Outside); err != nil {
			return err
		}
		here := map[string]agentSetup{}
		for _, sa := range inv.setupAgents() {
			here[sa.client.Slug()] = sa
		}
		for _, from := range r.doc.Agents {
			sa, ok := here[from.ID]
			if !ok {
				r.changed("agent", from.Name, "", setupSkipped, "not on this machine")
				continue
			}
			r.agent(sa, from)
		}
		return inv.recordChanges(known, agenthistory.You)
	}))
}

// agent replaces the files of one agent, the configuration file first: it
// can say where the instructions are.
func (r *setupRun) agent(sa agentSetup, from setupAgent) {
	keep := map[string]bool{}
	for _, f := range from.Files {
		keep[sa.agent.Path(f.Path)] = true
	}
	for _, path := range slices.Concat(sa.agent.Files(), sa.mcp) {
		if keep[path] {
			continue
		}
		_, exists, _, err := sa.agent.ReadFile(path)
		if member := sa.mcpMember(path); member != "" {
			exists, err = sa.agent.WriteMember(path, member, nil)
		} else if exists && err == nil {
			err = sa.agent.RemoveFile(path)
		}
		if exists || err != nil {
			r.fileChanged(sa, path, setupRemoved, err)
		}
	}
	for _, f := range from.Files {
		path := sa.agent.Path(f.Path)
		if f.Error != "" {
			r.changed("file", path, sa.client.Slug(), setupSkipped, "the other machine could not read it")
			continue
		}
		if !sa.takes(path) {
			r.changed("file", path, sa.client.Slug(), setupSkipped, "not a file agentx knows for "+sa.client.Name())
			continue
		}
		changed, err := false, error(nil)
		action := setupAdded
		if _, err := os.Lstat(path); err == nil {
			action = setupReplaced
		}
		text := func(s string) string { return movedHome(s, r.doc.Home, r.inv.dirs.User) }
		switch member := sa.mcpMember(path); {
		case member != "":
			changed, err = sa.agent.WriteMember(path, member, json.RawMessage(text(string(f.MCPServers))))
		case f.Universal:
			changed, err = sa.agent.LinkFile(path)
		default:
			changed, err = sa.agent.ReplaceFile(path, text(f.Text))
		}
		if changed || err != nil {
			r.fileChanged(sa, path, action, err)
		}
	}
}

func (r *setupRun) fileChanged(sa agentSetup, path, action string, err error) {
	kind := "file"
	if sa.mcpMember(path) != "" {
		kind = "servers"
	}
	var refused *agentconfig.Refused
	switch {
	case errors.As(err, &refused):
		r.changed(kind, path, sa.client.Slug(), setupSkipped, refused.Reason)
	case err != nil:
		r.changed(kind, path, sa.client.Slug(), setupSkipped, err.Error())
	default:
		r.changed(kind, path, sa.client.Slug(), action, "")
	}
}

// setupFailure is mutationFailure for a mutation that can have worked.
func setupFailure(err error) error {
	var f *failure
	if err == nil || errors.As(err, &f) {
		return err
	}
	return mutationFailure(err)
}

// printSetupChanges writes what an applied setup changed, the skipped last.
func (inv *invocation) printSetupChanges(whose string, changes []setupChangeEvent) {
	out := inv.out
	out.done("this machine now has " + whose)
	inv.summary = "applied " + whose
	done, left := &table{}, &table{}
	for _, ch := range changes {
		name, kind := sanitised(ch.Name), ch.Kind
		switch kind {
		case "file":
			name = quotedPath(ch.Name)
		case "servers":
			name, kind = quotedPath(ch.Name), "MCP servers"
		}
		if ch.Action == setupSkipped {
			left.add(c(name, plain), c(sanitised(ch.Reason), warnStyle))
			continue
		}
		done.add(c(ch.Action, muted), c(kind, muted), c(name, plain))
	}
	if len(changes) == 0 {
		out.print("nothing had to change")
	}
	out.render(done, "  ")
	if len(left.rows) > 0 {
		printSection(out, "Skipped", len(left.rows))
		out.render(left, "  ")
	}
}
