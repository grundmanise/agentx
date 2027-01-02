package evals

import (
	"encoding/json"
	"path/filepath"
	"slices"
	"strings"
)

// Agent is an agent client whose command line tool can run an eval.
type Agent struct {
	ID        string // the agent client's id, as a scan names it
	Name      string
	Program   string
	SkillsDir string // where it reads the skills of the folder it runs in
	// args is the command line of j. The prompt goes on stdin.
	args func(j Job) []string
	// read takes one line the tool printed into o.
	read func(line []byte, j Job, o *Outcome)
}

// Job is one thing to ask an agent.
type Job struct {
	Model  string // "" for the agent's own
	Effort string // "" for the model's own
	Skill  string // the skill whose use is looked for; "" for none
	// SkillsOff are the SKILL.md files the agent would find outside the
	// folder it runs in, which it is told not to load.
	SkillsOff []string
	// Schema is the JSON Schema of the answer of a job that only answers and
	// uses no tool, and SchemaFile a file that holds it. "" for a run.
	Schema     string
	SchemaFile string
}

// Outcome is what came of a job.
type Outcome struct {
	Answer     string          // what the agent said last
	Structured json.RawMessage // the answer to a job with a schema
	Model      string          // the model that answered, when the tool names it
	SkillUsed  bool
	Tokens     int64
	Cost       *float64 // in US dollars, when the tool says
	Error      string   // why the agent gave up, "" when it finished
	Finished   bool     // the tool said that the turn ended
}

// Args is the command line of j, without the program.
func (a Agent) Args(j Job) []string { return a.args(j) }

// Read takes one line of the tool's stdout into o.
func (a Agent) Read(line []byte, j Job, o *Outcome) { a.read(line, j, o) }

// Agents are the agents an eval can run.
var Agents = []Agent{
	{ID: "claude-code", Name: "Claude Code", Program: "claude", SkillsDir: ".claude/skills", args: claudeArgs, read: readClaude},
	{ID: "codex", Name: "Codex", Program: "codex", SkillsDir: ".agents/skills", args: codexArgs, read: readCodex},
}

// Find is the agent with the id.
func Find(id string) (Agent, bool) {
	i := slices.IndexFunc(Agents, func(a Agent) bool { return a.ID == id })
	if i < 0 {
		return Agent{}, false
	}
	return Agents[i], true
}

// claudeTools are the tools a run of Claude Code has: the ones that work in
// the folder and read the web, and none that reaches the user's account.
const claudeTools = "Bash,Edit,Glob,Grep,NotebookEdit,Read,Skill,Task,WebFetch,WebSearch,Write"

// claudeSettings keep the user's memory, hooks and instructions out of a run,
// and its commands inside the folder.
const claudeSettings = `{"autoMemoryEnabled":false,"disableAllHooks":true,` +
	`"claudeMdExcludes":["**/CLAUDE.md","**/CLAUDE.local.md","**/AGENTS.md","**/.claude/rules/**"],` +
	`"sandbox":{"enabled":true,"failIfUnavailable":true,"allowUnsandboxedCommands":false}}`

// claudeMode is the permission mode of a run: it edits files without asking.
const claudeMode = "acceptEdits"

func claudeArgs(j Job) []string {
	args := []string{"-p", "--output-format", "stream-json", "--verbose", "--no-session-persistence",
		"--setting-sources", "project", "--strict-mcp-config"}
	if j.Schema != "" {
		args = append(args, "--tools", "", "--json-schema", j.Schema,
			"--settings", `{"autoMemoryEnabled":false,"disableAllHooks":true}`)
	} else {
		args = append(args, "--tools", claudeTools, "--permission-mode", claudeMode,
			"--allowedTools", "Skill,WebFetch,WebSearch", "--settings", claudeSettings)
	}
	if j.Model != "" {
		args = append(args, "--model", j.Model)
	}
	if j.Effort != "" {
		args = append(args, "--effort", j.Effort)
	}
	return args
}

func readClaude(line []byte, j Job, o *Outcome) {
	var ev struct {
		Type    string `json:"type"`
		Mode    string `json:"permissionMode"`
		Message struct {
			Model   string `json:"model"`
			Content []struct {
				Type  string `json:"type"`
				Name  string `json:"name"`
				Input struct {
					Skill    string `json:"skill"`
					FilePath string `json:"file_path"`
				} `json:"input"`
			} `json:"content"`
		} `json:"message"`
		IsError    bool            `json:"is_error"`
		Result     string          `json:"result"`
		Errors     []string        `json:"errors"`
		Structured json.RawMessage `json:"structured_output"`
		Cost       *float64        `json:"total_cost_usd"`
		Usage      struct {
			Input      int64 `json:"input_tokens"`
			CacheWrite int64 `json:"cache_creation_input_tokens"`
			CacheRead  int64 `json:"cache_read_input_tokens"`
			Output     int64 `json:"output_tokens"`
		} `json:"usage"`
	}
	// A user message's content may be a string, which is nothing to read.
	if json.Unmarshal(line, &ev) != nil {
		return
	}
	switch ev.Type {
	case "system":
		if j.Schema == "" && ev.Mode != "" && ev.Mode != claudeMode {
			o.Error = "Claude Code is not allowed to edit files here: its permission mode is " + ev.Mode
		}
	case "assistant":
		if o.Model == "" && !strings.HasPrefix(ev.Message.Model, "<") {
			o.Model = ev.Message.Model
		}
		for _, c := range ev.Message.Content {
			if c.Type == "tool_use" && (c.Name == "Skill" && c.Input.Skill == j.Skill || readsSkill(c.Input.FilePath, j.Skill)) {
				o.SkillUsed = true
			}
		}
	case "result":
		o.Finished = true
		o.Answer, o.Structured, o.Cost = ev.Result, ev.Structured, ev.Cost
		o.Tokens = ev.Usage.Input + ev.Usage.CacheWrite + ev.Usage.CacheRead + ev.Usage.Output
		if ev.IsError {
			o.Error = ev.Result
			if o.Error == "" {
				o.Error = strings.Join(ev.Errors, "; ")
			}
			if o.Error == "" {
				o.Error = "the turn failed"
			}
		}
	}
}

func codexArgs(j Job) []string {
	args := []string{"exec", "--json", "--ephemeral", "--skip-git-repo-check", "--ignore-user-config", "--ignore-rules",
		"-c", "project_doc_max_bytes=0"}
	if len(j.SkillsOff) > 0 {
		off := make([]string, len(j.SkillsOff))
		for i, path := range j.SkillsOff {
			quoted, _ := json.Marshal(path) // a JSON string is a TOML basic string
			off[i] = "{path=" + string(quoted) + ",enabled=false}"
		}
		args = append(args, "-c", "skills.config=["+strings.Join(off, ",")+"]")
	}
	if j.Schema != "" {
		args = append(args, "--sandbox", "read-only", "--output-schema", j.SchemaFile)
	} else {
		args = append(args, "--sandbox", "workspace-write")
	}
	if j.Model != "" {
		args = append(args, "--model", j.Model)
	}
	if j.Effort != "" {
		args = append(args, "-c", "model_reasoning_effort="+j.Effort)
	}
	return append(args, "-")
}

func readCodex(line []byte, j Job, o *Outcome) {
	var ev struct {
		Type string `json:"type"`
		Item struct {
			Type    string `json:"type"`
			Text    string `json:"text"`
			Command string `json:"command"`
		} `json:"item"`
		Usage struct {
			Input  int64 `json:"input_tokens"` // the cached ones included
			Output int64 `json:"output_tokens"`
		} `json:"usage"`
		Error struct {
			Message string `json:"message"`
		} `json:"error"`
	}
	if json.Unmarshal(line, &ev) != nil {
		return
	}
	switch ev.Type {
	case "item.completed":
		switch ev.Item.Type {
		case "agent_message":
			o.Answer = ev.Item.Text
			if j.Schema != "" {
				o.Structured = json.RawMessage(ev.Item.Text)
			}
		case "command_execution":
			if readsSkill(ev.Item.Command, j.Skill) {
				o.SkillUsed = true
			}
		}
	case "turn.completed":
		o.Finished = true
		o.Tokens = ev.Usage.Input + ev.Usage.Output
		o.Model = j.Model
	case "turn.failed":
		o.Finished = true
		o.Error = ev.Error.Message
		if o.Error == "" {
			o.Error = "the turn failed"
		}
	}
}

// readsSkill reports whether text, a path or a command, names the SKILL.md
// of the skill.
func readsSkill(text, skill string) bool {
	return skill != "" && strings.Contains(filepath.ToSlash(text), "skills/"+skill+"/SKILL.md")
}

// Model is a model an agent takes.
type Model struct {
	ID, Label string
	Efforts   []string
}

var claudeEfforts = []string{"low", "medium", "high", "xhigh", "max"}

// ClaudeModels are the models of Claude Code, by the aliases that name the
// latest of each. Its tool lists none.
var ClaudeModels = []Model{
	{"", "Default", claudeEfforts},
	{"fable", "Fable", claudeEfforts},
	{"opus", "Opus", claudeEfforts},
	{"sonnet", "Sonnet", claudeEfforts},
	{"haiku", "Haiku", []string{}},
}

// codexModel is a model of Codex's catalog.
type codexModel struct {
	Slug       string `json:"slug"`
	Name       string `json:"display_name"`
	Visibility string `json:"visibility"`
	Priority   int    `json:"priority"`
	Levels     []struct {
		Effort string `json:"effort"`
	} `json:"supported_reasoning_levels"`
}

// CodexModels reads the catalog `codex debug models` prints, in the order
// Codex offers them.
func CodexModels(catalog []byte) ([]Model, error) {
	var c struct {
		Models []codexModel `json:"models"`
	}
	if err := json.Unmarshal(catalog, &c); err != nil {
		return nil, err
	}
	slices.SortStableFunc(c.Models, func(a, b codexModel) int { return a.Priority - b.Priority })
	var models []Model
	for _, m := range c.Models {
		if m.Visibility != "list" {
			continue
		}
		efforts := []string{}
		for _, l := range m.Levels {
			// Persistent works on for up to a day.
			if l.Effort != "persistent" {
				efforts = append(efforts, l.Effort)
			}
		}
		models = append(models, Model{m.Slug, m.Name, efforts})
	}
	return models, nil
}
