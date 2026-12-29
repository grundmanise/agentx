package cli

import (
	"context"
	"slices"
	"strings"

	"github.com/spf13/cobra"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
)

func newSkillListCommand(inv *invocation) *cobra.Command {
	var remote bool
	cmd := &cobra.Command{
		Use:         "list",
		Short:       "List the library: sources, states and placements",
		Annotations: map[string]string{annotationSection: "skills"},
		Long: "List the skills in the library: each one's kind, state, source (where it is\n" +
			"published to, and for a hub skill forked from a skill of a shared source,\n" +
			"the upstream it came from) and placements. With --remote, fetch the hub\n" +
			"first and list after them the skills it holds that this machine has not\n" +
			"installed; install one with 'agentx skill add --name <name>', or all of them\n" +
			"with 'agentx skill add --all'. A managed skill reads modified while it holds\n" +
			"edits not yet published, whatever its source; 'agentx skill diff <name>' shows\n" +
			"them and 'agentx skill publish <name>' publishes them.",
		Example: examples(
			"agentx skill list", "every skill with its source, state and placements",
			"agentx skill list --remote", "also the hub's skills not installed here",
		),
		Args: cobra.NoArgs,
		RunE: func(cmd *cobra.Command, args []string) error { return inv.skillList(cmd.Context(), remote) },
	}
	cmd.Flags().BoolVar(&remote, "remote", false, "fetch the hub and list the skills it holds that this machine has not installed")
	return cmd
}

// skillList reports the skills of the library: what each one is, where it
// came from and where it is seen from. The lineage comes from the branches
// of the store alone, read in one for-each-ref over both namespaces,
// so what a source holds, and whether its ref is in the store at
// all, changes nothing here. Whether the source is still added does: a
// managed skill whose source has no entry in the settings is listed as
// source removed, which is read from the settings this command reads
// anyway, never written anywhere.
//
// A managed skill whose library directory is gone has no row: there is
// nothing to list, compare or place. It is named in a warning of its own
// after the rows, see absentWarnings, so that a branch the store
// still holds is never silently left out.
//
// With remote, the hub is fetched first, outside the lock, and
// every fork it holds that this machine has no branch of is listed after
// the library's skills as installable, see installableSkills. Nothing else
// in the listing reaches the network.
func (inv *invocation) skillList(ctx context.Context, remote bool) error {
	inv.forksWarned = true // the warnings after the rows name them
	var gitDir string
	var hub home.Source
	if remote {
		dir, entry, name, err := inv.hubRemote(ctx)
		if err != nil {
			return err
		}
		if err := inv.fetchRemote(ctx, dir, name, entry.URL); err != nil {
			return err
		}
		gitDir, hub = dir, entry
	}
	inventory, err := inv.scan(ctx, "", false)
	if err != nil {
		return err
	}
	sc, err := inv.skillContext(ctx)
	if err != nil {
		return err
	}
	skills, warnings := readLibrary(inv.dirs.Library)
	warnings = append(warnings, sc.absentWarnings(inv, skills)...)
	var installable []installableSkillEvent
	if remote {
		var skipped []string
		if installable, skipped, err = inv.installableSkills(ctx, gitDir, hub, sc.records); err != nil {
			return err
		}
		warnings = append(warnings, skipped...)
	}
	events := make([]librarySkillEvent, 0, len(skills))
	for _, lib := range skills {
		events = append(events, sc.librarySkillEventFor(ctx, inv, inventory, lib, nil)) // every placement, not only a command's own
	}
	events = append(events, sc.folderMissingEntries(inv, skills)...)
	slices.SortStableFunc(events, func(a, b librarySkillEvent) int { return strings.Compare(a.Name, b.Name) })
	out := inv.out
	if len(events) == 0 {
		out.print("No skills in the library. Install one with ", out.paint(label, "agentx skill add <source>"), ".")
	} else {
		out.print(out.paint(heading, plural(len(events), "skill")))
		t := &table{}
		for _, ev := range events {
			out.emit(ev)
			t.add(row(out, ev, sc.hub)...)
		}
		out.render(t, "")
	}
	if remote {
		inv.printInstallable(installable)
	}
	for _, w := range warnings {
		out.warn(w)
	}
	return nil
}

// printInstallable reports the skills the hub holds that this
// machine has not installed: one installable_skill event each, and a table
// of them after the library's, with the commands that install them.
func (inv *invocation) printInstallable(installable []installableSkillEvent) {
	out := inv.out
	if len(installable) == 0 {
		out.print("The hub holds no skill this machine has not installed.")
		return
	}
	out.print(out.paint(heading, plural(len(installable), "installable skill")+" on the hub"))
	t := &table{}
	for _, ev := range installable {
		out.emit(ev)
		t.add(installableRow(out, ev)...)
	}
	out.render(t, "")
	out.print("Install one with ", out.paint(label, "agentx skill add --name <name>"), ", or all of them with ", out.paint(label, "agentx skill add --all"), ".")
}

// row is one line of the human listing: the name, what agentx knows it as,
// how it stands against its base version and whatever else it has drifted
// by, where it is published to, see sourceCell, hub being the hub's
// URL, and how many placements it has, one per configuration that sees it.
//
// The name and the source are sanitised: the name of an unmanaged skill
// is the library directory's own, which whoever put it there chose, a
// managed one's came from the source, and the subpath is a directory of the
// source's repository. Without that a directory named across two lines
// would print one skill as two rows. The state, the drift, the kind and the
// count are agentx's own words and are printed as they are. The event above
// carries all of them as they were read.
//
// The drift shares the state's cell, after it, rather than taking a column
// of its own: most skills have none, and a column that is empty on almost
// every row would widen every listing for the sake of a few. Both are said
// in full, so that neither hides the other.
//
// An update the last check found, or what another machine published to
// the hub that a fork lacks, is said last in the same cell, as update
// available, and a merge an update left pending after it, as merge
// pending: neither is drift, but both are how the skill stands against its
// upstream, which is what the cell is about.
func row(out *writer, ev librarySkillEvent, hub string) []cell {
	words := append([]string{ev.State}, ev.Drift...)
	if ev.Candidate != nil || ev.HubAhead != nil {
		words = append(words, updateAvailable)
	}
	if ev.PendingMerge {
		words = append(words, mergePending)
	}
	state := c(strings.Join(words, ", "), okStyle)
	if ev.State == stateModified || len(ev.Drift) > 0 || ev.Candidate != nil || ev.HubAhead != nil || ev.PendingMerge {
		state.style = warnStyle
	}
	switch {
	case ev.FolderMissing:
		state = c(folderMissingState, warnStyle)
	case ev.State == "":
		state = c("-", muted)
	}
	return []cell{
		c("  "+sanitised(ev.Name), heading),
		c(ev.Kind, muted),
		state,
		sourceCell(ev.hubSkill, ev.Source, ev.Subpath, ev.Upstream, ev.UpstreamSubpath, hub),
		c(plural(placedIn(ev.Placements), "placement"), noteStyle),
	}
}

// placedIn counts the configurations among the placements, each once
// however many paths it sees the skill through. A client whose skills
// directory is a symlink to another client's sees a skill placed in both
// twice, and counting paths would give it a placement nobody made for it.
// The clients that see the skill through Universal's placement are not
// counted, as an install does not count them, and the event above still
// carries every path.
func placedIn(places []placementEvent) int {
	return len(placementIDs(places))
}

// sourceCell is the cell of a listing that says where a skill is published
// to, hubSkill being whether it is a hub skill and hub the URL
// of the hub, "" when none is set. A hub skill is published
// to the hub: its URL marked (hub), as source list marks
// it, or hub not set while there is none, then, for a forked
// one, the upstream it came from. Any other skill is published to its
// source, the URL followed by the directory in it when that is not its
// root, and for a published fork its upstream, or to none: an unmanaged skill, or a managed one whose import
// agentx cannot read. URLs and directories are sanitised, since they are
// not agentx's words.
func sourceCell(hubSkill bool, source string, subpath *string, upstream string, upstreamSubpath *string, hub string) cell {
	if !hubSkill {
		if source == "" {
			return c("(none)", muted)
		}
		text := sanitised(withSubpath(source, subpath))
		if upstream != "" {
			text += ", from " + sanitised(withSubpath(upstream, upstreamSubpath))
		}
		return c(text, plain)
	}
	text, st := "hub not set", muted
	if hub != "" {
		text, st = sanitised(hub)+" (hub)", plain
	}
	if upstream != "" {
		text += ", from " + sanitised(withSubpath(upstream, upstreamSubpath))
	}
	return c(text, st)
}

// withSubpath is url followed by the directory subpath names in it, or url
// alone when subpath is nil or names its root.
func withSubpath(url string, subpath *string) string {
	if subpath != nil && *subpath != "" {
		return url + "/" + *subpath
	}
	return url
}
