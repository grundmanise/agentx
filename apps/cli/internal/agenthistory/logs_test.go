package agenthistory

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// at is a time of the test's day, by its seconds.
func at(s float64) time.Time {
	return time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC).Add(time.Duration(s * float64(time.Second)))
}

func ts(s float64) string { return at(s).Format("2006-01-02T15:04:05.000Z") }

func TestFind(t *testing.T) {
	t.Parallel()
	claude := func(end float64, name, input string) []string {
		lines := []string{
			`{"type":"mode","mode":"default"}`,
			fmt.Sprintf(`{"type":"user","timestamp":%q,"sessionId":"s1","cwd":"/u/proj","message":{"content":"hi"}}`, ts(0)),
			fmt.Sprintf(`{"type":"assistant","timestamp":%q,"sessionId":"s1","cwd":"/u/proj","message":{"content":[{"type":"tool_use","id":"t1","name":%q,"input":%s}]}}`, ts(10), name, input),
		}
		if end > 0 {
			lines = append(lines, fmt.Sprintf(`{"type":"user","timestamp":%q,"sessionId":"s1","cwd":"/u/proj","message":{"content":[{"type":"tool_result","tool_use_id":"t1","content":"ok"}]}}`, ts(end)))
		}
		return append(lines, `{"type":"ai-title","aiTitle":"Tidy up","sessionId":"s1"}`)
	}
	const claudeLog = ".claude/projects/-u-proj/s1.jsonl"
	settings := []string{"/u/.claude/settings.json", "/u/dot/claude.json"}
	for _, tt := range []struct {
		name, log string
		lines     []string
		names     []string
		want      string // agent session title, "running" or ""
	}{
		{"an edit", claudeLog, claude(12, "Edit", `{"file_path":"/u/.claude/settings.json"}`), settings, "claude-code s1 Tidy up"},
		{"an edit of the file a symlink leads to", claudeLog, claude(12, "Write", `{"file_path":"/u/dot/claude.json"}`), settings, "claude-code s1 Tidy up"},
		{"a command with ~", claudeLog, claude(12, "Bash", `{"command":"sed -i s/a/b/ ~/.claude/settings.json"}`), settings, "claude-code s1 Tidy up"},
		{"a command in the folder", claudeLog, claude(12, "Bash", `{"command":"cd $HOME/.claude && jq . settings.json > t"}`), settings, "claude-code s1 Tidy up"},
		{"a path from where the session works", claudeLog, claude(12, "Bash", `{"command":"rm ../dot/claude.json"}`), settings, "claude-code s1 Tidy up"},
		{"another file of that name", claudeLog, claude(12, "Edit", `{"file_path":"/u/proj/.claude/settings.json"}`), settings, ""},
		{"a longer name", claudeLog, claude(12, "Bash", `{"command":"rm ~/.claude/settings.json.bak"}`), settings, ""},
		{"a text that names it", claudeLog, claude(12, "Write", `{"file_path":"/u/a.md","content":"~/.claude/settings.json"}`), settings, ""},
		{"a read", claudeLog, claude(12, "Read", `{"file_path":"/u/.claude/settings.json"}`), settings, ""},
		{"a call that ended before", claudeLog, claude(10.5, "Edit", `{"file_path":"/u/.claude/settings.json"}`), settings, ""},
		{"a call that still runs", claudeLog, claude(0, "Edit", `{"file_path":"/u/.claude/settings.json"}`), settings, "running"},
		{
			"a subagent", ".claude/projects/-u-proj/s1/subagents/agent-a.jsonl",
			claude(12, "Edit", `{"file_path":"/u/.claude/settings.json"}`), settings, "claude-code s1 ",
		},
		{
			"a Codex patch", ".codex/sessions/2026/12/01/rollout-x.jsonl", []string{
				fmt.Sprintf(`{"timestamp":%q,"type":"session_meta","payload":{"id":"c1","cwd":"/u/.codex"}}`, ts(0)),
				fmt.Sprintf(`{"timestamp":%q,"type":"response_item","payload":{"type":"custom_tool_call","name":"apply_patch","call_id":"k","input":"*** Begin Patch\n*** Update File: AGENTS.md\n"}}`, ts(10)),
				fmt.Sprintf(`{"timestamp":%q,"type":"response_item","payload":{"type":"custom_tool_call_output","call_id":"k","output":"ok"}}`, ts(12)),
			}, []string{"/u/.codex/AGENTS.md"}, "codex c1 Set me up",
		},
		{
			"a Codex command", ".codex/sessions/2026/12/01/rollout-x.jsonl", []string{
				fmt.Sprintf(`{"timestamp":%q,"type":"session_meta","payload":{"id":"c1","cwd":"/u"}}`, ts(0)),
				fmt.Sprintf(`{"timestamp":%q,"type":"response_item","payload":{"type":"function_call","name":"exec_command","call_id":"k","arguments":"{\"cmd\":\"echo hi > .codex/AGENTS.md\"}"}}`, ts(10)),
				fmt.Sprintf(`{"timestamp":%q,"type":"response_item","payload":{"type":"function_call_output","call_id":"k","output":"ok"}}`, ts(12)),
			}, []string{"/u/.codex/AGENTS.md"}, "codex c1 Set me up",
		},
		{
			"a Copilot edit", ".copilot/session-state/p1/events.jsonl", []string{
				fmt.Sprintf(`{"type":"session.start","timestamp":%q,"data":{"sessionId":"p1","context":{"cwd":"/u"}}}`, ts(0)),
				fmt.Sprintf(`{"type":"tool.execution_start","timestamp":%q,"data":{"toolCallId":"k","toolName":"edit","arguments":{"path":"/u/.copilot/settings.json"}}}`, ts(10)),
				fmt.Sprintf(`{"type":"tool.execution_complete","timestamp":%q,"data":{"toolCallId":"k"}}`, ts(12)),
			}, []string{"/u/.copilot/settings.json"}, "github-copilot p1 ",
		},
		{
			"a Gemini edit", ".gemini/tmp/x/chats/session-1.jsonl", []string{
				fmt.Sprintf(`{"sessionId":"g1","startTime":%q}`, ts(0)),
				fmt.Sprintf(`{"id":"m","timestamp":%q,"type":"gemini","toolCalls":[{"id":"k","name":"replace","args":{"file_path":"/u/.gemini/GEMINI.md"},"status":"executing","timestamp":%q}]}`, ts(10), ts(10)),
				fmt.Sprintf(`{"id":"m","timestamp":%q,"type":"gemini","toolCalls":[{"id":"k","name":"replace","args":{"file_path":"/u/.gemini/GEMINI.md"},"status":"success","timestamp":%q}]}`, ts(10), ts(12)),
				`{"$set":{"summary":"Be brief"}}`,
			}, []string{"/u/.gemini/GEMINI.md"}, "gemini-cli g1 Be brief",
		},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			root := t.TempDir()
			write := func(rel, text string) {
				path := filepath.Join(root, rel)
				if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
					t.Fatal(err)
				}
			}
			write(".codex/session_index.jsonl", `{"id":"c1","thread_name":"Old"}`+"\n"+`{"id":"c1","thread_name":"Set me up"}`+"\n")
			write(tt.log, strings.Join(tt.lines, "\n")+"\n")
			var logs []Log
			for id, dir := range map[string]string{"claude-code": ".claude", "codex": ".codex", "github-copilot": ".copilot", "gemini-cli": ".gemini", "junie": ".junie"} {
				logs = append(logs, Log{Agent: id, Dir: filepath.Join(root, dir)})
			}
			look := Find(context.Background(), logs, Edit{User: "/u", Names: tt.names, At: at(11)})
			got := ""
			if by := look.By; by != nil {
				got = by.Agent + " " + by.Session + " " + by.Title
			} else if look.Running {
				got = "running"
			}
			equal(t, "found", got, tt.want)
		})
	}
}

func TestBackwards(t *testing.T) {
	t.Parallel()
	long := strings.Repeat("y", 700<<10)
	text := "a\n" + long + "\nb\n\nc"
	var got []string
	for line := range backwards(strings.NewReader(text), int64(len(text))) {
		got = append(got, string(line))
	}
	equal(t, "lines", strings.Join(got, "|") == "c|b|"+long+"|a", true)
}
