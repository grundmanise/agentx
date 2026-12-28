package cli

import (
	"bytes"
	"context"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
	"unicode"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
	"github.com/grundmanise/agentx/apps/cli/internal/testshim"
)

// sourceEvents splits the events of a source command into the one source
// event and the source_skill events.
func sourceEvents(t *testing.T, events []jsonEvent) (jsonEvent, []jsonEvent) {
	t.Helper()
	var src jsonEvent
	var skills []jsonEvent
	for _, e := range events {
		switch e["type"] {
		case "source":
			if src != nil {
				t.Fatalf("two source events: %v and %v", src, e)
			}
			src = e
		case "source_skill":
			skills = append(skills, e)
		}
	}
	if src == nil {
		t.Fatalf("no source event in %v", events)
	}
	return src, skills
}

// TestSourceAddNormalisesEveryURLForm adds one source by each family of
// the forms source.Parse accepts, whose every spelling TestParse covers:
// the shorthand, a tree URL with a pin and a subpath, a URL carrying a
// credential, and a file URL with a host.
func TestSourceAddNormalisesEveryURLForm(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	s, v1, head := h.standardSource(true)
	h.rewrite(s, "https://github.com/owner/repo")

	tests := []struct {
		in      string
		url     string
		subpath string
		pin     string
		commit  string
		skills  float64
	}{
		// A link at the default branch adds the source unpinned.
		{"https://github.com/owner/repo/tree/main/skills", "https://github.com/owner/repo", "skills", "", head, 2},
		{"owner/repo", "https://github.com/owner/repo", "", "", head, 2},
		{"https://someone:s3cret-token@github.com/owner/repo#main", "https://github.com/owner/repo", "", "main", head, 2},
		{"https://github.com/owner/repo/tree/v1/skills/beta", "https://github.com/owner/repo", "skills/beta", "v1", v1, 1},
		// A link at the default branch keeps the pin of an added source.
		{"https://github.com/owner/repo/tree/main/skills/beta", "https://github.com/owner/repo", "skills/beta", "v1", v1, 1},
		{"file://localhost" + s.gitDir + "/", s.url, "", "", head, 2},
	}
	for _, tt := range tests {
		t.Run(tt.in, func(t *testing.T) {
			out := h.run("--json", "source", "add", tt.in)
			equal(t, "exit", out.exit, 0)
			events := h.events(out.stdout)
			if got, want := h.types(events), []string{"source", "result"}; !reflect.DeepEqual(got, want) {
				t.Fatalf("event types = %v, want %v\n%s", got, want, out.stderr)
			}
			src := events[0]
			equal(t, "url", src["url"], tt.url)
			equal(t, "id", src["id"], source.ID(tt.url))
			equal(t, "subpath", src["subpath"], anyOrNil(tt.subpath))
			equal(t, "pin", src["pin"], anyOrNil(tt.pin))
			equal(t, "commit", src["commit"], tt.commit)
			equal(t, "skills", src["skills"], tt.skills)
			if _, err := time.Parse(time.RFC3339, src["last_fetched"].(string)); err != nil {
				t.Errorf("last_fetched %v: %v", src["last_fetched"], err)
			}
			if strings.Contains(tt.in, "s3cret") {
				logs := h.events(out.stderr)
				if len(logs) != 1 || logs[0]["level"] != "warn" || !strings.Contains(logs[0]["message"].(string), "credential helper") {
					t.Errorf("stderr = %q, want one warning naming the credential helper", out.stderr)
				}
			} else {
				equal(t, "stderr", out.stderr, "")
			}
		})
	}

	// The token appears nowhere: not in the settings, the store
	// configuration, or the output of any command.
	settings, err := os.ReadFile(filepath.Join(h.agentx, "settings.json"))
	if err != nil {
		t.Fatal(err)
	}
	config := h.storeGit("config", "--list", "--local") + h.sourceConfigs()
	list := h.run("source", "list")
	for what, text := range map[string]string{"settings.json": string(settings), "store config": config, "source list": list.stdout + list.stderr} {
		if strings.Contains(text, "s3cret") || strings.Contains(text, "someone") {
			t.Errorf("%s carries the credential:\n%s", what, text)
		}
	}
	// One entry per canonical URL, whatever forms were added, pinned as the last pin said.
	sources := readSettingsFile(t, h)["sources"].([]any)
	if len(sources) != 2 {
		t.Fatalf("sources = %v, want two entries", sources)
	}
	equal(t, "sources[1].url", sources[1].(map[string]any)["url"], "https://github.com/owner/repo")
	equal(t, "sources[1].pin", sources[1].(map[string]any)["pin"], "v1")
	if _, ok := sources[1].(map[string]any)["alias"]; ok {
		t.Errorf("alias written although unused: %v", sources[1])
	}
	if first, last := sources[1].(map[string]any)["added"].(string), sources[0].(map[string]any)["added"].(string); first >= last {
		t.Errorf("added %s for the source added first, %s for the one added last", first, last)
	}

	// source skills takes a link at the default branch whatever the pin,
	// and lists what its path scopes.
	out := h.run("--json", "source", "skills", "https://github.com/owner/repo/tree/main/skills/beta")
	equal(t, "exit of source skills", out.exit, 0)
	src, skills := sourceEvents(t, h.events(out.stdout))
	equal(t, "subpath listed", src["subpath"], "skills/beta")
	equal(t, "commit listed", src["commit"], v1)
	equal(t, "skills listed", len(skills), 1)
}

// TestSourceAddOverAnotherTransport: a repository added over SSH and then
// over HTTPS is one source. The second add moves it to the new address and
// checks its access again, and the source keeps its pin and the Default,
// and its skill its id, its set and its updates. An import commit names the
// repository and not how the machine reaches it.
func TestSourceAddOverAnotherTransport(t *testing.T) {
	t.Parallel()
	const overSSH, overHTTPS = "ssh://git@example.com/acme/skills", "https://example.com/acme/skills"
	h := newHarness(t)
	h.build(t, fixture{dirs: []string{".claude"}})
	s, _, _ := h.standardSource(true)
	h.rewrite(s, overSSH, overHTTPS)
	denied := filepath.Join(t.TempDir(), "denied")
	testshim.Write(t, denied, "#!/bin/sh\necho 'ERROR: Permission to acme/skills.git denied to someone.' >&2\nexit 128\n")
	h.env["GIT_CONFIG_COUNT"] = "1"
	h.env["GIT_CONFIG_KEY_0"] = "remote." + gitx.CheckRemote + ".receivepack"
	h.env["GIT_CONFIG_VALUE_0"] = denied

	contains(t, "the first add", h.mustRun("source", "add", "git@example.com:acme/skills.git#main").stdout, "added source "+overSSH)
	h.mustRun("source", "default", overHTTPS)
	h.mustRun("skill", "add", overHTTPS, "--name", "alpha")
	h.mustRun("set", "create", "Work", "alpha")
	id := scanned(t, h).Skills[0].LogicalID
	equal(t, "the skill's id", id, scan.SourceSkillID(overHTTPS, "alpha"))
	equal(t, "the import's source", h.trailer("refs/heads/managed/alpha", "Agentx-Source"), overHTTPS)
	entry := func() map[string]any {
		t.Helper()
		sources := readSettingsFile(t, h)["sources"].([]any)
		equal(t, "sources", len(sources), 1)
		return sources[0].(map[string]any)
	}
	equal(t, "url", entry()["url"], overHTTPS)
	equal(t, "address", entry()["address"], overSSH)
	equal(t, "access", entry()["access"], home.AccessReadOnly)
	contains(t, "source list", h.mustRun("source", "list").stdout, overSSH+" (default)")

	delete(h.env, "GIT_CONFIG_COUNT")
	contains(t, "the second add", h.mustRun("source", "add", overHTTPS).stdout, "re-fetched "+overHTTPS+" pinned to main, already at ")
	equal(t, "address after the second add", entry()["address"], nil)
	equal(t, "pin after it", entry()["pin"], "main")
	equal(t, "default after it", entry()["default"], true)
	equal(t, "access after it", entry()["access"], home.AccessWritable)
	equal(t, "the remote", h.sourceGit(overHTTPS, "config", "remote."+source.RemoteName(source.ID(overHTTPS))+".url"), overHTTPS)
	equal(t, "the skill's id after it", scanned(t, h).Skills[0].LogicalID, id)
	contains(t, "the set after it", setNow(t, h, "Work"), "alpha")

	s.write("skills/alpha/notes.md", "new\n")
	s.commit("change alpha")
	h.mustRun("source", "fetch", overSSH)
	h.mustRun("skill", "check-updates")
	h.mustRun("skill", "update", "alpha")
	equal(t, "the update", readText(t, filepath.Join(h.library, "alpha", "notes.md")), "new\n")
}

func anyOrNil(s string) any {
	if s == "" {
		return nil
	}
	return s
}

func TestSourceAddFetchesBloblessAndSkillFilesInOneBatch(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	s, v1, head := h.standardSource(true)
	id := source.ID(s.url)

	out := h.run("--verbose", "source", "add", s.url)
	equal(t, "exit", out.exit, 0)
	equal(t, "stdout", out.stdout, "✓ added source "+s.url+": 2 skills\n")
	equal(t, "fetches", fetches(out.stderr), 2)

	// The remote: promisor, blob:none, no tags, and one refspec recording
	// the pin, onto the staging ref rather than the source ref, since the
	// source ref is published by a fetch that is whole and never fetched into.
	for key, want := range map[string]string{
		"url":                s.url,
		"fetch":              "+HEAD:" + source.StagingRef(id),
		"tagopt":             "--no-tags",
		"promisor":           "true",
		"partialclonefilter": "blob:none",
	} {
		equal(t, "remote.src-"+id+"."+key, h.sourceGit(s.url, "config", "--get", "remote.src-"+id+"."+key), want)
	}
	equal(t, "ref", h.sourceGit(s.url, "rev-parse", "refs/agentx/sources/"+id), head)
	equal(t, "tags", h.sourceGit(s.url, "for-each-ref", "refs/tags"), "")

	// Every SKILL.md blob is present; every other blob is absent.
	present, missing := map[string]bool{}, map[string]bool{}
	for _, line := range strings.Split(h.sourceGit(s.url, "rev-list", "--objects", "--missing=print", "refs/agentx/sources/"+id), "\n") {
		oid, path, _ := strings.Cut(line, " ")
		if strings.HasPrefix(oid, "?") {
			missing[oid[1:]] = true
		} else if path != "" {
			present[path] = true
		}
	}
	for _, line := range strings.Split(h.sourceGit(s.url, "ls-tree", "-r", head), "\n") {
		meta, path, _ := strings.Cut(line, "\t")
		oid := strings.Fields(meta)[2]
		if strings.HasSuffix(path, "SKILL.md") {
			if !present[path] || missing[oid] {
				t.Errorf("%s is not present after the add", path)
			}
		} else if present[path] || !missing[oid] {
			t.Errorf("%s was fetched although only SKILL.md blobs should be", path)
		}
	}

	// The settings entry and the version bump.
	file := readSettingsFile(t, h)
	sources := file["sources"].([]any)
	if len(sources) != 1 {
		t.Fatalf("sources = %v", sources)
	}
	entry := sources[0].(map[string]any)
	equal(t, "url", entry["url"], s.url)
	if _, ok := entry["pin"]; ok {
		t.Errorf("pin written for an unpinned source: %v", entry)
	}
	if _, err := time.Parse(time.RFC3339, entry["last_fetched"].(string)); err != nil {
		t.Errorf("last_fetched %v: %v", entry["last_fetched"], err)
	}
	// The add checked what this machine may do at the source, a path it can
	// write, and read the branch the source's HEAD names.
	equal(t, "access", entry["access"], "writable")
	equal(t, "default_branch", entry["default_branch"], "main")
	if _, err := time.Parse(time.RFC3339, fmt.Sprint(entry["access_checked"])); err != nil {
		t.Errorf("access_checked %v: %v", entry["access_checked"], err)
	}
	equal(t, "version", readVersion(t, h), 2) // the store's creation, then the settings

	// Adding again re-fetches and keeps one entry; the confirmation says so.
	out = h.run("--verbose", "source", "add", s.url+"#v1")
	equal(t, "exit", out.exit, 0)
	contains(t, "stdout", out.stdout, "✓ re-fetched "+s.url+" pinned to v1, now at "+v1[:7]+", was "+head[:7])
	equal(t, "fetches", fetches(out.stderr), 2)
	equal(t, "refspec", h.sourceGit(s.url, "config", "--get", "remote.src-"+id+".fetch"), "+v1:"+source.StagingRef(id))
	file = readSettingsFile(t, h)
	sources = file["sources"].([]any)
	if len(sources) != 1 {
		t.Fatalf("sources = %v", sources)
	}
	equal(t, "pin", sources[0].(map[string]any)["pin"], "v1")
	equal(t, "version", readVersion(t, h), 3)
}

// TestSourceFetchKeepsTheTipAlone: a source's repository holds the commit
// its ref names and none of its history, after the add and after a fetch
// that moved it, so that its size follows the source's tip alone.
func TestSourceFetchKeepsTheTipAlone(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	s, _, head := h.standardSource(true)
	id := source.ID(s.url)
	equal(t, "add exit", h.run("source", "add", s.url+"/skills").exit, 0)
	equal(t, "commits after the add", h.sourceGit(s.url, "rev-list", "refs/agentx/sources/"+id), head)
	equal(t, "shallow", h.sourceGit(s.url, "rev-parse", "--is-shallow-repository"), "true")

	s.skill("skills/beta", "beta", "The second skill, revised", nil)
	next := s.commit("third version")
	equal(t, "fetch exit", h.run("source", "fetch", id).exit, 0)
	equal(t, "commits after the fetch", h.sourceGit(s.url, "rev-list", "refs/agentx/sources/"+id), next)
}

func TestSourceAddFallsBackToFullFetch(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	s, _, head := h.standardSource(false) // no uploadpack.allowFilter: the server ignores the filter
	id := source.ID(s.url)

	out := h.run("--json", "source", "add", s.url+"/skills")
	equal(t, "exit", out.exit, 0)
	src, _ := sourceEvents(t, h.events(out.stdout))
	equal(t, "commit", src["commit"], head)
	equal(t, "skills", src["skills"], float64(2))
	equal(t, "ref", h.sourceGit(s.url, "rev-parse", "refs/agentx/sources/"+id), head)
	if missing := strings.Count(h.sourceGit(s.url, "rev-list", "--objects", "--missing=print", "refs/agentx/sources/"+id), "\n?"); missing != 0 {
		t.Errorf("%d objects missing after a full fetch", missing)
	}
	// The listing is complete afterwards, offline.
	out = h.run("--json", "source", "skills", id)
	equal(t, "exit", out.exit, 0)
	_, skills := sourceEvents(t, h.events(out.stdout))
	equal(t, "skills", len(skills), 2)
}

// TestSourceAddRefetchesWhenTheServerRefusesSingleObjects covers the last
// resort of source.Fetch. The server here really filters, so the first
// fetch lands the commit and its trees with every blob missing; the
// by-object-id batch that should fill the SKILL.md blobs in is refused, the
// way a server that serves a filtered fetch but no want for an
// unadvertised object refuses it. Only the --refetch --no-filter fetch can
// complete the add, and everything the source holds must be present once it
// has, so that no later listing reads the network.
func TestSourceAddRefetchesWhenTheServerRefusesSingleObjects(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	s, _, head := h.standardSource(true) // uploadpack.allowFilter: the filter is honoured, the blobs stay behind
	id := source.ID(s.url)
	refuseObjectFetch(t, h)

	out := h.run("--verbose", "source", "add", s.url+"/skills")
	equal(t, "exit", out.exit, 0)
	contains(t, "stdout", out.stdout, "✓ added source "+s.url+": 2 skills under skills")
	// Three fetches: the filtered one, the refused batch, the full re-fetch.
	equal(t, "fetches", fetches(out.stderr), 3)
	// The full re-fetch lands on the staging ref like the blobless one: the
	// source ref moves only once every blob is here.
	refetch := regexp.MustCompile(`--no-show-forced-updates --refmap= --refetch --depth=1 --no-filter src-` + id + ` \+HEAD:` + source.StagingRefPrefix + `[0-9a-f]{16}/` + id + `\n`)
	if !refetch.MatchString(out.stderr) {
		t.Errorf("stderr has no full re-fetch onto a staging ref of the fetch's own:\n%s", out.stderr)
	}

	// The re-fetch took everything, although the remote is still a promisor
	// with a blob:none filter, so the store is whole.
	equal(t, "ref", h.sourceGit(s.url, "rev-parse", "refs/agentx/sources/"+id), head)
	equal(t, "missing objects", h.missingObjects(s.url, "refs/agentx/sources/"+id), 0)

	// The listing the add printed is the real one, and every later listing
	// is answered from the store alone.
	out = h.run("--verbose", "--json", "source", "skills", id)
	equal(t, "exit", out.exit, 0)
	src, skills := sourceEvents(t, h.events(out.stdout))
	equal(t, "commit", src["commit"], head)
	equal(t, "skills", len(skills), 2)
	equal(t, "skills[0]", skills[0]["name"], "alpha")
	equal(t, "skills[1]", skills[1]["name"], "beta")
	if n := fetches(out.stderr); n != 0 {
		t.Errorf("source skills ran %d git fetches; it must read the store alone", n)
	}
}

// TestSourceAddPeelsAnAnnotatedTagPin: a pin naming an annotated tag puts
// the tag object itself on the source ref. Both the add and the list must
// report the commit it peels to, never the tag's own id.
func TestSourceAddPeelsAnAnnotatedTagPin(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	s := h.newSourceRepo("annotated", true)
	s.skill("skills/alpha", "alpha", "The first skill", nil)
	head := s.commit("one")
	s.annotatedTag("v2", "release two")
	id := source.ID(s.url)

	out := h.run("--json", "source", "add", s.url+"#v2")
	equal(t, "exit", out.exit, 0)
	src, _ := sourceEvents(t, h.events(out.stdout))
	equal(t, "commit", src["commit"], head)
	equal(t, "skills", src["skills"], float64(1))

	// The ref holds the tag object, so the peel is the code's own doing.
	ref := h.sourceGit(s.url, "rev-parse", "refs/agentx/sources/"+id)
	equal(t, "ref type", h.sourceGit(s.url, "cat-file", "-t", ref), "tag")
	if ref == head {
		t.Fatalf("the source ref is the commit itself; the test no longer covers peeling")
	}

	events := h.events(h.run("--json", "source", "list").stdout)
	equal(t, "list commit", events[0]["commit"], head)
	equal(t, "list pin", events[0]["pin"], "v2")

	out = h.run("--json", "source", "skills", id)
	equal(t, "exit", out.exit, 0)
	src, skills := sourceEvents(t, h.events(out.stdout))
	equal(t, "skills commit", src["commit"], head)
	equal(t, "skills", len(skills), 1)
}

// TestSourceSkills lists a source whose add was scoped to one subpath. The
// subpath scopes that one listing: the add brings every SKILL.md of the
// source, so every later listing, wider, narrower or by id, is answered
// from the store alone and none of them fetches.
func TestSourceSkills(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	s := h.newSourceRepo("nested", true) // a server that really filters
	s.skill("skills/alpha", "alpha", "The first skill", map[string]string{"notes.md": "n\n"})
	s.skill("skills/alpha/nested", "alpha-nested", "Nested inside alpha", nil)
	s.skill("skills/beta", "", "", nil) // no name: the directory names it
	s.skill("skills/.hidden/secret", "secret", "Hidden", nil)
	s.skill("skills/node_modules/pkg", "pkg", "A dependency", nil)
	s.skill("tools/gamma", "gamma", "Outside skills", nil)
	s.write("skills/README.md", "not a skill\n")
	s.write("docs/SKILL.md.txt", "not a skill either\n")
	head := s.commit("skills")
	id := source.ID(s.url)

	out := h.run("--verbose", "--json", "source", "add", s.url+"/skills/alpha")
	equal(t, "exit", out.exit, 0)
	src, _ := sourceEvents(t, h.events(out.stdout))
	equal(t, "subpath", src["subpath"], "skills/alpha")
	equal(t, "skills", src["skills"], float64(2))
	equal(t, "fetches during the add", fetches(out.stderr), 2)

	// list runs source skills and fails if it reached the network.
	list := func(args ...string) outcome {
		t.Helper()
		out := h.run(append([]string{"--verbose"}, args...)...)
		if n := fetches(out.stderr); n != 0 {
			t.Errorf("source skills %v ran %d git fetches; it must read the store alone", args, n)
		}
		return out
	}

	out = list("--json", "source", "skills", s.url)
	equal(t, "exit", out.exit, 0)
	events := h.events(out.stdout)
	if got, want := h.types(events), []string{"source", "source_skill", "source_skill", "source_skill", "source_skill", "result"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("event types = %v, want %v", got, want)
	}
	src, skills := sourceEvents(t, events)
	equal(t, "source.id", src["id"], id)
	equal(t, "source.commit", src["commit"], head)
	equal(t, "source.skills", src["skills"], float64(4))
	want := []jsonEvent{
		{"type": "source_skill", "schema_version": float64(schemaVersion), "source": id, "subpath": "skills/alpha", "name": "alpha", "description": "The first skill", "tree": s.tree("skills/alpha")},
		{"type": "source_skill", "schema_version": float64(schemaVersion), "source": id, "subpath": "skills/alpha/nested", "name": "alpha-nested", "description": "Nested inside alpha", "tree": s.tree("skills/alpha/nested")},
		{"type": "source_skill", "schema_version": float64(schemaVersion), "source": id, "subpath": "skills/beta", "name": "beta", "description": "", "tree": s.tree("skills/beta")},
		{"type": "source_skill", "schema_version": float64(schemaVersion), "source": id, "subpath": "tools/gamma", "name": "gamma", "description": "Outside skills", "tree": s.tree("tools/gamma")},
	}
	if !reflect.DeepEqual(skills, want) {
		t.Errorf("skills = %v\nwant %v", skills, want)
	}

	// Scoped to a subpath, by id or URL, and to one skill directory. A
	// hidden directory is skipped in a wider listing and listed when named.
	for _, tt := range []struct {
		arg, subpath string
		count        int
	}{
		{s.url + "/skills", "skills", 3},
		{s.url + "/skills/", "skills", 3},
		{s.url + "/skills/alpha/nested", "skills/alpha/nested", 1},
		{s.url + "/skills/.hidden", "skills/.hidden", 1},
		{s.url + "/docs", "docs", 0}, // nothing under a directory without skills
	} {
		out = list("--json", "source", "skills", tt.arg)
		equal(t, "exit "+tt.arg, out.exit, 0)
		src, skills = sourceEvents(t, h.events(out.stdout))
		equal(t, "subpath of "+tt.arg, src["subpath"], tt.subpath)
		equal(t, "skills in "+tt.arg, len(skills), tt.count)
	}

	// The text listing.
	out = list("source", "skills", id)
	equal(t, "exit", out.exit, 0)
	equal(t, "stdout", out.stdout, "4 skills in "+s.url+" at "+head[:7]+"\n"+
		"  alpha         skills/alpha         The first skill\n"+
		"  alpha-nested  skills/alpha/nested  Nested inside alpha\n"+
		"  beta          skills/beta\n"+
		"  gamma         tools/gamma          Outside skills\n")
	out = list("source", "skills", s.url+"/tools")
	equal(t, "stdout", out.stdout, "1 skill in "+s.url+" under tools at "+head[:7]+"\n  gamma  tools/gamma  Outside skills\n")

	// source read reads one skill's SKILL.md at the fetched commit, named
	// by the subpath a source_skill event carries, from the store
	// alone, whatever subpath the add was scoped to.
	out = list("--json", "source", "read", id, "skills/beta")
	equal(t, "exit", out.exit, 0)
	events = h.events(out.stdout)
	if got, want := h.types(events), []string{"skill_file", "result"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("event types = %v, want %v", got, want)
	}
	content := "---\n---\n\n# \n"
	if got, want := events[0], (jsonEvent{"type": "skill_file", "schema_version": float64(schemaVersion), "name": "beta", "path": "SKILL.md",
		"size": float64(len(content)), "binary": false, "lines": float64(4), "content": content}); !reflect.DeepEqual(got, want) {
		t.Errorf("skill_file = %v\nwant %v", got, want)
	}
	out = list("source", "read", s.url, "tools/gamma")
	equal(t, "exit", out.exit, 0)
	contains(t, "stdout", out.stdout, "SKILL.md of gamma in "+s.url+" under tools/gamma at "+head[:7]+"\n  SKILL.md")

	// Errors.
	tests := []struct {
		name string
		args []string
		exit int
		code string
		hint string
	}{
		{"read no skill", []string{"source", "read", s.url, "skills"}, 5, "not_found", "agentx source skills " + s.url},
		{"subpath missing", []string{"source", "skills", s.url + "/nope"}, 5, "not_found", "directory"},
		{"subpath is a file", []string{"source", "skills", s.url + "/skills/README.md"}, 5, "not_found", "directory"},
		{"unknown id", []string{"source", "skills", "0123456789abcdef"}, 5, "not_found", "agentx source list"},
		{"unreachable url", []string{"source", "skills", "file://" + filepath.Join(filepath.Dir(h.home), "never.git")}, 3, "source", "check the URL"},
		{"other pin", []string{"source", "skills", s.url + "#v2"}, 1, "usage", "agentx source add " + s.url + "#v2"},
		{"bad url", []string{"source", "skills", "nope"}, 1, "usage", "owner/repo"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			out := h.run(append([]string{"--json"}, tt.args...)...)
			equal(t, "exit", out.exit, tt.exit)
			events := h.events(out.stdout)
			if got, want := h.types(events), []string{"error", "result"}; !reflect.DeepEqual(got, want) {
				t.Fatalf("event types = %v, want %v", got, want)
			}
			equal(t, "error.code", events[0]["code"], tt.code)
			contains(t, "error.hint", events[0]["hint"].(string), tt.hint)
		})
	}
}

// TestSourceSkillsListsAURLNotAdded lists the skills under a subpath of a
// repository the settings hold no source for. The listing comes from the
// network and adds nothing: on a fresh home it creates no store and
// no settings, and on a home with another source the settings, the home
// repo's remotes and its refs under refs/agentx are as they were.
func TestSourceSkillsListsAURLNotAdded(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	s := h.newSourceRepo("unadded", true)
	s.skill("skills/alpha", "alpha", "The first skill", nil)
	s.skill("skills/beta", "beta", "The second skill", nil)
	s.skill("tools/gamma", "gamma", "Outside skills", nil)
	head := s.commit("skills")
	settingsFile := home.SettingsPath(h.agentx)

	out := h.run("--json", "source", "skills", s.url+"/skills")
	equal(t, "exit", out.exit, 0)
	events := h.events(out.stdout)
	if got, want := h.types(events), []string{"source", "source_skill", "source_skill", "result"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("event types = %v, want %v", got, want)
	}
	want := jsonEvent{"type": "source", "schema_version": float64(schemaVersion), "id": source.ID(s.url), "url": s.url, "subpath": "skills", "commit": head, "skills": float64(2)}
	if !reflect.DeepEqual(events[0], want) {
		t.Errorf("source event = %v\nwant %v", events[0], want)
	}
	equal(t, "first skill", events[1]["name"], "alpha")
	equal(t, "second skill", events[2]["subpath"], "skills/beta")
	if _, err := os.Stat(gitx.StorePath(h.agentx)); err == nil {
		t.Error("the listing created the store")
	}
	if _, err := os.Stat(settingsFile); err == nil {
		t.Error("the listing wrote the settings")
	}

	other := h.newSourceRepo("other", true)
	other.skill("skills/delta", "delta", "", nil)
	other.commit("one skill")
	h.mustRun("source", "add", other.url)
	settings, err := os.ReadFile(settingsFile)
	if err != nil {
		t.Fatal(err)
	}
	remotes := h.storeGit("remote") + h.sourceConfigs()
	refs := h.storeGit("for-each-ref", "refs/agentx") + h.sourceRefs()

	out = h.run("source", "skills", s.url+"/skills")
	equal(t, "exit", out.exit, 0)
	equal(t, "stdout", out.stdout, "2 skills in "+s.url+" under skills at "+head[:7]+"\n"+
		"  alpha  skills/alpha  The first skill\n"+
		"  beta   skills/beta   The second skill\n")
	after, err := os.ReadFile(settingsFile)
	if err != nil {
		t.Fatal(err)
	}
	equal(t, "settings", string(after), string(settings))
	equal(t, "remotes", h.storeGit("remote")+h.sourceConfigs(), remotes)
	equal(t, "refs", h.storeGit("for-each-ref", "refs/agentx")+h.sourceRefs(), refs)
}

func TestSourceListAndRemove(t *testing.T) {
	t.Parallel()
	h := newHarness(t)

	out := h.run("source", "list")
	equal(t, "exit", out.exit, 0)
	equal(t, "stdout", out.stdout, "No sources. Add one with agentx source add <url>.\n")
	out = h.run("--json", "source", "list")
	if got, want := h.types(h.events(out.stdout)), []string{"result"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("event types = %v, want %v", got, want)
	}

	a, v1, _ := h.standardSource(true)
	b := h.newSourceRepo("beta", true)
	b.skill("one", "one", "One", nil)
	bHead := b.commit("one")
	equal(t, "exit", h.run("source", "add", a.url+"#v1").exit, 0)
	equal(t, "exit", h.run("source", "add", b.url).exit, 0)
	aID, bID := source.ID(a.url), source.ID(b.url)

	out = h.run("--json", "source", "list")
	equal(t, "exit", out.exit, 0)
	events := h.events(out.stdout)
	if got, want := h.types(events), []string{"source", "source", "result"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("event types = %v, want %v", got, want)
	}
	// Sorted by URL: beta.git before skills.git.
	equal(t, "0.url", events[0]["url"], b.url)
	equal(t, "0.id", events[0]["id"], bID)
	equal(t, "0.commit", events[0]["commit"], bHead)
	equal(t, "0.pin", events[0]["pin"], nil)
	equal(t, "0.skills", events[0]["skills"], float64(1))
	equal(t, "0.access", events[0]["access"], "writable")
	equal(t, "0.default_branch", events[0]["default_branch"], "main")
	equal(t, "0.access_reason", events[0]["access_reason"], nil) // only the run that checked says why
	equal(t, "1.url", events[1]["url"], a.url)
	equal(t, "1.pin", events[1]["pin"], "v1")
	equal(t, "1.commit", events[1]["commit"], v1)
	equal(t, "1.default_branch", events[1]["default_branch"], nil) // pinned: not read
	// Each source carries its own fetch time: two adds a second apart must
	// not be asserted against one timestamp.
	bFetched := events[0]["last_fetched"].(string)
	aFetched := events[1]["last_fetched"].(string)

	out = h.run("source", "list")
	equal(t, "exit", out.exit, 0)
	lines := strings.Split(strings.TrimSuffix(out.stdout, "\n"), "\n")
	if len(lines) != 3 || lines[0] != "2 sources" {
		t.Fatalf("source list printed:\n%s", out.stdout)
	}
	if got, want := strings.Fields(lines[1]), []string{b.url, "writable", "main", bHead[:7], bFetched, bID}; !reflect.DeepEqual(got, want) {
		t.Errorf("row 1 = %q, want %q", got, want)
	}
	if got, want := strings.Fields(lines[2]), []string{a.url, "writable", "v1", v1[:7], aFetched, aID}; !reflect.DeepEqual(got, want) {
		t.Errorf("row 2 = %q, want %q", got, want)
	}
	contains(t, "stdout", out.stdout, "  "+b.url+"  ")

	// Remove by id: the entry and the source's repository go; the other
	// source stays.
	out = h.run("--json", "source", "remove", aID)
	equal(t, "exit", out.exit, 0)
	events = h.events(out.stdout)
	if got, want := h.types(events), []string{"source", "result"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("event types = %v, want %v", got, want)
	}
	equal(t, "removed.url", events[0]["url"], a.url)
	if source.HasRepo(h.agentx, aID) {
		t.Error("the repository of the removed source is still there")
	}
	equal(t, "repositories", strings.Join(source.RepoIDs(h.agentx), " "), bID)
	sources := readSettingsFile(t, h)["sources"].([]any)
	if len(sources) != 1 || sources[0].(map[string]any)["url"] != b.url {
		t.Errorf("sources after remove = %v", sources)
	}
	equal(t, "version", readVersion(t, h), 4) // the repo's creation, two adds, one removal

	// Remove by URL, with text output; then nothing is left.
	out = h.run("source", "remove", b.url)
	equal(t, "exit", out.exit, 0)
	equal(t, "stdout", out.stdout, "✓ removed "+b.url+"\n")
	equal(t, "repositories", len(source.RepoIDs(h.agentx)), 0)
	equal(t, "sources folder", lexists(source.ReposDir(h.agentx)), false)
	equal(t, "config", strings.Contains(h.storeGit("config", "--list", "--local"), "remote.src-"), false)
	equal(t, "sources", len(readSettingsFile(t, h)["sources"].([]any)), 0)

	// Removing what is not there is exit 5 and no mutation.
	for _, arg := range []string{aID, a.url, "owner/repo"} {
		out = h.run("--json", "source", "remove", arg)
		equal(t, "exit", out.exit, 5)
		equal(t, "error.code", h.events(out.stdout)[0]["code"], "not_found")
	}
	equal(t, "version", readVersion(t, h), 5)

	// Adding again after a removal fetches the source anew and lists its skills.
	out = h.run("--verbose", "source", "add", a.url)
	equal(t, "exit", out.exit, 0)
	equal(t, "fetches", fetches(out.stderr), 2)
	if h.sourceGit(a.url, "rev-parse", "refs/agentx/sources/"+aID) != a.run("rev-parse", "HEAD") {
		t.Error("the re-added source is not at the source's head")
	}
	out = h.run("--json", "source", "skills", aID)
	equal(t, "exit", out.exit, 0)
	_, skills := sourceEvents(t, h.events(out.stdout))
	equal(t, "skills", len(skills), 2)
}

func TestSourceAddErrors(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	s, _, _ := h.standardSource(true)
	missing := h.newSourceRepo("gone", true)
	if err := os.RemoveAll(missing.gitDir); err != nil {
		t.Fatal(err)
	}
	h.rewrite(missing, "https://github.com/owner/private")

	tests := []struct {
		name    string
		arg     string
		exit    int
		code    string
		message string
		hint    string
	}{
		{"unreachable", missing.url, 3, "source", "does not appear to be a git repository", "credential helper"},
		{"unreachable with a token", "https://me:s3cret@github.com/owner/private", 3, "source", "https://github.com/owner/private: ", "dropped"},
		{"missing ref", s.url + "#nope", 5, "not_found", `has no ref "nope"`, "pin a branch, tag or commit"},
		{"missing subpath", s.url + "/nope", 5, "not_found", `subpath not in the source: "nope"`, "directory"},
		// An input source.Parse refuses never reaches git: TestParseRejects
		// has every one, and TestParseSourceNeverEchoesACredential what
		// the refusal says of them.
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			out := h.run("--json", "source", "add", tt.arg)
			equal(t, "exit", out.exit, tt.exit)
			events := h.events(out.stdout)
			if got, want := h.types(events), []string{"error", "result"}; !reflect.DeepEqual(got, want) {
				t.Fatalf("event types = %v, want %v", got, want)
			}
			equal(t, "error.code", events[0]["code"], tt.code)
			contains(t, "error.message", events[0]["message"].(string), tt.message)
			contains(t, "error.hint", events[0]["hint"].(string), tt.hint)
			if strings.Contains(out.stdout+out.stderr, "s3cret") {
				t.Errorf("the token leaked into the output:\n%s%s", out.stdout, out.stderr)
			}
		})
	}
	// No failed add left an entry, a remote or a ref behind.
	if _, err := os.Stat(filepath.Join(h.agentx, "settings.json")); !os.IsNotExist(err) {
		t.Errorf("a failed add wrote settings.json: %v", err)
	}
	if config := h.storeGit("config", "--list", "--local"); strings.Contains(config, "remote.") {
		t.Errorf("a failed add left a remote behind:\n%s", config)
	}
	equal(t, "refs", h.storeGit("for-each-ref", "refs/agentx/"), "")
	equal(t, "repositories", len(source.RepoIDs(h.agentx)), 0)
	equal(t, "sources folder", lexists(source.ReposDir(h.agentx)), false)

	// A failed re-fetch of a known source keeps what it had.
	equal(t, "exit", h.run("source", "add", s.url).exit, 0)
	equal(t, "exit", h.run("--json", "source", "add", s.url+"#nope").exit, 5)
	equal(t, "ref kept", h.sourceGit(s.url, "rev-parse", "refs/agentx/sources/"+source.ID(s.url)), s.run("rev-parse", "HEAD"))
	equal(t, "refspec kept", h.sourceGit(s.url, "config", "--get", "remote.src-"+source.ID(s.url)+".fetch"), "+HEAD:"+source.StagingRef(source.ID(s.url)))
	equal(t, "sources", len(readSettingsFile(t, h)["sources"].([]any)), 1)
	equal(t, "exit", h.run("--json", "source", "skills", s.url).exit, 0)
	out := h.run("source", "add", missing.url)
	equal(t, "exit", out.exit, 3)
	contains(t, "stderr", out.stderr, "error: "+missing.url+": git fetch: ")
	contains(t, "stderr", out.stderr, "hint: check the URL")
}

// TestSourceAddTakesAnEmptyRepository adds a repository with no commit, a
// writable source with no skills, whole and pinned to a branch it does not
// hold yet, and fetches its first commit once it has one.
func TestSourceAddTakesAnEmptyRepository(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	s := h.newSourceRepo("empty", true)

	src, skills := sourceEvents(t, h.events(h.mustRun("--json", "source", "add", s.url).stdout))
	equal(t, "commit", src["commit"], source.EmptyCommit)
	equal(t, "access", src["access"], "writable")
	equal(t, "skills", src["skills"], float64(0))
	equal(t, "listed", len(skills), 0)
	h.mustRun("source", "add", s.url+"#main")
	contains(t, "source skills", h.mustRun("source", "skills", s.url).stdout, "0 skills")

	s.skill("skills/alpha", "alpha", "The first skill", nil)
	s.commit("first version")
	h.mustRun("source", "fetch", s.url)
	contains(t, "source skills", h.mustRun("source", "skills", s.url).stdout, "alpha")
}

// TestSourceAccessFollowsWhatTheSourceAnswers adds a source whose
// receive-pack answers as GitHub does to a user who may only read it, then
// fetches it while the host wants single sign-on, then while it takes
// pushes: each run checks again and records what it found. The receive-pack
// is set through the command environment on the remote the check pushes
// to, which no fetch uses.
func TestSourceAccessFollowsWhatTheSourceAnswers(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	s, _, _ := h.standardSource(true)
	dir := t.TempDir()
	denied, sso := filepath.Join(dir, "denied"), filepath.Join(dir, "sso")
	testshim.Write(t, denied, "#!/bin/sh\necho 'ERROR: Permission to acme/skills.git denied to someone.' >&2\nexit 128\n")
	testshim.Write(t, sso, "#!/bin/sh\necho \"remote: The 'acme' organization has enabled or enforced SAML SSO.\" >&2\nexit 128\n")
	receivePack := func(shim string) {
		h.env["GIT_CONFIG_COUNT"] = "1"
		h.env["GIT_CONFIG_KEY_0"] = "remote." + gitx.CheckRemote + ".receivepack"
		h.env["GIT_CONFIG_VALUE_0"] = shim
	}
	settingsEntry := func() map[string]any {
		return readSettingsFile(t, h)["sources"].([]any)[0].(map[string]any)
	}

	receivePack(denied)
	out := h.run("--json", "source", "add", s.url)
	equal(t, "exit", out.exit, 0)
	src, _ := sourceEvents(t, h.events(out.stdout))
	equal(t, "access", src["access"], "read-only")
	equal(t, "access_reason", src["access_reason"], "ERROR: Permission to acme/skills.git denied to someone.")
	equal(t, "stderr", out.stderr, "")
	equal(t, "settings access", settingsEntry()["access"], "read-only")

	// An organisation's single sign-on is something the user can fix, so it
	// is no answer about their rights: unknown, and a warning says what to do.
	// The source's HEAD names a branch no pin may name from here on, which
	// is not recorded as its default branch: import would refuse it.
	s.bare("update-ref", "refs/heads/-x", "HEAD")
	s.bare("symbolic-ref", "HEAD", "refs/heads/-x")
	receivePack(sso)
	out = h.run("source", "fetch", s.url)
	equal(t, "exit", out.exit, 0)
	contains(t, "stderr", out.stderr, "warning: "+s.url+": remote: The 'acme' organization has enabled or enforced SAML SSO.")
	contains(t, "stderr", out.stderr, "authorise your token or key for the organisation, then run 'agentx source fetch "+s.url+"'")
	entry := settingsEntry()
	equal(t, "settings access after sign-on", entry["access"], nil)
	if entry["access_checked"] == nil {
		t.Error("an unknown answer did not record when it was checked")
	}

	for _, k := range []string{"GIT_CONFIG_COUNT", "GIT_CONFIG_KEY_0", "GIT_CONFIG_VALUE_0"} {
		delete(h.env, k)
	}
	out = h.run("source", "fetch", s.url)
	equal(t, "exit", out.exit, 0)
	equal(t, "settings access at last", settingsEntry()["access"], "writable")
	contains(t, "source list", h.run("source", "list").stdout, "  writable  main  ")
}

// TestSourceAddRefusesBeforeWriting is every refusal source add gives
// before it writes anything, on one home whose settings hold the hub: a
// shared source naming the hub's repository, exit 6, which source skills
// gives for the hub too, and skill add of it; and a hub URL with a token or
// a ref, exit 1. None of them creates the store.
func TestSourceAddRefusesBeforeWriting(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	const forks = "https://example.invalid/me/forks"
	err := home.Mutate(t.Context(), h.agentx, nil, func() error {
		settings, err := home.LoadSettings(h.agentx)
		if err != nil {
			return err
		}
		settings.SetSource(home.Source{URL: forks, Hub: true})
		return home.SaveSettings(h.agentx, settings)
	})
	if err != nil {
		t.Fatal(err)
	}
	before := readSettingsFile(t, h)
	for _, tc := range []struct {
		name    string
		args    []string
		exit    int
		message string
		hint    string
	}{
		{"the hub's repository", []string{"source", "add", "ssh://git@example.invalid:2222/me/forks.git#main"}, 6,
			"ssh://git@example.invalid:2222/me/forks names the repository of the hub " + forks + ": it holds one branch per skill", "agentx skill add --name <name>"},
		{"a listing of the hub", []string{"source", "skills", source.ID(forks)}, 6, forks + " is the hub", "agentx skill list --remote"},
		{"an install from the hub", []string{"skill", "add", forks + "#skills/notes"}, 6, forks + " is the hub", "agentx skill add --name <name>"},
		{"a hub with a token", []string{"source", "add", "https://me:s3cret@example.invalid/me/other", "--hub"}, 1, "the URL carries a password or a token", "credential helper"},
		{"a hub with a ref", []string{"source", "add", "https://example.invalid/me/other#main", "--hub"}, 1, "names a folder or a ref, and the hub is a whole repository", "the repository alone"},
		{"the hub again with a ref", []string{"source", "add", forks + "#skills/notes"}, 1, "names a folder or a ref", "the repository alone"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			out := h.run(append([]string{"--json"}, tc.args...)...)
			equal(t, "exit", out.exit, tc.exit)
			events := h.events(out.stdout)
			if got, want := h.types(events), []string{"error", "result"}; !reflect.DeepEqual(got, want) {
				t.Fatalf("event types = %v, want %v\n%s", got, want, out.stderr)
			}
			contains(t, "error.message", events[0]["message"].(string), tc.message)
			contains(t, "error.hint", events[0]["hint"].(string), tc.hint)
			if strings.Contains(out.stdout+out.stderr, "s3cret") {
				t.Errorf("the token leaked into the output:\n%s%s", out.stdout, out.stderr)
			}
		})
	}
	if !reflect.DeepEqual(readSettingsFile(t, h), before) {
		t.Errorf("a refusal changed the settings: %v", readSettingsFile(t, h))
	}
	if _, err := os.Stat(gitx.StorePath(h.agentx)); !os.IsNotExist(err) {
		t.Errorf("a refusal created the store: %v", err)
	}
}

func TestSourceCommandsWaitForTheLock(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	s, _, _ := h.standardSource(true)
	equal(t, "exit", h.run("source", "add", s.url).exit, 0)

	for i, args := range [][]string{{"source", "add", s.url}, {"source", "fetch", "--all"}, {"source", "remove", s.url}} {
		release := holdLock(t, h)
		if i == 0 {
			// Reads are not blocked.
			for _, read := range [][]string{{"source", "list"}, {"source", "skills", s.url}} {
				equal(t, strings.Join(read, " "), h.run(read...).exit, 0)
			}
		}
		out := runHeld(t, h, release, append([]string{"--json"}, args...)...)
		equal(t, strings.Join(args, " ")+": exit", out.exit, 0)
	}
	equal(t, "sources", len(readSettingsFile(t, h)["sources"].([]any)), 0)
}

func TestSourceHelpAndUsage(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	out := h.run("source")
	equal(t, "exit", out.exit, 0)
	for _, sub := range []string{"add", "fetch", "list", "skills", "remove"} {
		contains(t, "stdout", out.stdout, sub)
	}
	out = h.run("--json", "source")
	equal(t, "exit", out.exit, 1)
	equal(t, "error.code", h.events(out.stdout)[0]["code"], "usage")
	out = h.run("--json", "source", "add")
	equal(t, "exit", out.exit, 1)
}

// TestSourceRemoveKeepsTheEntryWhenGitFails and the orphan it can clean up:
// the settings entry is the only thing that names a source, so it may not be
// dropped while a remote of it is still there. The store holds one of its
// URL here, as a hub add of that URL cut short leaves it.
func TestSourceRemoveKeepsTheEntryWhenGitFails(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	s, _, _ := h.standardSource(true)
	equal(t, "add", h.run("source", "add", s.url).exit, 0)
	id := source.ID(s.url)
	h.storeGit("config", "remote."+source.RemoteName(id)+".url", s.url)

	// git cannot write the store's config while this lock file exists.
	lock := filepath.Join(h.agentx, "store.git", "config.lock")
	if err := os.WriteFile(lock, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	out := h.run("--json", "source", "remove", s.url)
	if out.exit == 0 {
		t.Fatal("remove reported success while git could not write")
	}
	equal(t, "error.code", h.events(out.stdout)[0]["code"], "store")
	if sources := readSettingsFile(t, h)["sources"].([]any); len(sources) != 1 {
		t.Fatalf("the entry was dropped while the remote remained: %v", sources)
	}

	// With git writable again the same command finishes the job.
	if err := os.Remove(lock); err != nil {
		t.Fatal(err)
	}
	equal(t, "remove", h.run("source", "remove", s.url).exit, 0)
	equal(t, "sources", len(readSettingsFile(t, h)["sources"].([]any)), 0)
	equal(t, "repository", source.HasRepo(h.agentx, id), false)
	if config := h.storeGit("config", "--list", "--local"); strings.Contains(config, "src-"+id) {
		t.Errorf("the remote is still configured:\n%s", config)
	}

	// An orphan the other way round: git state with no entry, which only
	// remove can reach.
	equal(t, "add", h.run("source", "add", s.url).exit, 0)
	err := home.Mutate(t.Context(), h.agentx, nil, func() error {
		settings, err := home.LoadSettings(h.agentx)
		if err != nil {
			return err
		}
		settings.RemoveSource(s.url)
		return home.SaveSettings(h.agentx, settings)
	})
	if err != nil {
		t.Fatal(err)
	}
	out = h.run("source", "remove", id)
	equal(t, "orphan remove exit", out.exit, 0)
	equal(t, "orphan repository", source.HasRepo(h.agentx, id), false)
}

// TestSourceTellsALocalGitFailureFromAnUnfetchedSource covers the two ways
// a listing can find nothing: a store git cannot read, which is
// exit code 8 in every source command, and a source the store holds
// no ref for, which stays exit code 5. Reporting the first as the second
// sends the reader to `source add`, which fails differently again.
func TestSourceTellsALocalGitFailureFromAnUnfetchedSource(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	s, _, _ := h.standardSource(true)
	equal(t, "exit", h.run("source", "add", s.url).exit, 0)
	id := source.ID(s.url)

	// The ref alone is gone: the source was never fetched on this machine.
	h.sourceGit(s.url, "update-ref", "-d", source.Ref(id))
	out := h.run("--json", "source", "skills", s.url)
	equal(t, "exit", out.exit, 5)
	events := h.events(out.stdout)
	equal(t, "error.code", events[0]["code"], "not_found")
	contains(t, "error.message", events[0]["message"].(string), "source not fetched")
	equal(t, "list exit", h.run("source", "list").exit, 0) // the settings entry is still there

	// A packed-refs file git refuses to parse, in the source's repository,
	// so that each command meets the failure where it reads the refs.
	packed := filepath.Join(source.RepoDir(h.agentx, id), "packed-refs")
	if err := os.WriteFile(packed, []byte("this is not a packed-refs line\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := h.sourceGitErr(s.url, "for-each-ref", "refs/agentx/sources/"); err == nil {
		t.Fatal("the source's repository is still readable; the test proves nothing")
	}
	for _, args := range [][]string{{"source", "list"}, {"source", "skills", s.url}} {
		what := strings.Join(args, " ")
		out := h.run(append([]string{"--json"}, args...)...)
		equal(t, "exit of "+what, out.exit, 8)
		events := h.events(out.stdout)
		equal(t, "error.code of "+what, events[0]["code"], "store")
		hint, _ := events[0]["hint"].(string) // a store failure always carries one
		contains(t, "error.hint of "+what, hint, "agentx doctor")
	}
}

// TestSourceAddSanitisesWhatTheRemoteSays covers first contact with an
// unknown repository. git relays a server's sideband messages, the
// "remote:" lines, to its own stderr as they arrive, agentx keeps the first
// line of that as the cause of the refusal, and the refusal is printed.
// CVE-2024-52005 is exactly that path: escape sequences in a sideband
// message drive the terminal of whoever ran the fetch. It matters most
// here, because 'source add <url>' is the command run before the user has
// seen anything of the repository and decided whether to trust it.
func TestSourceAddSanitisesWhatTheRemoteSays(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	hostileRemote(t, h)

	out := h.run("source", "add", "file:///nowhere.git")
	equal(t, "exit", out.exit, 3)
	// Defanged and still legible: what the server said is printed as the
	// ordinary text it is, which also shows that it tried.
	contains(t, "stderr", out.stderr, "git fetch: remote: [2K ]0;pwned hello from the server")
	for _, r := range out.stderr {
		if unicode.IsControl(r) && r != '\n' {
			t.Fatalf("a control character reached the terminal: %q in\n%q", r, out.stderr)
		}
	}

	// The event carries what the server sent, escaped by JSON: the rule is
	// the terminal's, not the consumer's.
	events := h.run("--json", "source", "add", "file:///nowhere.git")
	equal(t, "exit", events.exit, 3)
	message, _ := lastError(t, h.events(events.stdout))["message"].(string)
	contains(t, "error.message", message, "remote: \x1b[2K\x1b]0;pwned\ahello from the server")
}

// TestConcurrentSourceAdds proves adds that race cannot leave a
// half-written remote behind: git config fails rather than waiting for its
// own lock, so the write is serialised by agentx's lock instead.
func TestConcurrentSourceAdds(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	const n = 3
	repos := make([]*sourceRepo, n)
	for i := range repos {
		repos[i] = h.newSourceRepo("p"+strconv.Itoa(i), true)
		repos[i].skill("one", "one", "One", nil)
		repos[i].commit("one")
	}
	outs := make([]outcome, n)
	var wg sync.WaitGroup
	for i := range repos {
		wg.Add(1)
		go func() {
			defer wg.Done()
			outs[i] = h.run("--json", "source", "add", repos[i].url)
		}()
	}
	wg.Wait()

	added := 0
	for i, out := range outs {
		switch out.exit {
		case 0:
			added++
		case 7: // another add held the lock, which is the documented answer
		default:
			t.Errorf("source add %s: exit %d\n%s%s", repos[i].url, out.exit, out.stdout, out.stderr)
		}
	}
	if added == 0 {
		t.Fatal("no add succeeded")
	}
	// Every remote that exists is complete, and every one has its entry.
	config := h.sourceConfigs()
	entries := map[string]bool{}
	for _, raw := range readSettingsFile(t, h)["sources"].([]any) {
		entries[source.ID(raw.(map[string]any)["url"].(string))] = true
	}
	for _, r := range repos {
		id := source.ID(r.url)
		if !strings.Contains(config, "remote.src-"+id+".url") {
			continue
		}
		for _, key := range []string{"fetch", "tagopt", "promisor", "partialclonefilter"} {
			if !strings.Contains(config, "remote.src-"+id+"."+key) {
				t.Errorf("remote src-%s is missing %s:\n%s", id, key, config)
			}
		}
		if !entries[id] {
			t.Errorf("remote src-%s has no settings entry", id)
		}
	}
	equal(t, "entries", len(entries), added)
}

// gateFailedFetch holds open the blobless fetch that brings a source's
// commit and then refuses the SKILL.md batch behind it, and the
// --refetch --no-filter fallback behind that, the way failObjectFetch does.
// A run parked at the gate has written its remote and is about to lose its
// fetch, which is where a test can take the lock the take-back will need.
func gateFailedFetch(t *testing.T, h *harness) (arm func() (reached, release func())) {
	t.Helper()
	return gateGit(t, h, `sub= ; stdin= ; refetch=
for arg in "$@"; do
	case "$arg" in
	fetch) sub=fetch ;;
	--stdin) stdin=1 ;;
	--refetch) refetch=1 ;;
	esac
done
if [ "$sub" = fetch ] && { [ -n "$stdin" ] || [ -n "$refetch" ]; }; then
	if [ -n "$stdin" ]; then
		while read -r _; do :; done   # drain the object ids: PATH holds git alone, so no cat
	fi
	echo "error: Server does not allow request for unadvertised object" >&2
	exit 128
fi
[ "$sub" = fetch ] && gate=1`)
}

// sourceAddTakeBack is the log line a run writes when it starts taking its
// remote back, which it cannot write before the hold of the lock that would
// have recorded the source has failed. A test watching for it knows the
// run is past that point without sleeping for it.
func sourceAddTakeBack(id string) string { return "taking back the remote " + source.RemoteName(id) }

// TestSourceAddTakesBackItsRemoteWhenTheLockIsHeld: a run that wrote its
// remote and then fails on its fetch must take the remote back, since no
// command would ever name it again, and so waits for a lock another command
// holds. The gate parks the run between the remote and the entry, and the
// test holds the lock from then until past the point where the run says it
// is taking the remote back.
func TestSourceAddTakesBackItsRemoteWhenTheLockIsHeld(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	s := h.newSourceRepo("skills", true)
	s.skill("skills/alpha", "alpha", "The first skill", nil)
	s.commit("first version")
	id := source.ID(s.url)

	reached, release := gateFailedFetch(t, h)()
	p := h.start(sourceAddTakeBack(id), "--verbose", "source", "add", s.url)
	reached() // the remote is written and the entry is not
	unlock := holdLock(t, h)
	release() // the fetch fails
	p.await() // the run has started taking the remote back
	// The take-back waits for the lock however long another command holds
	// it, up to its bound; a tenth of takeBackWait is well past any retry.
	time.Sleep(takeBackWait / 10)
	unlock()

	out := p.wait()
	equal(t, "exit", out.exit, 3)
	if strings.Contains(out.stderr, "could not be taken back") {
		t.Errorf("the take-back gave up on the lock instead of waiting for it:\n%s", out.stderr)
	}
	assertNoSource(t, h, id, out)
}

// runTakingBackWithin is h.run for a source add whose take-back waits for
// the lock no longer than wait, where every real run waits takeBackWait.
func (h *harness) runTakingBackWithin(wait time.Duration, args ...string) outcome {
	h.t.Helper()
	var stdout, stderr bytes.Buffer
	ctx := context.WithValue(context.Background(), takeBackWaitKey{}, wait)
	exit := Run(ctx, args, h.env, strings.NewReader(""), &stdout, &stderr)
	return outcome{exit: exit, stdout: stdout.String(), stderr: stderr.String()}
}

// TestSourceAddReportsTheRemoteItCouldNotTakeBack covers the one case the
// bounded wait cannot answer: the fetch fails, the lock stays held for
// longer than the take-back may wait, and the remote is left behind. The
// run keeps the exit code of what stopped it, the failed fetch, and names
// what was left and the repair.
func TestSourceAddReportsTheRemoteItCouldNotTakeBack(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	s := h.newSourceRepo("skills", true)
	s.skill("skills/alpha", "alpha", "The first skill", nil)
	s.commit("first version")
	id := source.ID(s.url)

	reached, release := gateFailedFetch(t, h)()
	done := make(chan outcome, 1)
	go func() { done <- h.runTakingBackWithin(takeBackWait/10, "--json", "source", "add", s.url) }()
	reached()
	unlock := holdLock(t, h)
	defer unlock()
	release() // the fetch fails, and the take-back waits out its bound

	out := <-done
	equal(t, "exit", out.exit, 3)
	e := lastError(t, h.events(out.stdout))
	contains(t, "error.message", e["message"].(string), "the repository of the source in agentx home was left behind")
	contains(t, "error.hint", e["hint"].(string), "agentx source add "+s.url)
	contains(t, "error.hint", e["hint"].(string), "agentx source remove "+id)
	contains(t, "the remote is still configured", h.sourceGit(s.url, "config", "--list", "--local"), "remote."+source.RemoteName(id)+".url")
}

// assertNoSource checks that nothing of a source is left on the machine:
// no repository, no remote, no ref and no settings entry. A remote without
// an entry is what `source add` may never leave behind.
func assertNoSource(t *testing.T, h *harness, id string, out outcome) {
	t.Helper()
	if source.HasRepo(h.agentx, id) {
		t.Errorf("the repository of the failed add is still there\nrun stderr:\n%s", out.stderr)
	}
	if config := h.storeGit("config", "--list", "--local"); strings.Contains(config, source.RemoteName(id)) {
		t.Errorf("the remote of the failed add is still configured:\n%s\nrun stderr:\n%s", config, out.stderr)
	}
	equal(t, "refs under refs/agentx", h.agentxRefs(), "")
	settings, err := home.LoadSettings(h.agentx)
	if err != nil {
		t.Fatal(err)
	}
	equal(t, "settings sources", len(settings.Sources), 0)
}

// TestSourceAddKeepsTheRefWhenTheBlobsDoNotArrive is the other half of what
// a staged fetch is for. The commit reaches the store and its
// SKILL.md blobs never do, so the fetch fails; the source ref must still
// name the commit the last complete fetch left, or `source list` would
// report a commit no listing ever succeeded at, `source skills` would exit
// 5 and serve would drop the source from its search until the next
// successful add.
func TestSourceAddKeepsTheRefWhenTheBlobsDoNotArrive(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	s := h.newSourceRepo("skills", true) // a server that really filters
	s.skill("skills/alpha", "alpha", "The first skill", nil)
	first := s.commit("first version")
	equal(t, "add", h.run("source", "add", s.url).exit, 0)
	id := source.ID(s.url)
	s.skill("skills/beta", "beta", "The second skill", nil)
	s.commit("second version")

	for _, tt := range []struct {
		name string
		stub func(*testing.T, *harness)
		exit int
	}{
		// The batch is refused and so is the full re-fetch behind it.
		{"the batch and the re-fetch fail", func(t *testing.T, h *harness) { failObjectFetch(t, h) }, 3},
		// The batch is answered and brings nothing, which no server does;
		// the blobs are checked before the ref moves, so it is caught here.
		{"the batch brings nothing", dropObjectFetch, 5},
	} {
		t.Run(tt.name, func(t *testing.T) {
			tt.stub(t, h)
			equal(t, "exit", h.run("source", "add", s.url).exit, tt.exit)

			// Nothing of the failed fetch is published, and nothing of it is
			// left behind either.
			equal(t, "ref", h.sourceGit(s.url, "rev-parse", source.Ref(id)), first)
			equal(t, "refs under refs/agentx", h.sourceGit(s.url, "for-each-ref", "--format=%(refname)", "refs/agentx/"), source.Ref(id))
			equal(t, "refs under refs/agentx in the store", h.agentxRefs(), "")

			// Every reader still reads the source whole, at that commit.
			out := h.run("--json", "source", "skills", s.url)
			equal(t, "source skills exit", out.exit, 0)
			src, skills := sourceEvents(t, h.events(out.stdout))
			equal(t, "commit", src["commit"], first)
			equal(t, "skills", len(skills), 1)
			contains(t, "source list", h.run("source", "list").stdout, first[:7])
		})
	}
}

// TestSourceFetchReclaimsAStaleStagingRef covers what a fetch killed
// between its two steps leaves behind. The staging ref is the one thing a
// crash can leak, and nothing reads it. Each fetch stages on a ref of its
// own, which no later fetch can tell from the ref of one still running, so
// a killed fetch's ref stays until the source goes; the ref the configured
// refspec names, which the full-fetch fallback of FetchObjects writes, goes
// with the next fetch. A removal takes the source's repository and both
// with it, so nothing of a killed fetch outlives the source, and nothing of
// another source's: the staging refs of its fetches, which may be running,
// stay.
func TestSourceFetchReclaimsAStaleStagingRef(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	s := h.newSourceRepo("skills", true)
	s.skill("skills/alpha", "alpha", "The first skill", nil)
	head := s.commit("first version")
	equal(t, "add", h.run("source", "add", s.url).exit, 0)
	id := source.ID(s.url)
	configured := source.StagingRef(id)
	killed := source.StagingRefPrefix + "0123456789abcdef/" + id

	// What a fetch killed after its first step leaves: a ref on a commit
	// whose blobs may not be here.
	h.sourceGit(s.url, "update-ref", configured, head)
	h.sourceGit(s.url, "update-ref", killed, head)
	out := h.run("--json", "source", "list")
	equal(t, "exit", out.exit, 0)
	contains(t, "source list", out.stdout, head)

	equal(t, "fetch", h.run("source", "fetch", s.url).exit, 0)
	equal(t, "refs after the fetch", h.sourceGit(s.url, "for-each-ref", "--format=%(refname)", "refs/agentx/"), killed+"\n"+source.Ref(id))

	// Another source's fetches, one of them in flight on the same run as
	// the killed one, are that source's: the removal leaves every one of
	// their staging refs where it is.
	other := h.newSourceRepo("other", true)
	other.skill("gamma", "gamma", "A skill of the other source", nil)
	otherHead := other.commit("gamma")
	equal(t, "add the other source", h.run("source", "add", other.url).exit, 0)
	otherID := source.ID(other.url)
	kept := []string{
		source.StagingRef(otherID),
		source.StagingRefPrefix + "fedcba9876543210/" + otherID,
		source.StagingRefPrefix + "0123456789abcdef/" + otherID,
	}
	for _, ref := range kept {
		h.sourceGit(other.url, "update-ref", ref, otherHead)
	}

	h.sourceGit(s.url, "update-ref", configured, head)
	equal(t, "remove", h.run("source", "remove", s.url).exit, 0)
	equal(t, "repository after the removal", source.HasRepo(h.agentx, id), false)
	kept = append(kept, source.Ref(otherID))
	sort.Strings(kept)
	equal(t, "refs of the other source after the removal", h.sourceGit(other.url, "for-each-ref", "--format=%(refname)", "refs/agentx/"), strings.Join(kept, "\n"))
}
