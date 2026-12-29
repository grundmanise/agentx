package cli

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
)

// withIdentity gives the user of h a global git identity, as git config
// --global user.name and user.email would.
func (h *harness) withIdentity(name, email string) {
	h.t.Helper()
	f, err := os.OpenFile(filepath.Join(h.home, ".gitconfig"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		h.t.Fatal(err)
	}
	defer f.Close()
	if _, err := f.WriteString("[user]\n\tname = " + name + "\n\temail = " + email + "\n"); err != nil {
		h.t.Fatal(err)
	}
}

// invocation is an invocation of agentx for h's user, for a test that calls
// what a command runs directly, with its output discarded.
func (h *harness) invocation() *invocation {
	var sink strings.Builder
	return &invocation{env: h.env, dirs: home.Dirs{Home: h.agentx, Library: h.library, Config: h.config},
		git: gitx.New(h.env, false, func(string, ...any) {}), out: &writer{stdout: &sink, stderr: &sink, env: h.env}}
}

// record records the edits of h's skill called name on its branch, as an
// update records them first, and returns the branch's new tip. It is how a
// test gives a skill of this machine a commit of its own, in the test's own
// process.
func (h *harness) record(name string) string {
	h.t.Helper()
	ctx := context.Background()
	inv := h.invocation()
	gitDir := gitx.StorePath(h.agentx)
	records, err := lineage.List(ctx, inv.git, gitDir)
	if err != nil {
		h.t.Fatal(err)
	}
	tip := records[name].Commit
	site, err := inv.forkSiteOf(ctx, gitDir, records[name])
	if err != nil {
		h.t.Fatal(err)
	}
	var w *forkWriter
	site, f := inv.recordFirst(ctx, &w, site, "recorded", nil)
	if f != nil {
		h.t.Fatalf("recording %s: %s", name, f.message)
	}
	if site.rec.Commit == tip {
		h.t.Fatalf("%s holds no edits to record", name)
	}
	return site.rec.Commit
}

// commitFork writes notes as notes.md of h's skill of this machine called
// name, records it, and returns the branch's new tip.
func (h *harness) commitFork(name, notes string) string {
	h.t.Helper()
	writeFile(h.t, filepath.Join(h.forkDir(name), "notes.md"), notes)
	return h.record(name)
}

// publishChildEnv marks the process TestPublishRecoversWhereItWasKilled
// starts, which publishes the skill it names and is killed part way.
const publishChildEnv = "AGENTX_TEST_PUBLISH_CHILD"

// TestPublishChildProcess is not a test: it is the body of that process.
// It does nothing when the variable that marks it is not set.
func TestPublishChildProcess(t *testing.T) {
	name := os.Getenv(publishChildEnv)
	if name == "" {
		t.Skip("not the skill publish child process")
	}
	env := processEnv()
	os.Exit(Run(context.Background(), []string{"skill", "publish", name}, env, strings.NewReader(""), os.Stdout, os.Stderr))
}

// TestCommitSubject is the subject of the commit that records the edits of
// a skill of this machine.
func TestCommitSubject(t *testing.T) {
	t.Parallel()
	f := func(path, status string) changedFile { return changedFile{Path: path, Status: status} }
	for _, tc := range []struct {
		files []changedFile
		want  string
	}{
		{[]changedFile{f("SKILL.md", diffModified)}, "notes: edit SKILL.md"},
		{[]changedFile{f("a.md", diffAdded), f("b.md", diffDeleted)}, "notes: add a.md and delete b.md"},
		{[]changedFile{f("a.md", diffAdded), f("b.md", diffModified), f("c.md", diffDeleted)}, "notes: add a.md, edit b.md and 1 more file"},
		{[]changedFile{f("a.md", diffAdded), f("b.md", diffAdded), f("c", diffAdded), f("d", diffAdded), f("e", diffAdded)}, "notes: add a.md, add b.md and 3 more files"},
		{[]changedFile{f("two\nlines.md", diffAdded)}, "notes: add two lines.md"},
		{nil, "notes: edit"},
	} {
		equal(t, tc.want, commitSubject("notes", tc.files), tc.want)
	}
}

// TestPublishCommand: the command line that publishes a skill, as a hint
// gives it, its name a shell word, and after "--" when it starts with a
// dash.
func TestPublishCommand(t *testing.T) {
	t.Parallel()
	for name, want := range map[string]string{
		"notes":    "agentx skill publish notes",
		"my notes": "agentx skill publish 'my notes'",
		"-x":       "agentx skill publish -- -x",
	} {
		equal(t, name, publishCommand(name), want)
	}
}
