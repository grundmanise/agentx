package serve

import (
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"testing"
)

func TestAcceptKeepsTheDirectoriesTheWatchesCover(t *testing.T) {
	t.Parallel()
	flat := []string{"/h/agentx", "/h/agentx/store.git"}
	trees := []string{"/h/agentx/worktrees", "/h/library"}
	tests := []struct {
		dir  string
		want bool
	}{
		{"/h/agentx", true},
		{"/h/agentx/store.git", true},
		{"/h/agentx/store.git/refs", false},
		{"/h/agentx/mutations", false},
		{"/h/library", true},
		{"/h/library/commit", true},
		{"/h/library/commit/scripts", true},
		{"/h/library/.git", false},
		{"/h/library/commit/node_modules/x", false},
		{"/h/library-other", false},
		{"/h", false},
		{"/h/agentx/worktrees/fork/skill", true},
	}
	for _, tt := range tests {
		if got := accept(tt.dir, flat, trees); got != tt.want {
			t.Errorf("accept(%s) = %v, want %v", tt.dir, got, tt.want)
		}
	}
}

func TestShallowAcceptKeepsTheLevelsItWatches(t *testing.T) {
	t.Parallel()
	shallow := []Shallow{{Dir: "/h/.codex/plugins/cache", Depth: 2}, {Dir: "/h/.cursor/plugins/local"}}
	tests := []struct {
		dir  string
		want bool
	}{
		{"/h/.codex/plugins/cache", true},
		{"/h/.codex/plugins/cache/acme/formatter", true},
		{"/h/.codex/plugins/cache/acme/formatter/1.0.0", false},
		{"/h/.codex/plugins/cache/.tmp", false},
		{"/h/.codex/plugins", false},
		{"/h/.cursor/plugins/local", true},
		{"/h/.cursor/plugins/local/lint", false},
	}
	for _, tt := range tests {
		if got := shallowAccept(tt.dir, shallow); got != tt.want {
			t.Errorf("shallowAccept(%s) = %v, want %v", tt.dir, got, tt.want)
		}
	}
}

func TestExtendAddsTheDirectoriesSymlinksLeadOutOfTheTrees(t *testing.T) {
	t.Parallel()
	tmp, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	library, outside := filepath.Join(tmp, "library"), filepath.Join(tmp, "outside")
	for _, dir := range []string{
		filepath.Join(library, "commit", "scripts"),
		filepath.Join(library, ".hidden", "skill"),
		filepath.Join(outside, "sub"),
	} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	for link, target := range map[string]string{
		filepath.Join(library, "linked"):         outside,
		filepath.Join(library, "unhidden"):       filepath.Join(library, ".hidden", "skill"),
		filepath.Join(library, "commit", "self"): filepath.Join(library, "commit"), // a loop, already covered
		filepath.Join(library, "home"):           tmp,                              // a flat directory, watched already
	} {
		if err := os.Symlink(target, link); err != nil {
			t.Fatal(err)
		}
	}
	got := extend([]string{tmp, library}, []string{library})
	want := []string{library, outside, filepath.Join(library, ".hidden", "skill")} // in ReadDir order: linked, then unhidden
	if !reflect.DeepEqual(got, want) {
		t.Errorf("extend = %v, want %v", got, want)
	}
}

// TestWithinWalksADirectoryReachedAgainDeeper covers a directory one
// shallow root reaches with no levels left and another with more: Cursor's
// local plugins linked into its plugin cache. The second walk goes on
// below it.
func TestWithinWalksADirectoryReachedAgainDeeper(t *testing.T) {
	t.Parallel()
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	cache := filepath.Join(root, "cache")
	market := filepath.Join(cache, "market")
	version := filepath.Join(market, "plugin", "1.0.0")
	if err := os.MkdirAll(version, 0o755); err != nil {
		t.Fatal(err)
	}
	seen := map[string]bool{market: true}
	reached := map[string]int{market: 0}
	want := within(cache, 3, []string{market}, seen, reached)
	if !slices.Contains(want, version) {
		t.Errorf("within = %v, want it to hold %s", want, version)
	}
}
