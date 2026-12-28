package cli

import (
	"context"
	"maps"
	"time"

	"github.com/grundmanise/agentx/apps/cli/internal/agentconfig"
	"github.com/grundmanise/agentx/apps/cli/internal/agenthistory"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
)

// settleFor is how long a changed file has to stay the same before the
// change is recorded: a program may write it in several steps.
const settleFor = 50 * time.Millisecond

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

// followAgents brings the histories of the agents up to date with the
// changes made outside agentx. With nothing new it takes no lock.
func (inv *invocation) followAgents(ctx context.Context) error {
	agents := inv.knownAgents()
	behind := false
	for _, a := range agents {
		h, err := agenthistory.Load(inv.dirs.Home, a.ID)
		if err != nil {
			return err
		}
		behind = behind || h.Behind(a)
	}
	if !behind {
		return nil
	}
	if err := inv.settled(ctx, agents); err != nil {
		return err
	}
	return home.MutateQuiet(ctx, inv.dirs.Home, inv.refs(ctx), func() error {
		return inv.recordChanges(agents, agenthistory.Outside)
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
			f.LastChange = &scan.AgentChange{At: changes[0].At, By: changes[0].By}
		}
		files[a.ID] = f
	}
	return files, nil
}
