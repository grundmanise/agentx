package scan

import (
	"crypto/sha256"
	"encoding/hex"
	"os"
	"path/filepath"
	"strconv"
	"testing"
)

func TestContentHashCoversFilesOnly(t *testing.T) {
	skill := "---\nname: demo\ndescription: Does a thing.\n---\nBody\n"
	ref := "notes\n"

	want := sha256.New()
	for _, f := range []File{{Path: "SKILL.md", Content: skill}, {Path: "ref/notes.md", Content: ref}} {
		want.Write([]byte(f.Path))
		want.Write([]byte{0})
		want.Write([]byte(strconv.Itoa(len(f.Content))))
		want.Write([]byte{0})
		want.Write([]byte(f.Content))
	}
	wantHex := hex.EncodeToString(want.Sum(nil))

	got := ContentHash([]File{{Path: "ref/notes.md", Content: ref}, {Path: "SKILL.md", Content: skill}})
	if got != wantHex {
		t.Fatalf("ContentHash = %s, want %s", got, wantHex)
	}

	dir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(dir, "ref"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "SKILL.md"), []byte(skill), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "ref", "notes.md"), []byte(ref), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := contentHash(dir, nil, func(string) {}); got != wantHex {
		t.Fatalf("contentHash = %s, want %s", got, wantHex)
	}

	for _, git := range []string{".git", filepath.Join("ref", ".GIT")} {
		if err := os.MkdirAll(filepath.Join(dir, git), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, git, "HEAD"), []byte("ref: refs/heads/main\n"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	if got := contentHash(dir, nil, func(string) {}); got != wantHex {
		t.Fatalf("contentHash with .git folders = %s, want %s", got, wantHex)
	}
}
