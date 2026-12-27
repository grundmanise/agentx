package agenthistory

import (
	"bytes"
	"cmp"
	"encoding/json"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

// Claude Code: projects/<project>/<session>.jsonl, and the logs of the
// session's subagents in a folder of its own.

type claudeLine struct {
	Timestamp time.Time `json:"timestamp"`
	SessionID string    `json:"sessionId"`
	Cwd       string    `json:"cwd"`
	Message   struct {
		Content json.RawMessage `json:"content"`
	} `json:"message"`
}

func claudeStart(line []byte, s *session) {
	var l claudeLine
	if json.Unmarshal(line, &l) == nil && !l.Timestamp.IsZero() {
		s.id, s.cwd, s.began = l.SessionID, l.Cwd, l.Timestamp
	}
}

func claudeTools(line []byte) step {
	var l claudeLine
	var parts []struct {
		Type      string          `json:"type"`
		ID        string          `json:"id"`
		Name      string          `json:"name"`
		Input     json.RawMessage `json:"input"`
		ToolUseID string          `json:"tool_use_id"`
	}
	if json.Unmarshal(line, &l) != nil || json.Unmarshal(l.Message.Content, &parts) != nil {
		return step{}
	}
	out := step{at: l.Timestamp, id: l.SessionID, cwd: l.Cwd}
	for _, p := range parts {
		switch {
		case p.Type == "tool_result":
			out.ended = append(out.ended, p.ToolUseID)
		case p.Type != "tool_use":
		case slices.Contains([]string{"Edit", "MultiEdit", "Write"}, p.Name):
			out.calls = append(out.calls, call{id: p.ID, input: field(p.Input, "file_path")})
		case p.Name == "Bash" || p.Name == "PowerShell":
			out.calls = append(out.calls, call{id: p.ID, input: field(p.Input, "command")})
		}
	}
	return out
}

// claudeTitle is the title the user gave the session, else the one Claude
// Code did, else the summary earlier versions wrote.
func claudeTitle(dir, path, id string) string {
	projects := filepath.Join(dir, "projects")
	rel, err := filepath.Rel(projects, path)
	if err != nil {
		return ""
	}
	project, _, _ := strings.Cut(rel, string(filepath.Separator))
	log := filepath.Join(projects, project, id+".jsonl")
	var custom, given, summary string
	for _, part := range []func(func([]byte) bool){lines(log, 0, maxTail), tail(log)} {
		for line := range part {
			if !bytes.Contains(line, []byte(`Title"`)) && !bytes.Contains(line, []byte(`"summary"`)) {
				continue
			}
			var l struct {
				CustomTitle string `json:"customTitle"`
				AITitle     string `json:"aiTitle"`
				Summary     string `json:"summary"`
			}
			if json.Unmarshal(line, &l) == nil {
				custom, given, summary = cmp.Or(l.CustomTitle, custom), cmp.Or(l.AITitle, given), cmp.Or(l.Summary, summary)
			}
		}
	}
	return cmp.Or(custom, given, summary)
}

// Codex: sessions/<year>/<month>/<day>/rollout-<time>-<session>.jsonl.

type codexLine struct {
	Timestamp time.Time `json:"timestamp"`
	Type      string    `json:"type"`
	Payload   struct {
		Type      string          `json:"type"`
		ID        string          `json:"id"`
		Cwd       string          `json:"cwd"`
		Name      string          `json:"name"`
		CallID    string          `json:"call_id"`
		Arguments string          `json:"arguments"`
		Input     string          `json:"input"`
		Action    json.RawMessage `json:"action"`
	} `json:"payload"`
}

func codexStart(line []byte, s *session) {
	var l codexLine
	if json.Unmarshal(line, &l) == nil && l.Type == "session_meta" {
		s.id, s.cwd, s.began = l.Payload.ID, l.Payload.Cwd, l.Timestamp
	}
}

func codexTools(line []byte) step {
	var l codexLine
	if json.Unmarshal(line, &l) != nil {
		return step{}
	}
	out, p := step{at: l.Timestamp}, l.Payload
	c := call{id: p.CallID}
	switch {
	case l.Type != "response_item":
		return step{}
	case strings.HasSuffix(p.Type, "_call_output"):
		out.ended = []string{p.CallID}
		return out
	case p.Type == "local_shell_call":
		c.input = field(p.Action, "command")
		c.cwd = strings.Join(field(p.Action, "working_directory"), "")
	case !slices.Contains([]string{"apply_patch", "exec", "exec_command", "shell", "shell_command"}, p.Name):
		return out
	case p.Type == "custom_tool_call":
		c.input = []string{p.Input}
	case p.Type == "function_call":
		args := json.RawMessage(p.Arguments)
		if c.input = texts(args); c.input == nil {
			c.input = []string{p.Arguments}
		}
		if dir := strings.Join(field(args, "workdir"), ""); filepath.IsAbs(dir) {
			c.cwd = dir
		}
	}
	out.calls = []call{c}
	return out
}

// codexTitle is the name of the session in the index of them, where the
// last one written counts.
func codexTitle(dir, _, id string) string {
	title := ""
	for line := range lines(filepath.Join(dir, "session_index.jsonl"), 0, maxLog) {
		var l struct {
			ID   string `json:"id"`
			Name string `json:"thread_name"`
		}
		if bytes.Contains(line, []byte(id)) && json.Unmarshal(line, &l) == nil && l.ID == id {
			title = l.Name
		}
	}
	return title
}

// GitHub Copilot: session-state/<session>/events.jsonl.

type copilotLine struct {
	Timestamp time.Time `json:"timestamp"`
	Type      string    `json:"type"`
	Data      struct {
		SessionID string `json:"sessionId"`
		Context   struct {
			Cwd string `json:"cwd"`
		} `json:"context"`
		ToolCallID string          `json:"toolCallId"`
		ToolName   string          `json:"toolName"`
		Arguments  json.RawMessage `json:"arguments"`
	} `json:"data"`
}

func copilotStart(line []byte, s *session) {
	var l copilotLine
	if json.Unmarshal(line, &l) == nil && l.Type == "session.start" {
		s.id, s.cwd, s.began = l.Data.SessionID, l.Data.Context.Cwd, l.Timestamp
	}
}

func copilotTools(line []byte) step {
	var l copilotLine
	if json.Unmarshal(line, &l) != nil {
		return step{}
	}
	out, d := step{at: l.Timestamp}, l.Data
	switch l.Type {
	case "tool.execution_complete":
		out.ended = []string{d.ToolCallID}
	case "tool.execution_start":
		c := call{id: d.ToolCallID}
		switch d.ToolName {
		case "create", "edit":
			c.input = field(d.Arguments, "path")
		case "bash", "powershell":
			c.input = field(d.Arguments, "command")
		case "apply_patch":
			c.input = texts(d.Arguments)
		default:
			return out
		}
		out.calls = []call{c}
	default:
		return step{}
	}
	return out
}

// Gemini CLI: tmp/<project>/chats/session-<time>-<id>.jsonl. A message is
// written again whenever one of its tool calls gets further.

func geminiStart(line []byte, s *session) {
	var l struct {
		SessionID string    `json:"sessionId"`
		StartTime time.Time `json:"startTime"`
	}
	if json.Unmarshal(line, &l) == nil && l.SessionID != "" {
		s.id, s.began = l.SessionID, l.StartTime
	}
}

func geminiTools(line []byte) step {
	var l struct {
		Timestamp time.Time `json:"timestamp"`
		ToolCalls []struct {
			ID        string          `json:"id"`
			Name      string          `json:"name"`
			Args      json.RawMessage `json:"args"`
			Status    string          `json:"status"`
			Timestamp time.Time       `json:"timestamp"`
		} `json:"toolCalls"`
	}
	if json.Unmarshal(line, &l) != nil {
		return step{}
	}
	out := step{at: l.Timestamp}
	for _, t := range l.ToolCalls {
		c := call{id: t.ID}
		switch t.Name {
		case "replace", "write_file":
			c.input = field(t.Args, "file_path")
		case "run_shell_command":
			c.input = field(t.Args, "command")
		default:
			continue
		}
		if slices.Contains([]string{"success", "error", "cancelled"}, t.Status) {
			c.ended = t.Timestamp
		}
		out.calls = append(out.calls, c)
	}
	return out
}

func geminiTitle(_, path, _ string) string {
	title := ""
	for _, part := range []func(func([]byte) bool){lines(path, 0, maxTail), tail(path)} {
		for line := range part {
			var l struct {
				Summary string `json:"summary"`
				Set     struct {
					Summary string `json:"summary"`
				} `json:"$set"`
			}
			if bytes.Contains(line, []byte(`"summary"`)) && json.Unmarshal(line, &l) == nil {
				title = cmp.Or(l.Set.Summary, l.Summary, title)
			}
		}
	}
	return title
}
