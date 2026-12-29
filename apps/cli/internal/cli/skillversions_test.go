package cli

import (
	"fmt"
	"os"
	"reflect"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
)

// TestSkillHistoryListsTheVersionsOfASkillOfASource: skill history of a
// managed skill whose source cannot be reached lists the versions its
// library held on this machine, newest first, each with its import commit,
// content hash and the time its branch moved there; the oldest, the one
// skill add installed, is first. skill show lists them too.
func TestSkillHistoryListsTheVersionsOfASkillOfASource(t *testing.T) {
	t.Parallel()
	start := time.Now().Add(-time.Second).Truncate(time.Second)
	h, s, _ := updateHarness(t)
	first := h.ref(lineage.ManagedRef("alpha"))
	newVersion(t, s)
	h.mustRun("skill", "check-updates")
	h.mustRun("skill", "update", "alpha")
	second := h.ref(lineage.ManagedRef("alpha"))
	if second == first {
		t.Fatalf("the update left the branch at %s", first)
	}

	if err := os.Rename(s.gitDir, s.gitDir+".away"); err != nil {
		t.Fatal(err)
	}
	out := h.mustRun("--json", "skill", "history", "alpha")
	contains(t, "stderr", out.stderr, s.url+": git fetch: ")
	events := h.eventsOfType(out.stdout, "skill_version")
	if len(events) != 2 {
		t.Fatalf("%d skill_version events, want 2:\n%s", len(events), out.stdout)
	}
	for i, want := range []struct {
		commit string
		first  bool
	}{{second, false}, {first, true}} {
		ev := events[i]
		equal(t, "the commit", ev["commit"], want.commit)
		equal(t, "first", ev["first"] == true, want.first)
		equal(t, "the content hash", ev["content_hash"], h.trailer(want.commit, lineage.TrailerHash))
		at, err := time.Parse(time.RFC3339, fmt.Sprint(ev["time"]))
		if err != nil || !strings.HasSuffix(fmt.Sprint(ev["time"]), "Z") {
			t.Errorf("event %d: time %v, want RFC 3339 in UTC", i, ev["time"])
		} else if at.After(time.Now()) || (!want.first && at.Before(start)) || (want.first && at.Year() < 2026) {
			t.Errorf("event %d: time %v, want the time of the move", i, ev["time"])
		}
	}
	equal(t, "the result", h.one(out.stdout, "result")["summary"], "alpha has 2 versions")

	shown := h.mustRun("--json", "skill", "show", "alpha")
	equal(t, "skill show's versions", len(h.eventsOfType(shown.stdout, "skill_version")), 2)
	equal(t, "a diff with a version", h.mustRun("skill", "diff", "alpha", "--commit", short(second)).stdout, "alpha matches commit "+short(second)+"\n")
}

// TestSkillHistoryListsTheCommitsOfItsSource: skill history of a skill of a
// source this machine can write to lists the commits of the source that
// changed its folder, newest first, with their authors, dates, subjects and
// files, the installed one marked, and none that changed another folder. A
// later fetch leaves that history whole, so that it is there with the
// source out of reach, and skill diff compares with a commit of it.
func TestSkillHistoryListsTheCommitsOfItsSource(t *testing.T) {
	t.Parallel()
	h, s, first := updateHarness(t)
	second := newVersion(t, s)
	s.write("README.md", "# skills\n")
	s.commit("third version")

	want := func(out outcome, installed string, commits ...string) {
		t.Helper()
		events := h.eventsOfType(out.stdout, "history")
		equal(t, "the commits listed", len(events), len(commits))
		for i, commit := range commits {
			equal(t, "the commit", events[i]["commit"], commit)
			equal(t, "installed", events[i]["installed"] == true, commit == installed)
			equal(t, "the author, date and subject", fmt.Sprint(events[i]["author"], "|", events[i]["time"], "|", events[i]["subject"]),
				s.query("log", "-1", "--format=%an <%ae>|%aI|%s", commit))
		}
	}
	out := h.mustRun("--json", "skill", "history", "alpha")
	want(out, first, second, first)
	files := fmt.Sprint(h.eventsOfType(out.stdout, "history")[0]["files"])
	contains(t, "the files", files, "map[path:new.md status:added]")
	contains(t, "the files", files, "map[path:old.md status:deleted]")
	equal(t, "the result", h.one(out.stdout, "result")["summary"], "alpha has 2 commits")
	out = h.mustRun("skill", "diff", "alpha", "--commit", short(second))
	contains(t, "the diff with a commit not installed", out.stdout, "+a file the update deletes")

	s.write("skills/alpha-dir/new.md", "a fourth\n")
	fourth := s.commit("fourth version")
	h.mustRun("skill", "check-updates")
	h.mustRun("skill", "update", "alpha")
	if err := os.Rename(s.gitDir, s.gitDir+".away"); err != nil {
		t.Fatal(err)
	}
	shown := h.mustRun("--json", "skill", "show", "alpha")
	out = h.mustRun("--json", "skill", "history", "alpha")
	if err := os.Rename(s.gitDir+".away", s.gitDir); err != nil {
		t.Fatal(err)
	}
	want(shown, fourth, fourth, second, first)
	want(out, fourth, fourth, second, first)
}

// TestParseVersionLog reads git log -g's output for the versions of a
// managed skill, and distinctVersions folds two entries in a row at one
// commit into the older.
func TestParseVersionLog(t *testing.T) {
	t.Parallel()
	entry := func(id string, epoch int, body string) string {
		return "\x01" + id + "\x00managed/a@{" + strconv.Itoa(epoch) + "}\x00" + body + "\x00"
	}
	out := entry("c", 30, "c\n") + "\n" + entry("b", 20, "b\n") + "\n" + entry("b", 15, "b\n") + "\n" + entry("a", 10, "a\n") + "\n"
	got, err := parseVersionLog(out)
	if err != nil {
		t.Fatal(err)
	}
	var ids []string
	var times []int64
	for _, e := range distinctVersions(got) {
		ids, times = append(ids, e.commit), append(times, e.at.Unix())
	}
	if !reflect.DeepEqual(ids, []string{"c", "b", "a"}) || !reflect.DeepEqual(times, []int64{30, 15, 10}) {
		t.Errorf("versions %v at %v", ids, times)
	}
	if _, err := parseVersionLog("\x01c\x00managed/a@{now}\x00c\n\x00"); err == nil {
		t.Error("a selector with no epoch was read")
	}
}
