package cli

import (
	"strings"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
)

// TestSourcesRefusal is every rule a source entry and the list of them are
// held to, against the entries agentx writes.
func TestSourcesRefusal(t *testing.T) {
	t.Parallel()
	const (
		repo    = "https://github.com/acme/skills"
		checked = "2026-10-02T10:00:00Z"
	)
	tree := home.Source{URL: repo, Access: home.AccessWritable, AccessChecked: checked, DefaultBranch: "main", LastFetched: checked, Added: "2026-10-01T09:00:00.120000000Z"}
	with := func(base home.Source, change func(*home.Source)) []home.Source {
		change(&base)
		return []home.Source{base}
	}
	for _, tc := range []struct {
		name    string
		sources []home.Source
		says    string // "" for a list agentx writes
	}{
		{"what agentx writes", []home.Source{tree}, ""},
		{"two defaults", []home.Source{{URL: repo, Default: true}, {URL: "https://github.com/me/more", Default: true}},
			"both " + repo + " and https://github.com/me/more are marked as the default"},
		{"an address over SSH", with(tree, func(s *home.Source) { s.Address = "ssh://git@github.com/acme/skills" }), ""},
		{"the address of another repository", with(tree, func(s *home.Source) { s.Address = "ssh://git@github.com/acme/other" }),
			repo + " has an address that is not one of that repository"},
		{"an access agentx does not write", with(tree, func(s *home.Source) { s.Access = home.AccessUnknown }), "the access unknown"},
		{"an access check at no time", with(tree, func(s *home.Source) { s.AccessChecked = "yesterday" }), "access checked at yesterday"},
		{"an add at no time", with(tree, func(s *home.Source) { s.Added = "2026-10-01T09:00:00.12+02:00" }), "was added at 2026-10-01T09:00:00.12+02:00"},
		{"an add spelled with a comma", with(tree, func(s *home.Source) { s.Added = "2026-10-01T09:00:00,120000000Z" }), "was added at 2026-10-01T09:00:00,120000000Z"},
		{"an add at a one-digit hour", with(tree, func(s *home.Source) { s.Added = "2026-10-01T9:00:00Z" }), "was added at 2026-10-01T9:00:00Z"},
		{"an add to the second", with(tree, func(s *home.Source) { s.Added = "2026-10-01T09:00:00Z" }), ""},
		{"a default branch git refuses", with(tree, func(s *home.Source) { s.DefaultBranch = "-main" }), "default branch -main, which is not a ref"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got := sourcesRefusal(tc.sources)
			switch {
			case tc.says == "" && got != "":
				t.Errorf("refused what agentx writes: %s", got)
			case tc.says != "" && !strings.Contains(got, tc.says):
				t.Errorf("sourcesRefusal = %q, want it to say %q", got, tc.says)
			}
		})
	}
}
