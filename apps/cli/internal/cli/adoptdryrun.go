package cli

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/treeid"
)

// agentx skill import --dry-run <folder>... says what importing the
// folders would do, skill folder by skill folder, and changes nothing.

// What an import would do with a skill folder, as a dry run says it.
const (
	folderKeep    = "keep"    // it stays where it is, as the skill folder
	folderMove    = "move"    // it moves out of an agent client's skills directory into the default skills folder
	folderInstall = "install" // the skill is installed from the source a tool recorded it from
	folderPlace   = "place"   // the skill agentx installed from a source under its name is placed over it
)

// folderImportEvent is one skill folder of a dry run: the name the skill
// would get, and what an import would do with it or why it would not
// import it.
type folderImportEvent struct {
	event
	Name   string `json:"name"`
	Folder string `json:"folder"`           // the skill folder, by its real path
	State  string `json:"state"`            // candidate, managed or refused
	Action string `json:"action,omitempty"` // for a candidate: keep, move, install or place
	To     string `json:"to,omitempty"`     // for move: the skill folder it moves to
	Source string `json:"source,omitempty"` // for install: the canonical URL of the source
	Reason string `json:"reason,omitempty"` // for managed and refused: why it would not be imported
	As     string `json:"as,omitempty"`     // for a candidate: the name an import gives it, the one its SKILL.md gives, when its folder is called otherwise
	Taken  string `json:"taken,omitempty"`  // for a candidate: the name its SKILL.md gives, when another skill holds that name, so the folder keeps its name
}

// previewFolders reports what agentx skill import of the folders args
// names would do, and changes nothing: no journal is finished, no lock is
// taken, nothing reaches the network and nothing is written. Each skill
// folder, as readFolders finds it, is planned as an import plans it, with
// every refusal of its own and of the folders beside it, and one that is
// refused costs that folder alone, so the folders a dry run says can be
// imported are the ones an import of them all takes. The events come in
// name order; a failure that is no refusal of a folder, such as a store
// git cannot read, is the run's.
func (inv *invocation) previewFolders(ctx context.Context, args []string) error {
	var previews []folderImportEvent
	var byName []namedFolder
	var folders []string
	for _, f := range inv.readFolders(args) {
		switch {
		case f.refused != nil:
			ev, err := refusedFolder(filepath.Base(f.real), f.real, f.refused)
			if err != nil {
				return err
			}
			previews = append(previews, ev)
		case f.byName:
			byName = append(byName, f)
		default:
			folders = append(folders, f.real)
		}
	}
	named, err := inv.previewByName(ctx, byName)
	if err != nil {
		return err
	}
	previews = append(previews, named...)
	seen := map[string]string{}
	for _, ev := range named {
		if ev.State == adoptCandidate {
			seen[strings.ToLower(ev.Name)] = sanitised(ev.Name)
		}
	}
	folders = byFolderName(folders)
	for _, folder := range folders {
		name := filepath.Base(folder)
		err := heldFolderRefusal(folder, folders)
		if err == nil {
			err = nameClash(folder, seen)
		}
		if err == nil {
			_, err = inv.planFolderAdoption(ctx, folder)
		}
		if err == nil {
			err = inv.nestedRepoPreview(ctx, name, folder)
		}
		if err != nil {
			ev, err := refusedFolder(name, folder, err)
			if err != nil {
				return err
			}
			previews = append(previews, ev)
			continue
		}
		seen[strings.ToLower(name)] = quotedPath(folder)
		ev := folderImportEvent{event: newEvent("folder_import"), Name: name, Folder: folder, State: adoptCandidate, Action: folderKeep}
		if lin, err := inv.lineageRecords(ctx); err == nil {
			switch to, taken := inv.fileNameOf(name, folder, lin); {
			case taken || to != name && lexists(filepath.Join(filepath.Dir(folder), to)):
				ev.Taken = skillFileName(folder)
			case to != name:
				ev.As = to
			}
		}
		previews = append(previews, ev)
	}
	slices.SortStableFunc(previews, func(a, b folderImportEvent) int {
		if c := strings.Compare(a.Name, b.Name); c != 0 {
			return c
		}
		return strings.Compare(a.Folder, b.Folder)
	})
	inv.reportFolderPreview(previews)
	return nil
}

// previewByName says what an import would do with each of folders, which
// are in agent clients' own skills directories and imported by their
// names, as agentx skill import <name> decides it: a skill a tool recorded
// from a source is installed from it, one agentx installed from a source
// already is placed over the folder, and any other is adopted with its
// files as they are, see planAdoption, moving into the default skills
// folder.
func (inv *invocation) previewByName(ctx context.Context, folders []namedFolder) ([]folderImportEvent, error) {
	if len(folders) == 0 {
		return nil, nil
	}
	records, err := inv.readRecords("", inv.out.warn)
	if err != nil {
		return nil, err
	}
	lin, err := inv.lineageRecords(ctx)
	if err != nil {
		return nil, err
	}
	s, err := inv.loadSettings()
	if err != nil {
		return nil, err
	}
	cands := map[string]*candidate{}
	for _, c := range inv.adoptCandidates(records, lin, s, inv.out.warn) {
		cands[c.rec.listedName()] = c
	}
	folders = slices.CompactFunc(slices.Clone(folders), func(a, b namedFolder) bool { return a.real == b.real })
	var managed []string
	for _, f := range folders {
		name := filepath.Base(f.real)
		if c, ok := cands[name]; ok && c.state == adoptManaged || !ok && fromSource(lin[name]) {
			managed = append(managed, name)
		}
	}
	left, err := inv.leftovers(managed, lin, s)
	if err != nil {
		return nil, err
	}
	var previews []folderImportEvent
	for _, f := range folders {
		name := filepath.Base(f.real)
		ev := folderImportEvent{event: newEvent("folder_import"), Name: name, Folder: f.real, State: adoptCandidate}
		c, ok := cands[name]
		switch {
		case len(left[name]) > 0:
			ev.Action = folderPlace
		case ok && c.state == adoptManaged:
			ev.State, ev.Reason = adoptManaged, c.reason
		case ok && c.fail != nil:
			ev.State, ev.Reason = adoptRefused, c.fail.message
		case ok && !c.asItIs:
			ev.Action, ev.Source = folderInstall, c.src.URL
			if c.rec.alias != "" {
				ev.As = c.rec.name
			}
			ev.Taken = c.rec.taken
		default:
			missing := notAdoptable(name, records)
			if ok {
				missing = adoptChanged(name)
			}
			fk, err := inv.planAdoption(ctx, name, missing)
			if err == nil {
				err = inv.nestedRepoPreview(ctx, name, f.real)
			}
			if err == nil && len(fk.places) > 0 {
				err = inv.folderRoomRefusal(fk.folder, inv.libraryPath(name))
			}
			switch {
			case err != nil:
				if ev, err = refusedFolder(name, f.real, err); err != nil {
					return nil, err
				}
			case len(fk.places) > 0:
				ev.Action, ev.To = folderMove, fk.folder
			default:
				ev.Action = folderKeep
			}
			switch to, taken := inv.fileNameOf(name, f.real, lin); {
			case ev.State != adoptCandidate:
			case taken:
				ev.Taken = skillFileName(f.real)
			case to != name:
				ev.As = to
				if ev.To != "" {
					ev.To = filepath.Join(filepath.Dir(ev.To), to)
				}
			}
		}
		previews = append(previews, ev)
	}
	return previews, nil
}

// nestedRepoPreview refuses the folder of the skill called name, as an
// import does once it writes the skill's first commit, when it holds a
// Git repository below its root that no ignore rule covers, see
// adoptNestedRepoRefusal. Git reads the folder's ignore rules, with the
// system files ignore_system_files names, over an empty repository in a
// temporary directory, and the store is left as it is.
func (inv *invocation) nestedRepoPreview(ctx context.Context, name, folder string) error {
	t, err := treeid.Read(folder)
	if err != nil {
		return err
	}
	repos := exposedRepos(t.Unrecordable, nil)
	if len(repos) == 0 {
		return nil
	}
	gitDir, err := os.MkdirTemp("", "agentx-ignore-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(gitDir)
	if _, err := inv.git.Isolated(ctx, gitDir, "init", "--bare", "--quiet"); err != nil {
		return err
	}
	if err := home.SyncExclude(gitDir, inv.systemFilesIgnored()); err != nil {
		return err
	}
	wt, err := inv.git.NewWorkTree(gitDir, folder, inv.excludesFile(ctx, gitDir))
	if err != nil {
		return err
	}
	defer wt.Close()
	covered, err := wt.CheckIgnore(ctx, repos)
	if err != nil {
		return err
	}
	if exposed := exposedRepos(repos, covered); len(exposed) > 0 {
		return adoptNestedRepoRefusal(name, exposed[0])
	}
	return nil
}

// refusedFolder is the event of the skill folder folder, which would be
// imported as name, for err, which refuses it. An error that is no
// refusal of one folder, a refusal or a folder that is not there, is
// returned as it is: it is the run's.
func refusedFolder(name, folder string, err error) (folderImportEvent, error) {
	var f *failure
	if !errors.As(err, &f) || f.status != exitRefused && f.status != exitNotFound {
		return folderImportEvent{}, err
	}
	return folderImportEvent{event: newEvent("folder_import"), Name: name, Folder: folder, State: adoptRefused, Reason: f.message}, nil
}

// reportFolderPreview emits the events of a dry run and prints them in
// groups: the skills it would import, each with its folder and what
// becomes of it, the ones it would not, each with why, and the ones agentx
// manages already. The result's summary counts each group.
func (inv *invocation) reportFolderPreview(previews []folderImportEvent) {
	out := inv.out
	ready := &table{wrap: out.columns(out.stdout)}
	refused := &table{wrap: out.columns(out.stdout)}
	var managed []string
	for _, ev := range previews {
		out.emit(ev)
		switch ev.State {
		case adoptCandidate:
			ready.add(c(sanitised(ev.Name), heading), c(quotedPath(ev.Folder), plain), c(folderActionText(ev), muted))
		case adoptRefused:
			refused.add(c(sanitised(ev.Name), heading), c(ev.Reason, muted))
		default:
			managed = append(managed, ev.Name)
		}
	}
	groups := []struct {
		title string
		rows  *table
	}{{"Ready to import", ready}, {"Cannot import", refused}}
	printed := false
	for _, g := range groups {
		if len(g.rows.rows) == 0 {
			continue
		}
		if printed {
			out.print()
		}
		out.print(out.paint(heading, fmt.Sprintf("%s (%d)", g.title, len(g.rows.rows))))
		out.render(g.rows, "  ")
		printed = true
	}
	inv.printNames("Already managed by agentx", managed, muted, printed)
	inv.summary = folderPreviewSummary(len(ready.rows), len(refused.rows), len(managed))
	out.print()
	out.print(strings.ToUpper(inv.summary[:1]), inv.summary[1:], ".")
}

// folderActionText is what an import would do with the skill folder of ev,
// a candidate, in words. Pure.
func folderActionText(ev folderImportEvent) string {
	text := ""
	switch ev.Action {
	case folderMove:
		text = "moves to " + quotedPath(ev.To)
	case folderInstall:
		text = "installed from " + ev.Source
	case folderPlace:
		text = "replaced by the installed skill"
	}
	note := ""
	switch {
	case ev.As != "":
		note = "renamed to " + sanitised(ev.As) + " to match its SKILL.md"
	case ev.Taken != "":
		note = "keeps its name, since " + sanitised(ev.Taken) + " is taken"
	}
	if note == "" || text == "" {
		return text + note
	}
	return text + ", " + note
}

// folderPreviewSummary is what the result event of a dry run says: how many
// skills it would import, how many it would not and how many agentx
// manages already. Pure.
func folderPreviewSummary(ready, refused, managed int) string {
	var parts []string
	for _, what := range []struct {
		n    int
		text string
	}{
		{ready, "to import"},
		{refused, "that cannot be imported"},
		{managed, "already managed"},
	} {
		if what.n > 0 {
			parts = append(parts, fmt.Sprintf("%d %s", what.n, what.text))
		}
	}
	if ready == 0 {
		parts = append([]string{"nothing to import"}, parts...)
	}
	return strings.Join(parts, ", ")
}
