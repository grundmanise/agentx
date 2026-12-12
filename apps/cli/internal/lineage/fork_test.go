package lineage

import (
	"context"
	"crypto/sha1"
	"errors"
	"fmt"
	"reflect"
	"strings"
	"sync"
	"testing"
)

const aMachine = "0123456789abcdef0123456789abcdef"

func TestParseForkAndForkMessage(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name    string
		message string
		want    ForkTrailers
		err     bool
	}{
		{"base and machine", "s\n\nAgentx-Base: " + commitID + "\nAgentx-Machine: " + aMachine + "\n",
			ForkTrailers{Base: commitID, Machine: aMachine}, false},
		{"one paragraph has no trailers", "Agentx-Machine: " + aMachine + "\n", ForkTrailers{}, false},
		{"quoted in the body, not the last paragraph", "s\n\nAgentx-Machine: " + aMachine + "\n\nSigned-off-by: me\n", ForkTrailers{}, false},
		{"an import's trailers and unknown ones are ignored", message("https://github.com/example/skills", ".", hashID) + "Agentx-Later: x\n", ForkTrailers{}, false},
		{"given twice", "s\n\nAgentx-Machine: " + aMachine + "\nAgentx-Machine: " + aMachine + "\n", ForkTrailers{}, true},
		{"a machine of the wrong length", "s\n\nAgentx-Machine: abc\n", ForkTrailers{}, true},
		{"a base that is no object id", "s\n\nAgentx-Base: main\n", ForkTrailers{}, true},
		{"a plugin's origin", "s\n\nAgentx-Origin-Skill: format\nAgentx-Origin-Plugin: formatter\nAgentx-Origin-Marketplace: acme\nAgentx-Origin-URL: https://github.com/acme/formatter\n",
			ForkTrailers{Origin: Origin{Skill: "format", Plugin: "formatter", Marketplace: "acme", URL: "https://github.com/acme/formatter"}}, false},
		{"a skill's origin", "s\n\nAgentx-Origin-Skill: My_Skill.v2\n", ForkTrailers{Origin: Origin{Skill: "My_Skill.v2"}}, false},
		{"an origin without its skill", "s\n\nAgentx-Origin-Plugin: formatter\n", ForkTrailers{}, true},
		{"a marketplace without its plugin", "s\n\nAgentx-Origin-Skill: format\nAgentx-Origin-Marketplace: acme\n", ForkTrailers{}, true},
		{"an origin's skill given twice", "s\n\nAgentx-Origin-Skill: a\nAgentx-Origin-Skill: b\n", ForkTrailers{}, true},
		{"an origin name with a space", "s\n\nAgentx-Origin-Skill: a\nAgentx-Origin-Plugin: two words\n", ForkTrailers{}, true},
		{"an origin name with a Unicode line break", "s\n\nAgentx-Origin-Skill: a\u0085b\n", ForkTrailers{}, true},
		{"an origin name too long", "s\n\nAgentx-Origin-Skill: " + strings.Repeat("a", 256) + "\n", ForkTrailers{}, true},
		{"an origin URL that is no web URL", "s\n\nAgentx-Origin-Skill: a\nAgentx-Origin-URL: ssh://git@github.com/acme/formatter\n", ForkTrailers{}, true},
		{"an origin URL with a password", "s\n\nAgentx-Origin-Skill: a\nAgentx-Origin-URL: https://me:secret@github.com/acme/formatter\n", ForkTrailers{}, true},
	} {
		got, err := ParseFork(tc.message)
		if (err != nil) != tc.err || got != tc.want {
			t.Errorf("%s: ParseFork = %+v, %v; want %+v, error %v", tc.name, got, err, tc.want, tc.err)
		}
		if err != nil && !errors.Is(err, ErrForkTrailer) {
			t.Errorf("%s: the error %v is not ErrForkTrailer", tc.name, err)
		}
	}

	for _, tc := range []struct {
		name, subject, body string
		t                   ForkTrailers
		err                 bool
	}{
		{"creation", "Create pdf", "", ForkTrailers{Machine: aMachine}, false},
		{"merge with a body", "pdf: merge", "two lines\nof body", ForkTrailers{Base: commitID, Machine: aMachine}, false},
		{"a body ending in a trailer of its own", "s", "Agentx-Machine: " + aMachine, ForkTrailers{}, true},
		{"a body ending in the user's trailers", "s", "why\n\nSigned-off-by: Ada <ada@example.com>\n  continued", ForkTrailers{Machine: aMachine}, false},
		{"a value git would not read back", "s", "", ForkTrailers{Machine: "not hex"}, true},
		{"a fork of a plugin's skill", "Fork format from plugin formatter", "",
			ForkTrailers{Origin: Origin{Skill: "format", Plugin: "formatter", Marketplace: "acme", URL: "https://github.com/acme/formatter"}, Machine: aMachine}, false},
		{"an origin URL that is no web URL", "s", "", ForkTrailers{Origin: Origin{Skill: "format", URL: "file:///plugins/formatter"}}, true},
	} {
		m, err := ForkMessage(tc.subject, tc.body, tc.t)
		if (err != nil) != tc.err {
			t.Errorf("%s: ForkMessage = %q, %v; want error %v", tc.name, m, err, tc.err)
			continue
		}
		if err != nil {
			continue
		}
		if got, err := ParseFork(m); err != nil || got != tc.t || !strings.HasPrefix(m, tc.subject+"\n") {
			t.Errorf("%s: %q reads back as %+v, %v", tc.name, m, got, err)
		}
	}
	if m, _ := ForkMessage("s", "", ForkTrailers{Origin: Origin{Skill: "f", Plugin: "p", Marketplace: "m", URL: "https://example.com/p"}, Machine: aMachine}); m != "s\n\n"+
		"Agentx-Origin-Skill: f\nAgentx-Origin-Plugin: p\nAgentx-Origin-Marketplace: m\nAgentx-Origin-URL: https://example.com/p\nAgentx-Machine: "+aMachine+"\n" {
		t.Errorf("a fork's message with an origin reads %q", m)
	}
	// The user's trailers and agentx's make one block, which git reads as a
	// whole; a paragraph that only looks like one in part stays apart.
	for body, want := range map[string]string{
		"Signed-off-by: Ada <ada@example.com>": "Fix\n\nSigned-off-by: Ada <ada@example.com>\nAgentx-Machine: " + aMachine + "\n",
		"See: the notes\nfor why":              "Fix\n\nSee: the notes\nfor why\n\nAgentx-Machine: " + aMachine + "\n",
	} {
		if m, _ := ForkMessage("Fix", body, ForkTrailers{Machine: aMachine}); m != want {
			t.Errorf("with the body %q the message reads %q, want %q", body, m, want)
		}
	}
}

// TestResolveWalksFirstParents is the read rule over histories built by
// hand, one shape per case.
// oid is an object id made up for a commit named in a test.
func oid(name string) string { return fmt.Sprintf("%x", sha1.Sum([]byte(name))) }

func TestResolveWalksFirstParents(t *testing.T) {
	t.Parallel()
	imp := Import{Source: "https://github.com/example/skills", Path: "pdf", Hash: hashID}
	other := imp
	other.Hash = otherHash
	importMsg, otherMsg := imp.Message(), other.Message()
	own := func(trailers ...string) string {
		return "own commit\n\n" + strings.Join(trailers, "\n") + "\n"
	}
	commit := func(id, message string, parents ...string) Commit {
		for i, p := range parents {
			parents[i] = oid(p)
		}
		return Commit{ID: oid(id), Tree: "tree-" + id, Parents: parents, Message: message}
	}
	history := func(cs ...Commit) map[string]Commit {
		m := map[string]Commit{}
		for _, c := range cs {
			m[c.ID] = c
		}
		return m
	}
	created := own("Agentx-Machine: " + aMachine)
	for _, tc := range []struct {
		name    string
		tip     string
		commits map[string]Commit
		want    ForkLineage
		problem string
	}{
		{"the tip is an import", oid("i1"), history(commit("i1", importMsg)),
			ForkLineage{Base: oid("i1"), BaseTree: "tree-i1", Import: imp}, ""},
		{"a creation over an import", oid("e"), history(commit("i1", importMsg), commit("c", created, "i1"), commit("e", "an edit\n", "c")),
			ForkLineage{Created: oid("c"), Base: oid("i1"), BaseTree: "tree-i1", Import: imp}, ""},
		{"a merge naming its base", oid("m"), history(
			commit("i1", importMsg), commit("i2", otherMsg),
			commit("c", created, "i1"),
			commit("m", own("Agentx-Base: "+oid("i2")), "c", "i2")),
			ForkLineage{Created: oid("c"), Base: oid("i2"), BaseTree: "tree-i2", Import: other}, ""},
		{"a fork of a fork stops at the nearer creation", oid("c2"), history(
			commit("i1", importMsg), commit("c", created, "i1"),
			commit("r", "Rename alpha to beta\n", "c"),
			commit("c2", own("Agentx-Origin-Skill: beta"), "r")),
			ForkLineage{Created: oid("c2"), Base: oid("i1"), BaseTree: "tree-i1", Import: imp}, ""},
		{"renames above the creation commit, nearest first", oid("r2"), history(
			commit("g", created), commit("r1", "Rename alpha to beta\n", "g"),
			commit("e", "Rename this to that, an edit\n", "r1"), commit("r2", "Rename beta to gamma\n", "e")),
			ForkLineage{Created: oid("g"), NoUpstream: true, Renamed: []string{"beta", "alpha"}}, ""},
		{"made by skill new", oid("e"), history(commit("g", created), commit("e", "an edit\n", "g")),
			ForkLineage{Created: oid("g"), NoUpstream: true}, ""},
		{"a merge of an unrelated history", oid("m"), history(
			commit("g", created), commit("h", created),
			commit("m", own("Agentx-Machine: "+aMachine), "g", "h")),
			ForkLineage{Created: oid("g"), NoUpstream: true}, ""},
		{"a base that is no import", oid("m"), history(
			commit("g", created), commit("x", "a plain commit\n"),
			commit("m", own("Agentx-Base: "+oid("x")), "g", "x")),
			ForkLineage{Created: oid("g")}, "which is not an import commit"},
		{"a base outside the history", oid("m"), history(
			commit("i1", importMsg), commit("g", created),
			commit("m", own("Agentx-Base: "+oid("i1")), "g")),
			ForkLineage{Created: oid("g")}, "which is not an import commit in its history"},
		{"an import message on a commit with a parent is no base", oid("q"), history(
			commit("g", created), commit("q", importMsg, "g")),
			ForkLineage{Created: oid("g"), NoUpstream: true}, ""},
		{"a commit missing from the history", oid("e"), history(commit("e", "an edit\n", "gone")),
			ForkLineage{}, "does not hold the commit " + oid("gone")},
	} {
		got := Resolve(tc.tip, tc.commits)
		problem := got.Problem
		got.Problem = ""
		if !reflect.DeepEqual(got, tc.want) || (tc.problem == "") != (problem == "") || !strings.Contains(problem, tc.problem) {
			t.Errorf("%s: Resolve = %+v, problem %q; want %+v, problem %q", tc.name, got, problem, tc.want, tc.problem)
		}
	}
}

// TestReadForksWalksOnceForEveryFork reads two forks sharing a history,
// one faked as its own import commit, and one whose tip copies an import's
// message onto a commit with a parent, which is no import, with the lineage
// read back from what git wrote.
func TestReadForksWalksOnceForEveryFork(t *testing.T) {
	t.Parallel()
	requireGit(t)
	r, gitDir := newRepo(t)
	ctx := context.Background()
	commitOf := func(message string, parents ...string) string {
		args := []string{"commit-tree", "4b825dc642cb6eb9a060e54bf8d69288fbee4904"}
		for _, p := range parents {
			args = append(args, "-p", p)
		}
		out, err := r.IsolatedInput(ctx, gitDir, strings.NewReader(message), args...)
		if err != nil {
			t.Fatal(err)
		}
		return strings.TrimSpace(out)
	}
	imp := Import{Source: "https://github.com/example/skills", Path: "pdf", Hash: hashID}
	base := commitOf(imp.Message())
	first := commitOf("Fork pdf\n\nAgentx-Machine: "+aMachine+"\n", base)
	second := commitOf("Fork pdf2\n\nAgentx-Origin-Skill: pdf\n", first)
	copied := commitOf(imp.Message(), first)
	recs := map[string]Record{
		"pdf":    {Name: "pdf", Kind: KindFork, Commit: first},
		"pdf2":   {Name: "pdf2", Kind: KindFork, Commit: second},
		"faked":  {Name: "faked", Kind: KindFork, Commit: base, Tree: "t", Import: imp, HasImport: true, Parentless: true},
		"copied": {Name: "copied", Kind: KindFork, Commit: copied, Import: imp, HasImport: true},
		"manage": {Name: "manage", Kind: KindManaged, Commit: base, Import: imp, HasImport: true},
	}
	cache := NewWalkCache()
	if err := ReadForks(ctx, r, gitDir, recs, cache); err != nil {
		t.Fatal(err)
	}
	if l := recs["pdf"].Fork; l == nil || l.Created != first || l.Base != base || l.Import != imp {
		t.Errorf("pdf reads %+v", l)
	}
	if l := recs["pdf2"].Fork; l == nil || l.Created != second || l.Base != base {
		t.Errorf("pdf2 reads %+v", l)
	}
	if l := recs["faked"].Fork; l == nil || l.Created != "" || l.Base != base || l.BaseTree != "t" {
		t.Errorf("a fork whose tip is an import reads %+v", l)
	}
	if l := recs["copied"].Fork; l == nil || l.Created != first || l.Base != base {
		t.Errorf("a fork whose tip copies an import's message reads %+v", l)
	}
	if recs["manage"].Fork != nil {
		t.Error("a managed record was given a fork lineage")
	}
	if n := len(cache.lineages); n != 3 {
		t.Errorf("the cache holds %d tips, want the three walked", n)
	}
}

// TestWalkCacheIsSharedByGoroutines keeps and reads lineages from several
// goroutines at once, as serve's scans and update checks do;
// the race detector fails it if the cache is not guarded.
func TestWalkCacheIsSharedByGoroutines(t *testing.T) {
	t.Parallel()
	cache := NewWalkCache()
	var wg sync.WaitGroup
	for i := range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			tip := fmt.Sprint(i)
			cache.put(map[string]ForkLineage{tip: {Created: tip}})
			if l, ok := cache.get(tip); !ok || l.Created != tip {
				t.Errorf("tip %s reads %+v, %v", tip, l, ok)
			}
		}()
	}
	wg.Wait()
	var none *WalkCache
	none.put(map[string]ForkLineage{"a": {}})
	if _, ok := none.get("a"); ok {
		t.Error("a nil cache kept a lineage")
	}
}

func TestIsOriginName(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name string
		want bool
	}{
		{"format", true},
		{"My_Skill.v2", true},
		{strings.Repeat("é", 255), true},
		{"", false},
		{"two words", false},
		{"\u00a0alpha", false},
		{"a\u0085b", false},
		{"a\x7fb", false},
		{"a\xffb", false},
		{strings.Repeat("a", 256), false},
	} {
		if got := IsOriginName(tc.name); got != tc.want {
			t.Errorf("IsOriginName(%q) = %v, want %v", tc.name, got, tc.want)
		}
	}
}
