package cli

import (
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"strconv"
	"syscall"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/scan"
	"github.com/grundmanise/agentx/apps/cli/internal/testshim"
)

// stubGit puts a git shell script alone on the harness PATH.
func stubGit(t *testing.T, h *harness, script string) {
	t.Helper()
	dir := t.TempDir()
	testshim.Write(t, filepath.Join(dir, "git"), script)
	h.env["PATH"] = dir
}

// hostPATH is the line a wrapper stubGit installs runs to get the test
// process's PATH back, since the harness PATH holds the wrapper alone. The
// value is quoted: an entry with a space in it, as macOS has, would
// otherwise end the assignment and leave the shell finding nothing.
func hostPATH() string {
	return "PATH=" + shellWord(os.Getenv("PATH")) + "\n"
}

func versionStub(version string) string {
	return "#!/bin/sh\necho 'git version " + version + "'\n"
}

// delegatingStub reports version for --version and hands every other
// invocation to the real git.
func delegatingStub(t *testing.T, version string) string {
	t.Helper()
	real, err := exec.LookPath("git")
	if err != nil {
		t.Fatal(err)
	}
	return "#!/bin/sh\nif [ \"$1\" = --version ]; then echo 'git version " + version + "'; exit 0; fi\nexec " + real + " \"$@\"\n"
}

// doctorRows indexes the doctor events by check and returns their order.
func doctorRows(t *testing.T, events []jsonEvent) (map[string]jsonEvent, []string) {
	t.Helper()
	rows := map[string]jsonEvent{}
	var order []string
	for _, e := range events {
		if e["type"] != "doctor" {
			continue
		}
		check := e["check"].(string)
		rows[check] = e
		order = append(order, check)
	}
	return rows, order
}

// TestDoctorChecksGit runs doctor with no git on the PATH, on the last git
// before the floor and on the floor itself. How versions compare,
// gitx.TestVersion pins, and the hint for the git Ubuntu 22.04 ships,
// TestStartupRejectsMissingOrOldGit, since doctor and every other command
// check the version through the same function. Doctor fails a missing or
// old git with exit code 2 and the hint that installs a newer one, and
// passes the floor. The text of a failure is read once, with no git.
func TestDoctorChecksGit(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name    string
		setup   func(t *testing.T, h *harness)
		detail  string // the git row's detail
		message string // the error's message, where doctor fails
		text    bool   // whether the text is read too
	}{
		{"no git", func(t *testing.T, h *harness) { h.env["PATH"] = t.TempDir() }, "git not found in PATH", "git not found in PATH", true},
		{"2.39.5", func(t *testing.T, h *harness) { stubGit(t, h, versionStub("2.39.5")) }, "", "git 2.39.5 is older than 2.40", false},
		{"2.40.0", func(t *testing.T, h *harness) { stubGit(t, h, delegatingStub(t, "2.40.0")) }, "git 2.40.0", "", false},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			h := newHarness(t)
			c.setup(t, h)

			out := h.run("--json", "doctor")
			events := h.events(out.stdout)
			rows, _ := doctorRows(t, events)
			if c.detail != "" {
				equal(t, "git.detail", rows["git"]["detail"], c.detail)
			}
			if c.message == "" {
				equal(t, "exit", out.exit, 0)
				equal(t, "git.status", rows["git"]["status"], "ok")
				equal(t, "fork_merges.status", rows["fork_merges"]["status"], "ok")
				equal(t, "store.status", rows["store"]["status"], "ok")
				equal(t, "result.ok", events[len(events)-1]["ok"], true)
				return
			}
			equal(t, "exit", out.exit, 2)
			if got, want := h.types(events), []string{"doctor", "error", "result"}; !reflect.DeepEqual(got, want) {
				t.Fatalf("event types = %v, want %v", got, want)
			}
			equal(t, "doctor.check", events[0]["check"], "git")
			equal(t, "doctor.status", events[0]["status"], "fail")
			equal(t, "error.code", events[1]["code"], "git")
			equal(t, "error.message", events[1]["message"], c.message)
			contains(t, "error.hint", events[1]["hint"].(string), "install git 2.40 or newer")
			equal(t, "result.ok", events[2]["ok"], false)
			if !c.text {
				return
			}

			out = h.run("doctor")
			equal(t, "exit", out.exit, 2)
			contains(t, "stdout", out.stdout, "git  fail  "+c.detail)
			contains(t, "stderr", out.stderr, "error: "+c.message)
			contains(t, "stderr", out.stderr, "hint: install git 2.40 or newer")
		})
	}
}

func TestDoctorPassesAndChangesNothing(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	store := filepath.Join(h.agentx, "store.git")

	// A fresh machine: agentx home does not exist and doctor leaves it so.
	if err := os.RemoveAll(h.agentx); err != nil {
		t.Fatal(err)
	}
	out := h.run("--json", "doctor")
	equal(t, "exit", out.exit, 0)
	equal(t, "stderr", out.stderr, "")
	events := h.events(out.stdout)
	rows, order := doctorRows(t, events)
	wantOrder := []string{"git", "fork_merges", "commit_identity", "home", "lock", "mutations", "settings", "store", "library", "clients"}
	if !reflect.DeepEqual(order, wantOrder) {
		t.Fatalf("checks = %v, want %v", order, wantOrder)
	}
	equal(t, "last event", events[len(events)-1]["type"], "result")
	equal(t, "result.ok", events[len(events)-1]["ok"], true)
	for _, check := range []string{"git", "fork_merges", "commit_identity", "home", "lock", "mutations", "settings", "store", "library"} {
		equal(t, check+".status", rows[check]["status"], "ok")
	}
	equal(t, "clients.status", rows["clients"]["status"], "warn")
	equal(t, "clients.detail", rows["clients"]["detail"], "0 of "+strconv.Itoa(scan.Registered())+" registered clients detected")
	equal(t, "clients.hint", rows["clients"]["hint"], "install an agent client or check HOME")
	contains(t, "git.detail", rows["git"]["detail"].(string), "git 2.")
	equal(t, "commit_identity.detail", rows["commit_identity"]["detail"], "commits get the same id on every machine")
	equal(t, "home.detail", rows["home"]["detail"], "not created yet: "+h.agentx+"; the first scan creates it")
	equal(t, "lock.detail", rows["lock"]["detail"], "no other agentx command is running")
	contains(t, "settings.detail", rows["settings"]["detail"].(string), "defaults")
	equal(t, "store.detail", rows["store"]["detail"], "not created yet: "+store)
	equal(t, "library.detail", rows["library"]["detail"], "not created yet: "+h.library+"; the first install creates it")
	gone(t, "agentx home", h.agentx)

	// With a home, a library and a store in place doctor reads them and
	// writes nothing.
	if err := os.MkdirAll(h.library, 0o755); err != nil {
		t.Fatal(err)
	}
	if out, err := exec.Command("git", "init", "--bare", "--quiet", store).CombinedOutput(); err != nil {
		t.Fatalf("git init: %v\n%s", err, out)
	}
	out = h.run("doctor")
	equal(t, "exit", out.exit, 0)
	equal(t, "stderr", out.stderr, "")
	for _, line := range []string{
		"git              ok  git 2.",
		"fork_merges      ok  upstream changes can be merged into skills of this machine",
		"commit_identity  ok  commits get the same id on every machine",
		"home             ok  " + h.agentx + " is writable",
		"lock             ok  no other agentx command is running",
		"mutations        ok  no interrupted changes",
		"store            ok  " + store + " opens",
		"library          ok  " + h.library + " is writable",
		"\nApp\n  ✓ lock ",
		"\nClients  0 of " + strconv.Itoa(scan.Registered()) + " registered clients detected\n\n1 issue\n",
		"\n1 issue\n  ! clients  0 of " + strconv.Itoa(scan.Registered()) + " registered clients detected\n",
		"hint: install an agent client or check HOME\n",
	} {
		contains(t, "stdout", out.stdout, line)
	}
	equal(t, "home entries", listDir(t, h.agentx), "skills store.git")
}

func TestDoctorReportsDetectedClients(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	claude := filepath.Join(h.home, ".claude")
	cursor := filepath.Join(h.home, ".cursor")
	for _, dir := range []string{claude, cursor} {
		if err := os.Mkdir(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	// Cursor reads ~/.agents/skills, so the Universal configuration is
	// detected beside it.
	summary := "3 of " + strconv.Itoa(scan.Registered()) + " registered clients detected"

	out := h.run("--json", "doctor")
	equal(t, "exit", out.exit, 0)
	events := h.events(out.stdout)
	rows, order := doctorRows(t, events)
	if got, want := order[len(order)-5:], []string{"library", "client:claude-code", "client:cursor", "client:universal", "clients"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("last checks = %v, want %v", got, want)
	}
	equal(t, "client:claude-code.status", rows["client:claude-code"]["status"], "info")
	equal(t, "client:claude-code.detail", rows["client:claude-code"]["detail"], "Claude Code: "+claude)
	equal(t, "client:cursor.status", rows["client:cursor"]["status"], "info")
	equal(t, "client:cursor.detail", rows["client:cursor"]["detail"], "Grok Build: "+cursor)
	equal(t, "client:universal.status", rows["client:universal"]["status"], "info")
	equal(t, "client:universal.detail", rows["client:universal"]["detail"], "Universal: "+h.universal)
	equal(t, "clients.status", rows["clients"]["status"], "info")
	equal(t, "clients.detail", rows["clients"]["detail"], summary)
	if _, ok := rows["clients"]["hint"]; ok {
		t.Errorf("clients.hint = %v, want none", rows["clients"]["hint"])
	}
	equal(t, "result.ok", events[len(events)-1]["ok"], true)

	out = h.run("doctor")
	equal(t, "exit", out.exit, 0)
	for _, line := range []string{
		"\nClients  " + summary + "\n  • client:claude-code  info  Claude Code: " + claude + "\n",
		"  • client:cursor       info  Grok Build: " + cursor + "\n",
		"  • client:universal    info  Universal: " + h.universal + "\n\n✓ No issues detected\n",
	} {
		contains(t, "stdout", out.stdout, line)
	}
}

func TestDoctorIsolatedFromUserGitConfig(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	hooks := filepath.Join(h.home, "hooks")
	if err := os.MkdirAll(hooks, 0o755); err != nil {
		t.Fatal(err)
	}
	testshim.Write(t, filepath.Join(hooks, "pre-commit"), "#!/bin/sh\nexit 1\n")
	hostile := "[core]\n\tautocrlf = true\n\thooksPath = " + hooks + "\n[commit]\n\tgpgsign = true\n[user]\n\tname = Someone\n\temail = someone@example.com\n"
	if err := os.WriteFile(filepath.Join(h.home, ".gitconfig"), []byte(hostile), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(h.config, "git"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(h.config, "git", "config"), []byte(hostile), 0o644); err != nil {
		t.Fatal(err)
	}
	h.env["GIT_AUTHOR_NAME"] = "Someone Else"
	h.env["GIT_COMMITTER_DATE"] = "1000000000 +0100"
	h.env["GIT_CONFIG_PARAMETERS"] = "'commit.gpgsign=true'"

	out := h.run("--json", "doctor")
	equal(t, "exit", out.exit, 0)
	rows, _ := doctorRows(t, h.events(out.stdout))
	equal(t, "commit_identity.status", rows["commit_identity"]["status"], "ok")
	equal(t, "commit_identity.detail", rows["commit_identity"]["detail"], "commits get the same id on every machine")
	equal(t, "fork_merges.status", rows["fork_merges"]["status"], "ok")
	equal(t, "store.status", rows["store"]["status"], "ok")
}

func TestDoctorReportsHeldLock(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	lock := filepath.Join(h.agentx, "lock")
	f, err := os.OpenFile(lock, os.O_CREATE|os.O_RDWR, 0o644)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	// hold takes the lock as another agentx command does: flock, then its pid.
	hold := func() {
		if err := syscall.Flock(int(f.Fd()), syscall.LOCK_EX); err != nil {
			t.Fatal(err)
		}
		if err := f.Truncate(0); err != nil {
			t.Fatal(err)
		}
		if _, err := f.WriteAt([]byte("4242\n"), 0); err != nil {
			t.Fatal(err)
		}
	}
	hold()

	// Doctor takes no lock itself, so it only reports the holder.
	out := h.run("--json", "doctor")
	equal(t, "exit", out.exit, 0)
	events := h.events(out.stdout)
	rows, _ := doctorRows(t, events)
	equal(t, "lock.status", rows["lock"]["status"], "warn")
	equal(t, "lock.detail", rows["lock"]["detail"], "held by process 4242: "+lock)
	equal(t, "lock.hint", rows["lock"]["hint"], "wait for it to finish")
	equal(t, "store.status", rows["store"]["status"], "ok")
	equal(t, "result.ok", events[len(events)-1]["ok"], true)

	out = h.run("doctor")
	equal(t, "exit", out.exit, 0)
	contains(t, "stdout", out.stdout, "lock             warn  held by process 4242: "+lock)

	// The agentx serve that runs doctor holds the lock while it scans: that is
	// no other command at work.
	if err := f.Truncate(0); err != nil {
		t.Fatal(err)
	}
	if _, err := f.WriteAt([]byte(strconv.Itoa(os.Getppid())+"\n"), 0); err != nil {
		t.Fatal(err)
	}
	rows, _ = doctorRows(t, h.events(h.run("--json", "doctor").stdout))
	equal(t, "lock.status", rows["lock"]["status"], "ok")
	equal(t, "lock.detail", rows["lock"]["detail"], "held by the agentx serve that runs this check")
}

func TestDoctorReportsCorruptSettings(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	path := filepath.Join(h.agentx, "settings.json")
	if err := os.WriteFile(path, []byte("{\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	out := h.run("--json", "doctor")
	equal(t, "exit", out.exit, 0)
	events := h.events(out.stdout)
	rows, _ := doctorRows(t, events)
	equal(t, "settings.status", rows["settings"]["status"], "fail")
	contains(t, "settings.detail", rows["settings"]["detail"].(string), path)
	contains(t, "settings.hint", rows["settings"]["hint"].(string), path)
	equal(t, "result.ok", events[len(events)-1]["ok"], true)
}

// A missing library is not an issue: the first install creates it. A path
// that exists but cannot serve as the library is.
func TestDoctorLibraryStates(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	if err := os.Remove(h.library); err != nil {
		t.Fatal(err)
	}

	out := h.run("--json", "doctor")
	equal(t, "exit", out.exit, 0)
	events := h.events(out.stdout)
	rows, _ := doctorRows(t, events)
	equal(t, "library.status", rows["library"]["status"], "ok")
	equal(t, "library.detail", rows["library"]["detail"], "not created yet: "+h.library+"; the first install creates it")
	if _, ok := rows["library"]["hint"]; ok {
		t.Errorf("library.hint = %v, want none", rows["library"]["hint"])
	}
	equal(t, "result.ok", events[len(events)-1]["ok"], true)
	if _, err := os.Stat(h.library); !os.IsNotExist(err) {
		t.Errorf("doctor created the library: %v", err)
	}

	if err := os.WriteFile(h.library, []byte("not a directory"), 0o644); err != nil {
		t.Fatal(err)
	}
	out = h.run("--json", "doctor")
	equal(t, "exit", out.exit, 0)
	rows, _ = doctorRows(t, h.events(out.stdout))
	equal(t, "library.status", rows["library"]["status"], "fail")
	equal(t, "library.detail", rows["library"]["detail"], h.library+" is not a directory")
	equal(t, "library.hint", rows["library"]["hint"], "move it aside")
}

func TestDoctorUnusableStoreExits8(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name  string
		setup func(t *testing.T, path string)
	}{
		{"a file", func(t *testing.T, path string) {
			if err := os.WriteFile(path, []byte("not a repository\n"), 0o644); err != nil {
				t.Fatal(err)
			}
		}},
		{"an empty directory", func(t *testing.T, path string) {
			if err := os.Mkdir(path, 0o755); err != nil {
				t.Fatal(err)
			}
		}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			h := newHarness(t)
			path := filepath.Join(h.agentx, "store.git")
			tt.setup(t, path)

			out := h.run("--json", "doctor")
			equal(t, "exit", out.exit, 8)
			events := h.events(out.stdout)
			rows, order := doctorRows(t, events)
			equal(t, "last check", order[len(order)-1], "clients")
			equal(t, "store.status", rows["store"]["status"], "fail")
			contains(t, "store.detail", rows["store"]["detail"].(string), path)
			errorEvent := events[len(events)-2]
			equal(t, "error.code", errorEvent["code"], "store")
			contains(t, "error.hint", errorEvent["hint"].(string), path)
			equal(t, "result.ok", events[len(events)-1]["ok"], false)
		})
	}
}

func TestStartupRejectsMissingOrOldGit(t *testing.T) {
	t.Parallel()
	for _, tt := range []struct {
		name  string
		setup func(t *testing.T, h *harness)
		hint  string
	}{
		{"no git", func(t *testing.T, h *harness) { h.env["PATH"] = t.TempDir() }, "install git 2.40 or newer"},
		{"git 2.34", func(t *testing.T, h *harness) { stubGit(t, h, versionStub("2.34.1")) }, "Ubuntu 22.04 ships git 2.34"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			h := newHarness(t)
			tt.setup(t, h)
			for _, args := range [][]string{{"config", "set", "label", "x"}, {"config", "list"}, {"machine"}} {
				out := h.run(append([]string{"--json"}, args...)...)
				equal(t, "exit", out.exit, 2)
				events := h.events(out.stdout)
				if got, want := h.types(events), []string{"error", "result"}; !reflect.DeepEqual(got, want) {
					t.Fatalf("%v: event types = %v, want %v", args, got, want)
				}
				equal(t, "error.code", events[0]["code"], "git")
				contains(t, "error.hint", events[0]["hint"].(string), tt.hint)
			}
			out := h.run("config", "set", "label", "x")
			equal(t, "exit", out.exit, 2)
			contains(t, "stderr", out.stderr, "hint: "+tt.hint)
			if _, err := os.Stat(filepath.Join(h.agentx, "settings.json")); !os.IsNotExist(err) {
				t.Errorf("config set wrote settings without git: %v", err)
			}

			// version, doctor and help stay available to report the problem.
			equal(t, "version exit", h.run("version").exit, 0)
			equal(t, "help exit", h.run("help").exit, 0)
			equal(t, "bare exit", h.run().exit, 0)
			equal(t, "doctor exit", h.run("doctor").exit, 2)
		})
	}
}
