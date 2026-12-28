package cli

import (
	"context"
	"errors"
	"fmt"
	"os"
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
)

func newSkillForkCommand(inv *invocation) *cobra.Command {
	var newName string
	cmd := &cobra.Command{
		Use:         "fork <name>",
		Short:       "Fork a skill into a hub skill, with a history",
		Annotations: map[string]string{annotationSection: "skills"},
		Long: "Fork the skill called <name>: a skill of a shared source, a skill a plugin\n" +
			"provides, or a hub skill. The fork is a hub skill: a managed\n" +
			"skill whose source is your hub, which 'agentx skill publish <name>'\n" +
			"publishes it to; no hub needs to be set until then. It gets its own\n" +
			"branch, skills/<name>, in the store, whose first commit holds the skill\n" +
			"as it is now, edits included, and its skill folder is a directory in the\n" +
			"library. The fork of a skill of a shared source keeps that\n" +
			"source as its upstream, so newer versions can be merged in. An unmanaged skill\n" +
			"is imported with 'agentx skill import <name>'.\n\n" +
			"Without --name the fork takes the skill's place: its library directory becomes\n" +
			"the fork's skill folder and its placements stay. With --name <new>\n" +
			"the fork is made beside the skill, under the new name, which it also writes into\n" +
			"SKILL.md, and placed into the configurations the skill is placed in; the skill\n" +
			"stays as it was. A hub skill, and a plugin's skill, is always forked\n" +
			"beside it. The unpublished edits of a hub skill are recorded on its branch\n" +
			"first, so the new skill holds them too; the skill you fork keeps showing them as\n" +
			"unpublished until 'agentx skill publish <name>', while the new one starts from\n" +
			"them and reads current.\n\n" +
			"Name a plugin's skill as <plugin>:<skill> when several plugins provide one of\n" +
			"that name. Files git ignores are never committed.",
		Example: examples(
			"agentx skill fork pdf", "fork in place: the fork takes over the placements",
			"agentx skill fork pdf --name my-pdf", "fork beside it, under a new name",
			"agentx skill fork formatter:format", "fork a plugin's skill when several provide the name",
		),
		Args: cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			return inv.skillFork(cmd.Context(), args[0], newName)
		},
	}
	cmd.Flags().StringVar(&newName, "name", "", "fork it beside the skill under this name, instead of in its place")
	return cmd
}

// forking is one run of skill fork, as it is planned before the lock.
type forking struct {
	src     forkSource
	target  string   // the fork's name
	inPlace bool     // the fork takes the source's place: its directory is the fork's skill folder
	mode    forkMode // what the run is for: skill fork, the first step of skill rename, or agentx skill import
	// from is the directory a fork in its source's place takes as its
	// skill folder: the library entry, or, for an adoption out of an agent
	// client's own skills directory, that directory, which moves to the
	// library entry.
	from string
	// linked says an adoption takes from, a folder named to agentx skill
	// import, in its place outside the library: the library entry becomes a
	// symlink to it, see planFolderAdoption. libState is what the library
	// entry held when it was planned: nothing, or a symlink to from.
	linked   bool
	libState string
	// folder is where the directory of an adoption out of an agent client's
	// own skills directory moves, see newSkillFolder.
	folder string
	// places are the directories of an adoption out of agent clients' own
	// skills directories, the one that moves first, see adoptPlace; nil for
	// every other fork.
	places []adoptPlace
	// copies are the directories in agent clients' own skills directories
	// that hold what the library entry an adoption takes holds, see
	// readAdoptCopies: each is removed and gets the library's symlink, as a
	// placement; nil for every other fork. left are the ones under the
	// skill's name that hold other files, or are not agentx's to replace,
	// which refuse the adoption, see adoptLeftRefusal.
	copies   []adoptPlace
	copiesOf string // what the library entry held when its copies were compared with it
	left     []adoptPlace
	// universal is Universal when the adoption places the skill there for
	// the readers it takes a directory from, see universalPlace.
	universal *placeTarget
	// renamed reports a rename once its source is removed, in one line
	// that names both names; reportForked sets it for a rename, in place
	// of its own line.
	renamed func()
	gitDir  string
	dir     string // the skill's directory in the fork's branch, which never changes
	// captured is what the directory from held before git read it, for a
	// fork in its place: the content the journal moves.
	captured string
	site     forkSite   // a fork's, when the source is one
	judged   siteJudged // how the source fork's directory compared with its tip
	// record is the commit that records the source fork's edits, written by
	// checkForking and applied by makeFork once nothing can refuse the
	// fork, so a refused fork records nothing; nil when it has none.
	record  *committing
	writer  *forkWriter // the fork commit writer, read by checkForking for a fork's fork
	commit  string      // the creation commit
	targets []placeTarget
	// scanned scans the machine once, the first time it is asked, and
	// inventory keeps what it found.
	scanned   func() (scan.Inventory, error)
	inventory *scan.Inventory
}

// skillFork forks the skill arg names, under newName when it is given and
// differs from the skill's own name, and in the skill's place otherwise.
// The fork's creation commit is written by the fork commit writer before
// the lock, and holds the skill as it is now, as git records it under the
// ignore rules every fork follows: for a managed skill on its import
// commit, so that its edits are exactly what the commit changes, for a
// fork on its tip, so that its history is kept, and for a plugin's skill,
// or an unmanaged one agentx skill import takes over, as a branch of its own. It
// is written even when it changes nothing, and nothing points at it until
// one journaled mutation creates the branch.
//
// In its place, the mutation deletes the import branch of a managed skill
// and the library directory stays where it is, files git ignores and all,
// as the fork's skill folder, so every placement, which names the library
// path, is the fork's. Beside the skill, the fork's directory is laid out
// from the commit as a skill folder of its own in the library and placed
// as createFork places a new skill, into
// the configurations the source is placed in, or, for a plugin's skill,
// into the configurations that have the plugin.
func (inv *invocation) skillFork(ctx context.Context, arg, newName string) error {
	fk, err := inv.planFork(ctx, arg, newName, modeFork)
	if err != nil {
		return err
	}
	return inv.makeFork(ctx, fk)
}

// planFork finds the skill arg names and runs every refusal of its fork
// under newName, see forkOf, before anything is written: the part of a
// fork that skill rename runs before either of its steps, saying so in
// mode.
func (inv *invocation) planFork(ctx context.Context, arg, newName string, mode forkMode) (*forking, error) {
	fk, records, err := inv.beginFork(ctx, mode)
	if err != nil {
		return nil, err
	}
	src, err := inv.forkSourceOf(arg, records, fk.scanned, mode)
	if err != nil {
		return nil, err
	}
	if err := inv.forkOf(ctx, fk, src, newName, records); err != nil {
		return nil, err
	}
	return fk, nil
}

// beginFork finishes any unfinished journal, but in a dry run, and reads
// what a fork is planned from, before its source is found: the store's
// branches, empty when this machine has no store yet, and a scan run the
// first time it is asked for.
func (inv *invocation) beginFork(ctx context.Context, mode forkMode) (*forking, map[string]lineage.Record, error) {
	if !inv.adoptDryRun {
		if err := inv.finishJournals(ctx); err != nil {
			return nil, nil, err
		}
	}
	gitDir, exists, err := gitx.CheckStore(ctx, inv.git, inv.dirs.Home)
	if err != nil {
		return nil, nil, storeFailure(err)
	}
	records := map[string]lineage.Record{}
	if exists {
		if records, err = inv.listLineage(ctx, gitDir); err != nil {
			return nil, nil, storeFailure(err)
		}
	}
	fk := &forking{gitDir: gitDir, mode: mode}
	fk.scanned = func() (scan.Inventory, error) {
		if fk.inventory == nil {
			s, err := inv.scan(ctx, "", false)
			if err != nil {
				return scan.Inventory{}, err
			}
			fk.inventory = &s
		}
		return *fk.inventory, nil
	}
	return fk, records, nil
}

// forkOf makes fk the fork of src, under newName when it is given, and
// runs every refusal of it, see checkForking. The fork takes the place of
// a managed skill forked under its own name, and of an unmanaged one in a
// mode that takes one, see forkMode.takesUnmanaged; the directory that
// moves is the library entry unless the caller set another.
func (inv *invocation) forkOf(ctx context.Context, fk *forking, src forkSource, newName string, records map[string]lineage.Record) error {
	fk.src, fk.target = src, src.name
	if newName != "" {
		fk.target = newName
	}
	fk.inPlace = fk.target == src.name &&
		(src.kind == lineage.KindManaged || src.kind == lineage.KindUnmanaged && fk.mode.takesUnmanaged())
	if fk.inPlace && fk.from == "" {
		fk.from = inv.libraryPath(src.name)
	}
	return inv.checkForking(ctx, fk, records, newName != "")
}

// makeFork writes the creation commit of the fork planFork planned and
// applies the fork in one journaled mutation, then reports it.
func (inv *invocation) makeFork(ctx context.Context, fk *forking) error {
	src := fk.src
	gitDir, _, err := gitx.OpenStore(ctx, inv.git, inv.dirs.Home)
	if err != nil {
		return storeFailure(err)
	}
	fk.gitDir = gitDir
	if err := home.SyncExclude(gitDir, inv.systemFilesIgnored()); err != nil {
		return storeFailure(err)
	}
	// The writer reads the user's identity and their core.excludesFile in
	// one read of their configuration, before git reads the skill, so the
	// ignore rules the creation commit is written under come with it.
	w := fk.writer
	if w == nil {
		if w, err = inv.newForkWriter(ctx, gitDir); err != nil {
			return err
		}
	}
	root, parents, err := inv.forkContent(ctx, fk)
	if err != nil {
		return err
	}
	if fk.target != src.name {
		if root, err = inv.renameSkill(ctx, gitDir, root, fk.dir, fk.target); err != nil {
			return err
		}
	}
	message := forkMessage{subject: forkSubject(src, fk.target, fk.mode)}
	if !fk.inPlace {
		// A fork in its source's place is that skill from now on, so it
		// records no origin; a managed skill's import commit records one.
		message.trailers.Origin = src.origin()
	}
	if fk.mode == modeRename {
		// A rename records no origin: its commit continues the old skill's
		// history, which moves to the new name with it.
		message = forkMessage{subject: lineage.RenameSubject(sanitised(src.name), fk.target)}
	}
	if fk.commit, err = w.commit(ctx, root, parents, message); err != nil {
		return storeFailure(err)
	}
	if !fk.inPlace {
		s, err := fk.scanned()
		if err != nil {
			return err
		}
		if err := inv.planBeside(fk, s); err != nil {
			return err
		}
	}
	if fk.record != nil {
		// Nothing left refuses the fork but a change made meanwhile, so the
		// source fork's edits are recorded on its branch now, in a journal of
		// their own, and the fork is applied on the tip that holds them.
		site, judged, f := inv.applyRecord(ctx, fk.record, "forked", fk.judged)
		if f != nil {
			return f
		}
		fk.src.rec, fk.site, fk.judged, fk.record = site.rec, site, judged, nil
	}
	var done placements
	err = home.Mutate(ctx, inv.dirs.Home, inv.refs(ctx), func() error {
		if err := inv.applyFork(ctx, fk, &done); err != nil {
			return err
		}
		inv.recordInstalls(fk.installs())
		return nil
	})
	if errors.Is(err, home.ErrMovedBeforeApply) {
		return fk.changed()
	}
	if err != nil {
		return mutationFailure(err)
	}
	if fk.mode == modeAdopt {
		return inv.reportAdoptedOwn(ctx, fk, done)
	}
	return inv.reportForked(ctx, fk, done)
}

// installs is what the applied fork fk did to the library, for the
// installs file: the new skill entered it, a renamed one included, which
// is another skill by its name, and a managed skill forked in its own
// place left it, its source's skill replaced by one of the user's own.
func (fk *forking) installs() (added, removed []home.Install) {
	added = append(added, home.HubInstall(fk.target))
	if fk.inPlace && fk.src.kind == lineage.KindManaged {
		removed = append(removed, recordedInstall(fk.src.rec))
	}
	return added, removed
}

// setMoves is the skill the fork fk takes the place of, whose sets follow it
// to the fork: a renamed skill, one forked in its place, and one an import
// takes over. A fork beside its source starts in no set.
func (inv *invocation) setMoves(fk *forking) []home.SetMove {
	var from string
	switch {
	case fk.mode == modeRename:
		from = scan.HubSkillID(fk.src.name)
	case !fk.inPlace:
		return nil
	case fk.src.kind == lineage.KindManaged:
		from = scan.SourceSkillID(fk.src.rec.Import.Source, fk.src.rec.Import.Dir())
	default:
		from = inv.machineSkillID(fk.src.name)
	}
	return []home.SetMove{{From: from, To: hubSetSkill(fk.target)}}
}

// checkForking runs the refusals of a fork that need no git but the
// store's branches, before anything changes: a fork forked under
// its own name, a name agentx cannot give the fork or that a branch
// already holds, a library path that is taken, and a skill
// whose update left a merge pending. Then the commit that records a fork's
// unpublished edits is written, see writeRecord, so the new fork, made from
// it, holds them: they stay unpublished on the source fork, while the new
// fork, compared with its creation commit, reads current. makeFork moves the
// fork's branch to it once nothing can refuse the fork, so a refused fork,
// or rename, records nothing.
func (inv *invocation) checkForking(ctx context.Context, fk *forking, records map[string]lineage.Record, named bool) error {
	src := fk.src
	if src.kind == lineage.KindFork && fk.target == src.name {
		if named {
			return fail(exitRefused, "the fork is already called "+sanitised(src.name), fk.takenHint(records))
		}
		return fail(exitRefused, sanitised(src.name)+" is already a hub skill",
			"fork it under a new name with '"+skillCommand("fork", src.name, "--name", "<new>")+"'")
	}
	if fk.mode == modeAdopt {
		// An import keeps the folder's name, whatever grammar it follows.
		if heldNameRefusal(fk.target) != "" {
			return invalidNameRefusal(fk.target, fk.from)
		}
	} else if refusal := forkNameRefusal(fk.target); refusal != "" {
		hint := "choose a name such as my-skill"
		if !named {
			hint = "fork it under a valid name with '" + skillCommand("fork", src.name, "--name", "<new>") + "'"
		}
		return fail(exitRefused, refusal, hint)
	}
	if fk.mode == modeAdopt {
		// Said in an adoption's words before checkForkName says it in a fork's.
		if err := fk.adoptTaken(records); err != nil {
			return err
		}
	}
	if err := inv.checkForkName(ctx, records, fk.target, fk.except(), fk.takenHint(records)); err != nil {
		return err
	}
	if err := inv.adoptClash(ctx, fk); err != nil {
		return err
	}
	if src.kind == lineage.KindManaged && !src.rec.HasImport {
		return fail(exitRefused, fmt.Sprintf("the import branch %s records no version agentx can read", src.rec.Ref),
			"run 'agentx doctor' and check the store it names")
	}
	if fk.inPlace {
		if err := inv.inPlaceRoom(fk); err != nil {
			return err
		}
	} else if err := inv.newSkillRoom(inv.libraryPath(fk.target)); err != nil {
		return err
	}
	switch {
	case src.kind == lineage.KindManaged && inv.mergePending(src.name):
		return pendingMergeRefusal(src.name, "forked")
	case src.kind == lineage.KindFork && inv.mergePending(src.name):
		return forkPendingRefusal(src.name, "forked")
	case src.kind != lineage.KindFork:
		return nil
	}
	// A fork is forked from its tip with its unpublished edits recorded on
	// it, see writeRecord, so the new fork holds them too.
	f, err := inv.forkSiteOf(ctx, fk.gitDir, src.rec)
	if err != nil {
		return err
	}
	// The writer is read here and kept for makeFork, which writes the
	// creation commit with it.
	w, err := inv.newForkWriter(ctx, fk.gitDir)
	if err != nil {
		return err
	}
	fk.writer = w
	c, judged, refusal := inv.writeRecord(ctx, &w, f, nil)
	if refusal != nil {
		return refusal
	}
	fk.site, fk.dir, fk.judged, fk.record = f, f.dir, judged, c
	return nil
}

// takenHint is the hint of a name the fork cannot take because a skill
// already has it, in the words of the command that gave the name. records
// are the store's branches, which say what an adoption, which has no
// flag to give another name with, can do about the one in its way.
func (fk *forking) takenHint(records map[string]lineage.Record) string {
	switch fk.mode {
	case modeRename:
		return "choose another name with '" + skillCommand("rename", fk.src.name, "<new>") + "'"
	case modeAdopt:
		return fk.adoptTakenHint(records)
	}
	return "choose another name with --name <new>"
}

// changed is the refusal of a fork whose source is not what it was planned
// from any more.
func (fk *forking) changed() error {
	if fk.mode == modeAdopt {
		return adoptChanged(fk.src.name)
	}
	return fail(exitRefused, sanitised(fk.src.name)+" changed while it was being "+fk.mode.done()+", so nothing was changed", "run the command again")
}

// taken is the refusal of a fork whose name the store already
// holds a branch of, nil when it holds none, in the words of its mode.
func (fk *forking) taken(records map[string]lineage.Record) error {
	if fk.mode == modeAdopt {
		return fk.adoptTaken(records)
	}
	return takenRefusal(records, fk.target, fk.except(), fk.takenHint(records))
}

// again is the hint that names the command to run once what refused the
// fork in its place is out of the way.
func (fk *forking) again() string {
	if fk.linked {
		return "run '" + adoptCommand(fk.from) + "' again"
	}
	if fk.mode == modeAdopt {
		return "run '" + adoptCommand(fk.src.name) + "' again"
	}
	return "run '" + skillCommand("fork", fk.src.name) + "' again"
}

// except is the branch the fork's name may already be held by: a managed
// skill's own import branch, when the fork takes its place.
func (fk *forking) except() string {
	if fk.inPlace && fk.src.kind == lineage.KindManaged {
		return fk.src.name
	}
	return ""
}

// inPlaceRoom refuses a fork in the skill's place that cannot keep the
// skill's directory as its skill folder: a library entry that is a symlink
// of the user's, since agentx keeps the skill folder of every hub skill it
// makes in the library, and, for an adoption, a skill directory that is
// itself a Git repository. An adoption out of an agent client's own skills
// directory moves the directory to the library entry, which has to be on
// the same file system, where it could only be copied, not moved, and
// needs more, see adoptRoom; it moves to the default skills folder, see
// newSkillFolder. A folder an adoption links in its place stays where it
// is and needs neither, nor is a .git at its root its own repository's to
// refuse. The directory is fk.from, and an adoption
// says each in its own words: it has no --name to fork beside the skill
// with.
func (inv *invocation) inPlaceRoom(fk *forking) error {
	name, from, adopt := fk.src.name, fk.from, fk.mode == modeAdopt
	state, err := home.State(from)
	if err != nil {
		return libraryFailure(filepath.Dir(from), err)
	}
	switch target, isLink := home.LinkTarget(state); {
	case isLink && adopt:
		_, f := symlinkRefusal(name, from)
		return f
	case isLink:
		return fail(exitRefused, fmt.Sprintf("%s is a symlink to %s; forking %s keeps the skill in the library, which needs the library entry to be the directory itself", quotedPath(from), quotedPath(target), sanitised(name)),
			"replace the link with the directory it points to, then "+fk.again()+", or fork it under a new name with '"+skillCommand("fork", name, "--name", "<new>")+"'")
	case !home.IsDir(state):
		return fk.changed() // the directory the fork was planned from is gone
	}
	if fk.linked {
		return inv.adoptRoom(fk)
	}
	if own := ownRepo(from); own != "" && adopt {
		return ownRepoRefusal(name, own)
	}
	if libPath := inv.libraryPath(name); from != libPath {
		if fk.folder == "" {
			if fk.folder, err = inv.newSkillFolder(name); err != nil {
				return err
			}
		}
		same, err := home.SameDevice(filepath.Dir(from), existingAncestor(filepath.Dir(fk.folder)))
		if err != nil {
			return libraryFailure(filepath.Dir(from), err)
		}
		if !same {
			return inv.differentDiskRefusal(name, from, filepath.Dir(fk.folder))
		}
	}
	return inv.adoptRoom(fk)
}

// existingAncestor is path, or the nearest of its parents that exists.
func existingAncestor(path string) string {
	for !lexists(path) && filepath.Dir(path) != path {
		path = filepath.Dir(path)
	}
	return path
}

// forkContent judges what the fork's creation commit holds and returns the
// root tree of that commit, before any rename, and its parents. A managed
// skill's directory is judged against its import commit and keeps the
// upstream's directory name; an unmanaged skill's, read where an adoption
// found it, and a plugin's are judged against nothing and named after the
// fork; a fork is forked from
// its tip, or from the commit that records its edits, which checkForking
// wrote on the tip, its skill directory alone, see skillDirAlone. Git's ignore rules decide what is
// recorded, and a repository nested in the directory that they do not
// cover is refused, since git would record it as a link.
func (inv *invocation) forkContent(ctx context.Context, fk *forking) (string, []string, error) {
	src := fk.src
	if src.kind == lineage.KindFork {
		tip := src.rec
		if fk.record != nil {
			tip.Commit, tip.Tree = fk.record.commit, fk.record.root
		}
		root, err := inv.skillDirAlone(ctx, fk.gitDir, tip, fk.dir)
		if err != nil {
			return "", nil, err
		}
		return root, []string{tip.Commit}, nil
	}
	if fk.inPlace {
		// What the directory holds is captured before git reads it, so that
		// an edit made while git reads it shows as a directory that no longer
		// holds what was captured, and refuses the fork.
		state, err := home.State(fk.from)
		if err != nil {
			return "", nil, libraryFailure(filepath.Dir(fk.from), err)
		}
		// The directories an adoption removes were compared with what this
		// one held then, see readAdoptPlaces and readAdoptCopies.
		if len(fk.places) > 0 && state != fk.places[0].state || len(fk.copies) > 0 && state != fk.copiesOf {
			return "", nil, fk.changed()
		}
		fk.captured = state
	}
	v := version{holds: func(string) bool { return false }} // compared with nothing: a branch of its own
	var parents []string
	fk.dir = fk.target
	if src.kind == lineage.KindManaged {
		v, parents, fk.dir = baseVersion(src.rec), []string{src.rec.Commit}, src.rec.Import.Dir()
	}
	j, err := inv.judgeFork(ctx, fk.gitDir, src.dir, v, false)
	switch {
	case err != nil:
		return "", nil, storeFailure(err)
	case len(j.exposed) > 0 && fk.mode == modeAdopt:
		return "", nil, adoptNestedRepoRefusal(src.name, j.exposed[0])
	case len(j.exposed) > 0:
		return "", nil, nestedRepoRefusal(src.name, j.exposed)
	case j.written == "":
		return src.rec.Tree, parents, nil // a managed skill that holds its base, by the fast path
	}
	root, err := inv.git.ReplaceEntry(ctx, fk.gitDir, "", fk.dir, j.written)
	if err != nil {
		return "", nil, storeFailure(err)
	}
	return root, parents, nil
}

// skillDirAlone is the root tree of rec's tip, a fork's, with the skill
// directory dir as its one entry: the tip's own tree when that is all it
// holds, as it is for a fork agentx alone committed to, and otherwise a
// tree without the entries a commit made with git put beside the skill
// directory, such as a README beside it. A fork's branch holds
// its skill directory and nothing else, so a fork of a fork starts without
// them, and its creation commit is where they are deleted.
func (inv *invocation) skillDirAlone(ctx context.Context, gitDir string, rec lineage.Record, dir string) (string, error) {
	out, err := inv.git.Isolated(ctx, gitDir, "ls-tree", "-z", rec.Commit)
	if err != nil {
		return "", storeFailure(err)
	}
	var subtree string
	others := 0
	for _, record := range strings.Split(out, "\x00") {
		meta, path, ok := strings.Cut(record, "\t")
		if !ok {
			continue
		}
		if fields := strings.Fields(meta); path == dir && len(fields) == 3 && fields[1] == "tree" {
			subtree = fields[2]
		} else {
			others++
		}
	}
	if subtree == "" {
		return "", fail(exitStore, fmt.Sprintf("the branch %s holds no directory %s at its root", rec.Ref, dir),
			"run 'agentx doctor' and check the store it names")
	}
	if others == 0 {
		return rec.Tree, nil
	}
	root, err := inv.git.ReplaceEntry(ctx, gitDir, "", dir, subtree)
	if err != nil {
		return "", storeFailure(err)
	}
	return root, nil
}

// renameSkill is root with the name in the frontmatter of the SKILL.md in
// its directory dir set to name, see renameFrontmatter: the one edit
// forking under a new name makes, an ordinary one with no record of its
// own.
func (inv *invocation) renameSkill(ctx context.Context, gitDir, root, dir, name string) (string, error) {
	path := dir + "/SKILL.md"
	out, err := inv.git.Isolated(ctx, gitDir, "ls-tree", "-z", root, "--", path)
	if err != nil {
		return "", storeFailure(err)
	}
	meta, _, _ := strings.Cut(strings.TrimSuffix(out, "\x00"), "\t")
	fields := strings.Fields(meta)
	if len(fields) != 3 || fields[1] != "blob" || (fields[0] != "100644" && fields[0] != "100755") {
		return "", fail(exitRefused, "the fork holds no SKILL.md file to write the name "+name+" into",
			"make SKILL.md a file the skill's .gitignore does not name, then run the command again")
	}
	bodies, err := source.ReadBlobs(ctx, inv.git, gitDir, []string{fields[2]})
	if err != nil {
		return "", storeFailure(err)
	}
	renamed, err := renameFrontmatter([]byte(bodies[fields[2]]), name)
	if err != nil {
		return "", fail(exitRefused, "cannot write the name "+name+" into SKILL.md: "+err.Error(),
			"make SKILL.md UTF-8 text whose frontmatter is closed by a --- line, then run the command again")
	}
	tree, err := inv.git.EditTree(ctx, gitDir, root, []gitx.TreeEdit{{Path: path, Mode: fields[0], Content: renamed}})
	if err != nil {
		return "", storeFailure(err)
	}
	return tree, nil
}

// forkSubject is the subject of a fork's creation commit, which names
// where the fork came from: a managed skill's source, a plugin, or the
// skill it was forked from. An adoption came from nowhere
// agentx knows, and its commit says what it did.
func forkSubject(src forkSource, target string, mode forkMode) string {
	if mode == modeAdopt {
		return "Adopt " + target
	}
	from := sanitised(src.name)
	switch src.kind {
	case lineage.KindManaged:
		from = sanitised(src.rec.Import.Source)
	case kindPlugin:
		from = "plugin " + sanitised(src.plugin)
	}
	return "Fork " + target + " from " + from
}

// planBeside picks the configurations a fork made beside its source is
// placed into. The fork goes where the source is: into every configuration
// that has a placement of the source at its own place, copies where
// copy_mode records them, and for a plugin's skill into every enabled
// configuration that has the plugin.
func (inv *invocation) planBeside(fk *forking, inventory scan.Inventory) error {
	ids := map[string]bool{}
	src := fk.src
	switch {
	case src.kind == kindPlugin:
		for _, id := range pluginConfigurations(inventory, src.plugin) {
			ids[id] = true
		}
		for _, t := range inv.detectedTargets() {
			if ids[t.id] {
				fk.targets = append(fk.targets, t)
			}
		}
		return nil
	case src.held:
		s, err := inv.loadSettings()
		if err != nil {
			return err
		}
		modes, err := inv.copyModes(s)
		if err != nil {
			return err
		}
		detected := inv.detectedTargets()
		for _, p := range inv.placements(inventory, src.lib, modes) {
			for _, t := range detected {
				if t.id == p.Configuration && p.Path == t.ownPlace(src.name) {
					ids[t.id] = true
				}
			}
		}
		for _, t := range detected {
			if ids[t.id] {
				fk.targets = append(fk.targets, t)
			}
		}
	}
	return nil
}

// applyFork records and applies the fork under the lock, once everything
// it was planned from is read again: the branches, for a name another
// command took and for a source branch that moved, a merge an update left
// pending since, and the source fork's directory, which has to be as clean
// as it was. A fork in its place goes through forkInPlace; any other is a
// new fork beside its source, created as skill new creates one.
func (inv *invocation) applyFork(ctx context.Context, fk *forking, done *placements) error {
	src := fk.src
	records, err := inv.listLineage(ctx, fk.gitDir)
	if err != nil {
		return storeFailure(err)
	}
	if err := fk.taken(records); err != nil {
		return err
	}
	changed := fk.changed()
	if src.kind == lineage.KindManaged || src.kind == lineage.KindFork {
		if rec, ok := records[src.name]; !ok || rec.Kind != src.kind || rec.Commit != src.rec.Commit {
			return changed
		}
	}
	switch src.kind {
	case lineage.KindManaged:
		if inv.mergePending(src.name) {
			return pendingMergeRefusal(src.name, "forked")
		}
	case lineage.KindFork:
		if _, err := inv.forkGuards(ctx, fk.site, fk.judged, "forked"); err != nil {
			return err
		}
	}
	if !fk.inPlace {
		copiesOf := src.name
		if src.kind == kindPlugin {
			copiesOf = "" // a plugin's skill has no copy_mode of agentx's
		}
		return inv.createFork(ctx, fk.gitDir, fk.target, fk.dir, fk.commit, copiesOf, fk.targets, inv.setMoves(fk), done)
	}
	return inv.forkInPlace(ctx, fk, records[src.name], changed, done)
}

// forkInPlace records and applies a fork that takes its source's place:
// the fork's branch at the creation commit, and the managed skill's import
// branch and upstream-removed marker deleted once everything else is done.
// The directory fk.from is the fork's skill folder: the library entry,
// which stays as it is, a folder an adoption links in its place, which
// the library entry becomes a symlink to, or a directory an adoption found
// in an agent client's own skills directory, which moves to the default
// skills folder, the library entry linking to it outside the library, and
// whose places follow, see stageAdoptPlaces. The update candidate a check
// pinned for a managed skill stays, since the fork can still take that
// version in. Placements and copy_mode are left as they are: they name the
// library path, which is the fork's. rec is the source's branch as read
// under the lock.
func (inv *invocation) forkInPlace(ctx context.Context, fk *forking, rec lineage.Record, changed error, done *placements) error {
	name := fk.src.name
	libPath := inv.libraryPath(name)
	live, err := home.State(fk.from)
	if err != nil {
		return libraryFailure(filepath.Dir(fk.from), err)
	}
	fp, isDir := home.DirFingerprint(fk.captured)
	if !isDir || live != fk.captured {
		return changed
	}
	if len(fk.places) > 0 && !inv.adoptPlacesHold(fk) || !adoptCopiesHold(fk) {
		return changed
	}
	if fk.universal != nil && lexists(fk.universal.ownPlace(fk.target)) {
		return changed
	}
	if fk.linked {
		if now, err := home.State(libPath); err != nil || now != fk.libState {
			return changed
		}
		if err := inv.placeRefusal(fk.from, name, false); err != nil {
			return err
		}
	}
	if err := os.MkdirAll(inv.dirs.Library, 0o755); err != nil {
		return libraryFailure(inv.dirs.Library, err)
	}
	m := home.NewMutation(inv.dirs.Home)
	m.Ref(fk.gitDir, lineage.ForkRef(name), "", fk.commit)
	if fk.src.kind == lineage.KindManaged {
		m.Ref(fk.gitDir, lineage.ManagedRef(name), rec.Commit, "")
		if rec.UpstreamRemoved != "" {
			m.Ref(fk.gitDir, lineage.UpstreamRemovedRef(name), rec.UpstreamRemoved, "")
		}
		if held := rec.UpstreamCommit(); held != "" { // the fork follows the skill, not the skill's own upstream
			m.Ref(fk.gitDir, lineage.UpstreamRef(name), held, "")
		}
	}
	switch {
	case fk.linked:
		if home.IsAbsent(fk.libState) {
			m.Link(libPath, fk.from)
		}
	case fk.from != libPath:
		if err := inv.folderRoom(fk.folder, libPath); err != nil {
			return err
		}
		m.Move(fk.from, fk.folder, fp)
		if fk.folder != libPath {
			m.Link(libPath, fk.folder)
		}
	}
	stageAdoptPlaces(m, fk, libPath, done)
	if u := fk.universal; u != nil {
		m.Link(u.ownPlace(fk.target), libPath)
		done.placed = append(done.placed, *u)
	}
	if err := inv.stageAdoptCopies(m, fk, libPath, done); err != nil {
		m.Discard()
		return err
	}
	inv.moveInSets(m, inv.setMoves(fk))
	return m.Apply(inv.refs(ctx))
}

// reportForked reads the machine again and reports the fork: its
// library_skill event, the source's too when it stays beside the fork, the
// note of every client that sees a plugin's copy beside the fork, and a
// confirmation with one row per configuration a fork beside its source
// was placed in.
func (inv *invocation) reportForked(ctx context.Context, fk *forking, done placements) error {
	inventory, err := inv.scan(ctx, "", false)
	if err != nil {
		return err
	}
	sc, err := inv.skillContext(ctx)
	if err != nil {
		return err
	}
	libs := librarySkills(inv.dirs.Library)
	lib, ok := libs[fk.target]
	if !ok {
		return fail(exitInternal, "the library holds no "+fk.target+" after forking it", "run 'agentx doctor' and check the library it names")
	}
	out := inv.out
	src, name := fk.src, sanitised(fk.src.name)
	if fk.inPlace {
		ev := sc.librarySkillEventFor(ctx, inv, inventory, lib, nil)
		out.emit(ev)
		inv.summary = "forked " + name + "; the fork replaces it wherever it was"
		out.done("forked " + out.paint(heading, name) + "; the fork replaces it wherever it was")
		inv.noHubRemoteHint(ev)
		return nil
	}
	ev := sc.librarySkillEventFor(ctx, inv, inventory, lib, targetIDs(done.placed))
	out.emit(ev)
	if from, ok := libs[src.name]; ok && src.held {
		out.emit(sc.librarySkillEventFor(ctx, inv, inventory, from, nil))
	}
	what, stays := name, name+" stays as it was"
	if src.kind == kindPlugin {
		what, stays = name+" from plugin "+sanitised(src.plugin), "the plugin's copy stays as it was"
	}
	rows := inv.ownPlacements(fk.target, done.placed, ev.Placements)
	if fk.mode == modeRename {
		// The rename is one step to the user: the source's removal comes
		// next, and the line that names both names follows it.
		fk.renamed = func() { inv.printRenamed(name, fk.target, "", done, ev.Placements) }
		return nil
	}
	line := "forked " + out.paint(heading, what) + " as " + out.paint(heading, fk.target) + ": " + out.paint(noteStyle, plural(placedRows(rows), "placement"))
	inv.summary = "forked " + what + " as " + fk.target + " in " + plural(len(done.placed), "configuration")
	if n := len(done.skipped); n > 0 {
		line += ", " + out.paint(warnStyle, plural(n, "placement")+" skipped")
		inv.summary += ", " + plural(n, "placement") + " skipped"
	}
	out.done(line + "; " + stays)
	inv.summary += "; " + stays
	inv.printPlacementRows(fk.target, rows)
	if src.kind == kindPlugin && fk.target == src.name {
		if both := seeBoth(pluginConfigurations(inventory, src.plugin), seeing(inventory, targetIDs(done.placed))); len(both) > 0 {
			out.print(out.paint(infoStyle, glyphInfo), " ", strings.Join(both, ", "), " now see more than one skill named ", name, "; rename the fork with 'agentx skill rename ", name, " <new>' to keep them apart")
		}
	}
	inv.noHubRemoteHint(ev)
	return nil
}

// printRenamed is the line, the summary and the placement rows of a skill
// renamed from the name old, sanitised, to newName. where, "" for this
// machine alone, says where else it was renamed.
func (inv *invocation) printRenamed(old, newName, where string, done placements, places []placementEvent) {
	out, rows := inv.out, inv.ownPlacements(newName, done.placed, places)
	line := "renamed " + out.paint(heading, old) + " to " + out.paint(heading, sanitised(newName)) + where + ": " + out.paint(noteStyle, plural(placedRows(rows), "placement"))
	inv.summary = "renamed " + old + " to " + sanitised(newName) + where + " in " + plural(len(done.placed), "configuration")
	if n := len(done.skipped); n > 0 {
		line += ", " + out.paint(warnStyle, plural(n, "placement")+" skipped")
		inv.summary += ", " + plural(n, "placement") + " skipped"
	}
	out.done(line)
	inv.printPlacementRows(newName, rows)
}

// seeBoth are the configurations that see more than one skill of one name after a
// plugin's skill is forked under its own name: those that have the plugin
// and see the fork too. Sorted. Pure.
func seeBoth(withPlugin, seen []string) []string {
	var ids []string
	for _, id := range withPlugin {
		if containsString(seen, id) {
			ids = append(ids, id)
		}
	}
	sort.Strings(ids)
	return ids
}

// seeing are the configurations that see a skill placed in placed: those,
// and, when Universal is one of them, every configuration whose placement
// is Universal's.
func seeing(inventory scan.Inventory, placed []string) []string {
	seen := slices.Clone(placed)
	if !slices.Contains(placed, scan.UniversalID) {
		return seen
	}
	for _, c := range inventory.Configurations {
		if c.Placement == scan.PlacementUniversal {
			seen = append(seen, c.ID)
		}
	}
	return seen
}
