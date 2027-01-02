package cli

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	mathrand "math/rand/v2"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/grundmanise/agentx/apps/cli/internal/evals"
	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/proc"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
)

const (
	// evalAtOnce is how many agents an eval runs at a time.
	evalAtOnce = 4
	// evalRunWait is how long one run may take, and evalAnswerWait how long
	// writing the checks or grading a pair may.
	evalRunWait    = 20 * time.Minute
	evalAnswerWait = 5 * time.Minute
	// evalDiffMax is how much of a run's changes is kept.
	evalDiffMax = 200_000
)

// running is an eval while it runs.
type runningEval struct {
	inv     *invocation
	agent   evals.Agent
	program string
	env     []string
	job     evals.Job // what every job of the eval has
	skill   string    // the folder of the skill
	dir     string    // temporary, for the eval alone
	space   *evals.Workspace
	slots   chan struct{}

	mu sync.Mutex // guards ev
	ev evalEvent
}

func (r evalRequest) check() error {
	switch {
	case strings.TrimSpace(r.prompt) == "":
		return fail(exitUsage, "an eval needs a prompt", "give one with --prompt")
	case r.runs < 1 || r.runs > evalMaxRuns:
		return fail(exitUsage, fmt.Sprintf("--runs takes 1 to %d", evalMaxRuns), "")
	}
	return nil
}

func (inv *invocation) evalRun(ctx context.Context, r evalRequest) error {
	if err := r.check(); err != nil {
		return err
	}
	agent, ok := evals.Find(r.agent)
	if !ok {
		return fail(exitNotFound, fmt.Sprintf("no eval can run the agent %q", sanitised(r.agent)), "")
	}
	program := gitx.FindProgram(inv.env, agent.Program)
	if program == "" {
		return fail(exitNotFound, agent.Name+" has no command line tool on this machine: no "+agent.Program+" in PATH", "")
	}
	folder, err := inv.evalFolder(r.folder)
	if err != nil {
		return err
	}
	tmp, err := os.MkdirTemp("", "agentx-")
	if err != nil {
		return err
	}
	defer func() { _ = home.RemoveTree(tmp) }()
	e := &runningEval{inv: inv, agent: agent, program: program, dir: tmp, env: inv.evalEnv(), slots: make(chan struct{}, evalAtOnce),
		skill: filepath.Join(tmp, "skill"), job: evals.Job{Model: r.model, Effort: r.effort}}
	name, url, err := inv.evalSkill(ctx, r, e.skill)
	if err != nil {
		return err
	}
	if e.space, err = evals.Open(ctx, inv.git, folder, tmp, inv.git.UserExcludesFile(ctx, tmp)); err != nil {
		if stop := inv.stopped(ctx); stop != nil {
			return stop
		}
		if errors.Is(err, evals.ErrTooLarge) {
			return fail(exitRefused, sanitised(err.Error()), "")
		}
		return fail(exitGit, "cannot copy "+quotedPath(folder)+": "+err.Error(), "")
	}
	if agent.ID == "codex" {
		done, err := e.prepareCodex(ctx)
		if err != nil {
			return err
		}
		defer done()
	}

	started := time.Now()
	suffix := make([]byte, 2)
	_, _ = rand.Read(suffix)
	e.ev = evalEvent{event: newEvent("eval"), ID: started.UTC().Format("20060102-150405") + "-" + hex.EncodeToString(suffix),
		Skill: name, Selector: r.skill, Source: url, Agent: agent.ID, Model: e.job.Model, Effort: r.effort, Prompt: r.prompt, Folder: folder,
		Runs: r.runs, StartedAt: started.UTC().Format(time.RFC3339), Checks: []evalCheck{},
		With: evalSide{Runs: []evalRun{}}, Without: evalSide{Runs: []evalRun{}}}
	for _, text := range r.checks {
		if text = strings.TrimSpace(text); text != "" {
			e.ev.Checks = append(e.ev.Checks, evalCheck{Text: text, Given: true})
		}
	}
	inv.out.emit(e.ev)
	e.ev.With.Runs, e.ev.Without.Runs = make([]evalRun, r.runs), make([]evalRun, r.runs)
	if err := e.run(ctx); err != nil {
		return err
	}
	e.ev.Duration = time.Since(started).Milliseconds()
	if err := e.score(); err != nil {
		return err
	}
	if err := inv.saveEval(e.ev); err != nil {
		return err
	}
	inv.summary = fmt.Sprintf("%s: %d with the skill, %d without", name, points(e.ev.With.Score), points(e.ev.Without.Score))
	inv.reportEval(e.ev)
	return nil
}

// evalFolder is the folder an eval copies, "" for an empty one.
func (inv *invocation) evalFolder(arg string) (string, error) {
	if arg == "" {
		return "", nil
	}
	folder, err := filepath.Abs(arg)
	if err != nil {
		return "", err
	}
	if info, err := os.Stat(folder); err != nil || !info.IsDir() {
		return "", fail(exitNotFound, "there is no folder at "+quotedPath(folder), "")
	}
	real, err := filepath.EvalSymlinks(folder)
	if err != nil {
		return "", err
	}
	user, err := filepath.EvalSymlinks(inv.dirs.User)
	if err != nil {
		return "", err
	}
	if rel, err := filepath.Rel(real, user); err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return "", fail(exitRefused, "an eval runs in a copy of one project, not of the home folder", "")
	}
	return folder, nil
}

// evalSkill copies the skill r names to dest. It returns the skill's name
// and, for one of a source, the source's URL.
func (inv *invocation) evalSkill(ctx context.Context, r evalRequest, dest string) (name, url string, err error) {
	if r.source == "" {
		read, err := inv.readSkillFiles(ctx, r.skill, "")
		if err != nil {
			return "", "", err
		}
		return read.name, "", copyTreeTo(read.dir, dest)
	}
	src, entry, err := inv.findSource(ctx, r.source)
	if err != nil {
		return "", "", err
	}
	src.Ref = entry.Pin
	repo := inv.sourceRepo(src.URL)
	listing, err := source.List(ctx, inv.git, repo, src)
	if err != nil {
		return "", "", sourceFailure(err, src)
	}
	skills, err := namedSkills(listing, []string{r.skill}, src)
	if err != nil {
		return "", "", err
	}
	versions, missing, err := inv.listVersions(ctx, repo, src, listing.Commit, skills)
	if err != nil {
		return "", "", err
	}
	for _, v := range versions {
		if f := inv.usable(v, src); f != nil {
			return "", "", f
		}
	}
	var refused *failure
	versions, err = inv.fillVersions(ctx, repo, src, versions, missing, func(_ *imported, f *failure) { refused = f })
	if err != nil {
		return "", "", err
	}
	if refused != nil {
		return "", "", refused
	}
	return versions[0].name, src.URL, versions[0].writeFiles(dest)
}

// prepareCodex gives Codex a home that holds nothing but the sign-in, so
// that neither the user's instructions nor their skills reach a run, and
// names the model, which it otherwise reads from the user's configuration.
// A sign-in that is kept in the system's keychain is tied to the user's own
// home, which is then used as it is. done removes the home.
func (e *runningEval) prepareCodex(ctx context.Context) (done func(), err error) {
	done = func() {}
	if e.job.Model == "" {
		e.job.Model = e.inv.evalModels(ctx, e.agent, e.program)[0].ID
	}
	own := e.inv.env["CODEX_HOME"]
	if own == "" {
		own = filepath.Join(e.inv.dirs.User, ".codex")
	}
	skills := []string{e.inv.dirs.Universal}
	if _, err := os.Stat(filepath.Join(own, "auth.json")); err == nil {
		// Codex wants its home outside the system's temporary directory.
		if err := os.MkdirAll(e.inv.evalsDir(), 0o700); err != nil {
			return done, err
		}
		codexHome, err := os.MkdirTemp(e.inv.evalsDir(), ".codex-")
		if err != nil {
			return done, err
		}
		done = func() { _ = home.RemoveTree(codexHome) }
		if err := os.Symlink(filepath.Join(own, "auth.json"), filepath.Join(codexHome, "auth.json")); err != nil {
			return done, err
		}
		e.env = append(e.env, "CODEX_HOME="+codexHome)
	} else {
		skills = append(skills, filepath.Join(own, "skills"))
	}
	for _, dir := range skills {
		for _, pattern := range []string{"*/SKILL.md", "*/*/SKILL.md"} {
			found, _ := filepath.Glob(filepath.Join(dir, pattern))
			e.job.SkillsOff = append(e.job.SkillsOff, found...)
		}
	}
	return done, nil
}

// run runs both sides and grades them. Its error is a stop.
func (e *runningEval) run(ctx context.Context) error {
	checked := make(chan struct{})
	var checksErr error
	var all sync.WaitGroup
	take := func() bool {
		select {
		case e.slots <- struct{}{}:
			return true
		case <-ctx.Done():
			return false
		}
	}
	free := func() { <-e.slots }
	if len(e.ev.Checks) > 0 {
		close(checked)
	} else if take() {
		all.Go(func() {
			defer close(checked)
			defer free()
			checksErr = e.writeChecks(ctx)
		})
	}
	for i := range e.ev.Runs {
		var pair sync.WaitGroup
		for _, side := range []string{evalWith, evalWithout} {
			if !take() {
				break
			}
			pair.Go(func() {
				defer free()
				e.runOne(ctx, side, i)
			})
		}
		all.Go(func() {
			pair.Wait()
			select {
			case <-checked:
			case <-ctx.Done():
				return
			}
			if checksErr == nil && take() {
				defer free()
				e.grade(ctx, i)
			}
		})
	}
	all.Wait()
	if err := e.inv.stopped(ctx); err != nil {
		return err
	}
	if checksErr != nil {
		return fail(exitRefused, e.agent.Name+" wrote no checks: "+checksErr.Error(), "")
	}
	return nil
}

// side is the side called name, which the caller reads under mu.
func (e *runningEval) side(name string) *evalSide {
	if name == evalWith {
		return &e.ev.With
	}
	return &e.ev.Without
}

// update changes the run i of side and says that it did.
func (e *runningEval) update(side string, i int, change func(r *evalRun)) {
	e.mu.Lock()
	defer e.mu.Unlock()
	r := &e.side(side).Runs[i]
	change(r)
	e.inv.out.emit(evalRunEvent{event: newEvent("eval_run"), ID: e.ev.ID, Side: side, Run: i + 1, State: r.State, Duration: r.Usage.Duration, Score: r.Score})
	if r.State == evalFailed {
		e.inv.out.warn(fmt.Sprintf("run %d %s the skill failed: %s", i+1, side, r.Error))
	}
}

func (e *runningEval) runOne(ctx context.Context, side string, i int) {
	e.update(side, i, func(r *evalRun) { r.State, r.Results = evalRunning, []evalResult{} })
	failed := func(err error) {
		if ctx.Err() == nil {
			e.update(side, i, func(r *evalRun) { r.State, r.Error = evalFailed, err.Error() })
		}
	}
	name := make([]byte, 4)
	_, _ = rand.Read(name)
	folder, err := e.space.Folder(ctx, hex.EncodeToString(name))
	if err != nil {
		failed(err)
		return
	}
	defer folder.Close()
	job := e.job
	if side == evalWith {
		job.Skill = e.ev.Skill
		if err := copyTreeTo(e.skill, filepath.Join(folder.Dir, filepath.FromSlash(e.agent.SkillsDir), e.ev.Skill)); err != nil {
			failed(err)
			return
		}
	}
	out, usage, err := e.ask(ctx, job, folder.Dir, e.ev.Prompt, evalRunWait)
	var work evals.Work
	if err == nil {
		work, err = folder.Work(ctx, out.Answer)
	}
	if err != nil {
		failed(err)
		return
	}
	if len(work.Diff) > evalDiffMax {
		work.Diff = strings.ToValidUTF8(work.Diff[:evalDiffMax], "")
	}
	e.update(side, i, func(r *evalRun) {
		r.State, r.Usage, r.SkillUsed, r.Answer, r.Diff = evalGrading, usage, out.SkillUsed, work.Answer, work.Diff
		if e.ev.ModelUsed == "" {
			e.ev.ModelUsed = out.Model
		}
	})
}

// ask runs the agent once.
func (e *runningEval) ask(ctx context.Context, job evals.Job, dir, prompt string, wait time.Duration) (evals.Outcome, evalUsage, error) {
	started := time.Now()
	var out evals.Outcome
	said := ""
	running, stop := context.WithCancel(ctx)
	defer stop()
	res, err := proc.Run(running, proc.Command{Path: e.program, Args: e.agent.Args(job), Env: e.env, Dir: dir, Stdin: prompt, Deadline: wait}, func(stream string, text []byte) {
		if stream == proc.Stdout {
			e.agent.Read(text, job, &out)
			if out.Error != "" {
				stop()
			}
		} else if line := strings.TrimSpace(string(text)); line != "" {
			said = line
		}
	})
	usage := evalUsage{Duration: time.Since(started).Milliseconds(), Tokens: out.Tokens, Cost: out.Cost}
	switch {
	case ctx.Err() != nil:
		err = ctx.Err()
	case out.Error != "":
		err = errors.New(out.Error)
	case err != nil:
	case res.TimedOut:
		err = fmt.Errorf("it took longer than %s", wait)
	case !out.Finished && said != "":
		err = errors.New(said)
	case !out.Finished:
		err = errors.New(e.agent.Program + " ended without an answer")
	}
	return out, usage, err
}

// answer asks for an answer in the shape of schema, which read reads,
// once more when it cannot. It adds what it took to the eval's grading.
func (e *runningEval) answer(ctx context.Context, prompt, schema string, read func(out evals.Outcome) error) error {
	dir, err := os.MkdirTemp(e.dir, "answer-")
	if err != nil {
		return err
	}
	job := e.job
	job.Schema, job.SchemaFile = schema, filepath.Join(e.dir, filepath.Base(dir)+".json")
	if err := os.WriteFile(job.SchemaFile, []byte(schema), 0o600); err != nil {
		return err
	}
	for range 2 {
		var out evals.Outcome
		var usage evalUsage
		out, usage, err = e.ask(ctx, job, dir, prompt, evalAnswerWait)
		e.mu.Lock()
		e.ev.Grading.add(usage)
		e.mu.Unlock()
		if err == nil {
			err = read(out)
		}
		if err == nil || ctx.Err() != nil {
			break
		}
	}
	return err
}

func (u *evalUsage) add(v evalUsage) {
	u.Duration += v.Duration
	u.Tokens += v.Tokens
	if v.Cost != nil {
		sum := *v.Cost
		if u.Cost != nil {
			sum += *u.Cost
		}
		u.Cost = &sum
	}
}

func (e *runningEval) writeChecks(ctx context.Context) error {
	return e.answer(ctx, evals.ChecksPrompt(e.ev.Prompt), evals.ChecksSchema, func(out evals.Outcome) error {
		texts, err := evals.ParseChecks(out.Structured)
		if err != nil {
			return err
		}
		e.mu.Lock()
		defer e.mu.Unlock()
		for _, text := range texts {
			e.ev.Checks = append(e.ev.Checks, evalCheck{Text: text})
		}
		return nil
	})
}

// grade grades the runs i of both sides in one answer, in an order drawn by
// lot.
func (e *runningEval) grade(ctx context.Context, i int) {
	e.mu.Lock()
	var checks []string
	for _, c := range e.ev.Checks {
		checks = append(checks, c.Text)
	}
	var sides []string
	var works []evals.Work
	for _, side := range []string{evalWith, evalWithout} {
		if r := e.side(side).Runs[i]; r.State == evalGrading {
			sides = append(sides, side)
			works = append(works, evals.Work{Answer: r.Answer, Diff: r.Diff})
		}
	}
	e.mu.Unlock()
	if len(works) == 0 {
		return
	}
	mathrand.Shuffle(len(works), func(a, b int) {
		sides[a], sides[b] = sides[b], sides[a]
		works[a], works[b] = works[b], works[a]
	})
	var grades [][]evals.Grade
	err := e.answer(ctx, evals.GradePrompt(e.ev.Prompt, checks, works), evals.GradeSchema, func(out evals.Outcome) (err error) {
		grades, err = evals.ParseGrades(out.Structured, len(works), len(checks))
		return err
	})
	if ctx.Err() != nil {
		return
	}
	for n, side := range sides {
		e.update(side, i, func(r *evalRun) {
			if err != nil {
				r.State, r.Error = evalFailed, "it was not graded: "+err.Error()
				return
			}
			passed := 0.0
			for _, g := range grades[n] {
				r.Results = append(r.Results, evalResult(g))
				if g.Passed {
					passed++
				}
			}
			score := passed / float64(len(checks))
			r.State, r.Score = evalDone, &score
		})
	}
}

// score puts the runs of each side together. A side no run of which could
// be graded ends the eval.
func (e *runningEval) score() error {
	sides := map[string]evals.Side{}
	for _, name := range []string{evalWith, evalWithout} {
		side := e.side(name)
		var scores []float64
		reason := ""
		for _, r := range side.Runs {
			if r.State != evalDone {
				reason = r.Error
				continue
			}
			scores = append(scores, *r.Score)
			if r.SkillUsed {
				side.SkillUsed++
			}
		}
		if len(scores) == 0 {
			return fail(exitRefused, "no run "+name+" the skill finished: "+reason, "")
		}
		mean := evals.Mean(scores)
		side.Score = &mean
		sides[name] = evals.Side{Score: mean, Runs: len(scores)}
	}
	confidence := evals.Confidence(sides[evalWith], sides[evalWithout])
	e.ev.Confidence = &confidence
	return nil
}
