package gitx

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// CompactSource repacks the repository of a shared source, a partial
// clone that holds its source's tip alone, into one pack of what its refs
// reach, in the isolated environment, and drops the rest. git keeps every
// object of a pack a filtered fetch wrote, reachable or not, even through
// a repack and a prune, so a fetch that moved the tip would otherwise leave
// what the last tip held there for good. pack-objects writes the new pack
// with what the refs reach, blobs the fetches left out allowed to be
// missing, and it is marked as a promisor pack, as a filtered fetch marks
// its own, and as written now: a pack of the same objects already there
// keeps its name and, without that, its old time. Every pack last written before before then goes, its index
// first so that no git starting meanwhile sees it, and a prune drops the
// loose objects a pack holds now, the ones nothing reaches that are older
// than before, and the shallow entries of commits no ref reaches any more.
// A pack or a loose object written since before is kept as it is: one a
// command running now wrote, which no ref holds yet. A pack git was told to
// keep is kept.
func (r *Runner) CompactSource(ctx context.Context, gitDir string, before time.Time) error {
	if _, err := os.Lstat(filepath.Join(gitDir, "objects", "maintenance.lock")); err == nil {
		return ErrMaintenanceRunning
	}
	packDir := filepath.Join(gitDir, "objects", "pack")
	old := packsBefore(packDir, before)
	if len(old) == 0 {
		return nil
	}
	c := call{isolated: true, terminate: true, stdin: strings.NewReader("")}
	out, err := r.run(ctx, c, isolatedArgs(gitDir, []string{"pack-objects", "--revs", "--all", "--missing=allow-promisor", "-q", filepath.Join(packDir, "pack")})...)
	if err != nil {
		return err
	}
	kept := filepath.Join(packDir, "pack-"+strings.TrimSpace(out))
	if err := os.WriteFile(kept+".promisor", nil, 0o644); err != nil {
		return err
	}
	now := time.Now()
	if err := os.Chtimes(kept+".pack", now, now); err != nil {
		return err
	}
	midx, _ := filepath.Glob(filepath.Join(packDir, "multi-pack-index*"))
	for _, f := range midx {
		if err := os.RemoveAll(f); err != nil {
			return err
		}
	}
	for _, pack := range old {
		base := strings.TrimSuffix(pack, ".pack")
		if base == kept {
			continue
		}
		for _, ext := range []string{".idx", ".pack", ".rev", ".bitmap", ".mtimes", ".promisor"} {
			if err := os.Remove(base + ext); err != nil && !os.IsNotExist(err) {
				return err
			}
		}
	}
	return r.maintain(ctx, gitDir, "prune", "--expire="+before.UTC().Format(time.RFC3339))
}

// packsBefore is every pack in packDir last written before before, a pack
// with a .keep file left out.
func packsBefore(packDir string, before time.Time) []string {
	matches, _ := filepath.Glob(filepath.Join(packDir, "*.pack"))
	var old []string
	for _, m := range matches {
		if _, err := os.Lstat(strings.TrimSuffix(m, ".pack") + ".keep"); err == nil {
			continue
		}
		if info, err := os.Stat(m); err == nil && info.Mode().IsRegular() && info.ModTime().Before(before) {
			old = append(old, m)
		}
	}
	return old
}

// PruneExpiry is how old an object nothing refers to has to be before
// PruneObjects drops it: git's own default. A command writes objects
// before it takes agentx's lock and the ref that holds them, so an object
// no ref holds yet may be one a command running now still needs; none runs
// for anything near this long.
const PruneExpiry = "2.weeks.ago"

// PruneObjects repacks the repository at gitDir whole, in the isolated
// environment, and drops every object nothing has referred to for
// PruneExpiry: one repack that keeps what is reachable in one pack and
// what is not, and newer, in a cruft pack, then one prune of the loose
// objects nothing refers to, as git gc does both. It is the cleanup of the
// store, which holds the user's own skills alone, so that what a removed
// skill or a replaced version held leaves the disk.
func (r *Runner) PruneObjects(ctx context.Context, gitDir string) error {
	if err := r.maintain(ctx, gitDir, "repack", "-d", "-l", "--cruft", "--cruft-expiration="+PruneExpiry); err != nil {
		return err
	}
	return r.maintain(ctx, gitDir, "prune", "--expire="+PruneExpiry)
}

// PackRefs gathers the loose refs of the repository at gitDir into its
// packed-refs file, as the pack-refs task of git maintenance does. A git
// older than that task, which answers that it is not a valid task, runs
// git pack-refs --all instead, which is what the task runs. It takes the
// repository's packed-refs lock, so the caller holds agentx's own lock,
// under which every ref write of agentx is made.
func (r *Runner) PackRefs(ctx context.Context, gitDir string) error {
	err := r.maintain(ctx, gitDir, "maintenance", "run", "--task=pack-refs")
	if err != nil && strings.Contains(err.Error(), "not a valid task") {
		err = r.maintain(ctx, gitDir, "pack-refs", "--all")
	}
	return err
}

// ErrMaintenanceRunning is the answer of a maintenance task to a
// repository whose maintenance lock is taken: git would skip the task and
// exit 0 having done nothing, so the task is not run, and is not done.
var ErrMaintenanceRunning = errors.New("git maintenance is already running in the store")

// maintain runs one maintenance git over the repository at gitDir, in the
// isolated environment, unless git maintenance holds the repository's
// maintenance lock, see ErrMaintenanceRunning. A cancelled context stops
// it with SIGTERM, on which git removes the lock files it took: a lock
// left behind by a git killed outright would make every later maintenance
// skip its work, and a packed-refs lock would fail every ref deletion.
func (r *Runner) maintain(ctx context.Context, gitDir string, args ...string) error {
	if _, err := os.Lstat(filepath.Join(gitDir, "objects", "maintenance.lock")); err == nil {
		return ErrMaintenanceRunning
	}
	_, err := r.run(ctx, call{isolated: true, terminate: true}, isolatedArgs(gitDir, args)...)
	return err
}

// LeftLocks are the lock files maintenance takes in the repository at
// gitDir, its maintenance lock and its packed-refs lock, that were last
// modified before before: ones no git still running holds, but a git
// killed outright, which had no chance to remove them, left behind.
func LeftLocks(gitDir string, before time.Time) []string {
	var left []string
	for _, lock := range []string{filepath.Join(gitDir, "objects", "maintenance.lock"), filepath.Join(gitDir, "packed-refs.lock")} {
		if info, err := os.Lstat(lock); err == nil && info.ModTime().Before(before) {
			left = append(left, lock)
		}
	}
	return left
}
