package cli

import (
	"context"
	"maps"
	"slices"
	"time"

	"github.com/grundmanise/agentx/apps/cli/internal/agentconfig"
	"github.com/grundmanise/agentx/apps/cli/internal/agenthistory"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
)

const (
	// settleFor is how long a changed file has to stay the same before the
	// change is recorded: a program may write it in several steps.
	settleFor = 50 * time.Millisecond
	// callWait is how long after a change a look in the session logs waits
	// for a tool call to end that names the file: the file changes before
	// the log says that the call is done.
	callWait = time.Second
)

// knownAgents are the detected agents whose files agentx knows.
func (inv *invocation) knownAgents() []agentconfig.Agent {
	var agents []agentconfig.Agent
	for _, c := range scan.Detect(inv.dirs) {
		if a, ok := agentconfig.For(c.Slug(), c.ConfigDir(inv.dirs), inv.dirs); ok {
			agents = append(agents, a)
		}
	}
	return agents
}

// recordChanges records what is different in the files of the agents since
// the last record, as made by by. Call it under the lock of agentx home.
func (inv *invocation) recordChanges(agents []agentconfig.Agent, by string) error {
	for _, a := range agents {
		h, err := agenthistory.Load(inv.dirs.Home, a.ID)
		if err != nil {
			return err
		}
		if h.Record(a, by) {
			if err := h.Save(); err != nil {
				return err
			}
		}
	}
	return nil
}

// followAgents brings the histories of the agents up to date: it records
// the changes made outside agentx, and looks in the session logs for the
// agents that made them. signal tells whoever watches agentx home about an
// agent found. With nothing new it takes no lock and reads no log.
func (inv *invocation) followAgents(ctx context.Context, signal bool) error {
	agents := inv.knownAgents()
	var histories []*agenthistory.History
	load := func() (behind bool, err error) {
		histories = nil
		for _, a := range agents {
			h, err := agenthistory.Load(inv.dirs.Home, a.ID)
			if err != nil {
				return false, err
			}
			histories = append(histories, h)
			behind = behind || h.Behind(a)
		}
		return behind, nil
	}
	behind, err := load()
	if err != nil {
		return err
	}
	if behind {
		if err := inv.settled(ctx, agents); err != nil {
			return err
		}
		if err := home.MutateQuiet(ctx, inv.dirs.Home, inv.refs(ctx), func() error {
			return inv.recordChanges(agents, agenthistory.Outside)
		}); err != nil {
			return err
		}
		if _, err := load(); err != nil {
			return err
		}
	}
	looks := map[string]map[int]agenthistory.Look{}
	found := false
	now := time.Now()
	for i, h := range histories {
		id := agents[i].ID
		looks[id] = inv.findAuthors(ctx, agents, h.Open())
		found = h.Settle(looks[id], now) || found
	}
	if !found || ctx.Err() != nil {
		return ctx.Err()
	}
	mutate := home.MutateQuiet
	if signal {
		mutate = home.Mutate
	}
	return mutate(ctx, inv.dirs.Home, inv.refs(ctx), func() error {
		for _, a := range agents {
			h, err := agenthistory.Load(inv.dirs.Home, a.ID)
			if err != nil {
				return err
			}
			if h.Settle(looks[a.ID], now) {
				if err := h.Save(); err != nil {
					return err
				}
			}
		}
		return nil
	})
}

// settled waits until the files of the agents read the same twice.
func (inv *invocation) settled(ctx context.Context, agents []agentconfig.Agent) error {
	read := func() map[string]string {
		all := map[string]string{}
		for _, a := range agents {
			state, _ := a.State()
			if state.Config != nil {
				all[state.Config.Path] = state.Config.Hash
			}
			for path, text := range state.Instructions {
				all[path] = text
			}
		}
		return all
	}
	for last, tries := read(), 0; tries < 10; tries++ {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(settleFor):
		}
		next := read()
		if maps.Equal(last, next) {
			return nil
		}
		last = next
	}
	return nil
}

// findAuthors looks for the agent that made each of the changes, by id.
func (inv *invocation) findAuthors(ctx context.Context, agents []agentconfig.Agent, changes []agenthistory.Change) map[int]agenthistory.Look {
	looks := map[int]agenthistory.Look{}
	if len(changes) == 0 {
		return looks
	}
	var logs []agenthistory.Log
	for _, a := range agents {
		logs = append(logs, agenthistory.Log{Agent: a.ID, Dir: a.Dir()})
	}
	type edit struct{ file, at string }
	looked := map[edit]agenthistory.Look{}
	for _, c := range changes {
		look, ok := looked[edit{c.File, c.At}]
		if !ok {
			at, _ := time.Parse(time.RFC3339, c.At)
			e := agenthistory.Edit{User: inv.dirs.User, Names: namesOf(agents, c.File), At: at}
			look = agenthistory.Find(ctx, logs, e)
			for look.By == nil && look.Running && time.Since(at) < callWait && ctx.Err() == nil {
				time.Sleep(settleFor)
				look = agenthistory.Find(ctx, logs, e)
			}
			looked[edit{c.File, c.At}] = look
		}
		looks[c.ID] = look
	}
	return looks
}

// namesOf are the paths the file can be written by: its own, the one it
// leads to, and those of the agents' files that lead to the same one.
func namesOf(agents []agentconfig.Agent, file string) []string {
	names := agentconfig.Names(file)
	for _, a := range agents {
		for _, path := range append(a.InstructionPaths(), a.ConfigPath()) {
			if path == "" || slices.Contains(names, path) {
				continue
			}
			if slices.ContainsFunc(agentconfig.Names(path)[1:], func(to string) bool { return slices.Contains(names, to) }) {
				names = append(names, path)
			}
		}
	}
	return names
}

// agentFiles is what each agent whose files agentx knows is set up with, by
// its configuration id.
func (inv *invocation) agentFiles() (map[string]*scan.AgentFiles, error) {
	files := map[string]*scan.AgentFiles{}
	for _, a := range inv.knownAgents() {
		h, err := agenthistory.Load(inv.dirs.Home, a.ID)
		if err != nil {
			return nil, err
		}
		f := &scan.AgentFiles{Facts: a.Facts()}
		if changes, _ := h.List(); len(changes) > 0 {
			f.LastChange = &scan.AgentChange{At: changes[0].At, Author: changes[0].Author}
		}
		files[a.ID] = f
	}
	return files, nil
}
