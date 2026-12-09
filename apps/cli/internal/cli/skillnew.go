package cli

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"unicode"

	"github.com/spf13/cobra"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
	"github.com/grundmanise/agentx/apps/cli/internal/treeid"
)

func newSkillNewCommand(inv *invocation) *cobra.Command {
	var description string
	cmd := &cobra.Command{
		Use:         "new <name>",
		Short:       "Create a hub skill from the template",
		Annotations: map[string]string{annotationSection: "skills"},
		Long: "Create a skill called <name> from agentx's template: a SKILL.md with the name\n" +
			"and the description in its frontmatter. It is a managed skill whose source is\n" +
			"your hub: 'agentx skill publish <name>' publishes it there, and no\n" +
			"hub needs to be set until then. The skill gets its own branch,\n" +
			"skills/<name>, in the store, and its skill folder is <name> in the default\n" +
			"skills folder, the library unless 'agentx config skills-folder' names another.\n" +
			"It is placed into every enabled configuration,\n" +
			"as an install places a skill, and listed as managed with no upstream.\n\n" +
			"The name must be 1 to 64 lowercase letters, digits and hyphens, with no hyphen at\n" +
			"the start or end and no two in a row.",
		Example: examples(
			"agentx skill new release-notes", "create it and place it in every enabled client",
			"agentx skill new release-notes --description \"Draft release notes\"", "set its description",
		),
		Args: cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			return inv.skillNew(cmd.Context(), args[0], description)
		},
	}
	cmd.Flags().StringVar(&description, "description", "", "what the skill does and when an agent should use it, one line")
	return cmd
}

// descriptionLimit is the longest description the Agent Skills
// frontmatter allows.
const descriptionLimit = 1024

// skillNew creates a hub skill from the template: a branch of
// its own in the store, whose first commit holds the template
// SKILL.md under a directory named after the skill and carries the skill's
// new fork id, laid out as its skill folder, a directory in the library,
// with a placement in every enabled configuration. All of it is one journaled mutation; the commit is written
// before it, and nothing points at it until the journal moves the branch
// there.
func (inv *invocation) skillNew(ctx context.Context, name, description string) error {
	if description == "" {
		description = "Describe what " + name + " does and when an agent should use it."
	} else if len(description) > descriptionLimit || strings.IndexFunc(description, unicode.IsControl) >= 0 {
		return fail(exitUsage, fmt.Sprintf("--description must be one line of at most %d bytes with no control character", descriptionLimit),
			"say in one line what the skill does and when an agent should use it")
	}
	// The name is checked before anything is created, the store
	// included, so that a name agentx refuses leaves the machine as it was.
	if refusal := forkNameRefusal(name); refusal != "" {
		return fail(exitRefused, refusal, "choose a name such as my-skill")
	}
	if err := inv.newSkillRoom(inv.libraryPath(name)); err != nil {
		return err
	}
	gitDir, _, err := gitx.OpenStore(ctx, inv.git, inv.dirs.Home)
	if err != nil {
		return storeFailure(err)
	}
	// The store's info/exclude is brought in line with
	// ignore_system_files before any fork command, so that git applies the
	// list to the new skill folder as the setting says, even in a store
	// created before the setting existed.
	if err := home.SyncExclude(gitDir, inv.systemFilesIgnored()); err != nil {
		return storeFailure(err)
	}
	records, err := inv.listLineage(ctx, gitDir)
	if err != nil {
		return storeFailure(err)
	}
	if err := inv.checkForkName(ctx, records, name, "", "choose another name"); err != nil {
		return err
	}
	w, err := inv.newForkWriter(ctx, gitDir)
	if err != nil {
		return err
	}
	tree, err := inv.git.EditTree(ctx, gitDir, "", []gitx.TreeEdit{{Path: name + "/SKILL.md", Mode: treeid.FileMode, Content: skillTemplate(name, description)}})
	if err != nil {
		return storeFailure(err)
	}
	id := lineage.NewForkID()
	commit, err := w.commit(ctx, tree, nil, forkMessage{subject: creationSubject(name), trailers: lineage.ForkTrailers{ForkID: id}})
	if err != nil {
		return storeFailure(err)
	}
	targets, err := inv.placementTargets(nil)
	if err != nil {
		return err
	}
	var done placements
	err = home.Mutate(inv.dirs.Home, inv.refs(ctx), func() error {
		if err := inv.createFork(ctx, gitDir, name, name, commit, name, targets, &done); err != nil {
			return err
		}
		inv.recordInstalls([]home.Install{home.ForkInstall(name, id)}, nil)
		return nil
	})
	if errors.Is(err, home.ErrMovedBeforeApply) {
		return fail(exitRefused, name+" changed while it was being created, so nothing was changed", "run the command again")
	}
	if err != nil {
		return mutationFailure(err)
	}
	return inv.reportCreated(ctx, name, targets, done)
}

// newSkillRoom refuses a name whose library entry is taken, by anything,
// a symlink that leads nowhere included.
func (inv *invocation) newSkillRoom(libPath string) error {
	state, err := home.State(libPath)
	if err != nil {
		return libraryFailure(inv.dirs.Library, err)
	}
	if !home.IsAbsent(state) {
		return fail(exitRefused, "the library already holds "+quotedPath(libPath),
			"choose another name, or move "+quotedPath(libPath)+" aside")
	}
	return nil
}

// createFork records and applies, under the lock, the creation of a fork
// called name whose branch starts at commit: its branch, its skill
// directory dir laid out from the commit as its skill folder, in the
// default skills folder, see newSkillFolder, and the placements, a copy wherever copy_mode
// records one for the skill called copiesOf, which is the fork itself for
// a new skill and the skill it was forked from for a fork beside it. Every
// input is read again first: the branches, for a name another command took
// meanwhile, and the library entry.
func (inv *invocation) createFork(ctx context.Context, gitDir, name, dir, commit, copiesOf string, targets []placeTarget, done *placements) error {
	records, err := inv.listLineage(ctx, gitDir)
	if err != nil {
		return storeFailure(err)
	}
	if err := takenRefusal(records, name, "", "choose another name"); err != nil {
		return err
	}
	libPath := inv.libraryPath(name)
	if err := inv.newSkillRoom(libPath); err != nil {
		return err
	}
	folder, err := inv.newSkillFolder(name)
	if err != nil {
		return err
	}
	if err := inv.folderRoom(folder, libPath); err != nil {
		return err
	}
	if err := os.MkdirAll(inv.dirs.Library, 0o755); err != nil {
		return libraryFailure(inv.dirs.Library, err)
	}
	// A creation killed before its journal was written left what it staged
	// with nothing to name it, beside the skill folder and in each client
	// directory a copy was staged in.
	sweepStaged(filepath.Dir(folder))
	for _, t := range targets {
		if !t.atLibrary {
			sweepStaged(t.dir)
		}
	}
	edit, err := inv.beginSettings()
	if err != nil {
		return err
	}
	m := home.NewMutation(inv.dirs.Home)
	staged := m.Sibling(folder, "staged")
	fingerprint, err := inv.stageForkContent(ctx, gitDir, commit, dir, staged, "", nil)
	if err != nil {
		os.RemoveAll(staged)
		return storeFailure(err)
	}
	m.Ref(gitDir, lineage.ForkRef(name), "", commit)
	layNewFolder(m, libPath, folder, staged, fingerprint)
	hash, _ := scan.ContentHashAt(staged)
	p := placeable{name: name, hash: hash, stage: func(dest string) error { return copyTreeTo(staged, dest) }}
	*done = placements{}
	for _, t := range edit.placing(targets) {
		inv.stagePlacement(m, p, t, libPath, false, edit.copiesOf(copiesOf), done)
	}
	edit.addCopies(name, done.copies)
	if err := edit.stage(m, inv.dirs.Home); err != nil {
		m.Discard()
		return err
	}
	return m.Apply(inv.refs(ctx))
}

// reportCreated reads the machine again and reports the new skill as an
// install reports one: the library_skill event of what the rescan found, a
// confirmation and one row per configuration it was placed in.
func (inv *invocation) reportCreated(ctx context.Context, name string, targets []placeTarget, done placements) error {
	inventory, err := inv.scan(ctx, lockWait, "", false)
	if err != nil {
		return err
	}
	lib, ok := librarySkill(inv.dirs.Library, name)
	if !ok {
		return fail(exitInternal, "the library holds no "+name+" after creating it", "run 'agentx doctor' and check the library it names")
	}
	sc, err := inv.skillContext(ctx)
	if err != nil {
		return err
	}
	ev := sc.librarySkillEventFor(ctx, inv, inventory, lib, targetIDs(done.placed))
	inv.out.emit(ev)
	out := inv.out
	rows := inv.ownPlacements(name, done.placed, ev.Placements)
	line := "created " + out.paint(heading, name) + " in " + quotedPath(entryFolder(inv.libraryPath(name))) + ": " + out.paint(noteStyle, plural(len(rows), "placement"))
	if n := len(done.skipped); n > 0 {
		line += ", " + out.paint(warnStyle, plural(n, "placement")+" skipped")
	}
	out.done(line)
	inv.printPlacementRows(name, rows)
	inv.printUniversal(ev.Universal)
	inv.noHubRemoteHint(ev)
	inv.summary = "created " + name + " in " + plural(len(done.placed), "configuration")
	if n := len(done.skipped); n > 0 {
		inv.summary += ", " + plural(n, "placement") + " skipped"
	}
	inv.summary += universalClause(ev.Universal)
	return nil
}

// noHubRemoteHint says, in one line, that the skill ev reports, a hub
// skill just created, cannot be published until a hub is set, when none is:
// its source, the hub, is then empty, and names the publish of the skill,
// since a bare publish never publishes it for the first time. skill publish
// refuses it until one is set; nothing else needs one. A run over many
// skills says it once they are done, see publishHintOnce.
func (inv *invocation) noHubRemoteHint(ev librarySkillEvent) {
	if ev.Kind != lineage.KindManaged || ev.Source != "" {
		return
	}
	if inv.publishHintOnce {
		inv.publishHintDue = true
		return
	}
	out := inv.out
	out.print("No hub is set: run ", out.paint(label, "'agentx source add <url> --hub'"), ", then ", out.paint(label, "'"+publishCommand(ev.Name)+"'"), " to publish it.")
}

// plainScalar is a value the template can write as a plain YAML scalar
// and every YAML reader reads back as the same string: it starts with a
// letter, so that no reader takes it for a number or a date, holds none of
// the characters that would start a comment, a mapping or a quoted or
// escaped form, and is not a word YAML reads as something other than a
// string.
var plainScalar = regexp.MustCompile(`^[A-Za-z][^:#"'\\\x60{}\[\]|>&*!%@]*[^:#"'\\\x60{}\[\]|>&*!%@\s]$|^[A-Za-z]$`)

// yamlWords are the plain scalars YAML reads as a boolean or as null.
var yamlWords = map[string]bool{"y": true, "n": true, "yes": true, "no": true, "true": true, "false": true, "on": true, "off": true, "null": true}

// yamlString writes s as a YAML scalar that reads back as the string s: a
// plain scalar when that does, and double-quoted otherwise.
func yamlString(s string) string {
	if plainScalar.MatchString(s) && !yamlWords[strings.ToLower(s)] {
		return s
	}
	return `"` + strings.NewReplacer(`\`, `\\`, `"`, `\"`).Replace(s) + `"`
}

// skillTemplate is the SKILL.md a skill made by skill new starts with: the
// Agent Skills frontmatter, with the name and the description, and a
// heading and a line that asks for the instructions. Both values are
// written so that they read back as strings, which a name such as null or
// 123 would not as a plain scalar.
func skillTemplate(name, description string) []byte {
	return []byte("---\nname: " + yamlString(name) + "\ndescription: " + yamlString(description) + "\n---\n\n# " + name + "\n\n" +
		"Write here the instructions an agent follows when it uses this skill.\n")
}
