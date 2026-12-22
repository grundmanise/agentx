package cli

import (
	"os"
	"path/filepath"
	"slices"
	"sort"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
)

// TestServeWatchesEveryFileTheScanReads keeps the one list of what serve
// watches in step with what the scan reads: in every fixture, each file
// or link whose removal changes the inventory is one serve sees change,
// or one of the plugins' own files, which the list names as read but not
// watched. A reader that starts reading a file the list does not name
// fails here.
func TestServeWatchesEveryFileTheScanReads(t *testing.T) {
	t.Parallel()
	// Paths the scan reads that serve does not watch, on purpose.
	unwatched := map[string]string{
		"nested-symlink/elsewhere.txt": "the target of a link out of a skill only changes a warning",
		"symlink-chain/.codex/skills":  "a skills folder that is a link: the folder it leads to is watched, the link is not",
	}
	names := make([]string, 0, len(fixtures))
	for name, f := range fixtures {
		if f.project == "" { // serve scans user scope only
			names = append(names, name)
		}
	}
	sort.Strings(names)
	for _, name := range names {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			f := fixtures[name]
			h := newHarness(t)
			h.agentxInHome()
			h.build(t, f)
			d, err := home.Resolve(h.env)
			if err != nil {
				t.Fatal(err)
			}
			set := (&invocation{env: h.env, dirs: d}).watched()
			content := realPathsBelow(scan.Watched(d).Content)
			before := h.mustRun("--json", "scan").stdout
			paths := slices.Concat(keys(f.files), keys(f.links))
			sort.Strings(paths)
			for _, path := range paths {
				if _, ok := unwatched[name+"/"+path]; ok {
					continue
				}
				full := h.fixturePath(path)
				if set.Sees(full) || content[full] {
					continue
				}
				if err := os.Rename(full, full+".moved"); err != nil {
					t.Fatal(err)
				}
				after := h.mustRun("--json", "scan").stdout
				if err := os.Rename(full+".moved", full); err != nil {
					t.Fatal(err)
				}
				if after != before {
					t.Errorf("the scan reads %s, serve does not watch it: add it to scan.Watched", path)
				}
			}
		})
	}
}

// realPathsBelow are the real paths of every file and folder inside the
// folders in roots, following links, as the scan reads a plugin. A file
// directly in a root, such as a registry of the plugins, is left out: it
// is no plugin's own file.
func realPathsBelow(roots []string) map[string]bool {
	seen := map[string]bool{}
	var walk func(dir string, top bool)
	walk = func(dir string, top bool) {
		entries, err := os.ReadDir(dir)
		if err != nil {
			return
		}
		for _, e := range entries {
			path := filepath.Join(dir, e.Name())
			real, err := filepath.EvalSymlinks(path)
			if err != nil {
				continue
			}
			info, err := os.Stat(real)
			if err != nil || (top && !info.IsDir()) {
				continue
			}
			seen[path] = true
			if seen[real] && real != path {
				continue
			}
			seen[real] = true
			if info.IsDir() {
				walk(real, false)
			}
		}
	}
	for _, root := range roots {
		if real, err := filepath.EvalSymlinks(root); err == nil {
			walk(real, true)
		}
	}
	return seen
}

func keys[V any](m map[string]V) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	return out
}
