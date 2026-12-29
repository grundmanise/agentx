package cli

import (
	"context"
	"errors"
	"strings"

	"github.com/spf13/cobra"

	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
)

func newSkillShowCommand(inv *invocation) *cobra.Command {
	var configuration string
	cmd := &cobra.Command{
		Use:   "show <name>",
		Short: "Read a skill's files, edits, update and history in one run",
		Long: "Read in one run all that this machine holds of a skill: every file with its\n" +
			"content, as 'agentx skill files' reads them; then, for a skill of the library,\n" +
			"its unpublished edits, as 'agentx skill diff <name>' shows them, what its update\n" +
			"would apply, as 'agentx skill diff <name> --update' shows it, and its history,\n" +
			"as 'agentx skill history <name>' lists it. A part the skill does not have is\n" +
			"left out: an unmanaged skill has no edits to compare, a skill with no update\n" +
			"known has none to show, and a skill that is neither of a source nor of the hub\n" +
			"has no history. Nothing is written\n" +
			"and nothing reaches the network.\n\n" +
			"<name> and --configuration are those of 'agentx skill files'. A skill a plugin\n" +
			"provides and a skill of a configuration's own skills directory have files alone.",
		Args: cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			if err := configurationNamed(cmd, configuration); err != nil {
				return err
			}
			return inv.skillShow(cmd.Context(), args[0], configuration)
		},
	}
	configurationFlag(cmd, &configuration)
	return cmd
}

// skillShow reads the skill arg names as skill files reads it and, for a
// skill of the library, runs the three reads that tell the rest of it, each
// as its own command runs it, over one read of the lineage: its unpublished
// edits, see diffOf, what its update would apply, see diffUpdateOf, and its
// history, see historyOf. Each emits its own events and prints its own
// lines, and the result joins their summaries.
//
// A part its command refuses, exit code 6, is one the skill does not have,
// and is left out: an unmanaged skill has no base version, a skill with no
// update known has none, and an unmanaged skill has no history.
// Any other failure is the run's. The files are read under the shared lock
// and the rest without one, as the commands read them.
func (inv *invocation) skillShow(ctx context.Context, arg, configuration string) error {
	read, err := inv.readSkillFiles(ctx, arg, configuration)
	if err != nil {
		return err
	}
	inv.reportSkillFiles(read)
	if !read.library {
		return nil
	}
	gitDir, rec, held, err := inv.hubRecord(ctx, arg)
	if err != nil {
		return err
	}
	summary := []string{inv.summary}
	for _, part := range []func() error{
		func() error { return inv.diffOf(ctx, gitDir, rec, held, arg, "") },
		func() error { return inv.diffUpdateOf(ctx, gitDir, rec, held, arg) },
		func() error { return inv.historyOf(ctx, gitDir, rec, held, arg, false) },
		func() error { return inv.pendingConflictOf(ctx, gitDir, rec, arg) },
	} {
		err := part()
		var f *failure
		if errors.As(err, &f) && f.status == exitRefused {
			inv.out.debugf("left out: %s", f.message)
			continue
		}
		if err != nil {
			return err
		}
		summary = append(summary, inv.summary)
	}
	inv.summary = strings.Join(summary, "; ")
	return nil
}

// pendingConflictOf emits the conflict event of the merge pending for the
// skill called name, with the files the update changes that merged with no
// conflict, see mergedFiles, and the content of both versions of every
// file, see withTexts. A skill with no merge pending, or none
// left to resolve, has none, and is refused with exit code 6, as is a
// checkout git cannot read, which skill update reports.
func (inv *invocation) pendingConflictOf(ctx context.Context, gitDir string, rec lineage.Record, name string) error {
	if !inv.mergePending(name) {
		return refuse(exitRefused, name+" has no merge pending", "")
	}
	dir := rec.Import.Dir()
	if rec.Kind == lineage.KindFork {
		var err error
		if dir, _, err = inv.forkDir(ctx, gitDir, rec); err != nil {
			return refuse(exitRefused, "the fork "+name+" cannot be read: "+err.Error(), "")
		}
	}
	path := inv.checkoutPath(name)
	s, err := inv.readPending(ctx, rec, path)
	if err != nil {
		return refuse(exitRefused, "the merge of "+name+" cannot be read: "+err.Error(), "")
	}
	if len(s.unmerged) == 0 {
		return refuse(exitRefused, name+" has no file left to resolve", "")
	}
	files, err := conflictFiles(s.unmerged, dir)
	if err != nil {
		return storeFailure(err)
	}
	m, err := pendingMergeOf(ctx, inv.git, gitDir, rec, s)
	if err != nil {
		return storeFailure(err)
	}
	merged, err := mergedFiles(ctx, inv.git, gitDir, dir, m, files)
	all := append(append([]conflictFile{}, files...), merged...)
	if err == nil {
		err = withTexts(ctx, inv.git, gitDir, all)
	}
	if err != nil {
		return storeFailure(err)
	}
	files, merged = all[:len(files)], all[len(files):]
	ev := conflictOfSkill(name, m, files)
	ev.Merged = merged
	inv.out.emit(ev)
	inv.summary = name + " has " + plural(len(files), "file") + " to resolve"
	return nil
}
