package cli

import (
	"context"
	"slices"
	"sort"
	"strconv"
	"strings"

	"github.com/spf13/cobra"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
)

// publishEvent is what one publish did with one skill.
type publishEvent struct {
	event
	Name    string `json:"name"`
	Outcome string `json:"outcome"`
	Commit  string `json:"commit,omitempty"` // what the source's branch holds now, when the publish knows it
	Source  string `json:"source"`           // the URL of the source the skill is published to
	Branch  string `json:"branch,omitempty"` // the branch of the source the skill was pushed to
}

// The outcomes of a publish, one per skill.
const (
	publishPushed   = "pushed"     // the source's branch now holds the skill's edits
	publishUpToDate = "up to date" // it held them already, or the skill has none
	publishRefused  = "refused"    // see the error
	// publishDeclined is a push the host refused, a hook of the remote's,
	// a protected branch or a rule of the hosting service: the error names
	// its reason.
	publishDeclined = "declined"
	// publishDenied is a push this machine may not make: the host denied its
	// credentials, or none answered without asking.
	publishDenied = "denied"
	// publishMoved is a skill the source changed since it was installed: an
	// update has to take the change in before it can be published. See the
	// error.
	publishMoved = "moved"
)

// phasePublish is the step a publish reports per skill, once the push
// answered or the skill was found to need none.
const phasePublish = "publish"

func newSkillPublishCommand(inv *invocation) *cobra.Command {
	var message, to string
	cmd := &cobra.Command{
		Use:         "publish [<name>...]",
		Short:       "Publish edits to the source",
		Annotations: map[string]string{annotationSection: "updates"},
		Long: "Publish the edits of the skills named to the sources they come from, or with\n" +
			"no name those of every skill of a source this machine can write to. Edits stay\n" +
			"on this machine until you publish them. Each skill goes on its own, as one\n" +
			"commit under your own git identity on the branch of its source, changing its\n" +
			"folder alone; a skill that is refused does not stop the others. -m gives the\n" +
			"message of the commit. Files git ignores are never published. When the source\n" +
			"changed a skill since it was installed, nothing of it is pushed: run\n" +
			"'agentx skill update <name>' first, then publish again. A push the source's host\n" +
			"declines, by a hook or a protected branch, is reported with its reason, never\n" +
			"forced.\n\n" +
			"A skill of this machine, made with 'agentx skill new', fork or import, is\n" +
			"published to the source --to names, or to the Default, see\n" +
			"'agentx source default'. It goes to skills/<name> there, and is a skill of that\n" +
			"source from then on.",
		Example: examples(
			"agentx skill publish pdf", "push the edits of a skill to its source",
			"agentx skill publish pdf triage", "publish two, one commit each",
			"agentx skill publish pdf -m \"Cover reverted PRs\"", "with your own commit message",
			"agentx skill publish", "every edited skill of a source you can write to",
			"agentx skill publish release-notes --to you/skills", "publish a skill of this machine to a source",
		),
		Args: cobra.ArbitraryArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			switch {
			case cmd.Flags().Changed("message") && strings.TrimSpace(message) == "":
				return fail(exitUsage, "-m needs a message", "say what the edits do, or leave -m out for the message agentx writes")
			case cmd.Flags().Changed("to") && to == "":
				return fail(exitUsage, "--to needs a source", "")
			case to != "" && len(args) == 0:
				return fail(exitUsage, "--to needs the skills to publish", "")
			}
			return inv.publish(cmd.Context(), args, to, message)
		},
	}
	cmd.Flags().StringVar(&to, "to", "", "the source to publish skills of this machine to")
	cmd.Flags().StringVarP(&message, "message", "m", "", "the message of the commit that records the edits, in place of the one agentx writes; its first line is the subject")
	return cmd
}

// publish publishes the skills called named, each once and in name order,
// or with none every edited skill of a writable source, see
// editedSkills. Each skill goes on its own: one of a source with its edits,
// see publishEdits, and one of this machine to the source to names or to
// the Default, see publishFirst. A skill that is refused does not stop the
// others, and the run ends with the first one's exit code.
func (inv *invocation) publish(ctx context.Context, named []string, to, message string) error {
	if err := inv.finishJournals(ctx); err != nil {
		return err
	}
	target, picked, err := inv.publishTarget(ctx, to)
	if err != nil {
		return err
	}
	sc, err := inv.skillContext(ctx)
	if err != nil {
		return err
	}
	names := slices.Clone(named)
	if len(named) == 0 {
		if names, err = inv.editedSkills(ctx, sc); err != nil {
			return err
		}
	}
	slices.Sort(names)
	names = slices.Compact(names)
	if len(names) == 0 {
		inv.summary = "no skill has edits to publish"
		inv.out.print("No skill has edits to publish.")
		return nil
	}
	run := refusals{verb: "published", mixed: "run 'agentx skill list' to see the state of each skill, then publish the rest one at a time"}
	for i, name := range names {
		p := inv.publishing(name, message)
		p.step, p.steps = i+1, len(names)
		rec, held := sc.records[name]
		p.rec = rec
		restore := inv.out.about(name)
		switch {
		case !held:
			err = inv.unpublishable(name)
		case rec.Kind != lineage.KindFork && to != "":
			err = fail(exitUsage, sanitised(name)+" is published to "+shownURL(rec.Import.Source)+" already, so it takes no --to", "")
		case rec.Kind != lineage.KindFork:
			err = inv.publishEdits(ctx, p)
		case !picked:
			err = refuse(exitRefused, "no source to publish "+sanitised(name)+" to", "")
		default:
			err = inv.publishFirst(ctx, p, target)
		}
		restore()
		if len(names) == 1 {
			return err
		}
		if err != nil {
			f := inv.publishFailure(err)
			run.add(name, f)
			inv.out.skillFailed(name, f)
		}
	}
	done := len(names) - len(run.broken)
	inv.summary = "published " + strconv.Itoa(done) + " of " + plural(len(names), "skill")
	if f := run.failure(len(names), done); f != nil {
		f.status = run.broken[0].fail.status
		return f
	}
	return nil
}

// editedSkills are the names of the library's skills of a source this
// machine can write to that hold edits.
func (inv *invocation) editedSkills(ctx context.Context, sc skillContext) ([]string, error) {
	s, err := inv.loadSettings()
	if err != nil {
		return nil, err
	}
	writable := map[string]bool{}
	for _, entry := range s.Sources {
		writable[entry.URL] = entry.Access == home.AccessWritable
	}
	var names []string
	for _, lib := range librarySkills(inv.dirs.Library) {
		rec := sc.records[lib.Name]
		if rec.Kind == lineage.KindManaged && writable[rec.Import.Source] && !inv.holdsBase(ctx, lib, rec) {
			names = append(names, lib.Name)
		}
	}
	return names, nil
}

// publishCommand is the command line that publishes the skill called name.
func publishCommand(name string) string { return skillCommand("publish", name) }

// unpublishable is the refusal of a named skill that is no branch of the
// store: an unmanaged skill, exit code 6, or one the library does not hold,
// exit code 5.
func (inv *invocation) unpublishable(name string) error {
	if _, held := librarySkill(inv.dirs.Library, name); held {
		return fail(exitRefused, sanitised(name)+" is not managed, so it has no source to publish to",
			"make it a skill of this machine with '"+adoptCommand(name)+"', then publish it")
	}
	return inv.noLibrarySkill(name)
}

// deniedHint is what a push the source's host denied tells the
// user to do first, see gitx.DeniedFix.
func deniedHint(fix gitx.DenialFix) string {
	switch fix {
	case gitx.FixHostKey:
		return "trust the host's SSH key by connecting to it once with ssh, which adds it to known_hosts"
	case gitx.FixAuthorise:
		return "authorise your token or key for the organisation, or allow this machine's IP address"
	}
	return "check that the git credential helper (git config credential.helper) or SSH key you use for it may push there"
}

// reportRecorded emits the library_skill event of every skill of names,
// whose edits the publish recorded, as the machine now has it, after one
// rescan.
func (inv *invocation) reportRecorded(ctx context.Context, names []string) error {
	if len(names) == 0 {
		return nil
	}
	sort.Strings(names)
	inventory, err := inv.scan(ctx, "", false)
	if err != nil {
		return err
	}
	sc, err := inv.skillContext(ctx)
	if err != nil {
		return err
	}
	libs := librarySkills(inv.dirs.Library)
	for _, n := range names {
		if lib, ok := libs[n]; ok {
			inv.out.emit(sc.librarySkillEventFor(ctx, inv, inventory, lib, nil))
		}
	}
	return nil
}
