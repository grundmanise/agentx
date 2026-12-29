package cli

import (
	"context"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
	"github.com/grundmanise/agentx/apps/cli/internal/treeid"
)

// A hub skill's files are its skill folder: its library entry, when that
// is a real directory, or the folder the library entry is a symlink to,
// wherever that is. The library entry is the only record of where the
// folder is. The skill's branch holds the folder's files under the skill's
// directory, the one directory at the root of its tree: named after the
// upstream's own directory for a fork of a third-party skill and after the
// skill for one made by skill new, it never changes, whatever the folder
// is called. agentx works on the folder as on a managed skill's library
// directory: git runs with the folder as a work tree of the store over a
// throwaway index loaded from the tip's directory, and what it writes is
// put back under the directory's name for a commit, see forkRoot.

// forkSite is one hub skill as a command that works on its skill folder
// finds it: its branch as the command read it, the skill's directory in
// the branch's tree, its library entry and its skill folder.
type forkSite struct {
	name    string
	gitDir  string
	rec     lineage.Record // the skill's branch, its tip and that tip's tree
	branch  string         // the branch's short name, skills/<name>
	dir     string         // the skill's directory in the branch's tree, which never changes
	sub     string         // the tree the tip holds at dir
	libPath string
	folder  string // the skill folder, by its real path
}

// skillFolder is the skill folder of the hub skill whose library entry is
// libPath, by its real path: the entry itself, a real directory, or the
// folder it is a symlink to. ok is false when the folder is missing: the
// entry is not there, or leads to nothing, or to something that is no
// directory.
func skillFolder(libPath string) (string, bool) {
	real, err := filepath.EvalSymlinks(libPath)
	if err != nil {
		return "", false
	}
	if info, err := os.Stat(real); err != nil || !info.IsDir() {
		return "", false
	}
	return real, true
}

// entryFolder is the skill folder of the hub skill whose library entry is
// libPath, as the entry names it, whether it is there or not: the folder
// the entry is a symlink to, as an absolute path, or the entry itself.
func entryFolder(libPath string) string {
	if info, err := os.Lstat(libPath); err == nil && info.Mode()&os.ModeSymlink != 0 {
		return linkedFolder(libPath)
	}
	return libPath
}

// personFolder is the skill folder, by its real path, of the skill called
// name when its library entry is a symlink to a folder of the person's own.
// ok is false for an entry that is no symlink or leads to nothing, and for
// one that leads where agentx keeps no skill folder: into another tool's
// folder, a client's skills directory, agentx home or another skill's
// folder.
func (inv *invocation) personFolder(name string) (folder string, ok bool) {
	libPath := inv.libraryPath(name)
	if entryFolder(libPath) == libPath || inv.skillshareLink(libPath) {
		return "", false
	}
	folder, ok = skillFolder(libPath)
	if !ok || inv.placeRefusal(folder, name, false) != nil || inv.clientDirUse(filepath.Dir(folder), "") != nil {
		return "", false
	}
	return folder, true
}

// missingFolder reports whether the folder that holds the files of the
// skill whose branch is rec is missing: a hub skill's skill folder, or the
// folder the library entry of a skill of a source is a symlink to.
func (inv *invocation) missingFolder(rec lineage.Record) bool {
	libPath := inv.libraryPath(rec.Name)
	if _, ok := skillFolder(libPath); ok {
		return false
	}
	return rec.Kind == lineage.KindFork || entryFolder(libPath) != libPath
}

// folderMissing refuses a command that needs the files of the skill
// called name, whose skill folder is missing, see skillFolder, exit code 6.
// agentx never looks for a folder that moved: skill relink points the
// library entry at a folder, and lays the branch tip out in one that is
// missing or empty.
func folderMissing(name, libPath string) error {
	return fail(exitRefused, folderMissingMessage(name, libPath), relinkAgain(name))
}

// folderMissingMessage says that the skill folder of the skill called
// name, whose library entry is libPath, is missing.
func folderMissingMessage(name, libPath string) string {
	return sanitised(name) + "'s skill folder " + quotedPath(entryFolder(libPath)) + " is missing"
}

// relinkAgain is the way out of a skill folder that is missing.
// A name that starts with a dash comes after "--", the folder after it.
func relinkAgain(name string) string {
	command := skillCommand("relink", name, "<folder>")
	if strings.HasPrefix(name, "-") {
		command = "agentx skill relink -- " + shellWord(name) + " <folder>"
	}
	return "run '" + command + "' to point it at its folder"
}

// forkSiteOf finds the hub skill whose branch is rec on this machine,
// refusing one whose skill folder is missing, see folderMissing.
func (inv *invocation) forkSiteOf(ctx context.Context, gitDir string, rec lineage.Record) (forkSite, error) {
	f := inv.forkPlace(gitDir, rec)
	folder, ok := skillFolder(f.libPath)
	if !ok {
		return f, folderMissing(f.name, f.libPath)
	}
	f.folder = folder
	return f, inv.findForkDir(ctx, &f)
}

// forkPlace is the hub skill whose branch is rec, its skill folder and its
// directory in the branch's tree still to be found.
func (inv *invocation) forkPlace(gitDir string, rec lineage.Record) forkSite {
	return forkSite{
		name: rec.Name, gitDir: gitDir, rec: rec, branch: strings.TrimPrefix(rec.Ref, "refs/heads/"),
		libPath: inv.libraryPath(rec.Name),
	}
}

// findForkDir fills in the skill's directory of f in its tip's tree, see
// forkDir.
func (inv *invocation) findForkDir(ctx context.Context, f *forkSite) error {
	dir, sub, err := inv.forkDir(ctx, f.gitDir, f.rec)
	f.dir, f.sub = dir, sub
	return err
}

// forkDir is the skill's directory in the tree of the hub skill whose
// branch is rec, and the tree the tip holds there, see rootDir, which a
// run keeps by commit. A tip holding no directory or several, beside which
// nothing tells the skill's, is the store's to sort out, exit code 8.
func (inv *invocation) forkDir(ctx context.Context, gitDir string, rec lineage.Record) (dir, sub string, err error) {
	if kept, ok := inv.forkDirs.Load(rec.Commit); ok {
		d := kept.([2]string)
		return d[0], d[1], nil
	}
	dir, sub, n, err := inv.rootDir(ctx, gitDir, rec.Commit)
	if err != nil {
		return "", "", err
	}
	if n != 1 {
		return "", "", fail(exitStore, fmt.Sprintf("the branch %s holds %d directories at its root, not the one skill directory a fork's branch holds", rec.Ref, n),
			"run 'agentx doctor' and check the store it names")
	}
	inv.forkDirs.Store(rec.Commit, [2]string{dir, sub})
	return dir, sub, nil
}

// rootDir is the one directory at the root of commit's tree and the tree
// it holds, read with one ls-tree, and how many directories the root
// holds: dir and sub are "" unless that is one.
func (inv *invocation) rootDir(ctx context.Context, gitDir, commit string) (dir, sub string, n int, err error) {
	out, err := inv.git.Isolated(ctx, gitDir, "ls-tree", "-z", "-d", commit)
	if err != nil {
		return "", "", 0, storeFailure(err)
	}
	for _, record := range strings.Split(out, "\x00") {
		meta, name, ok := strings.Cut(record, "\t")
		if fields := strings.Fields(meta); ok && len(fields) == 3 && fields[1] == "tree" {
			n++
			dir, sub = name, fields[2]
		}
	}
	if n != 1 {
		return "", "", n, nil
	}
	return dir, sub, n, nil
}

// forkVersion is the tip of a hub skill's branch, rec, as a version its
// skill folder is compared with: the tree sub the tip holds at the skill's
// directory dir.
func forkVersion(rec lineage.Record, dir, sub string) version {
	return version{load: rec.Commit + ":" + dir, holds: func(id string) bool { return id == sub }}
}

// version is the hub skill's tip, see forkVersion.
func (f forkSite) version() version { return forkVersion(f.rec, f.dir, f.sub) }

// guessedTip is the tip of the hub skill's branch, rec, as the fast path
// of drift compares its skill folder with it before the skill's directory
// in the tip is known: a folder whose tree id, wrapped under the skill's
// name or the folder's own, is the tip's tree holds the tip with no git
// at all. Any other folder is judged once the directory is read, see
// holdsTip.
func guessedTip(rec lineage.Record, folder string) version {
	return version{holds: func(id string) bool {
		return treeid.Wrap(rec.Name, id) == rec.Tree || treeid.Wrap(filepath.Base(folder), id) == rec.Tree
	}}
}

// holdsTip is drift's verdict on a hub skill: whether its skill folder,
// where its library entry lib leads, holds its branch tip. It never fails:
// a folder that cannot be read, or that git cannot compare, is modified,
// and so is one holding a nested repository git would record as a link.
// Under serve, git's verdict is kept until the folder's tree id, the tip
// or the setting changes, see verdict.
func (inv *invocation) holdsTip(ctx context.Context, lib scan.LibrarySkill, rec lineage.Record) bool {
	tree, err := treeid.Read(lib.ResolvedPath)
	if err != nil {
		return false
	}
	if fastHolds(tree, inv.systemFilesIgnored(), guessedTip(rec, lib.ResolvedPath)) {
		return true
	}
	gitDir := gitx.StorePath(inv.dirs.Home)
	dir, sub, err := inv.forkDir(ctx, gitDir, rec)
	if err != nil {
		inv.out.debugf("cannot compare %s with its branch tip: %v", lib.Name, err)
		return false
	}
	v := forkVersion(rec, dir, sub)
	return inv.verdict(lib.Name, "its branch tip", tree, v, func() (bool, error) {
		j, err := inv.judgeForkTree(ctx, gitDir, lib.ResolvedPath, tree, v, false)
		return j.clean, err
	})
}

// forkJudged is how a hub skill's folder compares with a version of it,
// the branch tip as a rule.
type forkJudged struct {
	clean bool // the folder holds the version, as git records it
	// written is the tree git wrote of the folder, "" when no git ran or a
	// repository stopped it.
	written string
	ignored []string // the files git ignores in the folder, when asked for
	exposed []string // the nested repositories git would record as links rather than as their files
	// unrecordable is every path of the folder git cannot record, the .git
	// of a nested repository or a named pipe, ignored or not.
	unrecordable []string
}

// judgeFork compares a directory a hub skill's branch is to hold with v
// as judgeDir compares a managed skill's: the in-process tree id first,
// then git, with the directory as a work tree of the store over a
// throwaway index. So the tree it writes follows Git's ignore rules: the
// skill's own .gitignore files, the user's global ignore file, whether at
// git's default place or at the core.excludesFile they set, and the list
// ignore_system_files keeps in the store's info/exclude while the setting
// is on. Attributes come from the skill's own .gitattributes files alone.
// That tree is what a commit of the skill records, so a file git ignores
// stays on disk and is never committed, and so does a .git at the
// directory's root, which git never records.
//
// A Git repository nested in the directory is the one thing that differs:
// git would record it as a link to a commit of its own rather than as its
// files, so a repository that is not ignored is reported in exposed, and
// nothing is written. One the ignore rules cover is no part of the skill
// and is left where it is. v.load is "" for a directory compared with
// nothing, as a new branch's first content is.
func (inv *invocation) judgeFork(ctx context.Context, gitDir, dir string, v version, wantIgnored bool) (forkJudged, error) {
	t, err := treeid.Read(dir)
	if err != nil {
		return forkJudged{}, err
	}
	return inv.judgeForkTree(ctx, gitDir, dir, t, v, wantIgnored)
}

// judgeForkTree judges dir, read as t, against v: v's fast path on t
// first, then git.
func (inv *invocation) judgeForkTree(ctx context.Context, gitDir, dir string, t treeid.Tree, v version, wantIgnored bool) (forkJudged, error) {
	if len(t.Unrecordable) == 0 && !wantIgnored && fastHolds(t, inv.systemFilesIgnored(), v) {
		return forkJudged{clean: true}, nil
	}
	wt, err := inv.openWorkTree(ctx, gitDir, dir)
	if err != nil {
		return forkJudged{}, err
	}
	defer wt.Close()
	if v.load != "" {
		if err := wt.Load(ctx, v.load); err != nil {
			return forkJudged{}, err
		}
	}
	j := forkJudged{unrecordable: t.Unrecordable}
	if wantIgnored {
		if j.ignored, err = wt.Ignored(ctx); err != nil {
			return forkJudged{}, err
		}
	}
	if repos := exposedRepos(t.Unrecordable, nil); len(repos) > 0 {
		covered, err := wt.CheckIgnore(ctx, repos)
		if err != nil {
			return forkJudged{}, err
		}
		if j.exposed = exposedRepos(repos, covered); len(j.exposed) > 0 {
			return j, nil
		}
	}
	if err := wt.AddAll(ctx); err != nil {
		return forkJudged{}, err
	}
	if j.written, err = wt.WriteTree(ctx); err != nil {
		return forkJudged{}, err
	}
	j.clean = v.holds(j.written)
	return j, nil
}

// forkRoot is the root tree of a commit of f whose skill directory holds
// written, a tree git wrote of the skill folder: the tip's root tree with
// the directory replaced, so that a file a commit made with git put beside
// it stays, or the directory alone when the tip holds nothing else, which
// costs one mktree.
func (inv *invocation) forkRoot(ctx context.Context, f forkSite, written string) (string, error) {
	parent := f.rec.Commit
	if treeid.Wrap(f.dir, f.sub) == f.rec.Tree {
		parent = ""
	}
	root, err := inv.git.ReplaceEntry(ctx, f.gitDir, parent, f.dir, written)
	if err != nil {
		return "", storeFailure(err)
	}
	return root, nil
}

// exposedRepos are the paths of unrecordable, the entries of a directory
// git cannot record, that are a nested repository's .git and lie under no
// path of ignored, the ones git's ignore rules cover, a directory written
// with or without its trailing slash.
func exposedRepos(unrecordable, ignored []string) []string {
	var exposed []string
	for _, p := range unrecordable {
		if !hasGitComponent(p) || underIgnored(p, ignored) {
			continue
		}
		exposed = append(exposed, p)
	}
	return exposed
}

// hasGitComponent reports whether a component of the slash-separated path
// p is .git in any case, as a case-insensitive file system would match it.
func hasGitComponent(p string) bool {
	for _, part := range strings.Split(p, "/") {
		if strings.EqualFold(part, ".git") {
			return true
		}
	}
	return false
}

// underIgnored reports whether p is one of the paths of ignored, or lies
// inside one, whether that path is written with its trailing slash or not.
func underIgnored(p string, ignored []string) bool {
	for _, i := range ignored {
		dir := strings.TrimSuffix(i, "/")
		if p == dir || strings.HasPrefix(p, dir+"/") {
			return true
		}
	}
	return false
}

// nestedRepoRefusal refuses to commit a hub skill whose folder holds a Git
// repository the ignore rules do not cover, naming the first one.
func nestedRepoRefusal(name string, exposed []string) error {
	path := exposed[0]
	return fail(exitRefused, sanitised(name)+" holds a Git repository at "+quotedPath(path)+", which git would record as a link rather than its files",
		"add "+quotedPath(strings.TrimSuffix(path, "/.git"))+" to the skill's .gitignore to keep it local, or remove it")
}

// stageForkContent lays the skill directory dir that commit holds out at
// dest, see forkLayout. What is laid out is held to the tree the commit
// holds, the files git ignores in from are carried in, and the fingerprint
// a publish of dest expects is returned.
func (inv *invocation) stageForkContent(ctx context.Context, gitDir, commit, dir, dest, from string, ignored []string) (string, error) {
	laid, lay, err := inv.forkLayout(ctx, gitDir, commit, dir)
	if err != nil {
		return "", err
	}
	return stageVersion(dest, lay, laid, from, ignored)
}

// forkLayout is the skill directory dir that commit holds, as a version a
// directory is compared with, and lay, which lays it out at a destination
// byte for byte as the store stores it, exactly as a managed skill's
// base version is laid out: every file with the mode git records, every
// symlink as a symlink, and nothing else. It is read in one ls-tree of
// commit:dir and one cat-file of its blobs, whatever the commit holds
// beside the directory, as a commit made with git may hold a file there.
func (inv *invocation) forkLayout(ctx context.Context, gitDir, commit, dir string) (version, func(dest string) error, error) {
	entries, err := source.ReadTree(ctx, inv.git, gitDir, commit+":"+dir)
	if err != nil {
		return version{}, nil, err
	}
	base := lineage.Base{Entries: entries}
	bodies, err := source.ReadBlobs(ctx, inv.git, gitDir, baseBlobs(base))
	if err != nil {
		return version{}, nil, err
	}
	target := base.ID()
	laid := version{load: commit + ":" + dir, holds: func(id string) bool { return id == target }}
	return laid, func(dest string) error { return materialise(dest, base, bodies) }, nil
}

// tipLaying is what a command that moves a hub skill's branch to a new
// tip writes into its skill folder, see layTipJournal.
type tipLaying struct {
	commit string // the commit the branch moves to
	laid   version
	lay    func(dest string) error
	now    siteJudged // the skill folder as it was judged under the lock
	kept   []string   // what git cannot record in it that is carried over all the same, see splitUnrecordable
	held   bool       // the skill folder holds the commit already, and is left as it is
	// placed is what a copy placement holds when it holds what the library
	// held before the command, which is refreshed: it is read only when the
	// skill has copy placements.
	placed func() ([]version, error)
	done   *placements // the copies refreshed, once the journal is applied
}

// layTipJournal starts the one journal of a command, under the lock, that
// moves the branch of the hub skill at f to t.commit and writes that
// commit's skill directory into its skill folder, as an update writes a
// managed skill's library directory: a ref step, which moves the branch,
// so that recovery puts back the version the branch names and no other;
// unless the folder holds the commit already, t.held, the replacement of
// the folder, with the files git ignores in it and t.kept carried over,
// see replaceFolder; and the refresh of every copy placement that held what
// the library held. It returns the mutation, for the command to add steps
// of its own to and apply.
func (inv *invocation) layTipJournal(ctx context.Context, f forkSite, t tipLaying) (*home.Mutation, error) {
	// A command killed before its journal was written left what it staged
	// with nothing to name it: beside the folder, and beside each copy it
	// was refreshing. All of it is swept before anything is staged.
	edit, err := inv.beginSettings()
	if err != nil {
		return nil, err
	}
	recorded := edit.copiesOf(f.name)
	parent := filepath.Dir(f.folder)
	sweepStaged(parent)
	for _, target := range inv.detectedTargets() {
		if slices.Contains(recorded, target.id) {
			sweepStaged(target.dir)
		}
	}
	m := home.NewMutation(inv.dirs.Home)
	m.Ref(f.gitDir, f.rec.Ref, f.rec.Commit, t.commit)
	if !t.held {
		if err := replaceFolder(m, f.folder, t.now.captured, t.laid, t.lay, append(slices.Clip(t.now.ignored), t.kept...)); err != nil {
			m.Discard()
			return nil, err
		}
	}
	if len(recorded) > 0 {
		placed, err := t.placed()
		if err != nil {
			m.Discard()
			return nil, err
		}
		*t.done = placements{}
		inv.refreshCopies(ctx, m, f.gitDir, f.name, t.laid, placed, t.lay, recorded, t.done)
	}
	return m, nil
}

// replaceFolder plans, into m, the replacement of the skill's folder,
// whose state is captured, by the version laid, which lay lays out: the
// removal of the folder, retained beside it until the mutation is
// verified, and the publish of the new content, see moveFolder.
func replaceFolder(m *home.Mutation, folder, captured string, laid version, lay func(dest string) error, carried []string) error {
	return moveFolder(m, folder, folder, captured, laid, lay, carried)
}

// moveFolder plans, into m, the replacement of the skill's folder from,
// whose state is captured, by the version laid in the folder to: the new
// content is staged beside to with carried and a .git at from's root
// carried over, but for a path the version holds, whose file replaces the
// carried one as git checkout replaces it.
func moveFolder(m *home.Mutation, from, to, captured string, laid version, lay func(dest string) error, carried []string) error {
	if lexists(filepath.Join(from, ".git")) {
		carried = append(slices.Clip(carried), ".git")
	}
	staged := m.Sibling(to, "staged")
	fingerprint, err := stageVersion(staged, lay, laid, from, carried)
	if err != nil {
		_ = home.RemoveTree(staged)
		return libraryFailure(filepath.Dir(to), err)
	}
	m.Remove(from, captured)
	m.Publish(to, staged, fingerprint)
	return nil
}

// dirPlaceable is the content at dir, for a placement of the skill called
// name: a copy is laid out from that directory and validated by its
// content hash before it is published.
func dirPlaceable(name, dir string) placeable {
	hash, _ := scan.ContentHashAt(dir)
	return placeable{name: name, hash: hash, stage: func(dest string) error { return copyTreeTo(dir, dest) }}
}

// forkWarning is what a listing says of the hub skill f, "" when it says
// nothing: that its skill folder is missing, and the relink that points it
// at its folder. It reads files alone.
func forkWarning(f forkSite) string {
	if _, ok := skillFolder(f.libPath); ok {
		return ""
	}
	return folderMissingMessage(f.name, f.libPath) + "; " + relinkAgain(f.name)
}

// folderMissingEntries are the library_skill events of the skills of
// sc whose skill folder is missing, see missingFolder, sorted by name, but
// for a skill of listed, the library skills the caller read, whose folder
// came back meanwhile. The library lists no skill for them, there being
// no folder to read, but each is still the user's, so a listing reports
// it with folder_missing, the path its library entry names, see
// entryFolder, and what its branch says of it: no state, no drift and no
// placement is judged, and no client sees it. It reads files alone.
func (sc skillContext) folderMissingEntries(inv *invocation, listed []scan.LibrarySkill) []librarySkillEvent {
	var events []librarySkillEvent
	for _, name := range slices.Sorted(maps.Keys(sc.records)) {
		rec := sc.records[name]
		libPath := inv.libraryPath(name)
		if slices.ContainsFunc(listed, func(l scan.LibrarySkill) bool { return l.Name == name }) || !inv.missingFolder(rec) {
			continue
		}
		ev := skillFromLibrary(scan.LibrarySkill{Name: name, Path: libPath}, rec, true, sc.sources, sc.hub, []placementEvent{}, observation{})
		ev.FolderMissing, ev.State = true, ""
		events = append(events, ev)
	}
	return events
}

// forkWarnings are the warnings a listing gives of the hub skills of
// records but the one called except, sorted by name: one per skill whose
// skill folder is missing, see forkWarning.
func (inv *invocation) forkWarnings(records map[string]lineage.Record, except string) []string {
	gitDir := gitx.StorePath(inv.dirs.Home)
	var warnings []string
	for _, name := range slices.Sorted(maps.Keys(records)) {
		rec := records[name]
		if rec.Kind != lineage.KindFork || name == except {
			continue
		}
		if w := forkWarning(inv.forkPlace(gitDir, rec)); w != "" {
			warnings = append(warnings, w)
		}
	}
	return warnings
}

// listLineage is lineage.List for a command, which reads the branches of
// the store at gitDir, with the upstream each published fork follows, see
// followUpstreams, and, the first time this run reads them, warns of
// every hub skill whose skill folder is missing, see forkWarnings, so that
// it is named by whatever command runs next, not only by skill list. It
// reads files alone for the warnings. A command whose own output carries
// them, skill list, an inventory and serve, or that lays the folder out
// again, skill place, sets forksWarned first.
func (inv *invocation) listLineage(ctx context.Context, gitDir string) (map[string]lineage.Record, error) {
	records, err := lineage.List(ctx, inv.git, gitDir)
	if err == nil {
		err = inv.followUpstreams(records)
	}
	if err == nil && !inv.forksWarned {
		inv.forksWarned = true
		for _, w := range inv.forkWarnings(records, "") {
			inv.out.warn(w)
		}
	}
	return records, err
}

// noForkSkill refuses to place the hub skill f when what it would be laid
// out from, its branch tip, holds no SKILL.md in its directory: it is no
// skill by the rule the library lists one by, so a placement of it would
// be one no listing shows.
func noForkSkill(f forkSite, flags []string) error {
	return fail(exitNotFound, sanitised(f.name)+"'s branch "+sanitised(f.branch)+" holds no SKILL.md in "+sanitised(f.dir)+", so there is no skill to place and nothing was changed",
		"commit a SKILL.md to "+sanitised(f.dir)+" on "+sanitised(f.branch)+" in "+quotedPath(f.gitDir)+", then run '"+skillCommand("place", f.name, flags...)+"' again")
}

// restoreFork is skill place of the hub skill whose branch is rec and
// whose skill folder is missing, see skillFolder: the branch tip is laid
// out again as a real directory at its library entry, where nothing is or
// a symlink that leads nowhere was, and each configuration of targets gets
// its placement, as an install places one, skipping what it finds at a
// place that is not the placement, all in one journal. agentx never looks
// for a folder that moved.
func (inv *invocation) restoreFork(ctx context.Context, rec lineage.Record, targets []placeTarget, asCopy, force bool, flags []string) error {
	gitDir := gitx.StorePath(inv.dirs.Home)
	f := inv.forkPlace(gitDir, rec)
	again := "run '" + skillCommand("place", rec.Name, flags...) + "' again"
	inWay := func(state string) error {
		if home.IsAbsent(state) || home.IsLink(state) {
			return nil
		}
		return fail(exitRefused, quotedPath(f.libPath)+" is a file, so "+sanitised(f.name)+" cannot be placed", "move it aside, then "+again)
	}
	state, err := home.State(f.libPath)
	if err != nil {
		return libraryFailure(inv.dirs.Library, err)
	}
	if err := inWay(state); err != nil {
		return err
	}
	if err := inv.findForkDir(ctx, &f); err != nil {
		return err
	}
	var done placements
	err = home.Mutate(ctx, inv.dirs.Home, inv.refs(ctx), func() error {
		values, err := inv.git.Refs(ctx).RefValues(gitDir, []string{rec.Ref})
		if err != nil {
			return storeFailure(err)
		}
		now, err := home.State(f.libPath)
		if err != nil {
			return libraryFailure(inv.dirs.Library, err)
		}
		if _, present := skillFolder(f.libPath); values[rec.Ref] != rec.Commit || present || now != state {
			return fail(exitRefused, sanitised(rec.Name)+" changed while it was being placed, so nothing was changed", again)
		}
		if err := os.MkdirAll(inv.dirs.Library, 0o755); err != nil {
			return libraryFailure(inv.dirs.Library, err)
		}
		sweepStaged(inv.dirs.Library)
		for _, t := range targets {
			sweepStaged(t.dir)
		}
		m := home.NewMutation(inv.dirs.Home)
		// The branch does not move: the step holds the journal to the tip
		// the folder is laid out from.
		m.Ref(gitDir, rec.Ref, rec.Commit, rec.Commit)
		staged := m.Sibling(f.libPath, "staged")
		fp, err := inv.stageForkContent(ctx, gitDir, rec.Commit, f.dir, staged, "", nil)
		if err != nil {
			_ = home.RemoveTree(staged)
			return storeFailure(err)
		}
		if !holdsSkillFile(staged) {
			_ = home.RemoveTree(staged)
			return noForkSkill(f, flags)
		}
		if home.IsLink(now) {
			m.Remove(f.libPath, now)
		}
		m.Publish(f.libPath, staged, fp)
		edit, err := inv.beginSettings()
		if err != nil {
			m.Discard()
			return err
		}
		done = placements{}
		p := dirPlaceable(rec.Name, staged)
		p.anyLink = force
		for _, t := range edit.placing(targets) {
			inv.stagePlacement(m, p, t, f.libPath, asCopy, edit.copiesOf(rec.Name), &done)
		}
		edit.addCopies(rec.Name, done.copies)
		if err := edit.stage(m, inv.dirs.Home); err != nil {
			m.Discard()
			return err
		}
		return m.Apply(inv.refs(ctx))
	})
	if err != nil {
		return mutationFailure(err)
	}
	if err := inv.reportPlaced(ctx, rec.Name, targets, done); err != nil {
		return err
	}
	what := "restored " + sanitised(rec.Name) + " in " + quotedPath(f.libPath)
	inv.out.done(what)
	inv.summary += "; " + what
	return nil
}
