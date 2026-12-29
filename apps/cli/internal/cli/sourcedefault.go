package cli

import (
	"context"

	"github.com/spf13/cobra"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
)

func newSourceDefaultCommand(inv *invocation) *cobra.Command {
	var clear bool
	cmd := &cobra.Command{
		Use:         "default [<url|id>]",
		Short:       "Show or pick the source new skills are published to",
		Annotations: map[string]string{annotationSection: "sources"},
		Args:        cobra.MaximumNArgs(1),
		Long: "Show the Default, the source 'agentx skill publish <name>' publishes a new\n" +
			"skill to when --to names no other, or make the source <url|id> the Default.\n" +
			"A machine has one Default at most, and none until you pick it.",
		Example: examples(
			"agentx source default", "show the Default",
			"agentx source default you/skills", "publish new skills to you/skills",
			"agentx source default --clear", "have no Default",
		),
		RunE: func(cmd *cobra.Command, args []string) error {
			switch {
			case clear && len(args) > 0:
				return fail(exitUsage, "--clear takes no source", "")
			case clear:
				return inv.setDefault(cmd.Context(), "")
			case len(args) > 0:
				return inv.setDefault(cmd.Context(), args[0])
			}
			return inv.showDefault()
		},
	}
	cmd.Flags().BoolVar(&clear, "clear", false, "have no Default")
	return cmd
}

func (inv *invocation) showDefault() error {
	s, err := inv.loadSettings()
	if err != nil {
		return err
	}
	entry, ok := s.DefaultSource()
	if !ok {
		inv.out.print("No default source.")
		return nil
	}
	inv.out.emit(entryEvent(entry))
	inv.out.print(shownURL(entry.GitURL()))
	return nil
}

// setDefault makes the source arg names the Default, or with "" leaves
// none.
func (inv *invocation) setDefault(ctx context.Context, arg string) error {
	url := ""
	if arg != "" {
		_, entry, err := inv.findSource(ctx, arg)
		if err != nil {
			return err
		}
		// What git lets this machine do may have changed since it was recorded.
		if entry.Access == home.AccessReadOnly && inv.git.ProbeAccess(ctx, entry.GitURL()).Access == home.AccessReadOnly {
			return fail(exitSource, shownURL(entry.GitURL())+" is read-only for this machine, so it cannot be the default source", "")
		}
		url = entry.URL
	}
	var before, after home.Source
	err := home.Mutate(ctx, inv.dirs.Home, inv.refs(ctx), func() error {
		s, err := inv.loadSettings()
		if err != nil {
			return err
		}
		if url != "" && s.FindSource(url) < 0 {
			return fail(exitNotFound, "no source "+url, "")
		}
		before, _ = s.DefaultSource()
		s.SetDefault(url)
		after, _ = s.DefaultSource()
		return home.SaveSettings(inv.dirs.Home, s)
	})
	if err != nil {
		return err
	}
	if before.URL != "" && before.URL != url {
		before.Default = false
		inv.out.emit(entryEvent(before))
	}
	if url == "" {
		inv.out.done("no source is the default")
		return nil
	}
	inv.out.emit(entryEvent(after))
	inv.out.done(shownURL(url) + " is the default source")
	return nil
}
