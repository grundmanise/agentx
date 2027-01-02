package cli

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/testshim"
)

// fakeClaude answers as Claude Code does. Asked for checks or grades, it
// passes the results that say NOTES; asked for anything else, it does so
// with the skill alone. It writes down what each run found in its folder.
const fakeClaude = `#!/bin/sh
prompt=$(cat)
case "$*" in
*'"checks":{"type":"array","items":{"type":"string"}}'*)
	echo '{"type":"result","result":"","structured_output":{"checks":["Says notes"]},"total_cost_usd":0.5,"usage":{"output_tokens":5}}' ;;
*--json-schema*)
	results=$(printf '%s\n' "$prompt" | awk '
		/^<result number/ { if (n++) printf ","; pass = "false" }
		/^\+NOTES/ { pass = "true" }
		/^<\/result>/ { printf "{\"checks\":[{\"evidence\":\"seen\",\"passed\":%s}]}", pass }')
	echo '{"type":"result","result":"","structured_output":{"results":['"$results"']},"total_cost_usd":0.5,"usage":{"output_tokens":5}}' ;;
*)
	{ git remote; git log --format=%s; cat edited new; ls -A; git status --short; } > "$EVAL_LOG.$$" 2>&1
	if [ -f .claude/skills/notes/SKILL.md ]; then
		echo NOTES > out.md
		git add out.md && git -c user.name=t -c user.email=t@example.com commit -qm "add the notes"
		echo '{"type":"assistant","message":{"model":"claude-x","content":[{"type":"tool_use","name":"Skill","input":{"skill":"notes"}}]}}'
	fi
	echo '{"type":"result","result":"Done","total_cost_usd":0.1,"usage":{"output_tokens":10}}' ;;
esac
`

// evalHarness is a harness with a fake Claude Code in PATH. Each
// run says what it found in a file that starts with log.
func evalHarness(t *testing.T, script string) (h *harness, log string) {
	h = newHarness(t)
	bin := filepath.Join(h.home, "bin")
	if err := os.MkdirAll(bin, 0o755); err != nil {
		t.Fatal(err)
	}
	testshim.Write(t, filepath.Join(bin, "claude"), script)
	h.env["PATH"] = bin + string(filepath.ListSeparator) + h.env["PATH"]
	log = filepath.Join(h.home, "log")
	h.env["EVAL_LOG"] = log
	return h, log
}

// TestEval runs an eval of a skill of a source that is not installed in a
// copy of a repository, then lists, shows and removes it.
func TestEval(t *testing.T) {
	t.Parallel()
	h, log := evalHarness(t, fakeClaude)
	src := h.newSourceRepo("source", false)
	src.skill("skills/notes", "notes", "Write notes", nil)
	src.commit("add notes")
	h.mustRun("source", "add", src.url)

	project := filepath.Join(h.home, "project")
	git := gitx.New(h.env, false, func(string, ...any) {})
	inProject := func(args ...string) string {
		out, err := git.InCheckout(t.Context(), project, args...)
		if err != nil {
			t.Fatal(err)
		}
		return out
	}
	write := func(path, text string) {
		path = filepath.Join(project, path)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write("edited", "before\n")
	write(".claude/skills/other/SKILL.md", "---\nname: other\n---\n")
	inProject("init", "-q")
	inProject("add", "-A")
	inProject("commit", "-qm", "start the project")
	inProject("remote", "add", "origin", "https://example.com/project.git")
	write("edited", "after\n")
	write("new", "untracked\n")

	out := h.mustRun("--json", "eval", "run", "notes", "--source", src.url, "--prompt", "Write notes", "--folder", project, "--runs", "2")
	var evals, runs []jsonEvent
	for _, ev := range h.events(out.stdout) {
		switch ev["type"] {
		case "eval":
			evals = append(evals, ev)
		case "eval_run":
			runs = append(runs, ev)
		}
	}
	equal(t, "eval events", len(evals), 2)
	equal(t, "run events", len(runs), 12) // running, grading and done, twice a side
	ev := evals[1]
	with, without := ev["with"].(map[string]any), ev["without"].(map[string]any)
	equal(t, "score with", with["score"], 1.0)
	equal(t, "score without", without["score"], 0.0)
	equal(t, "runs that used the skill", with["skill_used"], 2.0)
	if confidence := ev["confidence"].(float64); confidence < 0.9 {
		t.Errorf("confidence = %v", confidence)
	}
	equal(t, "cost of the checks and two pairs", ev["grading"].(map[string]any)["cost_usd"], 1.5)
	first := with["runs"].([]any)[0].(map[string]any)
	contains(t, "diff", first["diff"].(string), "+NOTES")
	contains(t, "answer", first["answer"].(string), "add the notes")

	found, _ := filepath.Glob(log + ".*")
	equal(t, "runs", len(found), 4)
	for _, path := range found {
		b, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		contains(t, "the copy", string(b), "start the project\nafter\nuntracked\n")
		for _, hidden := range []string{"origin", "other", ".claude/", " D "} {
			if strings.Contains(string(b), hidden) {
				t.Errorf("a run saw %q:\n%s", hidden, b)
			}
		}
	}
	equal(t, "the project's own file", inProject("status", "--short"), " M edited\n?? new\n")

	listed := h.events(h.mustRun("--json", "eval", "list").stdout)[0]
	equal(t, "listed eval", listed["id"], ev["id"])
	if _, ok := listed["with"].(map[string]any)["runs"].([]any)[0].(map[string]any)["answer"]; ok {
		t.Error("eval list carries an answer")
	}
	id := ev["id"].(string)
	contains(t, "eval show", h.mustRun("eval", "show", id).stdout, "+100")
	h.mustRun("eval", "remove", id)
	equal(t, "removed eval", h.run("eval", "show", id).exit, exitNotFound.exit)
}

func TestEvalRefusals(t *testing.T) {
	t.Parallel()
	h, _ := evalHarness(t, "#!/bin/sh\ncat > /dev/null\n"+`echo '{"type":"result","is_error":true,"result":"Not logged in"}'`+"\n")
	h.addLibrarySkill(t, "notes")
	h.env["PATH"] = strings.Split(h.env["PATH"], ":")[0] + ":/usr/bin:/bin"
	link := filepath.Join(t.TempDir(), "link")
	if err := os.Symlink(h.home, link); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name string
		args []string
		exit status
		text string
	}{
		{"no prompt", []string{"notes"}, exitUsage, "needs a prompt"},
		{"too many runs", []string{"notes", "--prompt", "p", "--runs", "11"}, exitUsage, "1 to 10"},
		{"an agent with no tool here", []string{"notes", "--prompt", "p", "--agent", "codex"}, exitNotFound, "Codex has no command line tool"},
		{"the home folder", []string{"notes", "--prompt", "p", "--folder", h.home}, exitRefused, "home folder"},
		{"a link to the home folder", []string{"notes", "--prompt", "p", "--folder", link}, exitRefused, "home folder"},
		{"an agent that is not signed in", []string{"notes", "--prompt", "p", "--check", "c", "--runs", "1"}, exitRefused, "Not logged in"},
	} {
		out := h.run(append([]string{"eval", "run"}, tc.args...)...)
		equal(t, tc.name, out.exit, tc.exit.exit)
		contains(t, tc.name, out.stderr, tc.text)
	}
	if left, _ := filepath.Glob(filepath.Join(h.agentx, "evals", "*")); len(left) > 0 {
		t.Errorf("a failed eval left %v", left)
	}
}
