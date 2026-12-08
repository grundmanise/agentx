package source

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
)

// ReposDir is the directory of agentx home that holds one bare repository
// per shared source, see RepoDir.
func ReposDir(homeDir string) string { return filepath.Join(homeDir, "sources") }

// RepoDir is the repository of the shared source with id: its remote, its
// fetched ref and the objects a fetch brought. A source lives here and not
// in the store, so that the store holds only the user's own skills and the
// hub, and removing a source removes everything it brought. It holds every
// object it reads, so that no cleanup of the store can take one from it.
func RepoDir(homeDir, id string) string { return filepath.Join(ReposDir(homeDir), id+".git") }

// OpenRepo returns the repository of the source with id, creating it when
// it is not there yet: a bare repository with no automatic maintenance,
// built in a temporary
// directory and renamed into place, so that a failure leaves nothing half
// made and two commands creating it at once both end with one. It writes no
// remote, see Configure.
func OpenRepo(ctx context.Context, r *gitx.Runner, homeDir, id string) (string, error) {
	dir := RepoDir(homeDir, id)
	if _, err := os.Stat(dir); err == nil {
		return dir, nil
	} else if !errors.Is(err, fs.ErrNotExist) {
		return "", fmt.Errorf("source repository %s: %w", dir, err)
	}
	if err := os.MkdirAll(filepath.Dir(dir), 0o755); err != nil {
		return "", err
	}
	tmp, err := os.MkdirTemp(filepath.Dir(dir), "."+id+".git.*")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(tmp)
	if err := os.Chmod(tmp, 0o755); err != nil {
		return "", err
	}
	for _, args := range [][]string{
		{"init", "--bare", "--quiet"},
		// No maintenance inside a command: a fetch can start an automatic
		// gc in the background, which would still be writing as the
		// repository is removed or replaced.
		{"config", "gc.auto", "0"},
	} {
		if _, err := r.Isolated(ctx, tmp, args...); err != nil {
			return "", err
		}
	}
	if err := os.Rename(tmp, dir); err != nil {
		if _, statErr := os.Stat(dir); statErr == nil {
			return dir, nil // created meanwhile by another command
		}
		return "", fmt.Errorf("source repository %s: %w", dir, err)
	}
	return dir, nil
}

// RemoveRepo removes the repository of the source with id, and with it
// every object the source brought, then the folder of the repositories
// when it holds no other. A repository that is not there is removed
// already.
func RemoveRepo(homeDir, id string) error {
	if err := os.RemoveAll(RepoDir(homeDir, id)); err != nil {
		return err
	}
	if entries, err := os.ReadDir(ReposDir(homeDir)); err == nil && len(entries) == 0 {
		_ = os.Remove(ReposDir(homeDir))
	}
	return nil
}

// RepoStamp is the repository of the source with id as it is now, for
// RemoveRepoOf to tell it from one made later: its HEAD, which the
// repository's init writes once. nil when there is no repository.
func RepoStamp(homeDir, id string) os.FileInfo {
	info, err := os.Stat(filepath.Join(RepoDir(homeDir, id), "HEAD"))
	if err != nil {
		return nil
	}
	return info
}

// RemoveRepoOf removes the repository of the source with id, as RemoveRepo
// does, when it is the one stamp, see RepoStamp, names, or holds no HEAD,
// as what a git still writing into a removed repository leaves does. A
// whole repository made since, by an add of the same source, stays.
func RemoveRepoOf(homeDir, id string, stamp os.FileInfo) error {
	if now := RepoStamp(homeDir, id); now != nil && (stamp == nil || !os.SameFile(now, stamp) || !now.ModTime().Equal(stamp.ModTime())) {
		return nil
	}
	return RemoveRepo(homeDir, id)
}

// RepoIDs are the ids of the sources whose repository is in agentx home at
// homeDir, whatever the settings name, in no particular order.
func RepoIDs(homeDir string) []string {
	entries, _ := os.ReadDir(ReposDir(homeDir))
	var ids []string
	for _, e := range entries {
		if id, ok := strings.CutSuffix(e.Name(), ".git"); ok && e.IsDir() && IsID(id) {
			ids = append(ids, id)
		}
	}
	return ids
}

// HasRepo reports whether the repository of the source with id is there.
func HasRepo(homeDir, id string) bool {
	_, err := os.Stat(RepoDir(homeDir, id))
	return err == nil
}
