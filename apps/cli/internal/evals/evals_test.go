package evals

import (
	"encoding/json"
	"math"
	"reflect"
	"strings"
	"testing"
)

func TestConfidence(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name          string
		with, without Side
		want          float64
	}{
		{"no difference is a coin toss", Side{0.75, 3}, Side{0.75, 3}, 0.5},
		{"one run says little", Side{0.8, 1}, Side{0.5, 1}, 0.61},
		{"ten runs say more", Side{0.8, 10}, Side{0.5, 10}, 0.91},
		{"all against none", Side{1, 3}, Side{0, 3}, 0.99},
		{"a skill that lowers the score is as sure", Side{0, 3}, Side{1, 3}, 0.99},
	} {
		if got := Confidence(tc.with, tc.without); math.Abs(got-tc.want) > 0.01 {
			t.Errorf("%s: %.3f, want %.2f", tc.name, got, tc.want)
		}
	}
}

// read feeds the lines an agent printed to its reader.
func read(t *testing.T, agent string, j Job, lines string) Outcome {
	t.Helper()
	a, ok := Find(agent)
	if !ok {
		t.Fatal("no agent " + agent)
	}
	var o Outcome
	for line := range strings.Lines(lines) {
		a.Read([]byte(line), j, &o)
	}
	return o
}

func TestReadAgents(t *testing.T) {
	t.Parallel()
	cost := 0.25
	for _, tc := range []struct {
		name, agent string
		job         Job
		lines       string
		want        Outcome
	}{
		{"a run of Claude Code", "claude-code", Job{Skill: "pdf"}, `{"type":"system","subtype":"init","permissionMode":"acceptEdits"}
{"type":"user","message":{"role":"user","content":"text"}}
{"type":"assistant","message":{"model":"claude-x","content":[{"type":"tool_use","name":"Skill","input":{"skill":"pdf"}}]}}
{"type":"result","is_error":false,"result":"Done","total_cost_usd":0.25,"usage":{"input_tokens":1,"cache_creation_input_tokens":20,"cache_read_input_tokens":300,"output_tokens":4000}}
`, Outcome{Answer: "Done", Model: "claude-x", SkillUsed: true, Tokens: 4321, Cost: &cost, Finished: true}},
		{"another skill is not the skill", "claude-code", Job{Skill: "pdf"}, `{"type":"assistant","message":{"model":"claude-x","content":[{"type":"tool_use","name":"Skill","input":{"skill":"docx"}}]}}
`, Outcome{Model: "claude-x"}},
		{"Claude Code may not edit files", "claude-code", Job{}, `{"type":"system","subtype":"init","permissionMode":"default"}`,
			Outcome{Error: "Claude Code is not allowed to edit files here: its permission mode is default"}},
		{"a grader edits nothing", "claude-code", Job{Schema: "{}"}, `{"type":"system","subtype":"init","permissionMode":"default"}`, Outcome{}},
		{"Claude Code is not signed in", "claude-code", Job{}, `{"type":"assistant","message":{"model":"<synthetic>","content":[{"type":"text","text":"Not logged in"}]}}
{"type":"result","is_error":true,"result":"Not logged in"}
`, Outcome{Answer: "Not logged in", Error: "Not logged in", Finished: true}},
		{"a run of Codex", "codex", Job{Skill: "pdf", Model: "gpt-x"}, `{"type":"item.completed","item":{"type":"command_execution","command":"cat .agents/skills/pdf/SKILL.md"}}
{"type":"item.completed","item":{"type":"agent_message","text":"Working"}}
{"type":"item.completed","item":{"type":"agent_message","text":"Done"}}
{"type":"turn.completed","usage":{"input_tokens":100,"cached_input_tokens":90,"output_tokens":5}}
`, Outcome{Answer: "Done", Model: "gpt-x", SkillUsed: true, Tokens: 105, Finished: true}},
		{"Codex gives up", "codex", Job{}, `{"type":"error","message":"Reconnecting"}
{"type":"turn.failed","error":{"message":"401 Unauthorized"}}
`, Outcome{Error: "401 Unauthorized", Finished: true}},
	} {
		if got := read(t, tc.agent, tc.job, tc.lines); !reflect.DeepEqual(got, tc.want) {
			t.Errorf("%s:\n got %+v\nwant %+v", tc.name, got, tc.want)
		}
	}
}

func TestCodexModels(t *testing.T) {
	t.Parallel()
	got, err := CodexModels([]byte(`{"models":[
		{"slug":"b","display_name":"B","visibility":"list","priority":2,"supported_reasoning_levels":[{"effort":"low"},{"effort":"persistent"}]},
		{"slug":"h","display_name":"H","visibility":"hide","priority":0},
		{"slug":"a","display_name":"A","visibility":"list","priority":1}]}`))
	if want := []Model{{"a", "A", []string{}}, {"b", "B", []string{"low"}}}; err != nil || !reflect.DeepEqual(got, want) {
		t.Errorf("got %v, %v, want %v", got, err, want)
	}
}

func TestParseGrades(t *testing.T) {
	t.Parallel()
	one := `{"checks":[{"passed":true,"evidence":"a"},{"passed":false,"evidence":"b"}]}`
	for _, tc := range []struct {
		name, answer string
		ok           bool
	}{
		{"every result on every check", `{"results":[` + one + `,` + one + `]}`, true},
		{"a result left out", `{"results":[` + one + `]}`, false},
		{"a check left out", `{"results":[` + one + `,{"checks":[]}]}`, false},
		{"no answer", ``, false},
	} {
		grades, err := ParseGrades(json.RawMessage(tc.answer), 2, 2)
		if (err == nil) != tc.ok || tc.ok && (!grades[1][0].Passed || grades[1][1].Passed) {
			t.Errorf("%s: %v, %v", tc.name, grades, err)
		}
	}
}
