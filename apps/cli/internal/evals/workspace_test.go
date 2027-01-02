package evals

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
)

// TestWorkspaceOfAChangedCheckout opens a checkout whose links and
// directories changed places since its commit, from a folder below its top:
// nothing outside the copy changes, and the copy holds what the checkout does.
func TestWorkspaceOfAChangedCheckout(t *testing.T) {
	t.Parallel()
	tmp, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	project, outside, work := filepath.Join(tmp, "project"), filepath.Join(tmp, "outside"), filepath.Join(tmp, "work")
	write := func(path, text string) {
		t.Helper()
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	read := func(path string) string {
		b, _ := os.ReadFile(path)
		return string(b)
	}
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	git := gitx.New(map[string]string{"PATH": os.Getenv("PATH"), "HOME": tmp,
		"GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.com", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@example.com"},
		false, func(string, ...any) {})
	inProject := func(args ...string) {
		t.Helper()
		_, err := git.InCheckout(t.Context(), project, args...)
		must(err)
	}

	write(filepath.Join(outside, "file"), "outside\n")
	write(filepath.Join(outside, ".claude", "settings.json"), "{}")
	write(filepath.Join(project, "dir", "file"), "committed\n")
	write(filepath.Join(project, "ignored"), "before\n")
	write(filepath.Join(project, ".gitignore"), "ignored\n")
	write(filepath.Join(project, "packages", ".agents", "skills", "other", "SKILL.md"), "other")
	must(os.Symlink(outside, filepath.Join(project, "link")))
	must(os.Symlink(outside, filepath.Join(project, "packages", "app")))
	inProject("init", "-q")
	inProject("add", "-A")
	inProject("add", "-f", "ignored")
	inProject("commit", "-qm", "start")

	must(os.Remove(filepath.Join(project, "link")))
	write(filepath.Join(project, "link", "file"), "inside\n")
	must(os.Remove(filepath.Join(project, "packages", "app")))
	must(os.MkdirAll(filepath.Join(project, "packages", "app"), 0o755))
	must(os.RemoveAll(filepath.Join(project, "dir")))
	must(os.Symlink(outside, filepath.Join(project, "dir")))

	must(os.Mkdir(work, 0o755))
	w, err := Open(t.Context(), git, filepath.Join(project, "packages", "app"), work, "")
	must(err)
	folder, err := w.Folder(t.Context(), "run")
	must(err)
	write(filepath.Join(folder.root, "ignored"), "after\n")
	done, err := folder.Work(t.Context(), "")
	must(err)

	if got := read(filepath.Join(outside, "file")); got != "outside\n" {
		t.Errorf("the file outside holds %q", got)
	}
	if read(filepath.Join(outside, ".claude", "settings.json")) != "{}" {
		t.Error("the agent directory outside is gone")
	}
	if got := read(filepath.Join(folder.root, "link", "file")); got != "inside\n" {
		t.Errorf("link/file in the copy holds %q", got)
	}
	if target, _ := os.Readlink(filepath.Join(folder.root, "dir")); target != outside {
		t.Errorf("dir in the copy links to %q", target)
	}
	if real, _ := filepath.EvalSymlinks(folder.Dir); real != folder.Dir {
		t.Errorf("the agent starts in %q", real)
	}
	if _, err := os.Lstat(filepath.Join(folder.root, "packages", ".agents")); err == nil {
		t.Error("the copy has the agent directory of packages")
	}
	if !strings.Contains(done.Diff, "+after") || strings.Count(done.Diff, "diff --git") != 1 {
		t.Errorf("the diff of the run:\n%s", done.Diff)
	}
}
