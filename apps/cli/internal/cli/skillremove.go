package cli

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/spf13/cobra"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
	"github.com/grundmanise/agentx/apps/cli/internal/treeid"
)

func newSkillRemoveCommand(inv *invocation) *cobra.Command {
	var from []string
	var remote bool
	var machine string
	cmd := &cobra.Command{
		Use:         "remove <name> [--remote]",
		Short:       "Remove a skill from a client or from the machine",
		Annotations: map[string]string{annotationSection: "skills", annotationSynopsis: "<name>"},
		Long: "Remove a skill from the configurations --from names, or, with --from universal or\n" +
			"without --from, take it off the machine: every placement, the library directory,\n" +
			"the import branch and what the settings recorded about it.\n\n" +
			"A universal client, such as Codex, Grok Build or Gemini CLI, reads the library\n" +
			"directly and sees the skill through the library entry, so it cannot lose the\n" +
			"skill on its own: --from naming one is refused, and --from universal removes the\n" +
			"skill from every client.\n\n" +
			"A placement is deleted when it is a symlink into the library or a copy this\n" +
			"machine recorded. Taking the skill off the machine also deletes every folder of\n" +
			"it in a client's own skills directory that holds the library's files. Anything\n" +
			"else, such as a folder that holds other files, is left where it is and named in\n" +
			"the output.\n\n" +
			"A skill the library does not hold, only folders of it in the clients' own\n" +
			"skills directories, is taken off the machine with every one of those folders,\n" +
			"when they all hold the same files.\n\n" +
			"Two clients that share one skills directory, one a symlink to the other,\n" +
			"share each placement in it: --from naming one takes the skill from both, and\n" +
			"the removal warns.\n\n" +
			"A managed skill whose library directory was deleted outside agentx can still be\n" +
			"removed without --from: its import branch and the placements agentx made go.\n\n" +
			"Removing a hub skill also deletes its branch and its update candidate, and its\n" +
			"skill folder, with any unpublished edits and files git ignores, when that folder\n" +
			"is the library entry. A skill folder elsewhere, which the library entry links to,\n" +
			"stays where it is; only the link goes. --remote deletes\n" +
			"its branch on the hub too, also when this machine no longer has it.\n" +
			"Other machines keep it until it is removed there.\n\n" +
			"With --machine cloud, remove the skill from the cloud machine instead: the\n" +
			"configurations --from names are taken out of the skill's entry on the branch\n" +
			"machines/cloud of the hub, or, with --from universal or without\n" +
			"--from, the entry is deleted, and the commit is pushed. Nothing on this\n" +
			"machine's disk changes.",
		Example: examples(
			"agentx skill remove pdf", "take the skill off this machine",
			"agentx skill remove pdf --from devin", "remove only its placement in one client",
			"agentx skill remove release-notes --remote", "also delete its branch on the hub",
			"agentx skill remove pdf --machine cloud", "remove it from the cloud machine",
		),
		Args: cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			if cmd.Flags().Changed("machine") {
				return inv.removeFromMachine(cmd.Context(), machine, args[0], from, remote)
			}
			return inv.skillRemove(cmd.Context(), args[0], from, remote)
		},
	}
	cmd.Flags().StringVar(&machine, "machine", "", "remove the skill from this machine instead, by its branch on the hub; only cloud is accepted")
	cmd.Flags().StringArrayVar(&from, "from", nil,
		"remove only the placement in this configuration, or give universal to take the skill off the machine; give it again for each")
	cmd.Flags().BoolVar(&remote, "remote", false, "remove a hub skill from the hub too")
	return cmd
}

// fromUniversal is the --from value that names the universal clients
// together. They can only lose a skill together: each one reads the library
// entry itself, so removing the skill from them is removing that entry,
// which takes it from every client and is the removal without --from. No
// configuration can be called this, since the registry leaves the skills
// CLI's universal pseudo-agent out and a test holds it to that.
const fromUniversal = "universal"

// removalStep is what a removal does at one placement path: delete what
// agentx put there, or leave what it did not and say why.
type removalStep struct {
	id    string // the configuration the placement belongs to
	path  string
	mode  string // symlink, copy, or library for a client that reads the library
	state string // what the path holds now, in the words the journal records
	why   string // why the path was left alone; empty when the step deletes it
}

// removalPlan is one run of agentx skill remove: what it deleted, what it
// left alone and what it found in the store, for the report that
// follows the mutation.
type removalPlan struct {
	name    string
	whole   bool     // no --from, or --from universal: the skill comes off the machine
	from    []string // the configurations the removal covers, in detection order
	deleted []removalStep
	kept    []removalStep
	library []string // the configurations that saw the skill through the library entry
	managed string   // the commit the import branch held; empty when there was none
	dropped []string // the configurations taken out of copy_mode
	absent  bool     // the library held no directory for the skill, only its import branch was left
	folders bool     // the skill was only in the clients' own skills directories, see removeFolders
	// A fork's removal: the commit its branch held, whether its skill
	// folder was the library entry and so deleted, the folder the library
	// entry linked to, which stays, and whether the hub's branch was
	// deleted too.
	fork       bool
	branch     string
	folderGone bool
	folderKept string
	remote     bool
	quiet      bool // the lines are left out of the text output, see forkRemoval.quiet
}

// skillRemove takes a skill out of the configurations --from names, or off
// the machine when --from is absent or universal: every placement, the
// library directory, the import branch, its candidate ref and its copy
// modes. --from universal is not a second way to do that but the same run:
// it only names the removal by what it does to the universal clients. A
// fork taken off the machine is removed by removeFork, which with remote
// deletes its branch on the hub too.
//
// The rule the whole command turns on: a placement is deleted when it is a
// symlink into the library or a copy this machine recorded in copy_mode,
// and a removal that takes the skill off the machine deletes too the
// folders of it in the clients' own skills directories that hold the
// library's files, see tracedCopies. A directory that holds other files, a
// symlink pointed somewhere else and a file are left exactly where they
// are and named in the output.
func (inv *invocation) skillRemove(ctx context.Context, name string, from []string, remote bool) error {
	named := namedConfigurations(from)
	if len(named) > 0 && remote {
		return fail(exitUsage, "--remote and --from "+named[0]+" cannot both be given",
			"--remote removes a hub skill from the machine and from the hub; drop --from to remove it whole, or --remote to remove only the placements you name")
	}
	if len(named) == 0 {
		if handled, err := inv.removeFork(ctx, name, remote); handled {
			return err
		}
	}
	if _, ok := librarySkill(inv.dirs.Library, name); !ok {
		return inv.removeAbsent(ctx, name, from)
	}
	targets, whole, err := inv.removalTargets(ctx, name, from)
	if err != nil {
		return err
	}
	gitDir, hasRepo, err := gitx.CheckStore(ctx, inv.git, inv.dirs.Home)
	if err != nil {
		return storeFailure(err)
	}
	plan := removalPlan{name: name, whole: whole, from: targetIDs(targets)}
	libPath := inv.libraryPath(name)
	err = home.Mutate(inv.dirs.Home, inv.refs(ctx), func() error {
		// Every input is read again under the lock, and the refs before
		// anything is staged, so that a fork is refused before the command
		// has planned a single deletion.
		lib, ok := librarySkill(inv.dirs.Library, name)
		if !ok {
			return inv.noLibrarySkill(name)
		}
		judge := copyJudge{against: "the library"}
		if libHash := lib.ContentHash; libHash != "" {
			judge.differs = func(path string) bool { return contentHashAt(path) != libHash }
		}
		refs := map[string]string{}
		if hasRepo {
			values, err := inv.lineageRefs(ctx, gitDir, name)
			if err != nil {
				return err
			}
			if whole && values[lineage.ForkRef(name)] != "" {
				// A fork made since it was judged: removing it is the
				// removal of a fork, which this run did not plan.
				return fail(exitRefused, sanitised(name)+" became a hub skill while it was being removed, so nothing was removed",
					"run '"+skillCommand("remove", name)+"' again")
			}
			// A merge an update left pending holds the library directory
			// and the import branch the removal would take away; taking
			// one placement away leaves both, and is not refused.
			if whole && inv.mergePending(name) {
				return pendingMergeRefusal(name, "removed")
			}
			refs = values
		}
		edit, err := inv.beginSettings()
		if err != nil {
			return err
		}
		m := home.NewMutation(inv.dirs.Home)
		plan.deleted, plan.kept, plan.library, plan.dropped = nil, nil, nil, nil
		// What the run deletes is known before its first step, so that the
		// warning for a link it leaves can say whether that link still leads
		// anywhere, whichever target the link leads through.
		gone := removalDeletes(targets, name, libPath, edit.copiesOf(name), whole)
		var traced map[string]adoptPlace
		if whole {
			traced = inv.tracedCopies(name, libPath)
			for path := range traced {
				gone[path] = true
			}
		}
		if err := inv.stageRemovals(m, &plan, targets, libPath, judge, edit.copiesOf(name), gone, traced); err != nil {
			m.Discard()
			return err
		}
		if whole {
			state, err := home.State(libPath)
			if err != nil {
				m.Discard()
				return err
			}
			m.Remove(libPath, state)
			// Both carry the value they hold now, so a branch something
			// else moved is refused rather than dropped. The journal
			// deletes refs last, after the library directory and every
			// placement, so a removal that cannot finish still has the
			// skill's lineage to answer with.
			if commit := refs[lineage.ManagedRef(name)]; commit != "" {
				plan.managed = commit
				m.Ref(gitDir, lineage.ManagedRef(name), commit, "")
			}
			dropCheckRefs(m, gitDir, name, refs)
			edit.dropSkill(name)
		} else {
			edit.dropCopies(name, plan.dropped)
		}
		if err := edit.stage(m, inv.dirs.Home); err != nil {
			m.Discard()
			return err
		}
		// What the skill was is read from its import commit before the
		// journal deletes the branch; an unmanaged skill names no source
		// and leaves no date.
		var left []home.Install
		if plan.managed != "" {
			left = append(left, inv.importedInstall(ctx, gitDir, name, plan.managed))
		}
		if err := m.Apply(inv.refs(ctx)); err != nil {
			return err
		}
		inv.recordInstalls(nil, left)
		return nil
	})
	if err != nil {
		return mutationFailure(err)
	}
	return inv.reportRemoved(ctx, plan, targets)
}

// stageRemovals plans, into m, what the removal does at the placement of
// each of targets, as planRemoval decides it, and records each step in
// plan. A client that reads the library has no placement to delete: the
// library entry is the occurrence, and removing the entry takes the skill
// from that client too, which is why --from refused this configuration.
// When the library holds no entry for the skill, such a client saw nothing
// and is not named.
//
// traced are the copies of the skill a whole removal deletes too, see
// tracedCopies, keyed as canonicalPath writes their paths: one at a
// target's placement path goes as that target's, and every other one after
// the targets, as the first configuration whose own skills directory holds
// it.
func (inv *invocation) stageRemovals(m *home.Mutation, plan *removalPlan, targets []placeTarget, libPath string, judge copyJudge, copies []string, gone map[string]bool, traced map[string]adoptPlace) error {
	staged := map[string]bool{}
	for _, t := range targets {
		if t.atLibrary {
			if !plan.absent {
				plan.library = append(plan.library, t.id)
			}
			continue
		}
		if c, ok := traced[canonicalPath(filepath.Join(t.dir, plan.name))]; ok {
			key := canonicalPath(c.path)
			if !staged[key] {
				staged[key] = true
				plan.deleted = append(plan.deleted, removalStep{id: t.id, path: c.path, mode: modeCopy, state: c.state})
				m.Remove(c.path, c.state)
			}
			plan.dropped = append(plan.dropped, t.id)
			continue
		}
		step, err := inv.planRemoval(t, plan.name, libPath, judge, copies, gone)
		if err != nil {
			return err
		}
		switch {
		case step.state == "" && step.why == "": // nothing there at all
			plan.dropped = append(plan.dropped, t.id)
		case step.why != "":
			plan.kept = append(plan.kept, step)
			inv.out.warn(step.why)
		default:
			plan.deleted = append(plan.deleted, step)
			plan.dropped = append(plan.dropped, t.id)
			m.Remove(step.path, step.state)
		}
	}
	keys := make([]string, 0, len(traced))
	for key := range traced {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	for _, key := range keys {
		if staged[key] {
			continue
		}
		c := traced[key]
		plan.deleted = append(plan.deleted, removalStep{id: c.targets[0].id, path: c.path, mode: modeCopy, state: c.state})
		m.Remove(c.path, c.state)
	}
	return nil
}

// tracedCopies are the copies of the library skill name at libPath that
// the clients' own skills directories hold under its name, see adoptSites:
// the real directories that hold its files, as an import judges a copy,
// see copyOf. A whole removal deletes them with the library entry, so the
// skill leaves every place it can be traced to. A directory that holds
// other files, or cannot be read, is no copy and stays. They are keyed as
// canonicalPath writes their paths.
func (inv *invocation) tracedCopies(name, libPath string) map[string]adoptPlace {
	dirs, _ := inv.adoptSites(name)
	if len(dirs) == 0 {
		return nil
	}
	real, err := filepath.EvalSymlinks(libPath)
	if err != nil {
		return nil
	}
	lib, err := readAdoptPlace(adoptPlace{path: real})
	if err != nil {
		return nil
	}
	ignoreSystem := inv.systemFilesIgnored()
	traced := map[string]adoptPlace{}
	for _, p := range dirs {
		if read, err := readAdoptPlace(p); err == nil && read.copyOf(lib, ignoreSystem) {
			traced[canonicalPath(read.path)] = read
		}
	}
	return traced
}

// removeFolders takes off the machine an unmanaged skill that only the
// clients' own skills directories hold, under name, see adoptSites: every
// such directory goes. They must hold the same files, as an import judges
// a copy, see copyOf, since each one is then the same skill; folders that
// differ are two skills under one name, and the removal refuses rather
// than pick. A folder that cannot be read refuses it too. A symlink there
// is no folder of the skill and stays.
//
// --from naming a configuration is refused, as removeAbsent refuses it:
// with no library entry, the removal is the skill's, whole.
func (inv *invocation) removeFolders(ctx context.Context, name string, from []string) error {
	if dirs, _ := inv.adoptSites(name); len(dirs) == 0 {
		return inv.noLibrarySkill(name)
	}
	for _, id := range from {
		if id != fromUniversal {
			return fail(exitRefused, fmt.Sprintf("the library holds no skill directory for %s, so it cannot be removed from %s alone", name, id),
				"take it off the machine with '"+skillCommand("remove", name)+"'")
		}
	}
	targets := inv.detectedTargets()
	plan := removalPlan{name: name, whole: true, absent: true, folders: true, from: targetIDs(targets)}
	err := home.Mutate(inv.dirs.Home, inv.refs(ctx), func() error {
		if _, ok := librarySkill(inv.dirs.Library, name); ok {
			return fail(exitRefused, "the library came to hold "+name+" while it was being removed, so nothing was removed",
				"run '"+skillCommand("remove", name)+"' again to remove the skill it holds now")
		}
		dirs, _ := inv.adoptSites(name)
		if len(dirs) == 0 {
			return inv.noLibrarySkill(name)
		}
		read := make([]adoptPlace, 0, len(dirs))
		for _, p := range dirs {
			r, err := readAdoptPlace(p)
			if err != nil {
				return fail(exitRefused, quotedPath(p.path)+" cannot be read, so nothing was removed", "")
			}
			read = append(read, r)
		}
		ignoreSystem := inv.systemFilesIgnored()
		for _, r := range read[1:] {
			if !r.copyOf(read[0], ignoreSystem) {
				paths := make([]string, len(read))
				for i, each := range read {
					paths[i] = quotedPath(each.path)
				}
				return fail(exitRefused, "the folders of "+sanitised(name)+" hold different files, so nothing was removed: "+andList(paths),
					"delete the folder you no longer want yourself")
			}
		}
		edit, err := inv.beginSettings()
		if err != nil {
			return err
		}
		m := home.NewMutation(inv.dirs.Home)
		plan.deleted = nil
		for _, r := range read {
			plan.deleted = append(plan.deleted, removalStep{id: r.targets[0].id, path: r.path, mode: modeCopy, state: r.state})
			m.Remove(r.path, r.state)
		}
		edit.dropSkill(name)
		if err := edit.stage(m, inv.dirs.Home); err != nil {
			m.Discard()
			return err
		}
		return m.Apply(inv.refs(ctx))
	})
	if err != nil {
		return mutationFailure(err)
	}
	return inv.reportRemoved(ctx, plan, targets)
}

// removeAbsent takes off the machine a managed skill the library no longer
// holds: its directory was deleted, or lost its SKILL.md, outside agentx,
// and its import branch is what is left of it, with whatever placements
// still lead to where the directory was. A listing warns about such a
// skill until it is installed again or removed, and an install cannot
// always lay it out again, since it installs the version the source holds
// now and refuses while the branch names another. This removal always can.
//
// It is the removal that takes the skill off the machine with nothing in
// the library to delete: the branch goes, carrying the commit it was read
// at, the copy modes go, and each placement goes by the rule every removal
// deletes by, a link into the library, dangling now, or a copy this machine
// recorded, anything else being left and named. So is whatever is still at
// the library path: it holds no SKILL.md, so it is not the skill, and
// agentx does not delete what it cannot tell apart from the user's own.
//
// A recorded copy is often the last of the skill left on the machine, and
// it may hold the user's changes. With no library to compare it with, it
// is compared with the base version the branch names, as git would record
// the two, and a copy that is anything else is deleted with the warning a
// removal gives a copy that differs, naming the base version instead of
// the library.
//
// --from naming a configuration is refused: with no library entry there is
// no skill for one configuration to keep while another loses it. A name
// that has no import branch, or is a fork, is not in the library at all.
func (inv *invocation) removeAbsent(ctx context.Context, name string, from []string) error {
	gitDir, hasRepo, err := gitx.CheckStore(ctx, inv.git, inv.dirs.Home)
	if err != nil {
		return storeFailure(err)
	}
	if !hasRepo {
		return inv.removeFolders(ctx, name, from)
	}
	refs, err := inv.lineageRefs(ctx, gitDir, name)
	if err != nil {
		return err
	}
	commit := refs[lineage.ManagedRef(name)]
	if refs[lineage.ForkRef(name)] != "" {
		return inv.noLibrarySkill(name)
	}
	if commit == "" {
		return inv.removeFolders(ctx, name, from)
	}
	for _, id := range from {
		if id != fromUniversal {
			return fail(exitRefused, fmt.Sprintf("the library holds no skill directory for %s, so it cannot be removed from %s alone", name, id),
				"take what is left of it off the machine with '"+skillCommand("remove", name)+"'")
		}
	}
	targets := inv.detectedTargets()
	plan := removalPlan{name: name, whole: true, absent: true, from: targetIDs(targets)}
	libPath := inv.libraryPath(name)
	err = home.Mutate(inv.dirs.Home, inv.refs(ctx), func() error {
		// Both inputs are read again under the lock: the library still holds
		// no skill of the name, and the branch is where it was read.
		if _, ok := librarySkill(inv.dirs.Library, name); ok {
			return fail(exitRefused, "the library came to hold "+name+" while it was being removed, so nothing was removed",
				"run '"+skillCommand("remove", name)+"' again to remove the skill it holds now")
		}
		moved := fail(exitRefused, "the import branch "+lineage.ManagedRef(name)+" moved while "+name+" was being removed, so nothing was removed",
			"run '"+skillCommand("remove", name)+"' again")
		values, err := inv.lineageRefs(ctx, gitDir, name)
		if err != nil {
			return err
		}
		if values[lineage.ManagedRef(name)] != commit || values[lineage.ForkRef(name)] != "" {
			return moved
		}
		if inv.mergePending(name) {
			return pendingMergeRefusal(name, "removed")
		}
		// The base version a copy is judged against: the tree and the
		// trailers of the commit the branch holds, read for that commit.
		records, err := inv.listLineage(ctx, gitDir)
		if err != nil {
			return storeFailure(err)
		}
		rec := records[name]
		if rec.Kind != lineage.KindManaged || rec.Commit != commit {
			return moved
		}
		judge := copyJudge{against: "its base version"}
		if !rec.HasImport {
			// A commit that carries no lineage agentx can read names no base
			// version to hold a copy to, as no library directory is current
			// against it, so every copy it deletes may hold the user's
			// changes and goes with the warning.
			judge.differs = func(string) bool { return true }
		} else {
			judge.differs = func(path string) bool {
				tree, err := treeid.Read(path)
				if err != nil {
					return true
				}
				j, err := inv.judgeDir(ctx, gitDir, path, tree, baseVersion(rec), false)
				return err != nil || !j.holds
			}
		}
		edit, err := inv.beginSettings()
		if err != nil {
			return err
		}
		m := home.NewMutation(inv.dirs.Home)
		plan.deleted, plan.kept, plan.library, plan.dropped = nil, nil, nil, nil
		gone := removalDeletes(targets, name, libPath, edit.copiesOf(name), false)
		if err := inv.stageRemovals(m, &plan, targets, libPath, judge, edit.copiesOf(name), gone, nil); err != nil {
			m.Discard()
			return err
		}
		if state, err := home.State(libPath); err == nil && !home.IsAbsent(state) {
			inv.out.warn(quotedPath(libPath) + " holds no skill and was left as it is; move it aside before installing " + name + " again")
		}
		plan.managed = commit
		m.Ref(gitDir, lineage.ManagedRef(name), commit, "")
		dropCheckRefs(m, gitDir, name, values)
		edit.dropSkill(name)
		if err := edit.stage(m, inv.dirs.Home); err != nil {
			m.Discard()
			return err
		}
		if err := m.Apply(inv.refs(ctx)); err != nil {
			return err
		}
		inv.recordInstalls(nil, []home.Install{recordedInstall(rec)})
		return nil
	})
	if err != nil {
		return mutationFailure(err)
	}
	return inv.reportRemoved(ctx, plan, targets)
}

// namedConfigurations are the --from values that name a configuration,
// every one but universal.
func namedConfigurations(from []string) []string {
	var named []string
	for _, id := range from {
		if id != fromUniversal {
			named = append(named, id)
		}
	}
	return named
}

// removalTargets are the configurations the removal covers, and whether it
// takes the skill off the machine: those --from names, or, with --from
// universal or without --from, every detected one, whatever their enabled
// state, since a disabled configuration can still hold a placement made
// before it was disabled. --from universal given more than once is one
// request.
//
// Every other --from value is looked up among the detected configurations
// first, since what the request means turns on which clients they are. A
// --from naming a universal client refuses the whole request here, before
// the command takes the lock, writes a journal or plans a single deletion,
// whatever else --from names, universal included: a run cannot half do what
// it cannot do at all, and the refusal changes nothing a later command has
// to recover from.
//
// Only then is --from universal beside a client that is not universal
// refused, the way --all beside --name is: the whole removal already takes
// the skill from every configuration, so a list next to it can only mean the
// user expected it to do less than it does, and a removal is not a command
// to guess at. The hint says which removal --from universal asks for, not
// what that removal does, since it is decided before anything is read.
func (inv *invocation) removalTargets(ctx context.Context, name string, from []string) ([]placeTarget, bool, error) {
	named := namedConfigurations(from)
	if len(named) == 0 {
		return inv.detectedTargets(), true, nil
	}
	targets, err := inv.placementTargets(named)
	if err != nil {
		return nil, false, err
	}
	var universal []placeTarget
	for _, t := range targets {
		if t.atLibrary {
			universal = append(universal, t)
		}
	}
	if len(universal) > 0 {
		return nil, false, inv.refuseUniversal(ctx, universal, name)
	}
	if len(named) < len(from) {
		return nil, false, fail(exitUsage, "--from universal and --from "+named[0]+" cannot both be given",
			"--from universal asks for the removal without --from; drop it to remove only the placements you name")
	}
	return targets, false, nil
}

// refuseUniversal answers a --from naming configurations whose placement is
// the library entry, the universal clients and those whose skills
// directory links to the library. What it offers instead is the removal
// --from universal asks for, with every configuration that removal would
// take the skill from, a fork's included.
func (inv *invocation) refuseUniversal(ctx context.Context, named []placeTarget, name string) error {
	reach, err := inv.wholeRemovalReach(name)
	if err != nil {
		return err
	}
	loses := ""
	ref := lineage.ForkRef(name)
	if values, err := inv.git.Refs(ctx).RefValues(gitx.StorePath(inv.dirs.Home), []string{ref}); err == nil && values[ref] != "" {
		loses = "its branch"
		if state, err := home.State(inv.libraryPath(name)); err == nil && home.IsDir(state) {
			loses = "its skill folder, with any unpublished edits, and its branch"
		}
	}
	return universalLibrary(libraryRefusal(named, name), name, reach, loses)
}

// wholeRemovalReach names every configuration the whole removal would take
// the skill from, sorted by id as detection is: every detected client that
// sees the skill through a path the removal deletes. Those paths are the
// library entry, which every universal client reads whatever its enabled
// state, and each placement the removal would delete by the rule
// planRemoval deletes by, a symlink into the library or a recorded copy,
// as removalDeletes finds them for the removal itself.
//
// A client is named by the directories it reads, not by whose directory the
// path is in. A client whose skills directory is a symlink to Claude Code's
// loses a link agentx made there along with Claude Code, while a directory
// of the user's that the removal would leave takes the skill from nobody. A universal client with a directory of its own under the
// name is named all the same: it loses the library skill, and the removal
// says which directory of its own it still sees.
//
// A link of the user's is counted when following it leads through one of
// those paths, the library entry or a placement the removal deletes. The
// removal leaves the link where it is, since agentx did not make it, but
// the link no longer leads anywhere, so its client loses the skill all the
// same. A link that reaches the skill's files some other way is not
// counted: when the library entry is itself a link, to a directory of the
// user's say, a link straight to that directory keeps working once the
// entry is gone.
//
// It changes nothing and takes no lock, since it only words the refusal of
// a request that never takes it.
func (inv *invocation) wholeRemovalReach(name string) ([]string, error) {
	s, err := inv.loadSettings()
	if err != nil {
		return nil, err
	}
	modes, err := inv.copyModes(s)
	if err != nil {
		return nil, err
	}
	gone := removalDeletes(inv.detectedTargets(), name, inv.libraryPath(name), modes[name], true)
	var ids []string
	for _, c := range scan.Detect(inv.dirs) {
		for _, dir := range scan.SkillsDirs(c, inv.dirs) {
			if leadsInto(filepath.Join(dir, name), gone) {
				ids = append(ids, c.Slug())
				break
			}
		}
	}
	return ids, nil
}

// removalDeletes is every path a removal of name that covers targets
// deletes, keyed as canonicalPath writes them: the placement agentx made in
// each target, by the rule planRemoval deletes by, and the library entry
// when the removal is whole. The hint of a refused --from and the warning
// for a link a removal leaves both turn on it, so that what either says a
// removal takes away is what the removal deletes. A path that cannot be
// read is left out; the removal itself stops on it.
func removalDeletes(targets []placeTarget, name, libPath string, copies []string, whole bool) map[string]bool {
	gone := map[string]bool{}
	if whole {
		gone[canonicalPath(libPath)] = true
	}
	for _, t := range targets {
		if t.atLibrary {
			continue // the library entry is its placement, and it goes only when the removal is whole
		}
		path := filepath.Join(t.dir, name)
		state, err := home.State(path)
		if err != nil || home.IsAbsent(state) || agentxPlacement(t, path, state, libPath, copies) == "" {
			continue
		}
		gone[canonicalPath(path)] = true
	}
	return gone
}

// maxLinkHops bounds the links leadsInto follows, as an operating system
// bounds those of one path lookup, so that a loop of links ends.
const maxLinkHops = 40

// leadsInto reports whether path is one of the paths in gone, keyed as
// canonicalPath writes them, or leads to one by following links one at a
// time. It stops at the first path in gone rather than at the end of the
// chain: a link that goes through the library entry dies with it, even
// when the entry is itself a link that leads on somewhere else.
func leadsInto(path string, gone map[string]bool) bool {
	for range maxLinkHops {
		path = canonicalPath(path)
		if gone[path] {
			return true
		}
		target, err := os.Readlink(path)
		if err != nil {
			return false // not a link, or nothing there: the chain ends short of anything the removal deletes
		}
		if !filepath.IsAbs(target) {
			target = filepath.Join(filepath.Dir(path), target)
		}
		path = target
	}
	return false
}

// canonicalPath is where the entry at path really is: every link in its
// parent directories resolved and its last element kept as it is, so that
// two spellings of one entry compare equal while the entry, which may
// itself be a link, is still the one named. Where the directory it sits in
// cannot be resolved, as one a dangling link names cannot, it is resolved
// as far up as it can be and the rest kept as it is spelled.
func canonicalPath(path string) string {
	path = filepath.Clean(path)
	dir, rest := filepath.Dir(path), filepath.Base(path)
	for {
		if resolved, err := filepath.EvalSymlinks(dir); err == nil {
			return filepath.Join(resolved, rest)
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			return path
		}
		dir, rest = parent, filepath.Join(filepath.Base(dir), rest)
	}
}

// lineageRefs reads the import branch, the fork branch, the candidate ref
// and the upstream-removed marker of one skill in one git process, so that
// a removal knows what it has to take away and what it must refuse before
// it plans anything.
func (inv *invocation) lineageRefs(ctx context.Context, gitDir, name string) (map[string]string, error) {
	values, err := inv.git.Refs(ctx).RefValues(gitDir,
		[]string{lineage.ManagedRef(name), lineage.ForkRef(name), lineage.CandidateRef(name), lineage.UpstreamRemovedRef(name)})
	if err != nil {
		return nil, storeFailure(err)
	}
	return values, nil
}

// dropCheckRefs records the deletion of what the update check left for a
// skill that leaves the machine, its candidate and its upstream-removed
// marker, each with the value it holds now, so that nothing of the skill is
// left under refs/agentx and a skill installed under that name later does
// not inherit either.
func dropCheckRefs(m *home.Mutation, gitDir, name string, values map[string]string) {
	for _, ref := range []string{lineage.CandidateRef(name), lineage.UpstreamRemovedRef(name)} {
		if held := values[ref]; held != "" {
			m.Ref(gitDir, ref, held, "")
		}
	}
}

// copyJudge is how a removal tells whether a recorded copy it deletes held
// something else than agentx would have placed, which the run then says
// went with it: against names what the copy is compared with, in the words
// of the warning, and differs reports whether the copy at a path holds
// anything else. A nil differs has nothing to compare with and says
// nothing.
type copyJudge struct {
	against string
	differs func(path string) bool
}

// planRemoval decides what the removal does at one configuration's
// placement path. This is the rule of the whole command: a symlink that
// names the library directory goes, a real directory this machine recorded
// as a copy goes, and everything else stays where it is with a line saying
// so. A path holding nothing is neither, and the step it returns carries
// neither a state nor a reason. gone is every path the removal deletes, as
// removalDeletes finds them, which the line for a link it leaves turns on.
func (inv *invocation) planRemoval(t placeTarget, name, libPath string, judge copyJudge, copies []string, gone map[string]bool) (removalStep, error) {
	path := filepath.Join(t.dir, name)
	state, err := home.State(path)
	if err != nil {
		return removalStep{}, err
	}
	step := removalStep{id: t.id, path: path}
	if home.IsAbsent(state) {
		return step, nil
	}
	switch agentxPlacement(t, path, state, libPath, copies) {
	case modeSymlink:
		// A symlink at the library directory, dangling or not: agentx made
		// it, and a link holds nothing of the user's to keep.
		step.mode, step.state = modeSymlink, state
	case modeCopy:
		// A copy this machine recorded in copy_mode. The journal retains
		// what it displaces until the outcome is verified, so a change made
		// while the removal ran is kept rather than lost. A change made
		// before it goes with the copy, which is what removing a copy
		// means, so the run says that it went.
		//
		// What it says is what agentx can see: whose copy it was, and that
		// it was different from the library, or from the base version when
		// the library holds no directory for the skill, worded like the
		// warning for a copy a placement leaves unchanged. How it came to
		// differ is not recorded anywhere: the user may have edited the
		// copy, replaced it with something of another project, or had a
		// directory of their own adopted here that was never a copy agentx
		// wrote. So the warning does not claim a history it has no record
		// of.
		step.mode, step.state = modeCopy, state
		if judge.differs != nil && judge.differs(path) {
			inv.out.warn(t.id + "'s copy of " + name +
				" was different from " + judge.against + "; removing it deleted those changes (" + path + ")")
		}
	default:
		step.why = inv.whyKept(path, state, libPath, t.id, name, gone)
	}
	return step, nil
}

// agentxPlacement is the mode of the placement agentx made at path for the
// configuration t, and "" when what is there is not agentx's: a symlink that
// names the library directory, dangling or not, or a real directory the
// settings record as t's copy. It is the whole rule of what a removal may
// delete, kept in one place so that the hint of a refused removal names
// every client that sees the skill through a path the removal it suggests
// would actually delete, whoever's skills directory that path is in.
func agentxPlacement(t placeTarget, path, state, libPath string, copies []string) string {
	switch {
	case sameTarget(path, libPath):
		return modeSymlink
	case home.IsDir(state) && containsString(copies, t.id):
		return modeCopy
	}
	return ""
}

// whyKept is the line a placement agentx did not make is reported with. It
// names the path, since that is what the user has to look at to decide what
// to do with it, and what the path is, since that is why it stayed.
//
// A link is named by what it points at and by the library directory it does
// not point at: a link of the user's may well resolve into the library, and
// it stays either way. What the line says about the client then turns on
// where following the link leads, gone being every path the removal
// deletes. A link whose chain of links goes through one of them stays but
// no longer leads to the skill once the run is over, which is what the line
// says; when the skill comes off the machine, that is every link of the
// user's into the library entry. Saying the client still sees the skill
// there would be false the moment the run ends. A link that reaches the
// skill's files some other way, such as one straight to the directory a
// library entry that is itself a link names, keeps working, and the client
// still sees the skill through it.
func (inv *invocation) whyKept(path, state, libPath, id, name string, gone map[string]bool) string {
	const left = " and was left as it is; "
	switch target, isLink := home.LinkTarget(state); {
	case isLink && leadsInto(path, gone):
		return path + " points at " + target + ", not at " + libPath + left + "it no longer leads to " + name
	case isLink:
		return path + " points at " + target + ", not at " + libPath + left + id + " still sees it"
	case home.IsDir(state):
		return path + " is a directory agentx did not place there" + left + id + " still sees it"
	}
	// Neither a directory nor a link: nothing a client reads as a skill, so
	// there is nothing to say about what the client still sees.
	return path + " is not a placement agentx made and was left as it is"
}

// universalLibrary answers a request to remove a skill from universal
// clients on their own. There is no placement of theirs to delete: the
// library entry is what each of them reads, and taking it away takes the
// skill from every client that sees it, which is the removal --from
// universal asks for by name. The hint offers that removal and names every
// configuration it would take the skill from, reach, so the user sees what
// the request that can be done costs before making it. For a fork, that
// removal deletes what loses names too, its branch and, when the library
// entry is its skill folder, the folder, which the hint says.
func universalLibrary(refusal, name string, reach []string, loses string) error {
	hint := "take " + name + " off the machine with 'agentx skill remove " + name + " --from " + fromUniversal + "', which removes it from " +
		strings.Join(reach, ", ")
	if loses != "" {
		hint += " and deletes " + loses
	}
	return fail(exitRefused, refusal, hint)
}

// universalRefusal is what a --from naming universal clients is refused
// with, the universal clients it named in id order.
func universalRefusal(named []string, name string) string {
	return libraryReason(named, nil) + " so " + name + " cannot be removed from " + itOrThem(len(named)) + " alone"
}

// libraryRefusal is what a --from naming configurations whose placement is
// the library entry is refused with: the universal clients it named, then
// those whose skills directory links to the library, each in id order.
func libraryRefusal(named []placeTarget, name string) string {
	var reads, linked []string
	for _, t := range named {
		if t.linked {
			linked = append(linked, t.id)
		} else {
			reads = append(reads, t.id)
		}
	}
	return libraryReason(reads, linked) + " so " + name + " cannot be removed from " + itOrThem(len(named)) + " alone"
}

// libraryReason says why the library entry is the placement of reads, the
// universal clients, and of linked, those whose skills directory links to
// the library, ending in a comma.
func libraryReason(reads, linked []string) string {
	var parts []string
	switch len(reads) {
	case 0:
	case 1:
		parts = append(parts, reads[0]+" reads the library directly")
	default:
		parts = append(parts, strings.Join(reads, ", ")+" read the library directly")
	}
	switch len(linked) {
	case 0:
	case 1:
		parts = append(parts, linked[0]+"'s skills directory links to the library")
	default:
		parts = append(parts, "the skills directories of "+strings.Join(linked, ", ")+" link to the library")
	}
	return strings.Join(parts, " and ") + ","
}

func itOrThem(n int) string {
	if n > 1 {
		return "them"
	}
	return "it"
}

// reportRemoved reads the configurations this command covered again and
// reports what is there now, the way an install does: the rescan is what
// the report is read from, not what the command meant to do.
func (inv *invocation) reportRemoved(ctx context.Context, plan removalPlan, targets []placeTarget) error {
	inventory, err := inv.scan(ctx, lockWait, "", false)
	if err != nil {
		return err
	}
	lib, stillThere := librarySkill(inv.dirs.Library, plan.name)
	// A fork's removal that left a directory of the user's at the library
	// path reports it as what the library holds now, as a removal of
	// placements alone reports the skill.
	switch {
	case plan.whole && stillThere && !plan.keptLibrary():
		return fail(exitInternal, "the library still holds "+plan.name+" at "+inv.libraryPath(plan.name)+" after removing it",
			"run 'agentx doctor' and check the library it names")
	case stillThere:
		sc, err := inv.skillContext(ctx)
		if err != nil {
			return err
		}
		inv.out.emit(sc.librarySkillEventFor(ctx, inv, inventory, lib, targetIDs(targets)))
	}
	inv.warnStillSeen(inventory, plan, targetIDs(targets))
	inv.warnSharedPlaces(plan, targetIDs(targets))
	if !plan.quiet {
		inv.printRemoved(plan)
	}
	inv.summary = removeSummary(plan)
	return nil
}

// warnStillSeen names every configuration the removal covered that still
// has a skill of this name once the run is over.
//
// A removal that takes the skill off the machine, without --from or with
// --from universal, reports each covered configuration as having lost the
// skill, and for a client that reads the library that claim rests on the
// library entry alone: the removal never looks at a directory of that
// client's own, since it deletes only what agentx placed. A leftover
// directory there leaves the client seeing the skill a second after the run
// said it did not, and a whole removal emits no skill event, so nothing
// else would ever correct the claim.
//
// A removal with --from takes only the covered configurations' own
// placements, and a client whose skills directory is a symlink to another
// client's keeps seeing the skill through that client's placement. The run
// reports the covered configuration as done, so the warning names whose
// placement it still sees the skill through and which removal takes it from
// both.
//
// A placement the run already reported as left in place is not named twice:
// its own warning said the configuration still sees it.
func (inv *invocation) warnStillSeen(inventory scan.Inventory, plan removalPlan, covered []string) {
	said := make(map[string]bool, len(plan.kept))
	for _, s := range plan.kept {
		said[s.path] = true
	}
	var owners []placeTarget
	if !plan.whole {
		owners = inv.detectedTargets()
	}
	var left []string
	for _, node := range inventory.Skills {
		if node.Name != plan.name {
			continue
		}
		for _, o := range node.Occurrences {
			if o.Plugin != "" || o.Scope != "user" || said[o.Path] || !containsString(covered, o.Configuration) {
				continue // a plugin's skill and a project's are not placements of the library
			}
			if owner := placementOwner(owners, o.Configuration, o.Path, plan.name); owner != "" {
				left = append(left, o.Configuration+" still sees "+plan.name+" through "+owner+"'s placement at "+o.Path+
					"; remove it from "+owner+" to take it from both")
				continue
			}
			left = append(left, o.Configuration+" still sees "+plan.name+" at "+o.Path+", which agentx did not place there")
		}
	}
	sort.Strings(left)
	for _, message := range left {
		inv.out.warn(message)
	}
}

// placementOwner is the configuration other than id among targets whose
// own skills directory holds path as the placement of the skill called
// name, and "" when there is none. A client that reads the library owns no
// such path: its placement is the library entry, which a removal with
// --from leaves.
func placementOwner(targets []placeTarget, id, path, name string) string {
	for _, t := range targets {
		if t.id == id || t.atLibrary || t.dir == "" {
			continue
		}
		if own := filepath.Join(t.dir, name); own == filepath.Clean(path) || canonicalPath(own) == canonicalPath(path) {
			return t.id
		}
	}
	return ""
}

// warnSharedPlaces names every configuration that lost the skill along
// with a placement a removal with --from deleted, because its own
// placement path is that same path: one client's skills directory a
// symlink to another's, a removal from one takes the skill from both. The
// confirmation names only the configurations --from named, so without this
// line the other one would lose the skill unannounced. A configuration
// --from named too is covered already, and a whole removal names every
// configuration itself.
func (inv *invocation) warnSharedPlaces(plan removalPlan, covered []string) {
	if plan.whole || len(plan.deleted) == 0 {
		return
	}
	var left []string
	for _, t := range inv.detectedTargets() {
		if t.atLibrary || t.dir == "" || containsString(covered, t.id) {
			continue
		}
		own := canonicalPath(filepath.Join(t.dir, plan.name))
		for _, step := range plan.deleted {
			if canonicalPath(step.path) == own {
				left = append(left, t.id+" shares "+filepath.Dir(step.path)+" with "+step.id+
					", so removing "+plan.name+" from "+step.id+" took it from "+t.id+" too")
				break
			}
		}
	}
	sort.Strings(left)
	for _, message := range left {
		inv.out.warn(message)
	}
}

// keptLibrary reports whether a fork's removal left what its library path
// holds, a directory or a file that is not the fork's symlink.
func (plan removalPlan) keptLibrary() bool {
	for _, s := range plan.kept {
		if s.mode == modeLibrary {
			return true
		}
	}
	return false
}

// removedPlacements is how many ways of seeing the skill the removal took
// away: the placements it deleted and, when the skill left the library, the
// library entry every client that reads it directly saw it through.
func (plan removalPlan) removedPlacements() int { return len(plan.deleted) + len(plan.library) }

// printRemoved writes the confirmation and one row per placement removed.
// The name is a library directory's, which whoever made it chose, so it is
// sanitised, and the paths, which carry it, are quoted, as skill place
// prints its rows.
func (inv *invocation) printRemoved(plan removalPlan) {
	out := inv.out
	where := " from " + out.paint(heading, "the library")
	switch {
	case plan.keptLibrary():
		where = ""
	case plan.folders:
		where = " from the clients' skills directories"
	case plan.absent:
		where = ", which the library no longer held"
	case !plan.whole:
		where = " from " + out.paint(heading, strings.Join(plan.from, ", "))
	}
	line := "removed " + out.paint(heading, sanitised(plan.name)) + where + ": " +
		out.paint(noteStyle, plural(plan.removedPlacements(), "placement"))
	if n := len(plan.kept); n > 0 {
		line += ", " + out.paint(warnStyle, plural(n, "placement")+" left in place")
	}
	out.done(line)
	t := &table{}
	for _, s := range plan.deleted {
		t.add(c("  "+s.id, label), c(s.mode, muted), c(quotedPath(s.path), plain))
	}
	for _, id := range plan.library {
		t.add(c("  "+id, label), c(modeLibrary, muted), c(quotedPath(inv.libraryPath(plan.name)), plain))
	}
	out.render(t, "")
	if plan.whole {
		var gone []string
		if !plan.absent {
			gone = append(gone, quotedPath(inv.libraryPath(plan.name)))
		}
		if plan.branch != "" {
			gone = append(gone, sanitised(lineage.ForkRef(plan.name)))
		}
		if plan.managed != "" {
			gone = append(gone, sanitised(lineage.ManagedRef(plan.name)))
		}
		if len(gone) > 0 {
			out.print("  ", out.paint(muted, "deleted "+andList(gone)))
		}
		if plan.folderKept != "" {
			out.print("  ", out.paint(muted, "kept its skill folder "+quotedPath(plan.folderKept)))
		}
	}
	if plan.remote {
		out.done("deleted " + out.paint(heading, forkBranch(plan.name)) + " from the hub")
	}
}

// andList joins words as a sentence lists them: "a", "a and b", "a, b and
// c".
func andList(words []string) string {
	if len(words) < 2 {
		return strings.Join(words, "")
	}
	return strings.Join(words[:len(words)-1], ", ") + " and " + words[len(words)-1]
}

// removeSummary is what the result event says the removal did.
func removeSummary(plan removalPlan) string {
	n := plural(plan.removedPlacements(), "placement")
	var summary string
	switch {
	case plan.fork:
		parts := []string{n}
		if plan.folderGone {
			parts = append(parts, "its skill folder")
		}
		parts = append(parts, "its branch")
		summary = "removed " + plan.name + " from the library, " + andList(parts)
		if plan.keptLibrary() {
			summary = "removed " + plan.name + ": " + andList(parts)
		} else if plan.absent {
			summary = "removed " + plan.name + ", which the library no longer held: " + andList(parts)
		}
		if plan.folderKept != "" {
			summary += "; kept its skill folder " + plan.folderKept
		}
	case plan.folders:
		summary = "removed " + plan.name + " from the clients' skills directories: " + n
	case plan.absent:
		summary = "removed " + plan.name + ", which the library no longer held: its import branch and " + n
	case plan.whole && plan.managed != "":
		summary = "removed " + plan.name + " from the library, " + n + " and its import branch"
	case plan.whole:
		summary = "removed " + plan.name + " from the library and " + n
	default:
		summary = "removed " + plan.name + " from " + strings.Join(plan.from, ", ") + ": " + n
	}
	if len(plan.kept) > 0 {
		summary += ", " + plural(len(plan.kept), "placement") + " left in place"
	}
	if plan.remote {
		summary += "; deleted " + forkBranch(plan.name) + " from the hub"
	}
	return summary
}
