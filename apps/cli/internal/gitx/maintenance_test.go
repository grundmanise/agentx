package gitx

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/grundmanise/agentx/apps/cli/internal/testshim"
)

// TestMaintenanceLeavesNoLockBehind: a maintenance git stopped part way is
// sent SIGTERM, on which git removes its lock files, never SIGKILL; one
// whose maintenance lock is taken is not run, since git would skip its work
// and exit 0; and the locks left are those older than the time asked.
func TestMaintenanceLeavesNoLockBehind(t *testing.T) {
	t.Parallel()
	dir, gitDir := t.TempDir(), t.TempDir()
	started, stopped := filepath.Join(dir, "started"), filepath.Join(dir, "stopped")
	script := "#!/bin/sh\ntrap 'touch " + stopped + "; exit 143' TERM\ntouch " + started + "\nwhile :; do sleep 0.05; done\n"
	testshim.Write(t, filepath.Join(dir, "git"), script)
	r := New(map[string]string{"PATH": dir + string(os.PathListSeparator) + os.Getenv("PATH")}, false, func(string, ...any) {})
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	go func() {
		for {
			if _, err := os.Stat(started); err == nil {
				cancel()
				return
			}
			time.Sleep(10 * time.Millisecond)
		}
	}()
	if err := r.PruneObjects(ctx, gitDir); err == nil {
		t.Fatal("a stopped maintenance answered no error")
	}
	if _, err := os.Stat(stopped); err != nil {
		t.Error("the maintenance git was not stopped with SIGTERM")
	}

	lock := filepath.Join(gitDir, "objects", "maintenance.lock")
	if err := os.MkdirAll(filepath.Dir(lock), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(lock, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(started); err != nil {
		t.Fatal(err)
	}
	if err := r.PackRefs(context.Background(), gitDir); !errors.Is(err, ErrMaintenanceRunning) {
		t.Errorf("err = %v with the maintenance lock taken, want ErrMaintenanceRunning", err)
	}
	if _, err := os.Stat(started); err == nil {
		t.Error("git ran with the maintenance lock taken")
	}

	if left := LeftLocks(gitDir, time.Now().Add(-time.Hour)); len(left) != 0 {
		t.Errorf("a fresh lock is left behind: %v", left)
	}
	old := time.Now().Add(-2 * time.Hour)
	if err := os.Chtimes(lock, old, old); err != nil {
		t.Fatal(err)
	}
	if left := LeftLocks(gitDir, time.Now().Add(-time.Hour)); len(left) != 1 || left[0] != lock {
		t.Errorf("left = %v, want %s", left, lock)
	}
}

// TestCompactSourceKeepsWhatTheTipReaches fetches a source at depth 1 and
// without blobs twice, the tip moved in between, as a source's repository
// is fetched. git keeps every object of those promisor packs through its
// own repack, so the first tip's trees would stay for good; a compaction
// keeps exactly what the refs reach, in one promisor pack, and leaves one
// shallow entry. A pack written since the time given stays as it is.
func TestCompactSourceKeepsWhatTheTipReaches(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	host := func(dir string, args ...string) string {
		t.Helper()
		cmd := exec.Command("git", append([]string{"-C", dir, "-c", "user.name=t", "-c", "user.email=t@t"}, args...)...)
		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("git %v: %v\n%s", args, err, out)
		}
		return strings.TrimSpace(string(out))
	}
	up, repo := t.TempDir(), filepath.Join(t.TempDir(), "src.git")
	host(up, "init", "-q", "-b", "main")
	host(up, "config", "uploadpack.allowFilter", "true")
	commit := func(round int) {
		for i := range 20 {
			dir := filepath.Join(up, "skills", fmt.Sprintf("s%d", i))
			if err := os.MkdirAll(dir, 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(filepath.Join(dir, "SKILL.md"), fmt.Appendf(nil, "%d %d\n", round, i), 0o644); err != nil {
				t.Fatal(err)
			}
		}
		host(up, "add", "-A")
		host(up, "commit", "-q", "-m", fmt.Sprint(round))
	}
	host(t.TempDir(), "init", "-q", "--bare", repo)
	host(repo, "config", "gc.auto", "0")
	host(repo, "config", "maintenance.auto", "false")
	fetch := func() {
		host(repo, "-c", "remote.o.promisor=true", "-c", "remote.o.partialclonefilter=blob:none", "fetch", "-q", "--no-tags", "--depth=1", "--filter=blob:none", "file://"+up, "+main:refs/agentx/sources/x")
	}
	commit(1)
	fetch()
	commit(2)
	fetch()
	inPack := func() int {
		for _, line := range strings.Split(host(repo, "count-objects", "-v"), "\n") {
			if n, ok := strings.CutPrefix(line, "in-pack: "); ok {
				v, _ := strconv.Atoi(n)
				return v
			}
		}
		return -1
	}
	reach := len(strings.Split(host(repo, "rev-list", "--objects", "--all", "--missing=allow-promisor"), "\n"))
	if before := inPack(); before <= reach {
		t.Fatalf("the repository holds %d objects before, want more than the %d its ref reaches", before, reach)
	}
	hourAgo := time.Now().Add(-time.Hour)
	old, _ := filepath.Glob(filepath.Join(repo, "objects", "pack", "*.pack"))
	for _, pack := range old {
		if err := os.Chtimes(pack, hourAgo, hourAgo); err != nil {
			t.Fatal(err)
		}
	}
	r := New(map[string]string{"PATH": os.Getenv("PATH")}, false, func(string, ...any) {})
	if err := r.CompactSource(ctx, repo, time.Now().Add(-time.Minute)); err != nil {
		t.Fatal(err)
	}
	packs, _ := filepath.Glob(filepath.Join(repo, "objects", "pack", "*.pack"))
	if len(packs) != 1 || !exists(strings.TrimSuffix(packs[0], ".pack")+".promisor") {
		t.Fatalf("packs = %v, want one promisor pack", packs)
	}
	if got := inPack(); got != reach {
		t.Errorf("the repository holds %d objects, want the %d its ref reaches", got, reach)
	}
	if shallow, _ := os.ReadFile(filepath.Join(repo, "shallow")); strings.Count(string(shallow), "\n") != 1 {
		t.Errorf("shallow = %q, want the tip alone", shallow)
	}
	host(repo, "fsck", "--connectivity-only", "--no-dangling")

	// A compaction that finds a pack of exactly what the refs reach writes
	// one of the same name, which git leaves as it was: the pack it keeps
	// is still as written now.
	if err := os.Chtimes(packs[0], hourAgo, hourAgo); err != nil {
		t.Fatal(err)
	}
	if err := r.CompactSource(ctx, repo, time.Now().Add(-time.Minute)); err != nil {
		t.Fatal(err)
	}
	if again, _ := filepath.Glob(filepath.Join(repo, "objects", "pack", "*.pack")); !slices.Equal(again, packs) {
		t.Fatalf("packs = %v after compacting a compacted repository, want %v", again, packs)
	} else if info, err := os.Stat(again[0]); err != nil || info.ModTime().Before(time.Now().Add(-time.Minute)) {
		t.Errorf("the pack kept is not marked as written now: %v", err)
	}

	commit(3)
	fetch()
	packs, _ = filepath.Glob(filepath.Join(repo, "objects", "pack", "*.pack"))
	if err := r.CompactSource(ctx, repo, time.Now().Add(-time.Hour)); err != nil {
		t.Fatal(err)
	}
	if now, _ := filepath.Glob(filepath.Join(repo, "objects", "pack", "*.pack")); !slices.Equal(now, packs) {
		t.Errorf("packs = %v after a compaction that finds none old enough, want %v", now, packs)
	}
}

func exists(path string) bool {
	_, err := os.Lstat(path)
	return err == nil
}
