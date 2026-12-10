package scan

import (
	"os"
	"path/filepath"
	"testing"
)

// countReads swaps readFile to count the files a hash reads.
func countReads(t *testing.T) *int {
	t.Helper()
	real := readFile
	t.Cleanup(func() { readFile = real })
	n := new(int)
	readFile = func(name string) ([]byte, error) {
		*n++
		return real(name)
	}
	return n
}

func writeSkill(t *testing.T, dir string, files map[string]string) {
	t.Helper()
	for rel, body := range files {
		p := filepath.Join(dir, rel)
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}

func TestHashCacheReadsOnlyChangedSkills(t *testing.T) {
	dir := t.TempDir()
	writeSkill(t, dir, map[string]string{"SKILL.md": "---\nname: a\n---\n", "ref/b.md": "bbbb"})
	reads := countReads(t)
	cache := NewHashCache(nil)
	warn := func(string) {}

	first := contentHash(dir, cache, warn)
	if *reads != 2 {
		t.Fatalf("first hash read %d files, want 2", *reads)
	}
	if got := contentHash(dir, cache, warn); got != first || *reads != 2 {
		t.Fatalf("unchanged skill: hash %s, %d reads; want %s, 2 reads", got, *reads, first)
	}

	cases := []struct {
		name   string
		change func(t *testing.T)
	}{
		{"edited in place, size and mtime kept", func(t *testing.T) {
			p := filepath.Join(dir, "ref", "b.md")
			info, _ := os.Stat(p)
			if err := os.WriteFile(p, []byte("cccc"), 0o644); err != nil {
				t.Fatal(err)
			}
			if err := os.Chtimes(p, info.ModTime(), info.ModTime()); err != nil {
				t.Fatal(err)
			}
		}},
		{"replaced by another file, size and mtime kept", func(t *testing.T) {
			p := filepath.Join(dir, "ref", "b.md")
			info, _ := os.Stat(p)
			tmp := filepath.Join(t.TempDir(), "b.md")
			if err := os.WriteFile(tmp, []byte("dddd"), 0o644); err != nil {
				t.Fatal(err)
			}
			if err := os.Chtimes(tmp, info.ModTime(), info.ModTime()); err != nil {
				t.Fatal(err)
			}
			if err := os.Rename(tmp, p); err != nil {
				t.Fatal(err)
			}
		}},
		{"file added", func(t *testing.T) { writeSkill(t, dir, map[string]string{"ref/new.md": "x"}) }},
		{"file removed", func(t *testing.T) {
			if err := os.Remove(filepath.Join(dir, "ref", "new.md")); err != nil {
				t.Fatal(err)
			}
		}},
	}
	for _, c := range cases {
		c.change(t)
		want := contentHash(dir, nil, warn)
		if got := contentHash(dir, cache, warn); got != want {
			t.Fatalf("%s: cached hash %s, want %s", c.name, got, want)
		}
	}
}

func TestHashCacheKeepsWhatTheLastScanRead(t *testing.T) {
	root := t.TempDir()
	a, b := filepath.Join(root, "a"), filepath.Join(root, "b")
	writeSkill(t, a, map[string]string{"SKILL.md": "a"})
	writeSkill(t, b, map[string]string{"SKILL.md": "b"})
	warn := func(string) {}

	cache := NewHashCache(nil)
	contentHash(a, cache, warn)
	contentHash(b, cache, warn)
	saved := cache.Marshal()
	if saved == nil {
		t.Fatal("a cache that took two hashes has nothing to write")
	}

	reads := countReads(t)
	loaded := NewHashCache(saved)
	contentHash(a, loaded, warn)
	contentHash(b, loaded, warn)
	if *reads != 0 {
		t.Fatalf("a loaded cache read %d files, want 0", *reads)
	}
	if loaded.Marshal() != nil {
		t.Fatal("a scan that changed nothing has something to write")
	}

	contentHash(a, loaded, warn)
	pruned := NewHashCache(loaded.Marshal())
	contentHash(b, pruned, warn)
	if *reads != 1 {
		t.Fatalf("b, not read by the last scan, read %d files, want 1", *reads)
	}
}

func TestHashCacheIgnoresDataItCannotRead(t *testing.T) {
	dir := t.TempDir()
	writeSkill(t, dir, map[string]string{"SKILL.md": "a"})
	reads := countReads(t)
	contentHash(dir, NewHashCache([]byte("not json")), func(string) {})
	if *reads != 1 {
		t.Fatalf("read %d files, want 1", *reads)
	}
}

func TestHashCacheKeepsNoHashOfAFailedRead(t *testing.T) {
	dir := t.TempDir()
	writeSkill(t, dir, map[string]string{"SKILL.md": "a", "b.md": "b"})
	real := readFile
	t.Cleanup(func() { readFile = real })
	readFile = func(name string) ([]byte, error) {
		if filepath.Base(name) == "b.md" {
			return nil, os.ErrPermission
		}
		return real(name)
	}
	cache := NewHashCache(nil)
	contentHash(dir, cache, func(string) {})
	readFile = real
	if got, want := contentHash(dir, cache, func(string) {}), contentHash(dir, nil, func(string) {}); got != want {
		t.Fatalf("after a failed read the cache gave %s, want %s", got, want)
	}
}

func TestHashCacheTakesNullAsEmpty(t *testing.T) {
	dir := t.TempDir()
	writeSkill(t, dir, map[string]string{"SKILL.md": "a"})
	contentHash(dir, NewHashCache([]byte("null")), func(string) {})
}
