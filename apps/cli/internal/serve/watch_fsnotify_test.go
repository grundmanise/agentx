//go:build !darwin || !cgo

package serve

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/grundmanise/agentx/apps/cli/internal/crash"
)

func TestWatcherSeesARenamedSkillsFolderComeBack(t *testing.T) {
	t.Parallel()
	agent := filepath.Join(t.TempDir(), "agent")
	skills := filepath.Join(agent, "skills")
	if err := os.MkdirAll(filepath.Join(skills, "commit"), 0o755); err != nil {
		t.Fatal(err)
	}
	ws, err := newWatcher(WatchSet{Trees: []string{skills}}, func(p *crash.Panic) { t.Errorf("panic: %v", p) })
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(ws.close)

	// signaled syncs after a signal, as a rescan does, and then waits for
	// the events of that change to settle.
	signaled := func(what string) {
		t.Helper()
		select {
		case <-ws.events:
		case <-time.After(5 * time.Second):
			t.Fatalf("no change signal after %s", what)
		}
		if err := ws.sync(); err != nil {
			t.Fatal(err)
		}
		for {
			select {
			case <-ws.events:
			case <-time.After(100 * time.Millisecond):
				return
			}
		}
	}
	quiet := func(what string) {
		t.Helper()
		select {
		case <-ws.events:
			t.Fatalf("change signal after %s", what)
		case <-time.After(200 * time.Millisecond):
		}
	}

	if err := os.Rename(skills, skills+"-moved"); err != nil {
		t.Fatal(err)
	}
	signaled("the rename away")
	if err := os.WriteFile(filepath.Join(agent, "settings.json"), []byte("{}"), 0o644); err != nil {
		t.Fatal(err)
	}
	quiet("a write next to the missing folder")
	if err := os.Rename(skills+"-moved", skills); err != nil {
		t.Fatal(err)
	}
	signaled("the rename back")
	if err := os.WriteFile(filepath.Join(skills, "commit", "SKILL.md"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	signaled("a write in the returned folder")

	commit := filepath.Join(skills, "commit")
	if err := os.Mkdir(filepath.Join(agent, "next"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := errors.Join(os.Rename(commit, filepath.Join(agent, "old")), os.Rename(filepath.Join(agent, "next"), commit)); err != nil {
		t.Fatal(err)
	}
	signaled("another folder put in its place")
	if err := os.WriteFile(filepath.Join(commit, "SKILL.md"), []byte("y"), 0o644); err != nil {
		t.Fatal(err)
	}
	signaled("a write in the new folder")
}
