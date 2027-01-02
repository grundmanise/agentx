package cli

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/spf13/cobra"

	"github.com/grundmanise/agentx/apps/cli/internal/evals"
	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/proc"
)

// The states of one run of an eval.
const (
	evalRunning = "running"
	evalGrading = "grading"
	evalDone    = "done"
	evalFailed  = "failed"
)

// The two sides of an eval.
const (
	evalWith    = "with"
	evalWithout = "without"
)

// Why an agent can run no eval.
const evalNotInstalled = "not_installed"

// evalAgentEvent is an agent an eval can run, as eval agents finds it.
type evalAgentEvent struct {
	event
	Agent  string      `json:"agent"` // the agent client's id
	Reason string      `json:"reason,omitempty"`
	Models []evalModel `json:"models"` // empty while the agent can run no eval
}

// evalModel is a model an agent takes. An empty ID is the model the agent is
// set to, and an empty effort the one the model is set to.
type evalModel struct {
	ID      string   `json:"id"`
	Label   string   `json:"label"`
	Efforts []string `json:"efforts"`
}

// evalConfidenceEvent is the confidence to expect of an eval by its runs on
// each side, from 1 run up, when the skill raises the score from Without to
// With.
type evalConfidenceEvent struct {
	event
	With       float64   `json:"with"`
	Without    float64   `json:"without"`
	Confidence []float64 `json:"confidence"`
}

// evalEvent is one eval: what was asked, and how each side did.
type evalEvent struct {
	event
	ID        string      `json:"id"`
	Skill     string      `json:"skill"`
	Selector  string      `json:"selector"`         // the skill as it was named to eval run
	Source    string      `json:"source,omitempty"` // the source of a skill that is not installed
	Agent     string      `json:"agent"`
	Model     string      `json:"model"`      // as asked for; empty for the agent's own
	ModelUsed string      `json:"model_used"` // as the agent names it; empty when it does not
	Effort    string      `json:"effort"`
	Prompt    string      `json:"prompt"`
	Folder    string      `json:"folder"` // the folder the runs got a copy of; empty for an empty one
	Runs      int         `json:"runs"`   // on each side
	StartedAt string      `json:"started_at"`
	Duration  int64       `json:"duration_ms"`
	Checks    []evalCheck `json:"checks"`
	With      evalSide    `json:"with"`
	Without   evalSide    `json:"without"`
	// Confidence is how likely the difference between the scores is to have
	// the sign it has: 0.5 is a coin toss. Null while the eval runs.
	Confidence *float64  `json:"confidence"`
	Grading    evalUsage `json:"grading"` // what writing the checks and grading took
}

// evalCheck is one thing an answer is graded on.
type evalCheck struct {
	Text  string `json:"text"`
	Given bool   `json:"given"` // the user's, and not one the agent wrote
}

// evalSide is the runs of one side and their score.
type evalSide struct {
	Score     *float64  `json:"score"`      // the mean share of checks passed, 0 to 1
	SkillUsed int       `json:"skill_used"` // the runs that read the skill
	Runs      []evalRun `json:"runs"`
}

// evalUsage is what an agent's work took.
type evalUsage struct {
	Duration int64    `json:"duration_ms"`
	Tokens   int64    `json:"tokens"`
	Cost     *float64 `json:"cost_usd"` // null when the agent does not say
}

// evalRun is one run of a side.
type evalRun struct {
	State     string       `json:"state"`
	Usage     evalUsage    `json:"usage"`
	SkillUsed bool         `json:"skill_used"`
	Score     *float64     `json:"score"`
	Results   []evalResult `json:"results"` // one per check, in their order
	Error     string       `json:"error,omitempty"`
	// Answer and Diff are left out of eval list.
	Answer string `json:"answer,omitempty"` // what the agent said last
	Diff   string `json:"diff,omitempty"`   // what it changed in the folder
}

// evalResult is how one run did on one check.
type evalResult struct {
	Passed   bool   `json:"passed"`
	Evidence string `json:"evidence"`
}

// evalRunEvent says that a run of a running eval changed state.
type evalRunEvent struct {
	event
	ID       string   `json:"id"`
	Side     string   `json:"side"`
	Run      int      `json:"run"` // from 1
	State    string   `json:"state"`
	Duration int64    `json:"duration_ms"`
	Score    *float64 `json:"score"`
}

func newEvalCommand(inv *invocation) *cobra.Command {
	cmd := &cobra.Command{
		Use:         "eval",
		Short:       "Compare an agent with and without a skill",
		Annotations: map[string]string{annotationGroup: "true", annotationSection: "skills"},
		Args:        cobra.NoArgs,
		Example: examples(
			`agentx eval run release-notes --prompt "Write the release notes since v1.4" --folder .`, "run a prompt with and without a skill",
			"agentx eval list", "the evals of this machine",
		),
		RunE: needSubcommand(inv, "no eval command given", ""),
	}
	cmd.AddCommand(newEvalRunCommand(inv))
	cmd.AddCommand(&cobra.Command{
		Use:         "list",
		Short:       "List the evals, the newest first",
		Annotations: map[string]string{annotationSection: "skills"},
		Args:        cobra.NoArgs,
		RunE:        func(cmd *cobra.Command, args []string) error { return inv.evalList() },
	})
	cmd.AddCommand(&cobra.Command{
		Use:         "show <id>",
		Short:       "Show an eval with the answers of its runs",
		Annotations: map[string]string{annotationSection: "skills"},
		Args:        cobra.ExactArgs(1),
		RunE:        func(cmd *cobra.Command, args []string) error { return inv.evalShow(args[0]) },
	})
	cmd.AddCommand(&cobra.Command{
		Use:         "remove <id>",
		Short:       "Remove an eval",
		Annotations: map[string]string{annotationSection: "skills"},
		Args:        cobra.ExactArgs(1),
		RunE:        func(cmd *cobra.Command, args []string) error { return inv.evalRemove(args[0]) },
	})
	cmd.AddCommand(&cobra.Command{
		Use:         "agents",
		Short:       "List the agents an eval can run, with their models",
		Annotations: map[string]string{annotationSection: "skills"},
		Args:        cobra.NoArgs,
		RunE:        func(cmd *cobra.Command, args []string) error { return inv.evalAgents(cmd.Context()) },
	})
	return cmd
}

// evalRequest is what eval run is asked for.
type evalRequest struct {
	skill, source        string
	prompt, folder       string
	agent, model, effort string
	runs                 int
	checks               []string
}

// evalMaxRuns is the most runs of one side.
const evalMaxRuns = 10

func newEvalRunCommand(inv *invocation) *cobra.Command {
	var r evalRequest
	cmd := &cobra.Command{
		Use:         "run <skill>",
		Short:       "Run a prompt with and without a skill",
		Annotations: map[string]string{annotationSection: "skills"},
		Long: "Give an agent the same prompt with and without <skill>, and grade the answers.\n\n" +
			"The agent runs on this machine with the account it is signed in to, each run in\n" +
			"a copy of --folder. Your other skills, MCP servers and instructions are off on\n" +
			"both sides. Each answer is then graded on the checks, by the same agent, which is\n" +
			"not told which side an answer is from. Without --check, it writes the checks from\n" +
			"the prompt first.\n\n" +
			"<skill> is a skill of the library, <plugin>:<skill> for a plugin's, or, with\n" +
			"--source, a skill of that source that does not have to be installed.",
		Args: cobra.ExactArgs(1),
		Example: examples(
			`agentx eval run release-notes --prompt "Write the release notes since v1.4" --folder .`, "in a copy of this folder",
			`agentx eval run pdf --source acme/skills --prompt "Make an invoice" --agent codex`, "a skill you have not installed",
		),
		RunE: func(cmd *cobra.Command, args []string) error {
			r.skill = args[0]
			return inv.evalRun(cmd.Context(), r)
		},
	}
	f := cmd.Flags()
	f.StringVar(&r.prompt, "prompt", "", "what to ask the agent")
	f.StringArrayVar(&r.checks, "check", nil, "what a good answer has; repeat for more")
	f.StringVar(&r.source, "source", "", "the source the skill is in")
	f.StringVar(&r.folder, "folder", "", "the folder to run in a copy of; left out, an empty one")
	f.StringVar(&r.agent, "agent", "claude-code", "the agent to run")
	f.StringVar(&r.model, "model", "", "the model; left out, the agent's own")
	f.StringVar(&r.effort, "effort", "", "the effort; left out, the model's own")
	f.IntVar(&r.runs, "runs", 3, "runs on each side, 1 to 10")
	return cmd
}

// evalsDir holds the evals of this machine, one file each, see
// docs/spec/cli-contract.md.
func (inv *invocation) evalsDir() string { return filepath.Join(inv.dirs.Home, "evals") }

var evalID = regexp.MustCompile(`^[0-9]{8}-[0-9]{6}-[0-9a-f]{4}$`)

func (inv *invocation) evalPath(id string) (string, error) {
	if !evalID.MatchString(id) {
		return "", noEval(id)
	}
	return filepath.Join(inv.evalsDir(), id+".json"), nil
}

func noEval(id string) error {
	return fail(exitNotFound, fmt.Sprintf("there is no eval %q", sanitised(id)), "")
}

func (inv *invocation) saveEval(ev evalEvent) error {
	path, err := inv.evalPath(ev.ID)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(inv.evalsDir(), 0o700); err != nil {
		return err
	}
	b, err := json.MarshalIndent(ev, "", "  ")
	if err != nil {
		return err
	}
	return home.WriteFile(path, append(b, '\n'), 0o600)
}

func (inv *invocation) loadEval(id string) (evalEvent, error) {
	path, err := inv.evalPath(id)
	if err != nil {
		return evalEvent{}, err
	}
	b, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return evalEvent{}, noEval(id)
	}
	var ev evalEvent
	if err == nil {
		err = json.Unmarshal(b, &ev)
	}
	ev.event = newEvent("eval")
	return ev, err
}

func (inv *invocation) evalList() error {
	entries, err := os.ReadDir(inv.evalsDir())
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	slices.Reverse(entries) // an id starts with its time
	t := &table{}
	for _, e := range entries {
		id := strings.TrimSuffix(e.Name(), ".json")
		if !evalID.MatchString(id) {
			continue
		}
		ev, err := inv.loadEval(id)
		if err != nil {
			inv.out.warn("the eval " + id + " cannot be read: " + err.Error())
			continue
		}
		for _, side := range []*evalSide{&ev.With, &ev.Without} {
			for i := range side.Runs {
				side.Runs[i].Answer, side.Runs[i].Diff = "", ""
			}
		}
		inv.out.emit(ev)
		t.add(c(sanitised(ev.Skill), heading), c(ev.difference(), plain), c(ev.Agent, muted), c(firstLine(ev.Prompt), plain), c(ev.ID, muted))
	}
	if len(t.rows) == 0 {
		inv.out.print("No evals.")
		return nil
	}
	inv.out.render(t, "")
	return nil
}

// points is a score as it is shown, 0 to 100.
func points(score *float64) int {
	if score == nil {
		return 0
	}
	return int(math.Round(*score * 100))
}

// difference is how many points the skill added, with its sign.
func (ev evalEvent) difference() string {
	d := points(ev.With.Score) - points(ev.Without.Score)
	if d == 0 {
		return "0"
	}
	return fmt.Sprintf("%+d", d)
}

// firstLine is the start of a prompt, for a table.
func firstLine(text string) string {
	line, _, _ := strings.Cut(strings.TrimSpace(text), "\n")
	if r := []rune(line); len(r) > 60 {
		line = string(r[:59]) + "…"
	}
	return sanitised(line)
}

func (inv *invocation) evalShow(id string) error {
	ev, err := inv.loadEval(id)
	if err != nil {
		return err
	}
	inv.reportEval(ev)
	return nil
}

func (inv *invocation) evalRemove(id string) error {
	path, err := inv.evalPath(id)
	if err != nil {
		return err
	}
	if err := os.Remove(path); errors.Is(err, fs.ErrNotExist) {
		return noEval(id)
	} else if err != nil {
		return err
	}
	inv.summary = "removed the eval " + id
	inv.out.done(inv.summary)
	return nil
}

// reportEval emits ev and prints its scores and checks.
func (inv *invocation) reportEval(ev evalEvent) {
	out := inv.out
	out.emit(ev)
	if out.json {
		return
	}
	out.print(out.paint(heading, sanitised(ev.Skill)), "  ", out.paint(muted, firstLine(ev.Prompt)))
	out.print("")
	t := &table{}
	t.add(c("", plain), c("with skill", muted), c("without skill", muted))
	t.add(c("score", plain), c(fmt.Sprint(points(ev.With.Score)), heading), c(fmt.Sprint(points(ev.Without.Score)), heading))
	for i, check := range ev.Checks {
		t.add(c(sanitised(check.Text), plain), c(ev.With.passed(i), plain), c(ev.Without.passed(i), plain))
	}
	t.add(c("skill used", plain), c(fmt.Sprintf("%d of %d", ev.With.SkillUsed, len(ev.With.Runs)), plain), c("", plain))
	out.render(t, "")
	out.print("")
	confidence := ""
	if ev.Confidence != nil {
		confidence = fmt.Sprintf(", %.0f%% confidence", *ev.Confidence*100)
	}
	out.print("difference ", out.paint(heading, ev.difference()), confidence)
	if ev.With.SkillUsed == 0 {
		out.print("The agent never used the skill.")
	}
}

// passed is how many runs of the side passed the check i.
func (s evalSide) passed(i int) string {
	n, of := 0, 0
	for _, r := range s.Runs {
		if r.State != evalDone {
			continue
		}
		of++
		if i < len(r.Results) && r.Results[i].Passed {
			n++
		}
	}
	return fmt.Sprintf("%d of %d", n, of)
}

// The scores the confidence to expect is given for.
const (
	expectedWith    = 0.8
	expectedWithout = 0.5
)

func (inv *invocation) evalAgents(ctx context.Context) error {
	t := &table{}
	for _, a := range evals.Agents {
		ev := evalAgentEvent{event: newEvent("eval_agent"), Agent: a.ID, Models: []evalModel{}}
		note := "not installed"
		if program := gitx.FindProgram(inv.env, a.Program); program == "" {
			ev.Reason = evalNotInstalled
		} else {
			var labels []string
			for _, m := range inv.evalModels(ctx, a, program) {
				ev.Models = append(ev.Models, evalModel{ID: m.ID, Label: m.Label, Efforts: m.Efforts})
				if m.ID != "" {
					labels = append(labels, m.ID)
				}
			}
			note = strings.Join(labels, ", ")
		}
		inv.out.emit(ev)
		t.add(c(a.ID, heading), c(sanitised(note), plain))
	}
	expected := evalConfidenceEvent{event: newEvent("eval_confidence"), With: expectedWith, Without: expectedWithout}
	for n := 1; n <= evalMaxRuns; n++ {
		expected.Confidence = append(expected.Confidence,
			evals.Confidence(evals.Side{Score: expectedWith, Runs: n}, evals.Side{Score: expectedWithout, Runs: n}))
	}
	inv.out.emit(expected)
	inv.out.render(t, "")
	return inv.stopped(ctx)
}

// evalModelsWait is how long an agent has to list its models.
const evalModelsWait = 20 * time.Second

// evalModels are the models of a, whose tool is program.
func (inv *invocation) evalModels(ctx context.Context, a evals.Agent, program string) []evals.Model {
	if a.ID != "codex" {
		return evals.ClaudeModels
	}
	var catalog strings.Builder
	_, err := proc.Run(ctx, proc.Command{Path: program, Args: []string{"debug", "models"}, Env: inv.evalEnv(), Deadline: evalModelsWait}, func(stream string, text []byte) {
		if stream == proc.Stdout {
			catalog.Write(text)
		}
	})
	if err == nil {
		if models, err := evals.CodexModels([]byte(catalog.String())); err == nil && len(models) > 0 {
			return models
		}
	}
	return []evals.Model{{Label: "Default", Efforts: []string{"low", "medium", "high"}}}
}

// evalEnv is the environment an agent runs in: the user's, without what an
// agent that started agentx says of itself.
func (inv *invocation) evalEnv(extra ...string) []string {
	env := make([]string, 0, len(inv.env)+len(extra))
	for k, v := range inv.env {
		if k != "CLAUDECODE" && k != "CLAUDE_CODE_ENTRYPOINT" && k != "CLAUDE_CODE_SESSION_ID" {
			env = append(env, k+"="+v)
		}
	}
	return append(env, extra...)
}

// stopped is the failure of a run that was asked to stop, nil while it was
// not.
func (inv *invocation) stopped(ctx context.Context) error {
	if ctx.Err() != nil {
		return interruptedFailure()
	}
	return nil
}
