package cli

import (
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
)

// TestServeRunsMaintenance starts serve over a home whose store
// holds an install, has no record of a maintenance and holds a maintenance
// lock a killed git left behind. It removes the lock and runs one off its
// loop, after its inventory: a repack and a prune of the store, which drop
// an object nothing has referred to for two weeks and keep a newer one,
// a repack of the source's repository to what its refs reach, which drops
// its packs older than an hour, then the pack-refs task in the store, and
// never git
// maintenance start. When a run is due is maintenanceDue's, see
// TestMaintenanceIsDueOnceADay; every other serve of the tests finds a
// fresh record and runs none. Its startup_done comes once the run is
// recorded.
func TestServeRunsMaintenance(t *testing.T) {
	t.Parallel()
	h, s := installHarness(t)
	h.mustRun("skill", "add", s.url, "--name", "alpha")
	h.maintain = true
	// The wrapper logs each git maintenance alone, in one write, so that
	// gits run at once beside it never share its line.
	log := filepath.Join(t.TempDir(), "maintenance")
	real, err := exec.LookPath("git")
	if err != nil {
		t.Fatal(err)
	}
	stubGit(t, h, "#!/bin/sh\n"+hostPATH()+`case " $* " in *" maintenance "*|*" repack "*|*" prune "*|*" pack-objects "*)
  line=; dir=
  for a; do
    if [ -n "$dir" ]; then line="$line $a"; fi
    case "$a" in --git-dir=*) dir="${a#--git-dir=}"; line=$(basename "$dir") ;; esac
  done
  echo "$line" >> `+log+` ;;
esac
exec `+real+` "$@"
`)
	// Two objects nothing refers to: one written three weeks ago, which
	// maintenance drops, and one written now, which it keeps, as it keeps
	// what a command running meanwhile wrote before taking its ref.
	blob := func(content string) string {
		path := filepath.Join(t.TempDir(), "blob")
		writeFile(t, path, content)
		return strings.TrimSpace(h.storeGit("hash-object", "-w", path))
	}
	stale, fresh := blob("stale\n"), blob("fresh\n")
	weeksAgo := time.Now().Add(-21 * 24 * time.Hour)
	if err := os.Chtimes(filepath.Join(gitx.StorePath(h.agentx), "objects", stale[:2], stale[2:]), weeksAgo, weeksAgo); err != nil {
		t.Fatal(err)
	}
	// A lock a killed maintenance left behind would make git skip its
	// work; one an hour old is no running git's, and serve removes it.
	lock := filepath.Join(gitx.StorePath(h.agentx), "objects", "maintenance.lock")
	writeFile(t, lock, "")
	left := time.Now().Add(-2 * time.Hour)
	if err := os.Chtimes(lock, left, left); err != nil {
		t.Fatal(err)
	}
	repoDir := source.RepoDir(h.agentx, source.ID(s.url))
	packs, _ := filepath.Glob(filepath.Join(repoDir, "objects", "pack", "*.pack"))
	if len(packs) == 0 {
		t.Fatal("the source's repository holds no pack")
	}
	for _, pack := range packs {
		if err := os.Chtimes(pack, left, left); err != nil {
			t.Fatal(err)
		}
	}
	since := time.Now()
	p := h.serve(t, "--json")
	p.startedUp()
	if last, ok := home.Maintained(h.agentx); !ok || last.Before(since.Truncate(time.Second)) {
		t.Errorf("startup_done came before the maintenance recorded its run: maintained %v, %v", last, ok)
	}
	equal(t, "exit", p.close(), 0)
	if lexists(lock) {
		t.Error("the lock a killed maintenance left behind is still there")
	}
	b, _ := os.ReadFile(log)
	logged := strings.ReplaceAll(string(b), filepath.Join(repoDir, "objects", "pack", "pack"), "<pack>")
	logged = regexp.MustCompile(`--expire=\d{4}-\d\d-\d\dT\S+`).ReplaceAllString(logged, "--expire=<an hour ago>")
	repo := source.ID(s.url) + ".git"
	equal(t, "maintenance", strings.TrimSuffix(logged, "\n"), strings.Join([]string{
		"store.git repack -d -l --cruft --cruft-expiration=2.weeks.ago",
		"store.git prune --expire=2.weeks.ago",
		repo + " pack-objects --revs --all --missing=allow-promisor -q <pack>",
		repo + " prune --expire=<an hour ago>",
		"store.git maintenance run --task=pack-refs",
	}, "\n"))
	after, _ := filepath.Glob(filepath.Join(repoDir, "objects", "pack", "*.pack"))
	for _, pack := range after {
		if slices.Contains(packs, pack) {
			t.Errorf("a pack of the source's older than an hour is still there: %s", pack)
		}
		if !lexists(strings.TrimSuffix(pack, ".pack") + ".promisor") {
			t.Errorf("a pack of the source's is not marked as a promisor pack: %s", pack)
		}
	}
	if _, err := h.storeGitErr("cat-file", "-e", stale); err == nil {
		t.Error("an object nothing has referred to for three weeks is still in the store")
	}
	h.storeGit("cat-file", "-e", fresh)
}

// TestMaintenanceIsDueOnceADay is when serve maintains the store:
// with no record of a run, or one a day old or more, and, so that a clock
// set back never stops it for good, one in the future.
func TestMaintenanceIsDueOnceADay(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 10, 2, 12, 0, 0, 0, time.UTC)
	for _, tc := range []struct {
		what string
		last time.Time
		ok   bool
		want bool
	}{
		{"no record", time.Time{}, false, true},
		{"an hour old", now.Add(-time.Hour), true, false},
		{"a minute short of a day", now.Add(-maintenanceEvery + time.Minute), true, false},
		{"a day old", now.Add(-maintenanceEvery), true, true},
		{"in the future", now.Add(time.Hour), true, true},
	} {
		if got := maintenanceDue(tc.last, tc.ok, now); got != tc.want {
			t.Errorf("%s: due = %v, want %v", tc.what, got, tc.want)
		}
	}
}
