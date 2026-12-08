package source

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
)

// TestRemoveRepoOfKeepsARepositoryMadeSince: a run that stamped a
// source's repository removes that repository, and what a git writing into
// it after its removal left, but not a repository an add of the same
// source made since.
func TestRemoveRepoOfKeepsARepositoryMadeSince(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	r := gitx.New(map[string]string{"PATH": os.Getenv("PATH"), "HOME": t.TempDir()}, false, func(string, ...any) {})
	home := t.TempDir()
	const id = "0123456789abcdef"
	open := func() {
		t.Helper()
		if _, err := OpenRepo(ctx, r, home, id); err != nil {
			t.Fatal(err)
		}
	}

	open()
	stamp := RepoStamp(home, id)
	if stamp == nil {
		t.Fatal("no stamp for a repository that is there")
	}
	if err := RemoveRepoOf(home, id, stamp); err != nil {
		t.Fatal(err)
	}
	if HasRepo(home, id) {
		t.Error("the repository the stamp names stayed")
	}

	open()
	stamp = RepoStamp(home, id)
	if err := RemoveRepo(home, id); err != nil {
		t.Fatal(err)
	}
	open()
	if err := RemoveRepoOf(home, id, stamp); err != nil {
		t.Fatal(err)
	}
	if !HasRepo(home, id) {
		t.Error("a repository made after the stamp was removed")
	}

	if err := RemoveRepo(home, id); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(RepoDir(home, id), "refs", "agentx"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := RemoveRepoOf(home, id, stamp); err != nil {
		t.Fatal(err)
	}
	if HasRepo(home, id) {
		t.Error("a folder that holds no HEAD stayed")
	}
}
