package cli

import (
	"context"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/spf13/cobra"
	"golang.org/x/sys/unix"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
	"github.com/grundmanise/agentx/apps/cli/internal/skillshare"
)

func newSkillPlaceCommand(inv *invocation) *cobra.Command {
	var to []string
	var asCopy, force bool
	var machine string
	cmd := &cobra.Command{
		Use:         "place <name>",
		Short:       "Place a skill, or put its placements back",
		Annotations: map[string]string{annotationSection: "skills"},
		Long: "Place a skill the library already holds into every agent configuration,\n" +
			"or into those named with --to. This is the placement half of 'agentx skill add'\n" +
			"on its own, and it puts back the placements 'agentx skill list' shows as missing\n" +
			"or displaced: a copy where copy_mode records one, where the configuration\n" +
			"places copies ('agentx config placement') or where --copy asks for one, a\n" +
			"symlink to the library directory everywhere else.\n\n" +
			"A real directory where the symlink belongs is replaced by the placement when it\n" +
			"holds exactly the library's content, and reported as adopted. When it holds\n" +
			"anything else, the command stops and changes nothing: --force replaces the\n" +
			"directory with the placement and deletes what it held. To keep that content,\n" +
			"move the directory elsewhere first.\n\n" +
			"A symlink agentx did not make is left as it is, with a warning. --force replaces\n" +
			"it with the placement and keeps the folder it points to.\n\n" +
			"If a hub skill's folder is missing, its files are restored in the library first.\n\n" +
			"With --machine cloud, place the skill on the cloud machine instead: the skill's\n" +
			"entry, which follows the latest version, is committed to the branch\n" +
			"machines/cloud of the hub and pushed, and nothing on this machine's\n" +
			"disk changes. Without --to, it is placed in every configuration this machine\n" +
			"enables. With --copy, the snapshot's copy_mode records a copy in those\n" +
			"configurations, so the cloud machine places a copy there. --force is refused.",
		Example: examples(
			"agentx skill place pdf", "put back its placements in every client",
			"agentx skill place pdf --to cursor", "place it in one client",
			"agentx skill place pdf --force", "replace a directory that holds other content",
			"agentx skill place pdf --machine cloud --to claude-code", "place it on the cloud machine",
		),
		Args: cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			if cmd.Flags().Changed("machine") {
				return inv.placeOnMachine(cmd.Context(), machine, args[0], to, asCopy, force)
			}
			return inv.skillPlace(cmd.Context(), args[0], to, asCopy, force)
		},
	}
	cmd.Flags().StringVar(&machine, "machine", "", "place the skill on this machine instead, by its branch on the hub; only cloud is accepted")
	cmd.Flags().StringArrayVar(&to, "to", nil, "the configuration to place the skill in, instead of every one; give it again for each")
	cmd.Flags().BoolVar(&asCopy, "copy", false, "place a copy instead of a symlink")
	cmd.Flags().BoolVar(&force, "force", false,
		"replace a directory that holds other content, whose files are deleted, or a symlink agentx did not make, with the placement")
	return cmd
}

// placeTarget is one configuration a placement is made in. A client that
// reads Universal's skills directory, or whose own links to it, is none:
// Universal's placement is its placement, see universalReader. A client
// that reads it is a reader, see ownFolders, where its own skills
// directory is still looked in.
type placeTarget struct {
	id     string
	name   string // the configuration's name, such as Claude Code
	dir    string // the client's own skills directory
	copies bool   // copy_configurations lists it, so a placement made there is a copy, see withCopies
	reader bool   // it sees Universal's placement and gets none of its own
}

// ownPlace is where this configuration's placement of the skill called name
// is: the skill's directory in the client's own skills directory. A path
// the client sees the skill through in another client's skills directory
// is that other client's placement, not this one.
func (t placeTarget) ownPlace(name string) string {
	return filepath.Join(t.dir, name)
}

// placements is what a command did about one skill's placements, for the
// report that follows the mutation.
type placements struct {
	placed     []placeTarget // the configurations that now see the skill
	copies     []string      // the configurations that hold a copy
	adoptions  []string      // the placement paths that were a directory of this version
	replaced   []string      // the placement paths that were another tool's copy of the skill
	replacedAt []string      // where each of replaced really is, so a folder two configurations share is replaced once
	skipped    []string      // the placement paths the run left without a placement
	discarded  []string      // with --force, the directories whose content was discarded
	unlinked   []string      // with --force, the placement paths that were a symlink of the user's
}

// tookOver reports whether a folder in an agent client's own skills
// directory that was the skill became a placement of it.
func (p placements) tookOver() bool { return len(p.adoptions)+len(p.replaced) > 0 }

// placeable is what a placement is made of: the name the skill is placed
// under, the content hash of the version behind it, and how to lay that
// version out again when the placement is a copy. An install stages a copy
// from the files it imported, since the library directory is published by
// the same mutation and is not there yet; placing later copies the library
// directory itself.
type placeable struct {
	name  string
	hash  string
	stage func(dest string) error
	// foreignLinks is a folder another tool keeps skills in, "" for none:
	// a placement that is a symlink into it is that tool's and gives way,
	// which is what adopting a skill that tool installed asks for.
	foreignLinks string
	// foreignCopies is set when another tool installed the skill: a folder
	// under its name in a client's own skills directory is the copy that
	// tool made there and gives way, whatever version it holds. The tool
	// copied the version it installed, and an import installs the version
	// the source holds now, so that copy usually differs.
	foreignCopies bool
	// anyLink is set by --force: a symlink of the user's gives way, and
	// what it points to stays.
	anyLink bool
}

// detectedTargets is every detected configuration a placement can be made
// in, sorted by id as detection is. A client
// whose placement is Universal's is left out, see universalReader.
func (inv *invocation) detectedTargets() []placeTarget {
	return slices.DeleteFunc(inv.ownFolders(), func(t placeTarget) bool { return t.reader })
}

// ownFolders are the detected configurations' own skills directories,
// sorted by id as detection is: every placement target's, and each reader's,
// the client that reads Universal's skills directory besides its own. A
// client whose own skills directory is Universal's, or links to it, adds
// none: Universal's is listed already.
func (inv *invocation) ownFolders() []placeTarget {
	var targets []placeTarget
	for _, c := range scan.Detect(inv.dirs) {
		t := placeTarget{id: c.Slug(), name: c.Name(), dir: scan.PlacementDir(c, inv.dirs)}
		if t.dir == "" {
			continue // a client the registry gives no skills directory has nowhere to place into
		}
		if scan.UsesUniversal(c, inv.dirs) {
			if t.dir == inv.dirs.Universal || scan.LinksToUniversal(c, inv.dirs) {
				continue
			}
			t.reader = true
		}
		targets = append(targets, t)
	}
	return targets
}

// universalReader refuses a command that names id where only a
// configuration with a placement of its own can be named: a client that
// reads Universal's skills directory, or whose own links to it, sees what
// Universal places and has none. It returns nil for any other id.
func (inv *invocation) universalReader(id string) error {
	for _, c := range scan.Detect(inv.dirs) {
		if c.Slug() == id && scan.UsesUniversal(c, inv.dirs) {
			return fail(exitRefused, c.Name()+" sees the skills placed in Universal, so it has no placement",
				"name universal instead")
		}
	}
	return nil
}

// placementTargets are the configurations a command places into: every
// detected one, or exactly those named.
func (inv *invocation) placementTargets(to []string) ([]placeTarget, error) {
	detected := inv.detectedTargets()
	if len(to) == 0 {
		return detected, nil
	}
	var targets []placeTarget
	for _, t := range detected {
		if containsString(to, t.id) {
			targets = append(targets, t)
		}
	}
	for _, id := range to {
		if !hasTarget(targets, id) {
			if err := inv.detectedConfiguration(id); err != nil {
				return nil, err
			}
			if err := inv.universalReader(id); err != nil {
				return nil, err
			}
			// Detected, but the registry gives its client no skills directory,
			// so there is nowhere to put a placement. Saying so is better than
			// reporting a placement the command did not make.
			return nil, fail(exitRefused, "configuration "+id+" has no skills directory to place into",
				"place the skill in another configuration")
		}
	}
	return targets, nil
}

func hasTarget(targets []placeTarget, id string) bool {
	for _, t := range targets {
		if t.id == id {
			return true
		}
	}
	return false
}

// targetIDs are the configuration ids of the targets, for filtering what a
// rescan found down to what the command covered.
func targetIDs(targets []placeTarget) []string {
	ids := make([]string, 0, len(targets))
	for _, t := range targets {
		ids = append(ids, t.id)
	}
	return ids
}

// skillPlace places a skill the library already holds into the
// configurations to names, or every one when it names none. It is
// the placement half of an install on its own: the same targets and the
// same copy_mode write, so a placement made later is the placement an
// install would have made. It also puts back what drift finds wrong at the places
// it covers, and nothing else: every place is judged by the one classifier
// drift reads, so what it changes is exactly what the listing says is
// wrong there.
//
//   - A missing placement is made, a copy where copy_mode records one, a
//     covered configuration places copies or --copy asks for one and a
//     symlink everywhere else, and so is a copy where the library's own
//     symlink displaced it, or where a covered configuration places copies.
//   - A real directory where the symlink belongs is replaced by the
//     expected placement when it holds exactly what the library directory
//     holds, as git would record the two: nothing of the user's is lost,
//     and it is adopted. When it holds anything else, replacing it would
//     discard what it holds, and the run refuses unless --force says to:
//     the directory is then replaced with the placement and discarded. A
//     user who wants to keep it moves it elsewhere first.
//
// A link of the user's, a copy edited where it is and anything else at a
// place is no drift, and is left as it is, named in a warning and counted
// as skipped, as an install leaves it. Where symlinks make what the run
// would change overlap what it must leave alone, it refuses whatever the
// flags, see overlap.
//
// What the run discards is what the paths held when it judged them. Every
// place and the library are read first, and read again under the lock: a
// change in between refuses the run rather than being discarded with the
// rest. The journal's remove steps carry what was judged, and the content
// they retain is dropped only when it still hashes to it, so a change made
// while the mutation runs is kept as well.
//
// A fork whose skill folder is missing has it laid out again from its
// branch first, see restoreFork; one whose folder is there is placed as
// any other skill is.
func (inv *invocation) skillPlace(ctx context.Context, name string, to []string, asCopy, force bool) error {
	inv.forksWarned = true // the fork it places is put back rather than warned of
	sc, err := inv.skillContext(ctx)
	if err != nil {
		return err
	}
	for _, w := range inv.forkWarnings(sc.records, name) {
		inv.out.warn(w)
	}
	flags := placeFlags(to, asCopy)
	lib, rec, managed, err := inv.placeRecord(sc, name)
	if err != nil {
		return err
	}
	targets, err := inv.placementTargets(to)
	if err != nil {
		return err
	}
	if rec.Kind == lineage.KindFork && lib.Name == "" {
		return inv.restoreFork(ctx, rec, targets, asCopy, force, flags)
	}
	plan, err := inv.planPlace(lib, sc.targets, targetIDs(targets), sc.modes[name], asCopy, force)
	if err != nil {
		return err
	}
	plan.rec, plan.managed, plan.flags = rec, managed, flags
	if err := plan.refusal(force); err != nil {
		return err
	}
	gitDir := gitx.StorePath(inv.dirs.Home)
	again := "run " + plan.command() + " again"
	var done placements
	err = home.Mutate(ctx, inv.dirs.Home, inv.refs(ctx), func() error {
		// Every input is read again under the lock: the branch the skill is
		// managed by, the settings the places are judged against, and every
		// path the run would change.
		if managed {
			refs, err := inv.lineageRefs(ctx, gitDir, name)
			if err != nil {
				return err
			}
			if refs[lineage.ManagedRef(name)] != rec.Commit || refs[lineage.ForkRef(name)] != "" {
				return fail(exitRefused, "the import branch "+lineage.ManagedRef(name)+" moved while "+name+" was being placed, so nothing was changed", again)
			}
		}
		changed := fail(exitRefused, name+" or its placements changed while it was being placed, so nothing was changed", again)
		now, ok := librarySkill(inv.dirs.Library, name)
		if !ok {
			return changed
		}
		edit, err := inv.beginSettings()
		if err != nil {
			return err
		}
		detected := edit.placing(inv.detectedTargets())
		var asked []string
		for _, t := range detected {
			if len(to) == 0 || containsString(to, t.id) {
				asked = append(asked, t.id)
			}
		}
		live, err := inv.planPlace(now, detected, asked, edit.copiesOf(name), asCopy, force)
		if err != nil {
			return err
		}
		live.rec, live.managed, live.flags = rec, managed, flags
		if live.signature() != plan.signature() {
			return changed
		}
		// Where links make paths overlap is no part of the signature, so it
		// is read again, before the sweep changes anything.
		if err := live.overlap(); err != nil {
			return err
		}
		// A run killed before its journal was written left what it staged
		// with nothing to name it. All of it is swept before anything is
		// staged, since a sweep of a directory two configurations share would
		// take a sibling this plan staged a moment earlier.
		for _, t := range detected {
			if containsString(asked, t.id) {
				sweepStaged(t.dir)
			}
		}
		// And once more, the last read before anything is staged.
		if err := live.overlap(); err != nil {
			return err
		}
		done = placements{}
		m := home.NewMutation(inv.dirs.Home)
		inv.stagePlace(m, live, force, &done)
		edit.addCopies(name, done.copies)
		if err := edit.stage(m, inv.dirs.Home); err != nil {
			m.Discard()
			return err
		}
		// The branch does not move: the step holds the journal to the
		// version the run was judged against, so that recovery finishes it
		// only while the branch still names that version. A run that
		// changes nothing has nothing to hold.
		if managed && !m.Empty() {
			m.Ref(gitDir, lineage.ManagedRef(name), rec.Commit, rec.Commit)
		}
		return m.Apply(inv.refs(ctx))
	})
	if err != nil {
		return mutationFailure(err)
	}
	return inv.reportPlaced(ctx, name, targets, done)
}

// libraryPlaceable is the version the library holds now, for a placement
// made after the install: a copy is laid out from the library directory
// itself and validated by its content hash before it is published.
func libraryPlaceable(lib scan.LibrarySkill) placeable {
	return placeable{
		name: lib.Name,
		hash: lib.ContentHash,
		stage: func(dest string) error {
			return copyTreeTo(lib.ResolvedPath, dest)
		},
	}
}

// noLibrarySkill is the answer to a command naming a skill the library does
// not hold. A directory that is not a skill, one with no SKILL.md, is no
// skill of the library either and is left where it is.
func (inv *invocation) noLibrarySkill(name string) error {
	return fail(exitNotFound, fmt.Sprintf("the library holds no skill called %q at %s", name, inv.dirs.Library),
		"run 'agentx skill list' to see what the library holds")
}

// stagePlacement plans one configuration's placement.
//
// A configuration copy_configurations lists gets a copy, as if --copy were
// given for it alone, see withCopies.
//
// A configuration recordedCopies names, the ones copy_mode records for the
// skill, gets a copy whether or not this command was asked for one: its
// client may not follow a symlink, and turning agentx's own copy into a
// link would leave copy_mode naming a copy that is not there, which a
// removal would then trust about whatever the user put at that path. A copy
// there that does not hold this version is kept and skipped, see keepCopy.
//
// A placement this machine cannot make – a skills directory owned by
// somebody else, one on a read-only mount, one macOS has not granted
// access to, a path that is a file rather than a directory – is skipped
// with a warning and counted in the result, exactly as a path something
// else holds is. One client agentx cannot reach is not a reason to leave
// the library, the branch and every other placement undone, and a run that
// aborted here would leave a journal no later command could finish.
func (inv *invocation) stagePlacement(m *home.Mutation, p placeable, t placeTarget, libPath string, asCopy bool, recordedCopies []string, done *placements) {
	recorded := containsString(recordedCopies, t.id)
	asCopy = asCopy || recorded || t.copies
	placePath := t.ownPlace(p.name)
	state, err := home.State(placePath)
	if err != nil {
		inv.skipPlacement(done, t, placePath, err)
		return
	}
	var displace, adopt, unlink bool
	var replacing string // the real path of another tool's copy this placement replaces
	switch {
	case home.IsAbsent(state):
	case sameTarget(placePath, libPath):
		// A symlink naming the library directory, dangling until this
		// mutation publishes it or not: the placement is already what it
		// should be, unless copies were asked for, and a link holds
		// nothing to keep.
		if !asCopy {
			done.placed = append(done.placed, t)
			return
		}
		displace = true
	case home.IsDir(state) && isLibraryDirectory(placePath, libPath):
		// The library directory itself, which the library entry, a symlink
		// to this path, leads to: the client already reads the skill's own
		// content here, so there is nothing to place and nothing a copy would add. Adopting
		// it would replace the skill's only content with a link to itself.
		done.placed = append(done.placed, t)
		return
	case home.IsDir(state) && contentHashAt(placePath) == p.hash:
		// A real directory holding exactly this version: nothing of the
		// user's is lost by replacing it, and with --copy it is the copy.
		// A symlink somewhere else is never adopted however it reads: it
		// is the user's link to the user's directory, and agentx unlinking
		// it would decide for them where their skill lives.
		//
		// Either way the directory becomes agentx's to delete, so either
		// way it is an adoption and is reported as one. With --copy nothing
		// is written and only copy_mode changes, which is exactly why the
		// run has to say so: the user would otherwise never learn that a
		// directory they made by hand is now one a removal takes away. A
		// copy copy_mode already records is agentx's own and no adoption.
		if asCopy {
			if !recorded {
				done.adoptions = append(done.adoptions, placePath)
			}
			done.placed = append(done.placed, t)
			done.copies = append(done.copies, t.id)
			return
		}
		displace, adopt = true, true
	case recorded && home.IsDir(state):
		// agentx's own copy, which does not hold this version: it is
		// kept, since replacing it would take what it holds with it.
		inv.keepCopy(done, t, placePath, p.name)
		return
	case home.IsLink(state) && (p.foreignLinks != "" && linkInto(placePath, p.foreignLinks) || inv.skillshareLink(placePath)):
		// The link another tool made into its own folder: it gives way to
		// agentx's, or the client would keep reading that tool's copy.
		displace = true
	case home.IsLink(state) && p.anyLink:
		displace, unlink = true, true
	case home.IsDir(state) && (p.foreignCopies || skillshare.UneditedCopy(placePath)):
		// The copy another tool made there, the one this run imports from or
		// Skillshare, whose copy counts while nobody edited it: it gives way
		// to agentx's, as the library's copy does. A folder another
		// configuration reaches too is replaced once, and one that holds
		// what a library entry leads to is left alone, or removing it would
		// take that skill's files with it.
		real, err := filepath.EvalSymlinks(placePath)
		if err != nil {
			inv.skipPlacement(done, t, placePath, err)
			return
		}
		if slices.ContainsFunc(done.replacedAt, func(r string) bool { return samePath(r, real) }) {
			done.placed = append(done.placed, t)
			return
		}
		entry, err := inv.libraryEntryAt(real)
		if err != nil {
			inv.skipPlacement(done, t, placePath, err)
			return
		}
		if entry != "" {
			done.skipped = append(done.skipped, placePath)
			inv.out.warn(placePath + " holds what the library entry " + entry + " leads to and was kept; no placement was made for " + t.id)
			return
		}
		displace, replacing = true, real
	default:
		// A link is refused for being a link and not for where it leads: it
		// may well resolve to this very version, and saying it is not this
		// skill would be untrue and would send the user looking at the
		// wrong thing. Anything else is refused for what it holds.
		what := " is not this skill and was kept"
		if home.IsLink(state) {
			what = " is a link agentx did not make, so it was kept"
		}
		done.skipped = append(done.skipped, placePath)
		inv.out.warn(placePath + what + "; no placement was made for " + t.id)
		return
	}
	// Everything that can fail runs before the first step of this placement
	// is recorded, so that a placement that cannot be made leaves neither a
	// step in the journal nor content on disk.
	staged, fingerprint, err := inv.placementContent(m, p, t, placePath, asCopy)
	if err != nil {
		inv.skipPlacement(done, t, placePath, err)
		return
	}
	if displace {
		m.Remove(placePath, state)
		if adopt {
			done.adoptions = append(done.adoptions, placePath)
		}
		if unlink {
			done.unlinked = append(done.unlinked, placePath)
		}
		if replacing != "" {
			done.replaced = append(done.replaced, placePath)
			done.replacedAt = append(done.replacedAt, replacing)
		}
	}
	if asCopy {
		m.Publish(placePath, staged, fingerprint)
		done.copies = append(done.copies, t.id)
	} else {
		m.Link(placePath, libPath)
	}
	done.placed = append(done.placed, t)
}

// skillshareLink reports whether the symlink at path leads into the folder
// Skillshare keeps skills in, as every link Skillshare makes does.
func (inv *invocation) skillshareLink(path string) bool {
	cfg, err := inv.skillshareConfig()
	return err == nil && linkInto(path, cfg.Skills)
}

// libraryEntryAt is the library entry, or the library itself, whose files
// the directory whose real path is real holds, lies inside or is; "" for
// none.
func (inv *invocation) libraryEntryAt(real string) (string, error) {
	root, err := filepath.EvalSymlinks(inv.dirs.Library)
	if err != nil {
		return "", libraryFailure(inv.dirs.Library, err)
	}
	if relation(real, root) != "" {
		return inv.dirs.Library, nil
	}
	entries, err := linkedEntries(root, inv.dirs.Library)
	if err != nil {
		return "", libraryFailure(inv.dirs.Library, err)
	}
	for _, e := range entries {
		if relation(real, e.real) != "" {
			return e.path, nil
		}
	}
	return "", nil
}

// placementContent prepares on disk what one placement needs: a directory
// to hold it, which the run creates when it is missing, and for --copy the
// staged copy itself, read back the way a scan reads it. The directory is
// checked for being writable rather than only for existing, since the
// symlink a placement usually is writes nothing until the journal runs it,
// and a directory agentx cannot write would otherwise be found out only
// then, with the journal already on disk.
func (inv *invocation) placementContent(m *home.Mutation, p placeable, t placeTarget, placePath string, asCopy bool) (staged, fingerprint string, err error) {
	if err := os.MkdirAll(t.dir, 0o755); err != nil {
		return "", "", err
	}
	if err := unix.Access(t.dir, unix.W_OK|unix.X_OK); err != nil {
		return "", "", &fs.PathError{Op: "access", Path: t.dir, Err: err}
	}
	if !asCopy {
		return "", "", nil
	}
	staged = m.Sibling(placePath, "staged")
	if err := inv.stageCopy(staged, p); err != nil {
		os.RemoveAll(staged)
		return "", "", err
	}
	if fingerprint, err = home.Fingerprint(staged); err != nil {
		os.RemoveAll(staged)
		return "", "", err
	}
	return staged, fingerprint, nil
}

// keepCopy skips a copy copy_mode records for the configuration whose
// content is not the version being placed, and says whose copy it is and
// how to replace it with the library version: remove the copy, which a
// removal deletes as agentx's own, and place a copy again, since copy_mode
// recorded one for a client that may not follow a symlink.
//
// It says the copy is different from the library and never why. Nothing
// records what a copy held when it was placed, so an edit of the copy, a
// change to the library directory since and a copy_mode entry imported
// from another machine all look the same from here.
//
// The two commands are one line under the warning, joined by && so they can
// be pasted as they are. A log event carries no hint, so in JSON mode that
// line is part of the message, where a script finds it as a person reading
// the text does.
func (inv *invocation) keepCopy(done *placements, t placeTarget, placePath, name string) {
	done.skipped = append(done.skipped, placePath)
	inv.out.warnWith(t.id+"'s copy of "+name+" is different from the library, so it was left unchanged ("+placePath+")",
		"to replace it with the library version: "+skillCommand("remove", name, "--from", t.id)+" && "+skillCommand("place", name, "--to", t.id, "--copy"))
}

// skillCommand is the agentx skill command a line tells the user to run on
// the skill called name, the name quoted for a shell and followed by the
// flags, if any. A name that starts with a dash comes last, after the flags
// and "--", since agentx would otherwise read it as a flag of its own and
// refuse the command.
func skillCommand(verb, name string, flags ...string) string {
	words := []string{"agentx", "skill", verb}
	if strings.HasPrefix(name, "-") {
		words = append(append(words, flags...), "--", shellWord(name))
	} else {
		words = append(append(words, shellWord(name)), flags...)
	}
	return strings.Join(words, " ")
}

// skipPlacement leaves one configuration without a placement and says why,
// counting it where the contract counts a placement path something else
// holds: the run still succeeds and the result says how many were skipped.
func (inv *invocation) skipPlacement(done *placements, t placeTarget, placePath string, err error) {
	done.skipped = append(done.skipped, placePath)
	inv.out.warn("cannot place " + placePath + ": " + err.Error() + "; no placement was made for " + t.id)
}

// stageCopy lays a version out at a hidden directory beside the live path it
// will become, then reads it back the way a scan does: a directory whose
// content hash is not the version's never gets published.
func (inv *invocation) stageCopy(staged string, p placeable) error {
	if err := os.MkdirAll(staged, 0o755); err != nil {
		return err
	}
	if err := p.stage(staged); err != nil {
		return err
	}
	if err := home.SyncTree(staged); err != nil {
		return err
	}
	if hash, _ := scan.ContentHashAt(staged); hash != p.hash {
		return fmt.Errorf("the staged copy of %s hashes to %s, not %s", p.name, hash, p.hash)
	}
	return nil
}

// copyTreeTo lays the directory at src out again under dest, entry for
// entry: directories as directories, regular files with their bytes and
// their executable bit, and symlinks as the same symlinks rather than as
// what they point at. The copy is checked against the version's content
// hash before it is published, so a link that meant something else in its
// old place stops the placement instead of being placed wrong.
func copyTreeTo(src, dest string) error {
	return filepath.WalkDir(src, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(src, path)
		if err != nil {
			return err
		}
		target := filepath.Join(dest, rel)
		switch {
		case d.IsDir():
			return os.MkdirAll(target, 0o755)
		case d.Type()&os.ModeSymlink != 0:
			link, err := os.Readlink(path)
			if err != nil {
				return err
			}
			return os.Symlink(link, target)
		case d.Type().IsRegular():
			b, err := os.ReadFile(path)
			if err != nil {
				return err
			}
			mode := os.FileMode(0o644)
			if info, err := d.Info(); err == nil && info.Mode()&0o100 != 0 { // the bit git records, see treeid
				mode = 0o755
			}
			return writeSynced(target, b, mode)
		}
		return nil // a socket or a device is no part of a skill
	})
}

// sameTarget reports whether the symlink at path names the library
// directory, whether or not it resolves: a placement made before the
// library held the skill dangles until an install publishes it, and is
// still the placement that install would make. A relative link is read
// against the directory it sits in, so a placement written that way is
// recognised as the placement it is.
//
// Only what the link names counts, never where following it ends up. A link
// of the user's that happens to resolve into the library is theirs: the
// contract leaves "a symlink of theirs pointing somewhere else however it
// resolves" alone, and this predicate is what a removal deletes by. Judging
// a link by its resolved target would make the user's own link
// indistinguishable from one agentx wrote, and delete it without a word.
func sameTarget(path, libPath string) bool {
	link, err := os.Readlink(path)
	if err != nil {
		return false
	}
	if !filepath.IsAbs(link) {
		link = filepath.Join(filepath.Dir(path), link)
	}
	return filepath.Clean(link) == filepath.Clean(libPath)
}

// linkInto reports whether the symlink at path leads into dir or is dir
// itself. A relative link is read from the directory it sits in, and both
// sides are compared by their real paths, so that no spelling of either
// through a symlink hides it.
func linkInto(path, dir string) bool {
	link, err := os.Readlink(path)
	if err != nil {
		return false
	}
	if !filepath.IsAbs(link) {
		link = filepath.Join(filepath.Dir(canonicalPath(path)), link)
	}
	link, dir = canonicalPath(link), canonicalPath(dir)
	return link == dir || strings.HasPrefix(link, dir+string(filepath.Separator))
}

// isLibraryDirectory reports whether path is a real directory, not a link,
// that is the very directory the library entry libPath leads to: what a
// library entry made a symlink to a client's skill directory leaves at that
// client's place, and what a skills directory reached through a link into
// the library holds. The client reads the library's own directory there,
// so it is no placement of its own: replacing it with the library's symlink
// would replace the skill's only content with a link to itself, and taking
// it for a copy would hand it to a removal. The two are compared as files,
// not as paths, so no spelling of either, through /private/var, a symlinked
// parent or another case, hides it. Anything that cannot be read is not.
//
// A link at path is never the library directory, even one that resolves to
// it: that is a placement, agentx's or the user's, and sameTarget judges it.
func isLibraryDirectory(path, libPath string) bool {
	place, err := os.Lstat(path)
	if err != nil || !place.IsDir() {
		return false
	}
	lib, err := os.Stat(libPath)
	return err == nil && os.SameFile(place, lib)
}

// reportPlaced reads the configurations this command covered again and
// reports the skill as the machine now has it, the way an install does: the
// placements in the event are what the rescan found, not what the command
// meant to make.
func (inv *invocation) reportPlaced(ctx context.Context, name string, targets []placeTarget, done placements) error {
	inventory, err := inv.scan(ctx, "", false)
	if err != nil {
		return err
	}
	lib, ok := librarySkill(inv.dirs.Library, name)
	if !ok {
		return fail(exitInternal, "the library holds no "+name+" after placing it", "run 'agentx doctor' and check the library it names")
	}
	sc, err := inv.skillContext(ctx)
	if err != nil {
		return err
	}
	ev := sc.librarySkillEventFor(ctx, inv, inventory, lib, targetIDs(targets))
	inv.out.emit(ev)
	inv.printPlaced(lib, targets, done, ev)
	inv.summary = placeSummary(name, done)
	return nil
}

// skillContext is what a report about library skills reads once: the
// lineage branches of the store, the copy modes and the sources of the
// settings, and the configurations detected.
// Reading them per skill would cost a git process per skill, which a run
// over the whole library may not.
type skillContext struct {
	records  map[string]lineage.Record
	modes    map[string][]string
	sources  map[string]bool        // the canonical URL of every source the settings hold
	hub      string                 // the hub's URL, "" when none is set
	targets  []placeTarget          // every detected configuration a placement can be made in
	observed map[string]observation // read ahead of the report, by skill name; see observeAll
	merges   map[string]bool        // the skills an update left a merge pending for, see pendingMerges
	// published is the tip of each hub skill's branch on the
	// hub as last fetched, by name, see publishedTips.
	published map[string]string
	// publishedAt is the committer time of each of those tips, by name,
	// read in the same for-each-ref.
	publishedAt map[string]string
	// publishedRead is false when published could not be read, so that no
	// skill is judged not published, see publishedTips.
	publishedRead bool
}

func (inv *invocation) skillContext(ctx context.Context) (skillContext, error) {
	records, err := inv.lineageRecords(ctx)
	if err != nil {
		return skillContext{}, err
	}
	s, err := inv.loadSettings()
	if err != nil {
		return skillContext{}, err
	}
	modes, err := inv.copyModes(s)
	if err != nil {
		return skillContext{}, err
	}
	return newSkillContext(ctx, inv, records, s, modes), nil
}

// librarySkillEventFor builds the library_skill event of one library directory from the
// lineage the store holds and the placements the rescan found in the
// configurations the command covered. A nil covered reports every placement,
// which is what a listing of the whole library does.
func (sc skillContext) librarySkillEventFor(ctx context.Context, inv *invocation, inventory scan.Inventory, lib scan.LibrarySkill, covered []string) librarySkillEvent {
	places := inv.placements(inventory, lib, sc.modes)
	if covered != nil {
		places = filterPlacements(places, covered)
	}
	rec, managed := sc.records[lib.Name]
	return skillFromLibrary(lib, rec, managed, sc.sources, sc.hub, places, sc.observationOf(ctx, inv, lib))
}

// lineageRecords are the branches of the store by skill name, a
// fork's with the lineage its history holds, see lineage.ReadForks, empty
// when this machine has no store yet: a listing never creates one.
// Serve keeps the lineages it read by branch tip, so a rescan walks only the
// forks whose branch moved.
// Either failure names the store, as the check of it does, since
// what git says of refs it cannot read need not, and the hint and a scan's
// warning both send the reader to that repo.
func (inv *invocation) lineageRecords(ctx context.Context) (map[string]lineage.Record, error) {
	gitDir, exists, err := gitx.CheckStore(ctx, inv.git, inv.dirs.Home)
	if err != nil {
		return nil, storeFailure(err)
	}
	if !exists {
		return map[string]lineage.Record{}, nil
	}
	records, err := inv.listLineage(ctx, gitDir)
	if err == nil {
		err = lineage.ReadForks(ctx, inv.git, gitDir, records, inv.forkWalks)
	}
	if err != nil {
		return nil, storeFailure(fmt.Errorf("store %s: %w", gitDir, err))
	}
	return records, nil
}

// filterPlacements keeps the placements of the configurations the command
// covered, which is what a targeted rescan reports on, and, when Universal
// is one of them, those of every client that sees what it places.
func filterPlacements(places []placementEvent, covered []string) []placementEvent {
	universal := containsString(covered, scan.UniversalID)
	kept := []placementEvent{}
	for _, p := range places {
		if containsString(covered, p.Configuration) || universal && p.Mode == modeUniversal {
			kept = append(kept, p)
		}
	}
	return kept
}

// placeSummary is what the result event says a placement run did: the
// counts, then the displaced directories --force discarded.
func placeSummary(name string, done placements) string {
	summary := fmt.Sprintf("placed %s in %s", name, plural(len(done.placed), "configuration"))
	for _, what := range []struct {
		n    int
		text string
	}{{len(done.copies), "as " + modeCopy}, {len(done.adoptions), "adopted"}} {
		if what.n > 0 {
			summary += fmt.Sprintf(", %s %s", plural(what.n, "placement"), what.text)
		}
	}
	if n := len(done.skipped); n > 0 {
		summary += ", " + plural(n, "placement") + " skipped"
	}
	if len(done.discarded) > 0 {
		summary += "; discarded what " + strings.Join(done.discarded, ", ") + " held"
	}
	if len(done.unlinked) > 0 {
		summary += "; replaced the symlink at " + strings.Join(done.unlinked, ", ")
	}
	return summary
}

// printPlaced writes the confirmation of one placement run and one row per
// configuration it covered, as ownPlacements picks them out of what the
// rescan found, then what it adopted or discarded. The name is a
// library directory's, which whoever made it chose, so it is sanitised as
// skill list prints it.
func (inv *invocation) printPlaced(lib scan.LibrarySkill, targets []placeTarget, done placements, ev librarySkillEvent) {
	out := inv.out
	// The configurations placed into, not the rows: a configuration whose
	// placement was skipped is not counted, yet still has a row when it sees
	// the skill through another client's skills directory.
	line := "placed " + out.paint(heading, sanitised(lib.Name)) + " in " + out.paint(noteStyle, plural(len(done.placed), "configuration"))
	if n := len(done.skipped); n > 0 {
		line += ", " + out.paint(warnStyle, plural(n, "placement")+" skipped")
	}
	out.done(line)
	inv.printPlacementRows(lib.Name, inv.ownPlacements(lib.Name, targets, ev.Placements))
	inv.printAdoptions(done.adoptions)
	inv.printReplaced(done.replaced)
	for _, p := range done.discarded {
		out.print("  ", out.paint(muted, "discarded what "+quotedPath(p)+" held"))
	}
	for _, p := range done.unlinked {
		out.print("  ", out.paint(muted, "replaced the symlink at "+quotedPath(p)))
	}
}

// printAdoptions writes the line that names the directories a run adopted
// as placements, when it adopted any. Each path carries the skill's name,
// so it is quoted as the rows above it are.
func (inv *invocation) printAdoptions(adoptions []string) {
	if len(adoptions) == 0 {
		return
	}
	paths := make([]string, len(adoptions))
	for i, p := range adoptions {
		paths[i] = quotedPath(p)
	}
	inv.out.print("  ", inv.out.paint(muted, "adopted "+strings.Join(paths, ", ")))
}

// printReplaced names the copies another tool made that a run replaced,
// under the placements it made of them.
func (inv *invocation) printReplaced(replaced []string) {
	if len(replaced) == 0 {
		return
	}
	paths := make([]string, len(replaced))
	for i, p := range replaced {
		paths[i] = quotedPath(p)
	}
	inv.out.print("  ", inv.out.paint(muted, "replaced the copy at "+strings.Join(paths, ", ")))
}

// ownPlacements are the placements the text of a command that placed a
// skill shows: one per configuration it covered, the one at that
// configuration's own place. The rescan finds more than that. A client whose
// skills directory is a symlink to another client's sees the skill through
// that client's placement as well as its own, and printing both under it
// would give one client two rows for one placement.
// That path is the other client's placement and is shown as that client's
// row. The library_skill event is left as the rescan found it, every path
// included, for whoever wants each way a client sees the skill.
//
// A configuration with nothing of the skill at its own place keeps every
// row the rescan found for it, so that a client that sees the skill is
// never left without one. skill place reports
// on every configuration they were asked for, one whose placement was
// skipped included, and that one can still see the skill through another
// client's skills directory: its row says so, below the warning that says
// why nothing was placed. A copy keepCopy left is one of those: it does not
// hold the library's version, so the rescan does not find it as the skill,
// and nothing of the skill is at that configuration's own place. An
// install reports only on the configurations it
// placed into, each of which the rescan finds holding the placement at its
// own place, so there this is no more than a safety net for a path that
// something changed between the mutation and the rescan.
func (inv *invocation) ownPlacements(name string, targets []placeTarget, places []placementEvent) []placementEvent {
	own := make(map[string]string, len(targets))
	for _, t := range targets {
		own[t.id] = t.ownPlace(name)
	}
	atOwn := map[string]bool{} // the configurations the rescan found at their own place
	for _, p := range places {
		if p.Path == own[p.Configuration] {
			atOwn[p.Configuration] = true
		}
	}
	rows := []placementEvent{}
	for _, p := range places {
		if !atOwn[p.Configuration] || p.Path == own[p.Configuration] {
			rows = append(rows, p)
		}
	}
	return rows
}

// placedRows counts the rows that are placements, leaving out the clients
// that see the skill through Universal's.
func placedRows(rows []placementEvent) int {
	n := 0
	for _, p := range rows {
		if p.Mode != modeUniversal {
			n++
		}
	}
	return n
}

// printPlacementRows writes one indented row per placement, a symlink
// ending in the library directory it points at. Both paths carry the
// skill's name, so they are quoted the way
// scan quote a placement's path.
func (inv *invocation) printPlacementRows(name string, places []placementEvent) {
	t := &table{}
	for _, p := range places {
		path := quotedPath(p.Path)
		if p.Kind == modeSymlink {
			path += inv.out.paint(muted, " -> "+quotedPath(inv.libraryPath(name)))
		}
		t.add(c("  "+p.Configuration, label), c(p.Mode, muted), c(path, plain))
	}
	inv.out.render(t, "")
}
