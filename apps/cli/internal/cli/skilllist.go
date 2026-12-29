package cli

import (
	"context"
	"slices"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
	"github.com/spf13/cobra"
)

func newSkillListCommand(inv *invocation) *cobra.Command {
	return &cobra.Command{
		Use:         "list",
		Short:       "List the library: sources, states and placements",
		Annotations: map[string]string{annotationSection: "skills"},
		Long: "List the skills in the library: each one's kind, state, source and placements.\n" +
			"A skill of this machine has no source yet and reads not published; a fork\n" +
			"names the upstream it came from too. A managed skill reads modified while it\n" +
			"holds edits not yet published; 'agentx skill diff <name>' shows them and\n" +
			"'agentx skill publish <name>' publishes them.",
		Example: examples("agentx skill list", "every skill with its source, state and placements"),
		Args:    cobra.NoArgs,
		RunE:    func(cmd *cobra.Command, args []string) error { return inv.skillList(cmd.Context()) },
	}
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
func (inv *invocation) skillList(ctx context.Context) error {
	inv.forksWarned = true // the warnings after the rows name them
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
			t.add(row(out, ev)...)
		}
		out.render(t, "")
	}
	for _, w := range warnings {
		out.warn(w)
	}
	return nil
}

// row is one line of the human listing: the name, what agentx knows it as,
// how it stands against its base version and whatever else it has drifted
// by, where it is published to, see sourceCell, and how many placements it
// has, one per configuration that sees it.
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
// An update the last check found is said last in the same cell, as update
// available, and a merge an update left pending after it, as merge
// pending: neither is drift, but both are how the skill stands against its
// upstream, which is what the cell is about.
func row(out *writer, ev librarySkillEvent) []cell {
	words := append([]string{ev.State}, ev.Drift...)
	if ev.Candidate != nil {
		words = append(words, updateAvailable)
	}
	if ev.PendingMerge {
		words = append(words, mergePending)
	}
	state := c(strings.Join(words, ", "), okStyle)
	if ev.State == stateModified || len(ev.Drift) > 0 || ev.Candidate != nil || ev.PendingMerge {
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
		sourceCell(ev.LibraryEntry),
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
// to: its source, the URL followed by the directory in it when that is not
// its root, or not published for a skill of this machine, then for a fork
// the upstream it came from. An unmanaged skill is published nowhere. URLs
// and directories are sanitised, since they are not agentx's words.
func sourceCell(e scan.LibraryEntry) cell {
	text, st := sanitised(withSubpath(e.Source, e.Subpath)), plain
	switch {
	case e.Kind == lineage.KindUnmanaged:
		return c("(none)", muted)
	case e.Source == "":
		text, st = "not published", muted
	}
	if e.Upstream != "" {
		text += ", from " + sanitised(withSubpath(e.Upstream, e.UpstreamSubpath))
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
