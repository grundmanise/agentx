package cli

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
)

// checkHarness is a harness with one configuration and a source of two
// skills, alpha and beta, both installed from its first commit. The source
// has moved on from nothing yet, so a check finds no update until a test
// commits one.
func checkHarness(t *testing.T) (*harness, *sourceRepo, string) {
	t.Helper()
	h, s, ids := checkHome.copy(t)
	return h, s, ids[0]
}

// checkHome is the home checkHarness hands out; its id is the first commit.
var checkHome = &fixtureHome{
	source: "skills",
	dirs:   []string{".claude"},
	build: func(h *harness, s *sourceRepo) []string {
		s.skill("skills/alpha", "alpha", "The first skill", map[string]string{"notes.md": "alpha notes\n"})
		s.skill("skills/beta", "beta", "The second skill", nil)
		first := s.commit("first version")
		h.mustRun("source", "add", s.url)
		h.mustRun("skill", "add", s.url, "--all")
		return []string{first}
	},
}

// updateOf is the one update_available event of the named skill in a run,
// failing the test when there is not exactly one.
func (h *harness) updateOf(text, name string) jsonEvent {
	h.t.Helper()
	var found []jsonEvent
	for _, e := range h.eventsOfType(text, "update_available") {
		if e["name"] == name {
			found = append(found, e)
		}
	}
	if len(found) != 1 {
		h.t.Fatalf("%d update_available events for %s, want 1:\n%s", len(found), name, text)
	}
	return found[0]
}

// files is the files of an update_available event as "<status> <path>".
func files(e jsonEvent) string {
	var out []string
	for _, f := range e["files"].([]any) {
		m := f.(map[string]any)
		out = append(out, m["status"].(string)+" "+m["path"].(string))
	}
	return strings.Join(out, ", ")
}

// ref is what a ref of the store holds, "" when it does not exist,
// read with plain git.
func (h *harness) ref(name string) string {
	h.t.Helper()
	return h.storeGit("for-each-ref", "--format=%(objectname)", name)
}

// refLines is every ref of the store with what it holds, one
// "<ref> <object>" line each, read with plain git in one for-each-ref; a
// home with no store holds none, which is read with no git at all.
func (h *harness) refLines() string {
	h.t.Helper()
	if _, err := os.Stat(gitx.StorePath(h.agentx)); err != nil {
		return ""
	}
	return h.storeGit("for-each-ref", "--format=%(refname) %(objectname)")
}

// refMap is refLines by ref, for a test that reads several refs at one
// point: one git process for all of them, where ref is one each. A ref the
// store does not hold reads "", as ref reads it.
func (h *harness) refMap() map[string]string {
	h.t.Helper()
	refs := map[string]string{}
	for _, line := range strings.Split(h.refLines(), "\n") {
		if name, id, ok := strings.Cut(line, " "); ok {
			refs[name] = id
		}
	}
	return refs
}

// TestSkillCheckReportsAnUpdateAndPinsIt is the check on a machine with two
// sources, one of which cannot be reached. The reachable one is fetched,
// compared and recorded: its changed skill is reported with the files the
// newer version changes, relative to the skill's directory, and pinned
// under its candidate ref, which a second invocation reads back with plain
// git; the skill beside it is current and gets no candidate. The other
// source is one warning naming it and the skill it left unchecked, and the
// run exits with its code. The reachable source's last_fetched is
// rewritten and the other's is left as it was, and the inventory says when
// the check ended. The library is not touched.
func TestSkillCheckReportsAnUpdateAndPinsIt(t *testing.T) {
	t.Parallel()
	h, s, _ := checkHarness(t)
	other := h.newSourceRepo("other", true)
	other.skill("gamma", "gamma", "A skill of the other source", nil)
	other.commit("gamma")
	h.mustRun("skill", "add", other.url)
	base := h.listed("alpha")

	s.skill("skills/alpha", "alpha", "The first skill", map[string]string{"notes.md": "alpha notes, revised\n", "extra.md": "new\n"})
	second := s.commit("second version")
	if err := os.Rename(other.gitDir, other.gitDir+".gone"); err != nil {
		t.Fatal(err)
	}

	backdate(t, h)
	before := mutationVersion(t, h)
	out := h.run("--json", "skill", "check-updates")
	equal(t, "exit", out.exit, 3)
	// One write for the candidate and last_fetched, which bumps the version
	// file once: that bump is what makes a serve rescan.
	equal(t, "mutations", mutationVersion(t, h), before+1)
	refetched(t, h, s.url)
	equal(t, "last_fetched of the unreachable source", lastFetched(t, h, other.url), backdated)
	progress := h.eventsOfType(out.stdout, "progress")
	equal(t, "progress events", len(progress), 3) // 0 of 2 before the fetches, then one each
	for i, p := range progress {
		equal(t, "phase", p["phase"], "fetch")
		equal(t, "current", p["current"], float64(i))
		equal(t, "total", p["total"], float64(2))
	}
	up := h.updateOf(out.stdout, "alpha")
	equal(t, "kind", up["kind"], "managed")
	equal(t, "source", up["source"], s.url)
	equal(t, "subpath", up["subpath"], "skills/alpha")
	equal(t, "source_hash", up["source_hash"], base["source_hash"])
	equal(t, "files", files(up), "added extra.md, modified notes.md")
	if got := h.eventsOfType(out.stdout, "update_available"); len(got) != 1 {
		t.Errorf("%d update_available events, want alpha's alone:\n%s", len(got), out.stdout)
	}
	errEvent := h.one(out.stdout, "error")
	equal(t, "error code", errEvent["code"], "source")
	contains(t, "error", errEvent["message"].(string), other.url)
	contains(t, "error", errEvent["message"].(string), "not checked: gamma")
	result := h.one(out.stdout, "result")
	equal(t, "ok", result["ok"], false)
	warned := strings.Join(warnings(h, out.stderr), "\n")
	contains(t, "the warning", warned, other.url)
	contains(t, "the warning", warned, "not checked: gamma")

	// Read back by a second invocation, with plain git: the candidate is the
	// import commit of the newer version, parentless and with its three
	// trailers, and beta has none.
	candidate := h.ref(lineage.CandidateRef("alpha"))
	equal(t, "the candidate ref", candidate, up["candidate"])
	body := h.storeGit("cat-file", "commit", candidate)
	if strings.Contains(body, "\nparent ") {
		t.Errorf("the candidate has a parent:\n%s", body)
	}
	for _, trailer := range []string{"Agentx-Source: " + s.url, "Agentx-Path: skills/alpha", "Agentx-Content-Hash: " + up["candidate_hash"].(string)} {
		contains(t, "the candidate", body, trailer)
	}
	equal(t, "beta's candidate", h.ref(lineage.CandidateRef("beta")), "")
	equal(t, "the source ref", h.sourceGit(s.url, "rev-parse", "refs/agentx/sources/"+source.ID(s.url)), second)

	// The check applied nothing: the library holds the version it did, and
	// skill list shows the update beside it.
	listed := h.listed("alpha")
	equal(t, "state", listed["state"], stateCurrent)
	equal(t, "notes", string(readFile(t, filepath.Join(h.library, "alpha", "notes.md"))), "alpha notes\n")
	cand, ok := listed["candidate"].(map[string]any)
	if !ok {
		t.Fatalf("skill list carries no candidate: %v", listed)
	}
	equal(t, "candidate.content_hash", cand["content_hash"], up["candidate_hash"])
	contains(t, "skill list", h.mustRun("skill", "list").stdout, "  alpha  managed  current, update available  ")
	if entry := h.inventoryLibrary("alpha"); entry["candidate"] == nil {
		t.Errorf("the inventory's entry carries no candidate: %v", entry)
	} else {
		equal(t, "the inventory's candidate.content_hash", entry["candidate"].(map[string]any)["content_hash"], up["candidate_hash"])
	}
	checkedAt(t, h.inventory(t))
}

// TestSkillCheckLeavesAnUnreachableSourcesSkillsAsTheyAre: a source that
// cannot be fetched says nothing about what it holds now, so the candidate
// and the upstream-removed marker its skills got from the last check stay
// as they are, and so do the settings: a check whose every fetch failed
// writes nothing at all, not even last_fetched, and bumps no version.
func TestSkillCheckLeavesAnUnreachableSourcesSkillsAsTheyAre(t *testing.T) {
	t.Parallel()
	h, s, _ := checkHarness(t)
	s.skill("skills/alpha", "alpha", "The first skill, revised", nil)
	s.run("rm", "-r", "--quiet", "skills/beta")
	s.commit("alpha revised, beta removed")
	h.mustRun("skill", "check-updates")
	refs := h.refMap()
	candidate, marker := refs[lineage.CandidateRef("alpha")], refs[lineage.UpstreamRemovedRef("beta")]
	if candidate == "" || marker == "" {
		t.Fatalf("candidate %q and marker %q before the source went", candidate, marker)
	}
	settings := string(readFile(t, filepath.Join(h.agentx, "settings.json")))

	s.skill("skills/alpha", "alpha", "The first skill, revised again", nil)
	s.skill("skills/beta", "beta", "The second skill, back", nil)
	s.commit("alpha revised again, beta back")
	if err := os.Rename(s.gitDir, s.gitDir+".gone"); err != nil {
		t.Fatal(err)
	}
	before := mutationVersion(t, h)
	out := h.run("--json", "skill", "check-updates")
	equal(t, "exit", out.exit, 3)
	contains(t, "error", h.one(out.stdout, "error")["message"].(string), "not checked: alpha, beta")
	if got := h.eventsOfType(out.stdout, "update_available"); len(got) != 0 {
		t.Errorf("update_available events from a source that could not be fetched: %v", got)
	}
	refs = h.refMap()
	equal(t, "alpha's candidate", refs[lineage.CandidateRef("alpha")], candidate)
	equal(t, "beta's marker", refs[lineage.UpstreamRemovedRef("beta")], marker)
	equal(t, "the settings", string(readFile(t, filepath.Join(h.agentx, "settings.json"))), settings)
	equal(t, "mutations", mutationVersion(t, h), before)
	equal(t, "beta's drift", drift(h.listed("beta")), "upstream removed")
	if _, ok := h.listed("alpha")["candidate"].(map[string]any); !ok {
		t.Error("alpha lost its candidate")
	}
}

// TestSkillCheckWithSeveralFailures ends a check that could not check
// several things the way a fetch of several sources ends: every failure is
// a warning, the refusal names each one and says the warnings do, and the
// exit code is the one they all agree on, or the source-level one when
// they do not. The hint of a fetch of several sources goes with it only
// when every failure is a source's. What could be checked is pinned all
// the same, and nothing is pinned for a skill whose newer version is
// refused. Every other mix of failures is TestCheckRefusal's, and two
// skills refused TestSkillCheckClearsUpstreamRemovedForAVersionItCannotTake's.
func TestSkillCheckWithSeveralFailures(t *testing.T) {
	t.Parallel()
	// withOther is checkHarness plus a second source, other, holding gamma,
	// installed from it.
	withOther := func(t *testing.T) (*harness, *sourceRepo, *sourceRepo) {
		h, s, _ := checkHarness(t)
		other := h.newSourceRepo("other", true)
		other.skill("gamma", "gamma", "A skill of the other source", nil)
		other.commit("gamma")
		h.mustRun("skill", "add", other.url)
		return h, s, other
	}
	unreachable := func(t *testing.T, s *sourceRepo) {
		if err := os.Rename(s.gitDir, s.gitDir+".gone"); err != nil {
			t.Fatal(err)
		}
	}

	t.Run("a source and a skill", func(t *testing.T) {
		t.Parallel()
		h, s, other := withOther(t)
		s.write("skills/alpha/we\\ird.md", "a backslash in a name\n")
		s.skill("skills/beta", "beta", "The second skill, revised", nil)
		s.commit("alpha breaks, beta moves on")
		unreachable(t, other)
		out := h.run("--json", "skill", "check-updates")
		equal(t, "exit", out.exit, 3)
		e := h.one(out.stdout, "error")
		equal(t, "code", e["code"], "source")
		message := e["message"].(string)
		contains(t, "message", message, other.url+" (gamma)")
		contains(t, "message", message, "alpha")
		// A refused skill is not one a source that cannot be reached
		// explains, so the hint says no more than that the warnings name
		// each failure.
		equal(t, "hint", e["hint"], "the warnings name each failure")
		warned := warnings(h, out.stderr)
		equal(t, "warnings", len(warned), 2)
		var source, skill bool
		for _, w := range warned {
			source = source || strings.Contains(w, other.url) && strings.Contains(w, "not checked: gamma")
			skill = skill || strings.HasPrefix(w, "alpha: ")
		}
		if !source || !skill {
			t.Errorf("the warnings do not name the source and the skill: %q", warned)
		}
		contains(t, "alpha's refusal", strings.Join(warned, "\n"), `we\\ird.md`)
		refs := h.refMap()
		equal(t, "alpha's candidate", refs[lineage.CandidateRef("alpha")], "")
		equal(t, "beta's candidate", refs[lineage.CandidateRef("beta")], h.updateOf(out.stdout, "beta")["candidate"])
		if got := h.eventsOfType(out.stdout, "update_available"); len(got) != 1 {
			t.Errorf("update_available events = %v, want beta's alone", got)
		}
	})

	t.Run("two sources", func(t *testing.T) {
		t.Parallel()
		h, s, other := withOther(t)
		unreachable(t, s)
		unreachable(t, other)
		out := h.run("--json", "skill", "check-updates")
		equal(t, "exit", out.exit, 3)
		e := h.one(out.stdout, "error")
		equal(t, "code", e["code"], "source")
		message := e["message"].(string)
		if !strings.HasPrefix(message, "could not check ") {
			t.Errorf("message = %q", message)
		}
		contains(t, "message", message, s.url+" (alpha, beta)")
		contains(t, "message", message, other.url+" (gamma)")
		equal(t, "hint", e["hint"], "the warnings name each failure; "+refusalHint(exitSource))
		equal(t, "warnings", len(warnings(h, out.stderr)), 2)
	})
}

// TestCheckRefusal is how a check ends for every mix of what it could not
// check. One failure is the refusal that source or skill would end with
// on its own, named. Several name every source with the skills it left
// unchecked and every skill, in the order they failed in, with the code
// they all agree on or the source-level one when they disagree; the hint
// says the warnings name each failure, and adds what a fetch of several
// sources says only when every failure is a source's and the code is one
// such a fetch ends with.
func TestCheckRefusal(t *testing.T) {
	t.Parallel()
	const (
		one, two = "https://example.com/one.git", "https://example.com/two.git"
		warned   = "the warnings name each failure"
	)
	unreachable := func(url string, skills ...string) checkFailure {
		return checkFailure{source: url, fetch: true, skills: skills, f: refuse(exitSource, url+": cannot reach it", "check the network")}
	}
	missing := func(url string, skills ...string) checkFailure {
		return checkFailure{source: url, fetch: true, skills: skills, f: refuse(exitNotFound, url+": no such repository", "check the URL")}
	}
	broken := func(url string, skills ...string) checkFailure {
		return checkFailure{source: url, skills: skills, f: refuse(exitStore, url+": cannot read it", "run 'agentx doctor'")}
	}
	refused := func(name string) checkFailure {
		return checkFailure{source: one, skill: true, skills: []string{name}, f: refuse(exitRefused, "we\\ird.md is no path agentx lays out", "ask the source")}
	}
	for _, c := range []struct {
		name          string
		failures      []checkFailure
		status        status
		message, hint string
	}{
		{"a source", []checkFailure{unreachable(one, "alpha", "beta")}, exitSource,
			"could not check " + one + ": cannot reach it; not checked: alpha, beta", "check the network"},
		{"a skill", []checkFailure{refused("alpha")}, exitRefused,
			"could not check alpha: we\\ird.md is no path agentx lays out", "ask the source"},
		{"two sources that agree", []checkFailure{unreachable(one, "alpha"), unreachable(two, "gamma")}, exitSource,
			"could not check " + one + " (alpha), " + two + " (gamma)", warned + "; " + refusalHint(exitSource)},
		{"two sources not found", []checkFailure{missing(one, "alpha"), missing(two, "gamma")}, exitNotFound,
			"could not check " + one + " (alpha), " + two + " (gamma)", warned + "; " + refusalHint(exitNotFound)},
		{"two sources whose store reads failed", []checkFailure{broken(one, "alpha"), broken(two, "gamma")}, exitStore,
			"could not check " + one + " (alpha), " + two + " (gamma)", warned + "; " + refusalHint(exitStore)},
		{"two sources that disagree", []checkFailure{missing(one, "alpha"), broken(two, "gamma")}, exitSource,
			"could not check " + one + " (alpha), " + two + " (gamma)", warned + "; " + refusalHint(exitSource)},
		{"two skills", []checkFailure{refused("alpha"), refused("beta")}, exitRefused,
			"could not check alpha, beta", warned},
		{"a source and a skill", []checkFailure{unreachable(two, "gamma"), refused("alpha")}, exitSource,
			"could not check " + two + " (gamma), alpha", warned},
		{"a skill and a source that agree on nothing but the code", []checkFailure{refused("alpha"), {source: two, skills: []string{"gamma"}, f: refuse(exitRefused, "no", "")}}, exitRefused,
			"could not check alpha, " + two + " (gamma)", warned},
	} {
		err := checkRefusal(c.failures)
		var f *failure
		if !errors.As(err, &f) {
			t.Fatalf("%s: %v is no refusal", c.name, err)
		}
		equal(t, c.name+": code", f.status, c.status)
		equal(t, c.name+": message", f.message, c.message)
		equal(t, c.name+": hint", f.hint, c.hint)
	}
}

// TestSkillCheckReadsTheUpstreamDirectory covers the two skills whose
// upstream directory is not their library name: one at the root of its
// repository, held under the repository's name, and one whose frontmatter
// names it otherwise than its directory. Each is current until its source
// changes, and its update names every file relative to the skill's own
// directory, in the event and in the diff.
func TestSkillCheckReadsTheUpstreamDirectory(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude"}})
	solo := h.newSourceRepo("solo", true)
	solo.skill("", "solo", "A skill at the root", map[string]string{"notes.md": "solo notes\n"})
	solo.commit("solo")
	tools := h.newSourceRepo("tools", true)
	tools.skill("tools/pdf-tools", "pdf", "Named by its frontmatter", map[string]string{"notes.md": "pdf notes\n"})
	tools.commit("pdf")
	for _, s := range []*sourceRepo{solo, tools} {
		h.mustRun("source", "add", s.url)
		h.mustRun("skill", "add", s.url)
	}
	h.mustRun("skill", "check-updates")

	solo.write("notes.md", "solo notes, revised\n")
	solo.commit("solo revised")
	tools.write("tools/pdf-tools/guide.md", "a guide\n")
	tools.commit("pdf guide")
	out := h.mustRun("--json", "skill", "check-updates")
	equal(t, "solo's files", files(h.updateOf(out.stdout, "solo")), "modified notes.md")
	equal(t, "pdf's files", files(h.updateOf(out.stdout, "pdf")), "added guide.md")
	var paths []string
	for _, name := range []string{"solo", "pdf"} {
		for _, e := range h.eventsOfType(h.mustRun("--json", "skill", "diff", name, "--update").stdout, "diff") {
			paths = append(paths, e["path"].(string))
		}
	}
	equal(t, "the diffs' paths", strings.Join(paths, ", "), "notes.md, guide.md")
}

// TestSkillCheckReadsAHiddenSkillDirectory covers skills installed from a
// directory a whole-source listing skips, a hidden one and node_modules,
// which a source added with that directory as its subpath lists and
// installs. The check finds each of them in its source all the same: it is
// current until its source changes, never upstream removed, and its update
// is reported and pinned like any other skill's.
func TestSkillCheckReadsAHiddenSkillDirectory(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude"}})
	s := h.newSourceRepo("hidden", true)
	s.skill(".hidden/secret", "secret", "Named outright", map[string]string{"notes.md": "n\n"})
	s.skill("node_modules/pkg", "pkg", "A dependency", nil)
	s.commit("first")
	h.mustRun("source", "add", s.url)
	h.mustRun("skill", "add", s.url+"/.hidden")
	h.mustRun("skill", "add", s.url+"/node_modules")

	out := h.mustRun("--json", "skill", "check-updates")
	equal(t, "summary", h.one(out.stdout, "result")["summary"], "checked 2 skills from 1 source: no update available")
	refs := h.refMap()
	for _, name := range []string{"secret", "pkg"} {
		equal(t, name+"'s drift", drift(h.listed(name)), "")
		equal(t, name+"'s marker", refs[lineage.UpstreamRemovedRef(name)], "")
	}

	s.write(".hidden/secret/notes.md", "n2\n")
	s.commit("second")
	out = h.mustRun("--json", "skill", "check-updates")
	up := h.updateOf(out.stdout, "secret")
	equal(t, "subpath", up["subpath"], ".hidden/secret")
	equal(t, "files", files(up), "modified notes.md")
	if got := h.eventsOfType(out.stdout, "update_available"); len(got) != 1 {
		t.Errorf("update_available events = %v, want secret's alone", got)
	}
	refs = h.refMap()
	equal(t, "secret's candidate", refs[lineage.CandidateRef("secret")], up["candidate"])
	equal(t, "pkg's candidate", refs[lineage.CandidateRef("pkg")], "")
	equal(t, "pkg's marker", refs[lineage.UpstreamRemovedRef("pkg")], "")
}

// TestSkillCheckTextOutput is what a person reads: the summary, one line per
// update with the files it changes under it, and how to read one.
func TestSkillCheckTextOutput(t *testing.T) {
	t.Parallel()
	h, s, _ := checkHarness(t)
	out := h.mustRun("skill", "check-updates")
	equal(t, "nothing new", out.stdout, "✓ checked 2 skills from 1 source: no update available\n")

	s.skill("skills/beta", "beta", "The second skill, revised", map[string]string{"docs/usage.md": "use it\n"})
	s.commit("second version")
	out = h.mustRun("skill", "check-updates")
	listed := h.listed("beta")
	from, to := listed["source_hash"].(string), listed["candidate"].(map[string]any)["content_hash"].(string)
	equal(t, "stdout", out.stdout, "✓ checked 2 skills from 1 source: 1 update available\n"+
		"  beta  update available  "+short(from)+" -> "+short(to)+"  2 files\n"+
		"    modified  SKILL.md\n"+
		"    added     docs/usage.md\n"+
		"Apply an update with agentx skill update <name>, or read it first with agentx skill diff <name> --update.\n")
	equal(t, "stderr", out.stderr, "")
}

// TestSkillCheckCandidateIsTheCommitAnInstallWrites: the candidate is
// written through the import an install runs, so installing the version it
// pins, after taking the skill away, writes the very same commit.
func TestSkillCheckCandidateIsTheCommitAnInstallWrites(t *testing.T) {
	t.Parallel()
	h, s, _ := checkHarness(t)
	s.skill("skills/alpha", "alpha", "The first skill, revised", map[string]string{"scripts/run.sh": "#!/bin/sh\n"})
	s.executable("skills/alpha/scripts/run.sh")
	s.commit("second version")
	h.mustRun("skill", "check-updates")
	candidate := h.ref(lineage.CandidateRef("alpha"))
	if candidate == "" {
		t.Fatal("the check pinned no candidate")
	}
	h.mustRun("skill", "remove", "alpha")
	equal(t, "the candidate after the removal", h.ref(lineage.CandidateRef("alpha")), "")
	h.mustRun("skill", "add", s.url, "--name", "alpha")
	equal(t, "the import branch", h.ref(lineage.ManagedRef("alpha")), candidate)
}

// TestSkillCheckMovesTheCandidate: a check that finds a newer version still
// moves the candidate to it, and one that finds nothing new announces the
// update it pinned before, as it is.
func TestSkillCheckMovesTheCandidate(t *testing.T) {
	t.Parallel()
	h, s, _ := checkHarness(t)
	s.skill("skills/alpha", "alpha", "The first skill, revised", nil)
	s.commit("second version")
	out := h.mustRun("--json", "skill", "check-updates")
	c1 := h.updateOf(out.stdout, "alpha")["candidate"]
	equal(t, "the first candidate", h.ref(lineage.CandidateRef("alpha")), c1)

	again := h.mustRun("--json", "skill", "check-updates")
	equal(t, "the candidate announced again", h.updateOf(again.stdout, "alpha")["candidate"], c1)
	equal(t, "the warnings of a check that moved nothing", again.stderr, "")

	s.skill("skills/alpha", "alpha", "The first skill, revised again", nil)
	s.commit("third version")
	out = h.mustRun("--json", "skill", "check-updates")
	up := h.updateOf(out.stdout, "alpha")
	if up["candidate"] == c1 {
		t.Fatalf("the candidate stayed at %v after a newer version", c1)
	}
	equal(t, "the moved candidate", h.ref(lineage.CandidateRef("alpha")), up["candidate"])
}

// TestSkillCheckMarksAndClearsUpstreamRemoved: a directory deleted
// upstream, and one left without its SKILL.md, mark their skills upstream
// removed with a marker ref naming the commit the check fetched, and drop
// the candidate the first had; the skills stay as they are. Once the
// source holds them again the next check clears both markers. A removal
// takes a marker with the skill.
func TestSkillCheckMarksAndClearsUpstreamRemoved(t *testing.T) {
	t.Parallel()
	h, s, _ := checkHarness(t)
	s.skill("skills/gamma", "gamma", "A third skill", map[string]string{"notes.md": "gamma notes\n"})
	s.commit("gamma")
	h.mustRun("skill", "add", s.url, "--name", "gamma", "--fetch")
	s.skill("skills/beta", "beta", "The second skill, revised", nil)
	s.commit("beta revised")
	h.mustRun("skill", "check-updates")
	if h.ref(lineage.CandidateRef("beta")) == "" {
		t.Fatal("no candidate for beta before it was removed upstream")
	}

	s.run("rm", "-r", "--quiet", "skills/beta", "skills/gamma/SKILL.md")
	gone := s.commit("beta and gamma's SKILL.md removed")
	out := h.mustRun("skill", "check-updates")
	contains(t, "stdout", out.stdout, "✓ checked 3 skills from 1 source: no update available, 2 upstream removed\n")
	contains(t, "stdout", out.stdout, "  beta  upstream removed  "+s.url+"/skills/beta at "+short(gone)+"\n")
	refs := h.refMap()
	for _, name := range []string{"beta", "gamma"} {
		equal(t, name+"'s marker", refs[lineage.UpstreamRemovedRef(name)], refs[lineage.ManagedRef(name)])
		listed := h.listed(name)
		equal(t, name+"'s drift", drift(listed), "upstream removed")
		equal(t, name+"'s state", listed["state"], stateCurrent)
		if _, err := os.Stat(filepath.Join(h.library, name, "SKILL.md")); err != nil {
			t.Errorf("%s left the library: %v", name, err)
		}
	}
	equal(t, "beta's candidate", refs[lineage.CandidateRef("beta")], "")
	contains(t, "skill list", h.mustRun("skill", "list").stdout, "  beta   managed  current, upstream removed  ")

	s.skill("skills/beta", "beta", "The second skill", nil)
	s.skill("skills/gamma", "gamma", "A third skill", nil)
	s.commit("both back")
	h.mustRun("skill", "check-updates")
	refs = h.refMap()
	for _, name := range []string{"beta", "gamma"} {
		equal(t, name+"'s marker once it is back", refs[lineage.UpstreamRemovedRef(name)], "")
		equal(t, name+"'s drift once it is back", drift(h.listed(name)), "")
	}

	s.run("rm", "-r", "--quiet", "skills/beta")
	s.commit("beta removed again")
	h.mustRun("skill", "check-updates")
	if h.ref(lineage.UpstreamRemovedRef("beta")) == "" {
		t.Fatal("no marker for beta")
	}
	h.mustRun("skill", "remove", "beta")
	equal(t, "the marker after the removal", h.ref(lineage.UpstreamRemovedRef("beta")), "")
}

// TestSkillCheckFollowsASkillItsSourceMoved: a source moves a skill's
// folder and changes it. The check finds it by its directory name in its
// new folder, reports and pins its update from there and marks nothing
// upstream removed; the update applies, and the skill follows the folder:
// its import commit records the new Agentx-Path, and its install record
// is the one it had, at the new version.
func TestSkillCheckFollowsASkillItsSourceMoved(t *testing.T) {
	t.Parallel()
	h, s, _ := checkHarness(t)
	if err := os.MkdirAll(filepath.Join(s.work, "plugins", "p", "skills"), 0o755); err != nil {
		t.Fatal(err)
	}
	s.run("mv", "skills/alpha", "plugins/p/skills/alpha")
	s.write("plugins/p/skills/alpha/notes.md", "alpha notes, moved\n")
	s.commit("alpha moved into a plugin")

	out := h.mustRun("--json", "skill", "check-updates")
	up := h.updateOf(out.stdout, "alpha")
	equal(t, "the candidate's Agentx-Path", h.trailer(up["candidate"].(string), lineage.TrailerPath), "plugins/p/skills/alpha")
	equal(t, "files", files(up), "modified notes.md")
	equal(t, "summary", h.one(out.stdout, "result")["summary"], "checked 2 skills from 1 source: 1 update available")
	equal(t, "alpha's marker", h.ref(lineage.UpstreamRemovedRef("alpha")), "")

	h.mustRun("skill", "update", "alpha")
	equal(t, "notes", string(readFile(t, filepath.Join(h.library, "alpha", "notes.md"))), "alpha notes, moved\n")
	equal(t, "the import branch", h.ref(lineage.ManagedRef("alpha")), up["candidate"])
	equal(t, "the subpath it follows", h.listed("alpha")["subpath"], "plugins/p/skills/alpha")
	equal(t, "the recorded version", storedInstall(t, h, home.SourceInstall("alpha", s.url, "alpha")).Hash, up["candidate_hash"])
}

// TestSourceSkill finds the skill an import names in a listing: at its
// subpath while a skill is there, among the listing's trees too, else the
// first skill of the listing in a directory of its name, and nothing when
// none is.
func TestSourceSkill(t *testing.T) {
	t.Parallel()
	const url = "https://github.com/example/tools"
	listing := source.Listing{
		Skills: []source.Skill{
			{Subpath: "", Name: "tools", Tree: "t0"},
			{Subpath: "a/pdf", Name: "pdf", Tree: "t1"},
			{Subpath: "b/pdf", Name: "pdf", Tree: "t2"},
			{Subpath: "plugins/p/skills/docx", Name: "word", Tree: "t3"},
		},
		Trees: map[string]string{"": "t0", "a/pdf": "t1", "b/pdf": "t2", "plugins/p/skills/docx": "t3", ".hidden/secret": "t4"},
	}
	for _, tc := range []struct {
		name, path, want string
		found            bool
	}{
		{"at its subpath", "b/pdf", "b/pdf", true},
		{"at its subpath, a directory a listing leaves out", ".hidden/secret", ".hidden/secret", true},
		{"moved, by its directory name", "skills/docx", "plugins/p/skills/docx", true},
		{"moved, the first of two of its name", "skills/pdf", "a/pdf", true},
		{"at the root", "", "", true},
		{"moved from the root into a directory of the repository's name", "x/tools", "", true},
		{"a directory name no skill has", "skills/xlsx", "", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			sk, found := sourceSkill(listing, lineage.Import{Source: url, Path: tc.path})
			if found != tc.found || sk.Subpath != tc.want {
				t.Errorf("sourceSkill(%q) = %q, %v, want %q, %v", tc.path, sk.Subpath, found, tc.want, tc.found)
			}
		})
	}
}

// TestSkillRemoveOfAnAbsentSkillDropsWhatTheCheckLeft: a managed skill
// whose library directory is already gone is removed all the same, and the
// candidate or the upstream-removed marker a check left for it goes with
// it, so that a skill installed under that name later inherits neither.
func TestSkillRemoveOfAnAbsentSkillDropsWhatTheCheckLeft(t *testing.T) {
	t.Parallel()
	h, s, _ := checkHarness(t)
	s.skill("skills/alpha", "alpha", "The first skill, revised", nil)
	s.run("rm", "-r", "--quiet", "skills/beta")
	s.commit("alpha revised, beta removed")
	h.mustRun("skill", "check-updates")
	if refs := h.refMap(); refs[lineage.CandidateRef("alpha")] == "" || refs[lineage.UpstreamRemovedRef("beta")] == "" {
		t.Fatal("no candidate for alpha or no marker for beta before the removals")
	}

	for _, name := range []string{"alpha", "beta"} {
		remove(t, filepath.Join(h.library, name))
		out := h.mustRun("--json", "skill", "remove", name)
		contains(t, name+"'s removal", h.one(out.stdout, "result")["summary"].(string), "which the library no longer held")
	}
	refs := h.refMap()
	for _, name := range []string{"alpha", "beta"} {
		equal(t, name+"'s import branch", refs[lineage.ManagedRef(name)], "")
	}
	equal(t, "alpha's candidate", refs[lineage.CandidateRef("alpha")], "")
	equal(t, "beta's marker", refs[lineage.UpstreamRemovedRef("beta")], "")
	equal(t, "refs under refs/agentx", h.agentxRefs(), "")
}

// TestSkillCheckClearsUpstreamRemovedForAVersionItCannotTake: a skill that
// comes back upstream in a version the check refuses, for an entry agentx
// will not lay out, is held by its source again all the same. The check
// names the skill as one it could not check and clears its marker, and the
// candidate an earlier check pinned for the skill beside it, whose newer
// version it refuses too, stays where it is.
func TestSkillCheckClearsUpstreamRemovedForAVersionItCannotTake(t *testing.T) {
	t.Parallel()
	h, s, _ := checkHarness(t)
	s.skill("skills/alpha", "alpha", "The first skill, revised", nil)
	s.run("rm", "-r", "--quiet", "skills/beta")
	s.commit("alpha revised, beta removed")
	h.mustRun("skill", "check-updates")
	refs := h.refMap()
	candidate, marker := refs[lineage.CandidateRef("alpha")], refs[lineage.UpstreamRemovedRef("beta")]
	if candidate == "" || marker == "" {
		t.Fatalf("candidate %q and marker %q before beta came back", candidate, marker)
	}

	s.skill("skills/beta", "beta", "The second skill", nil)
	for _, name := range []string{"alpha", "beta"} {
		s.write("skills/"+name+"/we\\ird.md", "a backslash in a name\n")
	}
	s.commit("beta back, both with an entry agentx will not lay out")
	out := h.run("--json", "skill", "check-updates")
	equal(t, "exit", out.exit, 6)
	equal(t, "message", h.one(out.stdout, "error")["message"], "could not check alpha, beta")
	warned := warnings(h, out.stderr)
	sort.Strings(warned)
	equal(t, "warnings", len(warned), 2)
	for i, name := range []string{"alpha", "beta"} {
		if !strings.HasPrefix(warned[i], name+": ") || !strings.Contains(warned[i], `we\\ird.md`) {
			t.Errorf("warning %d = %q, want %s's refusal", i, warned[i], name)
		}
	}
	refs = h.refMap()
	equal(t, "beta's marker", refs[lineage.UpstreamRemovedRef("beta")], "")
	equal(t, "beta's drift", drift(h.listed("beta")), "")
	equal(t, "beta's candidate", refs[lineage.CandidateRef("beta")], "")
	equal(t, "alpha's candidate", refs[lineage.CandidateRef("alpha")], candidate)
	if got := h.eventsOfType(out.stdout, "update_available"); len(got) != 0 {
		t.Errorf("update_available events from a check that checked nothing: %v", got)
	}
	if listed := h.mustRun("skill", "list").stdout; strings.Contains(listed, "upstream removed") {
		t.Errorf("skill list still shows upstream removed:\n%s", listed)
	}
}

// TestSkillCheckSkipsARemovedSource: a source removed with source remove is
// not fetched, and the candidate and the marker its skills have stay as
// they are, whatever the source holds by now.
func TestSkillCheckSkipsARemovedSource(t *testing.T) {
	t.Parallel()
	h, s, _ := checkHarness(t)
	s.skill("skills/alpha", "alpha", "The first skill, revised", nil)
	s.run("rm", "-r", "--quiet", "skills/beta")
	s.commit("alpha revised, beta removed")
	h.mustRun("skill", "check-updates")
	refs := h.refMap()
	candidate, marker := refs[lineage.CandidateRef("alpha")], refs[lineage.UpstreamRemovedRef("beta")]
	if candidate == "" || marker == "" {
		t.Fatalf("candidate %q and marker %q before the source was removed", candidate, marker)
	}

	h.mustRun("source", "remove", s.url)
	s.skill("skills/alpha", "alpha", "The first skill, revised again", nil)
	s.skill("skills/beta", "beta", "The second skill", nil)
	s.commit("both changed")
	out := h.mustRun("--verbose", "skill", "check-updates")
	equal(t, "stdout", out.stdout, "Nothing to check: no managed skill comes from a source added on this machine.\n")
	equal(t, "fetches", fetches(out.stderr), 0)
	refs = h.refMap()
	equal(t, "the candidate", refs[lineage.CandidateRef("alpha")], candidate)
	equal(t, "the marker", refs[lineage.UpstreamRemovedRef("beta")], marker)
	equal(t, "alpha's drift", drift(h.listed("alpha")), "source removed")
	equal(t, "beta's drift", drift(h.listed("beta")), "source removed,upstream removed")
}

// TestSkillCheckFindsAForkUpdate: a fork is checked against its base
// version, the import its history names, and not against its own commits,
// so a fork with a commit of its own and an upstream that holds its base
// has no update, and a skill made by skill new, which has no upstream, is
// not checked at all. A newer upstream version is pinned as the fork's
// candidate and reported with kind managed, the upstream it came from,
// the coordinates of its base, no source while no hub is set,
// and the files it changes there, which skill list shows and skill diff
// --update reads back. A fork named otherwise than its upstream is not
// reported as renamed by an update that keeps the upstream's name. Once
// the upstream no longer holds the skill, the fork just has no update: the
// candidate goes, no upstream-removed marker is written and none is
// counted.
func TestSkillCheckFindsAForkUpdate(t *testing.T) {
	t.Parallel()
	h, s, _ := checkHarness(t)
	h.mustRun("skill", "fork", "alpha")
	h.mustRun("skill", "fork", "alpha", "--name", "other")
	writeFile(t, filepath.Join(h.library, "alpha", "notes.md"), "alpha notes, forked\n")
	h.record("alpha")
	h.mustRun("skill", "new", "mine")
	out := h.mustRun("--json", "skill", "check-updates")
	equal(t, "summary of a fork with a commit of its own", h.one(out.stdout, "result")["summary"], "checked 3 skills from 1 source: no update available")

	s.skill("skills/alpha", "alpha", "The first skill, revised", nil)
	s.commit("alpha revised")
	out = h.mustRun("--json", "skill", "check-updates")
	up := h.updateOf(out.stdout, "alpha")
	equal(t, "kind", up["kind"], lineage.KindManaged)
	equal(t, "upstream", up["upstream"], s.url)
	equal(t, "upstream_subpath", up["upstream_subpath"], "skills/alpha")
	for _, key := range []string{"source", "subpath"} {
		if _, ok := up[key]; ok {
			t.Errorf("an update of a skill with no hub to publish to carries a %s: %v", key, up[key])
		}
	}
	equal(t, "files", files(up), "modified SKILL.md")
	equal(t, "the renamed fork's upstream_name", h.updateOf(out.stdout, "other")["upstream_name"], nil)
	equal(t, "the candidate ref", h.ref(lineage.CandidateRef("alpha")), up["candidate"])
	candidate, _ := h.listed("alpha")["candidate"].(map[string]any)
	equal(t, "the listed candidate", candidate["content_hash"], up["candidate_hash"])
	diff := h.mustRun("--json", "skill", "diff", "alpha", "--update")
	equal(t, "the diff of the update", h.one(diff.stdout, "result")["summary"],
		"the update of alpha at "+short(up["candidate_hash"].(string))+" differs from its base version at "+short(up["source_hash"].(string))+" in 1 file")
	refused := h.run("--json", "skill", "diff", "mine", "--update")
	equal(t, "exit of an own skill's update diff", refused.exit, 6)
	equal(t, "message", h.one(refused.stdout, "error")["message"], "mine has no upstream to update from")

	s.run("rm", "-r", "--quiet", "skills/alpha")
	s.commit("alpha removed")
	out = h.mustRun("--json", "skill", "check-updates")
	equal(t, "summary once the upstream removed it", h.one(out.stdout, "result")["summary"], "checked 3 skills from 1 source: no update available")
	refs := h.refMap()
	equal(t, "the candidate once the upstream removed it", refs[lineage.CandidateRef("alpha")], "")
	equal(t, "the marker", refs[lineage.UpstreamRemovedRef("alpha")], "")
}

// TestSkillCheckSkipsASkillWhoseLibraryDirectoryIsGone: a managed skill
// whose library directory was deleted outside agentx has nothing to update,
// so the check leaves it out: no candidate for a newer version, no marker
// once its upstream removes it, and no count. The skill beside it is
// checked as ever.
func TestSkillCheckSkipsASkillWhoseLibraryDirectoryIsGone(t *testing.T) {
	t.Parallel()
	h, s, _ := checkHarness(t)
	if err := os.RemoveAll(filepath.Join(h.library, "beta")); err != nil {
		t.Fatal(err)
	}
	s.skill("skills/alpha", "alpha", "The first skill, revised", nil)
	s.skill("skills/beta", "beta", "The second skill, revised", nil)
	s.commit("both revised")
	out := h.mustRun("--json", "skill", "check-updates")
	equal(t, "summary", h.one(out.stdout, "result")["summary"], "checked 1 skill from 1 source: 1 update available")
	if got := h.eventsOfType(out.stdout, "update_available"); len(got) != 1 {
		t.Errorf("%d update_available events, want alpha's alone:\n%s", len(got), out.stdout)
	}
	h.updateOf(out.stdout, "alpha")
	equal(t, "beta's candidate", h.ref(lineage.CandidateRef("beta")), "")

	s.run("rm", "-r", "--quiet", "skills/beta")
	s.commit("beta removed")
	out = h.mustRun("--json", "skill", "check-updates")
	equal(t, "summary once beta is removed upstream", h.one(out.stdout, "result")["summary"],
		"checked 1 skill from 1 source: 1 update available")
	refs := h.refMap()
	equal(t, "beta's marker", refs[lineage.UpstreamRemovedRef("beta")], "")
	equal(t, "beta's candidate once it is removed upstream", refs[lineage.CandidateRef("beta")], "")
}

// gateImport holds the fast-import that writes a run's import commits. In
// an update check that is the point between the comparison and the locked
// write that records it: the check has decided everything from the lineage
// it read before the network, and has told nobody yet.
func gateImport(t *testing.T, h *harness) (arm func() (reached, release func())) {
	t.Helper()
	return gateGit(t, h, `for arg in "$@"; do
	case "$arg" in
	fast-import) gate=1 ;;
	esac
done`)
}

// gateSourcePublish is gatePublish for one source alone: it holds the
// update-ref that puts a fetch of that source on its ref, and lets the
// fetches of every other source of the run by.
func gateSourcePublish(t *testing.T, h *harness, url string) (arm func() (reached, release func())) {
	t.Helper()
	return gateGit(t, h, `case " $* " in
*" update-ref `+source.Ref(source.ID(url))+` "*) gate=1 ;;
esac`)
}

// TestSkillCheckBesideAFetchOfTheSameSource runs a source fetch and an
// update check of one source at once, as the serve child's check and a
// command the user runs do. The fetch is held after its network and before
// it reads what it staged, while the check fetches the same source, records
// what it found and ends. Each fetch stages on a ref of its own, so the
// check's neither overwrites nor deletes the held one's: both succeed, the
// source ref ends on the commit both fetched and no staging ref is left.
func TestSkillCheckBesideAFetchOfTheSameSource(t *testing.T) {
	t.Parallel()
	h, s, _ := checkHarness(t)
	s.skill("skills/alpha", "alpha", "The first skill, revised", nil)
	second := s.commit("second version")
	// The first read of a staging ref is held, and that one alone: the
	// check's own read of its staging ref goes by while the fetch waits.
	once := filepath.Join(t.TempDir(), "once")
	arm := gateGit(t, h, `sub=
for arg in "$@"; do
	case "$arg" in
	for-each-ref) sub=for-each-ref ;;
	`+source.StagingRefPrefix+`*) [ "$sub" = for-each-ref ] && (set -C; : > `+once+`) 2>/dev/null && gate=1 ;;
	esac
done`)

	reached, release := arm()
	done := make(chan outcome, 1)
	go func() { done <- h.run("--json", "source", "fetch", s.url) }()
	reached()
	check := h.run("--json", "skill", "check-updates")
	release()
	fetch := <-done

	equal(t, "the check's exit", check.exit, 0)
	equal(t, "the fetch's exit", fetch.exit, 0)
	equal(t, "the fetch's warnings", strings.Join(warnings(h, fetch.stderr), "\n"), "")
	refs := h.refMap()
	equal(t, "alpha's candidate", refs[lineage.CandidateRef("alpha")], h.updateOf(check.stdout, "alpha")["candidate"])
	equal(t, "the source ref", h.sourceGit(s.url, "rev-parse", source.Ref(source.ID(s.url))), second)
	equal(t, "staging refs", h.sourceGit(s.url, "for-each-ref", "--format=%(refname)", source.StagingRefPrefix), "")
}

// TestSkillCheckBesideASourceRemoval removes a source while a check is
// fetching it, beside another source. The fetch is held after its network
// and before it reads what it staged, which the removal takes away with
// the source's remote, so the fetch fails. That is no failure of the
// check's: it leaves the skills of a removed source alone, so it warns
// about nothing and exits 0, and the candidate and the marker the source's
// skills got from an earlier check stay as they are. It checks and pins
// the source beside it all the same.
func TestSkillCheckBesideASourceRemoval(t *testing.T) {
	t.Parallel()
	h, s, _ := checkHarness(t)
	other := h.newSourceRepo("other", true)
	other.skill("gamma", "gamma", "A skill of the other source", nil)
	other.commit("gamma")
	h.mustRun("skill", "add", other.url)
	s.skill("skills/alpha", "alpha", "The first skill, revised", nil)
	s.run("rm", "-r", "--quiet", "skills/beta")
	s.commit("alpha revised, beta removed")
	h.mustRun("skill", "check-updates")
	refs := h.refMap()
	candidate, marker := refs[lineage.CandidateRef("alpha")], refs[lineage.UpstreamRemovedRef("beta")]
	if candidate == "" || marker == "" {
		t.Fatalf("candidate %q and marker %q before the source was removed", candidate, marker)
	}
	s.skill("skills/alpha", "alpha", "The first skill, revised again", nil)
	s.commit("alpha revised again")
	other.skill("gamma", "gamma", "A skill of the other source, revised", nil)
	other.commit("gamma revised")

	arm := gateGit(t, h, `sub=
for arg in "$@"; do
	case "$arg" in
	for-each-ref) sub=for-each-ref ;;
	`+source.StagingRefPrefix+`*/`+source.ID(s.url)+`) [ "$sub" = for-each-ref ] && gate=1 ;;
	esac
done`)
	reached, release := arm()
	done := make(chan outcome, 1)
	go func() { done <- h.run("--json", "skill", "check-updates") }()
	reached()
	h.mustRun("source", "remove", s.url)
	release()
	out := <-done

	equal(t, "exit", out.exit, 0)
	equal(t, "warnings", strings.Join(warnings(h, out.stderr), "\n"), "")
	equal(t, "summary", h.one(out.stdout, "result")["summary"], "checked 1 skill from 1 source: 1 update available")
	if got := len(h.eventsOfType(out.stdout, "update_available")); got != 1 {
		t.Errorf("%d update_available events, want gamma's alone:\n%s", got, out.stdout)
	}
	up := h.updateOf(out.stdout, "gamma")
	refs = h.refMap()
	equal(t, "gamma's candidate", refs[lineage.CandidateRef("gamma")], up["candidate"])
	equal(t, "alpha's candidate", refs[lineage.CandidateRef("alpha")], candidate)
	equal(t, "beta's marker", refs[lineage.UpstreamRemovedRef("beta")], marker)
	equal(t, "alpha's drift", drift(h.listed("alpha")), "source removed")
}

// TestSkillCheckBesideTheRemovalOfAnotherSource removes a source while a
// check is fetching another one. The removed source has no managed skill,
// so the check fetches the other alone, and that fetch is held after its
// network and before it reads what it staged while the removal runs. The
// removal takes the staging refs of its own source's fetches alone, so the
// held fetch finds what it staged, and the check pins the update of the
// source that stays, warns about nothing and leaves no staging ref behind.
func TestSkillCheckBesideTheRemovalOfAnotherSource(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude"}})
	s := h.newSourceRepo("skills", true)
	s.skill("skills/alpha", "alpha", "Never installed", nil)
	s.commit("alpha")
	h.mustRun("source", "add", s.url)
	other := h.newSourceRepo("other", true)
	other.skill("gamma", "gamma", "A skill of the other source", nil)
	other.commit("gamma")
	h.mustRun("skill", "add", other.url)
	other.skill("gamma", "gamma", "A skill of the other source, revised", nil)
	other.commit("gamma revised")

	arm := gateGit(t, h, `sub=
for arg in "$@"; do
	case "$arg" in
	for-each-ref) sub=for-each-ref ;;
	`+source.StagingRefPrefix+`*/`+source.ID(other.url)+`) [ "$sub" = for-each-ref ] && gate=1 ;;
	esac
done`)
	reached, release := arm()
	done := make(chan outcome, 1)
	go func() { done <- h.run("--json", "skill", "check-updates") }()
	reached()
	h.mustRun("source", "remove", s.url)
	release()
	out := <-done

	equal(t, "exit", out.exit, 0)
	equal(t, "warnings", strings.Join(warnings(h, out.stderr), "\n"), "")
	equal(t, "summary", h.one(out.stdout, "result")["summary"], "checked 1 skill from 1 source: 1 update available")
	up := h.updateOf(out.stdout, "gamma")
	equal(t, "gamma's candidate", h.ref(lineage.CandidateRef("gamma")), up["candidate"])
	equal(t, "refs under refs/agentx", h.agentxRefs(), lineage.CandidateRef("gamma"))
}

// TestSkillCheckRecordsNothingForWhatChangedMidRun holds a check that found
// updates for alpha and beta after it read the lineage and before it
// writes, changes what it read, and lets it go on. The write reads the
// lineage and the settings again under the lock, and records nothing for a
// skill that is gone, whose branch moved or whose source was removed
// meanwhile: no candidate, no marker, no update_available and no count in
// the summary. The skill nothing happened to is recorded all the same, so
// that a check that recorded nothing at all could not pass.
func TestSkillCheckRecordsNothingForWhatChangedMidRun(t *testing.T) {
	t.Parallel()
	// revised commits a newer version of every skill named.
	revised := func(s *sourceRepo, names ...string) {
		for _, name := range names {
			s.skill("skills/"+name, name, "Revised mid-run", nil)
		}
		s.commit("revised: " + strings.Join(names, ", "))
	}
	// held runs a check parked at the gate arm opens, runs meanwhile while
	// it is, and returns the check's outcome once it is let go.
	held := func(h *harness, arm func() (reached, release func()), meanwhile func()) outcome {
		reached, release := arm()
		done := make(chan outcome, 1)
		go func() { done <- h.run("--json", "skill", "check-updates") }()
		reached()
		meanwhile()
		release()
		return <-done
	}
	// nothingFor fails the test when the check recorded anything for name.
	nothingFor := func(t *testing.T, h *harness, out outcome, name string) {
		t.Helper()
		for _, e := range h.eventsOfType(out.stdout, "update_available") {
			if e["name"] == name {
				t.Errorf("an update_available for %s: %v", name, e)
			}
		}
		refs := h.refMap()
		equal(t, name+"'s candidate", refs[lineage.CandidateRef(name)], "")
		equal(t, name+"'s marker", refs[lineage.UpstreamRemovedRef(name)], "")
	}

	t.Run("the skill is removed", func(t *testing.T) {
		t.Parallel()
		h, s, _ := checkHarness(t)
		revised(s, "alpha", "beta")
		arm := gateImport(t, h)
		out := held(h, arm, func() { equal(t, "remove", h.run("skill", "remove", "alpha").exit, 0) })
		equal(t, "exit", out.exit, 0)
		nothingFor(t, h, out, "alpha")
		equal(t, "beta's candidate", h.ref(lineage.CandidateRef("beta")), h.updateOf(out.stdout, "beta")["candidate"])
		equal(t, "summary", h.one(out.stdout, "result")["summary"], "checked 1 skill from 1 source: 1 update available")
	})

	t.Run("the branch moves", func(t *testing.T) {
		t.Parallel()
		h, s, _ := checkHarness(t)
		revised(s, "alpha")
		h.mustRun("skill", "check-updates")
		refs := h.refMap()
		tip, pinned := refs[lineage.ManagedRef("alpha")], refs[lineage.CandidateRef("alpha")]
		if pinned == "" {
			t.Fatal("no candidate for alpha before the run")
		}
		revised(s, "alpha", "beta")
		arm := gateImport(t, h)
		before := mutationVersion(t, h)
		// An update of alpha lands while the check is held: the branch moves
		// to the version the last check pinned, and the candidate goes.
		out := held(h, arm, func() {
			h.storeGit("update-ref", lineage.ManagedRef("alpha"), pinned, tip)
			h.storeGit("update-ref", "-d", lineage.CandidateRef("alpha"), pinned)
		})
		equal(t, "exit", out.exit, 0)
		nothingFor(t, h, out, "alpha")
		refs = h.refMap()
		equal(t, "alpha's branch", refs[lineage.ManagedRef("alpha")], pinned)
		equal(t, "beta's candidate", refs[lineage.CandidateRef("beta")], h.updateOf(out.stdout, "beta")["candidate"])
		equal(t, "summary", h.one(out.stdout, "result")["summary"], "checked 1 skill from 1 source: 1 update available")
		// The write still carries last_fetched, in one mutation.
		equal(t, "mutations", mutationVersion(t, h), before+1)
	})

	t.Run("the source is removed", func(t *testing.T) {
		t.Parallel()
		h, s, _ := checkHarness(t)
		other := h.newSourceRepo("other", true)
		other.skill("skills/gamma", "gamma", "A skill of the other source", nil)
		other.commit("gamma")
		h.mustRun("skill", "add", other.url)
		revised(s, "alpha", "beta")
		revised(other, "gamma")
		// The fetch of s is held after its network and before it publishes
		// its ref, so the ref is published after the removal took it away.
		arm := gateSourcePublish(t, h, s.url)
		out := held(h, arm, func() { equal(t, "source remove", h.run("source", "remove", s.url).exit, 0) })
		equal(t, "exit", out.exit, 0)
		nothingFor(t, h, out, "alpha")
		nothingFor(t, h, out, "beta")
		gamma := h.updateOf(out.stdout, "gamma")["candidate"]
		equal(t, "gamma's candidate", h.ref(lineage.CandidateRef("gamma")), gamma)
		equal(t, "summary", h.one(out.stdout, "result")["summary"], "checked 1 skill from 1 source: 1 update available")
		// Nothing of the removed source is left: the write took its ref away
		// again, and last_fetched did not bring its entry back.
		equal(t, "refs under refs/agentx", h.agentxRefs(), lineage.CandidateRef("gamma"))
		sources := readSettingsFile(t, h)["sources"].([]any)
		equal(t, "sources", len(sources), 1)
		equal(t, "the source left", sources[0].(map[string]any)["url"], other.url)
	})
}

// TestSkillCheckRefusesAHeldLock: skill check-updates does not wait for the
// lock, at the hold before its network or at its one write. Held before the
// check starts, it refuses before it fetches anything; lost at the write,
// after it wrote the import commit of the newer version, it refuses and
// drops the staging ref that held that commit, so nothing is left for
// doctor to report. Either way it records nothing: no candidate, no marker,
// no last_fetched and no mutation.
func TestSkillCheckRefusesAHeldLock(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name string
		run  func(h *harness) outcome
	}{
		{"held before the check starts", func(h *harness) outcome {
			unlock := holdLock(t, h)
			defer unlock()
			return h.run("--json", "skill", "check-updates")
		}},
		{"lost at the write", func(h *harness) outcome {
			reached, release := gateImport(t, h)()
			done := make(chan outcome, 1)
			go func() { done <- h.run("--json", "skill", "check-updates") }()
			reached()
			unlock := holdLock(t, h)
			defer unlock()
			release()
			return <-done
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			h, s, _ := checkHarness(t)
			s.skill("skills/alpha", "alpha", "The first skill, revised", nil)
			s.commit("second version")
			before := mutationVersion(t, h)
			refs := h.refMap()
			candidate, marker := refs[lineage.CandidateRef("alpha")], refs[lineage.UpstreamRemovedRef("alpha")]
			fetched := lastFetched(t, h, s.url)

			out := tc.run(h)
			equal(t, "exit", out.exit, 7)
			equal(t, "code", h.one(out.stdout, "error")["code"], "locked")
			if got := h.eventsOfType(out.stdout, "update_available"); len(got) != 0 {
				t.Errorf("update_available events: %v", got)
			}
			if tc.name == "held before the check starts" {
				if got := h.eventsOfType(out.stdout, "progress"); len(got) != 0 {
					t.Errorf("progress events of a check that fetched nothing: %v", got)
				}
			}
			refs = h.refMap()
			equal(t, "alpha's candidate", refs[lineage.CandidateRef("alpha")], candidate)
			equal(t, "alpha's marker", refs[lineage.UpstreamRemovedRef("alpha")], marker)
			equal(t, "staging refs of the import", h.storeGit("for-each-ref", "--format=%(refname)", lineage.ImportingPrefix), "")
			equal(t, "mutations", mutationVersion(t, h), before)
			equal(t, "last_fetched", lastFetched(t, h, s.url), fetched)
			rows, _ := doctorRows(t, h.events(h.run("--json", "doctor").stdout))
			equal(t, "doctor's staged_imports", rows["staged_imports"]["status"], "ok")
		})
	}
}

// TestSkillCheckIgnoresWhatAnImportLeavesOut: an import leaves a symlink
// out, so the directory the source holds never has the tree the base
// version has. A check compares what an import would take instead, and
// finds no update for a skill whose symlink is all that differs, on the
// first check and after the symlink itself changes upstream, and drops a
// candidate it finds that no update backs. A real change is an update, and
// the check that pins it says what the update leaves out, once: a check
// that moves nothing says nothing.
func TestSkillCheckIgnoresWhatAnImportLeavesOut(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude"}})
	s := h.newSourceRepo("linked", true)
	s.skill("linked", "linked", "A skill with a symlink", map[string]string{"notes.md": "notes\n"})
	link(t, "notes.md", filepath.Join(s.work, "linked", "link.md"))
	s.commit("with a link")
	h.mustRun("source", "add", s.url)
	h.mustRun("skill", "add", s.url)

	for _, step := range []string{"first check", "after the link moved"} {
		if step == "after the link moved" {
			remove(t, filepath.Join(s.work, "linked", "link.md"))
			link(t, "SKILL.md", filepath.Join(s.work, "linked", "link.md"))
			s.commit("the link moved")
			// A candidate no update backs, which the check drops.
			h.storeGit("update-ref", lineage.CandidateRef("linked"), h.ref(lineage.ManagedRef("linked")))
		}
		out := h.mustRun("--json", "skill", "check-updates")
		if got := h.eventsOfType(out.stdout, "update_available"); len(got) != 0 {
			t.Errorf("%s: an update for a change to a symlink alone: %v", step, got)
		}
		equal(t, step+": the candidate", h.ref(lineage.CandidateRef("linked")), "")
		equal(t, step+": the warnings", strings.Join(warnings(h, out.stderr), "\n"), "")
	}

	writeFile(t, filepath.Join(s.work, "linked", "notes.md"), "notes, revised\n")
	s.commit("revised")
	out := h.mustRun("--json", "skill", "check-updates")
	equal(t, "the files of the update", files(h.updateOf(out.stdout, "linked")), "modified notes.md")
	if h.ref(lineage.CandidateRef("linked")) == "" {
		t.Fatal("no candidate for a real update")
	}
	equal(t, "the warning of the check that pinned it", strings.Join(warnings(h, out.stderr), "\n"),
		"linked/link.md is not a regular file and is left out of the update of linked")
	again := h.mustRun("--json", "skill", "check-updates")
	h.updateOf(again.stdout, "linked")
	equal(t, "the warnings of a check that moved nothing", again.stderr, "")
}

// TestSkillCheckNamesAnUpstreamRename: an upstream that renames a skill in
// its frontmatter has an update like any other; the skill keeps its name,
// which the event says beside the upstream's, and the check warns about it
// when it pins that version.
func TestSkillCheckNamesAnUpstreamRename(t *testing.T) {
	t.Parallel()
	h, s, _ := checkHarness(t)
	s.skill("skills/alpha", "alpha-renamed", "The first skill, renamed", nil)
	s.commit("renamed")
	out := h.mustRun("--json", "skill", "check-updates")
	equal(t, "upstream_name", h.updateOf(out.stdout, "alpha")["upstream_name"], "alpha-renamed")
	equal(t, "the warning", strings.Join(warnings(h, out.stderr), "\n"),
		`alpha: the update names the skill "alpha-renamed"; updating it keeps the name alpha`)
	again := h.mustRun("--json", "skill", "check-updates")
	equal(t, "upstream_name again", h.updateOf(again.stdout, "alpha")["upstream_name"], "alpha-renamed")
	equal(t, "the warnings of a check that moved nothing", again.stderr, "")
}

// TestSkillDiffUpdate shows the update a check pinned against the base
// version, every path relative to the skill's directory, and refuses a
// skill with no update known, saying how to look for one.
func TestSkillDiffUpdate(t *testing.T) {
	t.Parallel()
	h, s, _ := checkHarness(t)
	s.skill("skills/alpha", "alpha", "The first skill", map[string]string{"notes.md": "alpha notes, revised\n", "extra.md": "new\n"})
	s.commit("second version")
	h.mustRun("skill", "check-updates")
	listed := h.listed("alpha")
	from, to := listed["source_hash"].(string), listed["candidate"].(map[string]any)["content_hash"].(string)

	out := h.mustRun("--json", "skill", "diff", "alpha", "--update")
	var got []string
	for _, e := range h.eventsOfType(out.stdout, "diff") {
		equal(t, "name", e["name"], "alpha")
		got = append(got, e["status"].(string)+" "+e["path"].(string))
	}
	equal(t, "diffs", strings.Join(got, ", "), "added extra.md, modified notes.md")
	summary := "the update of alpha at " + short(to) + " differs from its base version at " + short(from) + " in 2 files"
	equal(t, "summary", h.one(out.stdout, "result")["summary"], summary)
	text := h.mustRun("skill", "diff", "alpha", "--update")
	if !strings.HasPrefix(text.stdout, summary+"\ndiff --git a/extra.md b/extra.md\n") {
		t.Errorf("stdout = %q", text.stdout)
	}
	contains(t, "stdout", text.stdout, "+alpha notes, revised\n")

	// The library is not what is compared: an edit shows in the plain diff
	// and not in this one.
	writeFile(t, filepath.Join(h.library, "alpha", "notes.md"), "edited here\n")
	equal(t, "the update diff after an edit", h.mustRun("skill", "diff", "alpha", "--update").stdout, text.stdout)

	refused := h.run("--json", "skill", "diff", "beta", "--update")
	equal(t, "exit", refused.exit, 6)
	e := h.one(refused.stdout, "error")
	equal(t, "message", e["message"], "no update of beta is known")
	contains(t, "hint", e["hint"].(string), "agentx skill check-updates")
}

// TestSkillCheckWithNothingToCheck spawns no git beyond the startup check
// on a machine with no source, and fetches nothing on one whose sources no
// managed skill came from.
func TestSkillCheckWithNothingToCheck(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	calls := countingGit(t, h)
	out := h.mustRun("--json", "skill", "check-updates")
	equal(t, "summary", h.one(out.stdout, "result")["summary"], "nothing to check: no managed skill comes from a source added on this machine")
	equal(t, "git calls", strings.Join(calls(), "|"), "--version")

	s := h.newSourceRepo("skills", true)
	s.skill("alpha", "alpha", "Never installed", nil)
	s.commit("alpha")
	h.mustRun("source", "add", s.url)
	out = h.mustRun("--verbose", "skill", "check-updates")
	equal(t, "stdout", out.stdout, "Nothing to check: no managed skill comes from a source added on this machine.\n")
	equal(t, "fetches", fetches(out.stderr), 0)
}

// TestSkillCheckSpawnsBoundedGit counts the git processes of a check over
// twenty managed skills: with no upstream change, and with a few and with
// many changed skills, whose count does not depend on how many changed.
// Nothing is read per skill: the fetch lists every skill directory's tree,
// the lineage every branch's, the changed ones are read and written
// together, and what each update changes is read in one diff-tree. The
// count is this test's own, read from its own git wrapper, so it runs
// beside the rest of the suite.
func TestSkillCheckSpawnsBoundedGit(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude"}})
	s := h.newSourceRepo("many", true)
	const skills = 20
	for i := range skills {
		s.skill(fmt.Sprintf("skills/s%03d", i), fmt.Sprintf("s%03d", i), "Skill number "+fmt.Sprint(i), map[string]string{"notes.md": "notes\n"})
	}
	s.commit("twenty skills")
	h.mustRun("source", "add", s.url)
	h.mustRun("skill", "add", s.url, "--all")

	count := func(what string) int {
		t.Helper()
		calls := countingGit(t, h)
		out := h.run("--json", "skill", "check-updates")
		if out.exit != 0 {
			t.Fatalf("%s: exit %d\n%s", what, out.exit, out.stderr)
		}
		return len(calls())
	}
	change := func(from, n int) int {
		t.Helper()
		for i := from; i < from+n; i++ {
			s.write(fmt.Sprintf("skills/s%03d/notes.md", i), fmt.Sprintf("notes, changed at %d\n", from))
		}
		s.commit(fmt.Sprintf("%d changed", n))
		return n
	}

	unchanged := count("no change")
	change(0, 3)
	few := count("3 changed")
	change(5, 12)
	many := count("12 changed")
	t.Logf("git processes: %d with no change, %d with 3 changed, %d with 12 changed", unchanged, few, many)
	// The bounds leave room for a git that fetches in another way; a count
	// per skill would add twenty at least, which they leave no room for.
	if unchanged > 30 {
		t.Errorf("a check with no change spawned %d git processes", unchanged)
	}
	if many != few {
		t.Errorf("a check of 12 changed skills spawned %d git processes and one of 3 spawned %d: the count grows with the skills", many, few)
	}
	if few > 45 {
		t.Errorf("a check of changed skills spawned %d git processes", few)
	}
	listed := h.mustRun("--json", "skill", "list").stdout
	if n := len(h.eventsOfType(listed, "library_skill")); n != skills {
		t.Fatalf("%d skills listed, want %d", n, skills)
	}
	updates := 0
	for _, e := range h.eventsOfType(listed, "library_skill") {
		if e["candidate"] != nil {
			updates++
		}
	}
	equal(t, "skills with an update", updates, 15)
}

// checkChildEnv marks the child process of TestSkillCheckRecoversFromAKilledRun.
const checkChildEnv = "AGENTX_TEST_CHECK_CHILD"

// TestCheckChildProcess is not a test: it is the body of the process
// TestSkillCheckRecoversFromAKilledRun starts, which runs one check and is
// killed in the middle of its write. It does nothing when the variable
// that marks that process is not set.
func TestCheckChildProcess(t *testing.T) {
	if os.Getenv(checkChildEnv) == "" {
		t.Skip("not the check child process")
	}
	env := processEnv()
	os.Exit(Run(context.Background(), []string{"skill", "check-updates"}, env, strings.NewReader(""), os.Stdout, os.Stderr))
}

// TestSkillCheckRecoversFromAKilledRun kills a check at the durable
// boundary of its one write: a git wrapper hands the transaction that moves
// the candidate ref to the real git and then kills the process that ran it,
// so the ref is live and the settings write that goes with it is not. The
// journal describes the rest, and the next command that takes the lock
// finishes it.
func TestSkillCheckRecoversFromAKilledRun(t *testing.T) {
	t.Parallel()
	h, s, _ := checkHarness(t)
	s.skill("skills/alpha", "alpha", "The first skill, revised", nil)
	s.commit("second version")
	// A last_fetched the check is bound to rewrite, whatever second it runs in.
	settings := readSettingsFile(t, h)
	settings["sources"].([]any)[0].(map[string]any)["last_fetched"] = "2000-01-01T00:00:00Z"
	b, err := json.Marshal(settings)
	if err != nil {
		t.Fatal(err)
	}
	writeFile(t, filepath.Join(h.agentx, "settings.json"), string(b))
	before := readSettingsFile(t, h)["sources"]

	real, err := exec.LookPath("git")
	if err != nil {
		t.Fatal(err)
	}
	// The transaction is told from the other update-ref --stdin of a check,
	// the deletions that end each fetch and the run, by the candidate ref it
	// names. PATH holds git alone, so the input is read with builtins.
	stubGit(t, h, `#!/bin/sh
case " $* " in
*" update-ref --stdin "*)
	input=
	while IFS= read -r line; do input="$input$line
"; done
	printf '%s' "$input" | `+real+` "$@"
	status=$?
	case "$input" in
	*" `+lineage.CandidatePrefix+`"*) kill -9 $PPID ;;
	esac
	exit $status
	;;
esac
exec `+real+` "$@"
`)
	child := exec.Command(os.Args[0], "-test.run=^TestCheckChildProcess$", "-test.v")
	child.Env = append(os.Environ(), checkChildEnv+"=1")
	for k, v := range h.env {
		child.Env = append(child.Env, k+"="+v)
	}
	if out, err := child.CombinedOutput(); err == nil {
		t.Fatalf("the check was not killed:\n%s", out)
	}
	candidate := h.ref(lineage.CandidateRef("alpha"))
	if candidate == "" {
		t.Fatal("the killed check wrote no candidate, so it was not killed where the test expects")
	}
	equal(t, "journals after the killed run", journalCount(t, h), 1)
	equal(t, "the settings before recovery", fmt.Sprint(readSettingsFile(t, h)["sources"]), fmt.Sprint(before))

	h.env["PATH"] = os.Getenv("PATH")
	h.mustRun("config", "set", "label", "recovered")
	equal(t, "journals after recovery", journalCount(t, h), 0)
	if fmt.Sprint(readSettingsFile(t, h)["sources"]) == fmt.Sprint(before) {
		t.Error("recovery did not write the last_fetched the check recorded")
	}
	equal(t, "the candidate after recovery", h.ref(lineage.CandidateRef("alpha")), candidate)
	if _, ok := h.listed("alpha")["candidate"].(map[string]any); !ok {
		t.Error("skill list shows no candidate after recovery")
	}
}

// TestServeChecksForUpdates runs serve: the check starts once the initial
// inventory is out, and the inventory its write sets off carries the
// candidate of the update the source holds together with the time the
// check ended, so no update_check ends it.
func TestServeChecksForUpdates(t *testing.T) {
	t.Parallel()
	h, s, _ := checkHarness(t)
	s.skill("skills/alpha", "alpha", "The first skill, revised", nil)
	s.commit("second version")

	p := h.serve(t, "--json")
	equal(t, "updates_checked at start", p.next("inventory")["updates_checked"], nil)
	found, _ := p.nextMatching("inventory with alpha's candidate", func(e jsonEvent) bool {
		return e["type"] == "inventory" && hasCandidate(libraryEntry(t, e, "alpha"))
	})
	checkedAt(t, found)
	if h.ref(lineage.CandidateRef("alpha")) == "" {
		t.Error("no candidate ref for alpha")
	}
	equal(t, "exit", p.close(), 0)
	equal(t, "update_check events of a check that fetched", p.emitted("update_check"), 0)
}

// checkedAt is when the inventory says an update check last ended well,
// failing the test when it names no time.
func checkedAt(t *testing.T, inventory jsonEvent) time.Time {
	t.Helper()
	at, _ := inventory["updates_checked"].(string)
	checked, err := time.Parse(time.RFC3339, at)
	if err != nil {
		t.Fatalf("updates_checked %v: %v", inventory["updates_checked"], err)
	}
	return checked
}

// TestServeChecksInTextMode runs serve without --json, which prints where
// its door is and an inventory that lists no library: it checks all the
// same, since the settings hold a source, pins the candidate, and records
// when the check ended.
func TestServeChecksInTextMode(t *testing.T) {
	t.Parallel()
	h, s, _ := checkHarness(t)
	s.skill("skills/alpha", "alpha", "The first skill, revised", nil)
	s.commit("second version")
	p := h.serve(t)
	p.lineStarting("listening: ws://127.0.0.1:")
	p.lineStarting("token: ")
	p.line("inventory 1: 1 configuration, 2 skills")
	if !waitFor(filepath.Join(h.agentx, "checks", "updates")) {
		t.Fatal("the check at launch recorded no time")
	}
	if h.ref(lineage.CandidateRef("alpha")) == "" {
		t.Error("no candidate for alpha")
	}
	equal(t, "exit", p.close(), 0)
}

// gateCheckLineage holds the lineage read an update check makes before its
// network, outside the lock. The reconciliation serve starts with and a
// scan read the lineage with the same git, so the gate lets the first two
// such reads by, which are the reconciliation's and the initial scan's,
// and holds the third, which is the read of the check serve starts once
// that scan's inventory is out.
func gateCheckLineage(t *testing.T, h *harness) (arm func() (reached, release func())) {
	t.Helper()
	dir := t.TempDir()
	first, second, third := filepath.Join(dir, "first"), filepath.Join(dir, "second"), filepath.Join(dir, "third")
	return gateGit(t, h, `sub= ; lineage=
for arg in "$@"; do
	case "$arg" in
	for-each-ref) sub=for-each-ref ;;
	`+lineage.UpstreamRemovedPrefix+`) [ "$sub" = for-each-ref ] && lineage=1 ;;
	esac
done
if [ -n "$lineage" ] && ! (set -C; : > `+first+`) 2>/dev/null && ! (set -C; : > `+second+`) 2>/dev/null; then
	(set -C; : > `+third+`) 2>/dev/null && gate=1
fi`)
}

// TestServeCheckWaitsForTheLock meets the check serve runs at launch with a
// held lock at each of its two holds, for certain: the check is parked just
// before the hold, the lock is taken while it is, and the check goes on into
// it. The hold before its network meets a command that reads under the lock,
// which keeps it out as a writer would and lets the scans serve runs
// meanwhile in; its one write, once the fetch and the comparison are done,
// meets one that writes. A check that meets the lock waits for it rather
// than giving up on it, so it warns about nothing and drops nothing it
// fetched: once the lock is free it pins the version the source holds.
func TestServeCheckWaitsForTheLock(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name string
		gate func(t *testing.T, h *harness) (arm func() (reached, release func()))
		hold func(t *testing.T, h *harness) (release func())
	}{
		{"before its network", gateCheckLineage, holdReadLock},
		{"at its write", gateImport, holdLock},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			h, s, _ := checkHarness(t)
			s.skill("skills/alpha", "alpha", "The first skill, revised", nil)
			s.commit("second version")
			reached, proceed := tc.gate(t, h)()
			p := h.serve(t, "--json")
			p.next("inventory")
			reached()
			unlock := tc.hold(t, h)
			proceed()
			// A check that does not wait gives up on a held lock within 50
			// ms; one that waits is still waiting well after that, and this
			// is how long it is kept waiting, not a wait for anything.
			time.Sleep(500 * time.Millisecond)
			unlock()
			p.nextEntry("alpha", hasCandidate)
			equal(t, "exit", p.close(), 0)
			for _, w := range warnings(h, p.stderr.String()) {
				if strings.HasPrefix(w, "update check:") {
					t.Errorf("the check warned: %s", w)
				}
			}
		})
	}
}

// TestServeWarnsAboutASourceItCannotCheck: a source serve's check cannot
// fetch is one warning, naming the source, why it failed and the skills it
// left unchecked, and it ends nothing: the source beside it is still
// checked and pinned and serve still answers requests.
func TestServeWarnsAboutASourceItCannotCheck(t *testing.T) {
	t.Parallel()
	h, s, _ := checkHarness(t)
	other := h.newSourceRepo("other", true)
	other.skill("gamma", "gamma", "A skill of the other source", nil)
	other.commit("gamma")
	h.mustRun("skill", "add", other.url)
	s.skill("skills/alpha", "alpha", "The first skill, revised", nil)
	s.commit("second version")
	if err := os.Rename(other.gitDir, other.gitDir+".gone"); err != nil {
		t.Fatal(err)
	}

	p := h.serve(t, "--json")
	p.next("inventory")
	p.nextEntry("alpha", hasCandidate)
	p.warned(h, "update check: ")
	p.until("alive")
	equal(t, "exit", p.close(), 0)

	var warned []string
	for _, w := range warnings(h, p.stderr.String()) {
		if strings.HasPrefix(w, "update check: ") {
			warned = append(warned, w)
		}
	}
	if len(warned) != 1 {
		t.Fatalf("%d update check warnings, want one:\n%s", len(warned), p.stderr.String())
	}
	if w := warned[0]; !strings.HasPrefix(w, "update check: "+other.url+": ") || !strings.HasSuffix(w, "; not checked: gamma") {
		t.Errorf("the warning = %q, want the failure of %s and the skill it left unchecked", w, other.url)
	}
	equal(t, "gamma's candidate", h.ref(lineage.CandidateRef("gamma")), "")
}

// warned waits until serve has written a warning that starts with prefix.
func (p *serveProc) warned(h *harness, prefix string) {
	p.t.Helper()
	awaitTrue(p.t, "a warning "+prefix, func() bool {
		text := p.stderr.String()
		return slices.ContainsFunc(warnings(h, text[:strings.LastIndex(text, "\n")+1]), func(w string) bool {
			return strings.HasPrefix(w, prefix)
		})
	})
}

// nextEntry reads the child's events up to the first inventory whose
// library entry of the skill called name match accepts, and returns that
// entry with every event it passed over on the way: a check and the
// rescans its write sets off interleave as they happen to.
func (p *serveProc) nextEntry(name string, match func(jsonEvent) bool) (jsonEvent, []jsonEvent) {
	p.t.Helper()
	var entry jsonEvent
	_, passed := p.nextMatching("inventory with "+name, func(e jsonEvent) bool {
		if e["type"] != "inventory" {
			return false
		}
		for _, l := range e["library"].([]any) {
			if m := l.(map[string]any); m["name"] == name && match(m) {
				entry = m
				return true
			}
		}
		return false
	})
	return entry, passed
}

// hasCandidate matches a library entry that carries a candidate.
func hasCandidate(e jsonEvent) bool {
	_, ok := e["candidate"].(map[string]any)
	return ok
}

// nextMatching reads the child's events up to the first that match
// accepts, what describing it, and returns it with every event it passed
// over on the way.
func (p *serveProc) nextMatching(what string, match func(jsonEvent) bool) (jsonEvent, []jsonEvent) {
	p.t.Helper()
	var passed []jsonEvent
	deadline := time.After(serveDeadline)
	for {
		select {
		case line, ok := <-p.lines:
			if !ok {
				p.t.Fatalf("serve ended before a matching %s", what)
			}
			var e jsonEvent
			if err := json.Unmarshal([]byte(line), &e); err != nil {
				p.t.Fatalf("not a JSON event: %q: %v", line, err)
			}
			checkEvent(p.t, e)
			if match(e) {
				return e, passed
			}
			passed = append(passed, e)
		case <-deadline:
			p.t.Fatalf("no matching %s within %s", what, serveDeadline)
		}
	}
}
