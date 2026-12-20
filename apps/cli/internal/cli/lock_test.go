package cli

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"
)

func readVersion(t *testing.T, h *harness) int {
	t.Helper()
	b, err := os.ReadFile(filepath.Join(h.agentx, "version"))
	if err != nil {
		t.Fatal(err)
	}
	n, err := strconv.Atoi(string(b[:len(b)-1]))
	if err != nil || b[len(b)-1] != '\n' {
		t.Fatalf("version file %q is not an integer line", b)
	}
	return n
}

func TestMutationBumpsVersionAndCreatesOps(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	if err := os.RemoveAll(h.agentx); err != nil {
		t.Fatal(err)
	}

	out := h.run("config", "set", "label", "one")
	equal(t, "exit", out.exit, 0)
	equal(t, "version", readVersion(t, h), 1)

	out = h.run("config", "set", "label", "two")
	equal(t, "exit", out.exit, 0)
	equal(t, "version", readVersion(t, h), 2)

	out = h.run("machine", "rename", "three")
	equal(t, "exit", out.exit, 0)
	equal(t, "version", readVersion(t, h), 3)

	// Agentx home holds exactly the lock, the empty mutations and ops directories, the
	// settings and the version file: no temp file is left behind.
	equal(t, "home entries", listDir(t, h.agentx), "lock mutations ops settings.json version")
	equal(t, "mutations entries", listDir(t, filepath.Join(h.agentx, "mutations")), "")
	equal(t, "ops entries", listDir(t, filepath.Join(h.agentx, "ops")), "")
}

func listDir(t *testing.T, dir string) string {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, e := range entries {
		names = append(names, e.Name())
	}
	return strings.Join(names, " ")
}

// holdLock takes the exclusive agentx lock from the test itself, the way
// another command holds it: the file descriptor is the test's own, so a
// command under test contends with it exactly as it would with a second
// process. The returned release frees it, and is called again when the test
// ends whether or not the test called it.
func holdLock(t *testing.T, h *harness) (release func()) {
	t.Helper()
	return holdLockAs(t, h, syscall.LOCK_EX)
}

// holdReadLock is holdLock for a command that only reads under the lock:
// it holds it shared, which keeps out every writer and lets every other
// reader, a scan included, in.
func holdReadLock(t *testing.T, h *harness) (release func()) {
	t.Helper()
	return holdLockAs(t, h, syscall.LOCK_SH)
}

func holdLockAs(t *testing.T, h *harness, how int) (release func()) {
	t.Helper()
	f, err := os.OpenFile(filepath.Join(h.agentx, "lock"), os.O_CREATE|os.O_RDWR, 0o644)
	if err != nil {
		t.Fatal(err)
	}
	if err := syscall.Flock(int(f.Fd()), how); err != nil {
		t.Fatal(err)
	}
	var once sync.Once
	release = func() {
		once.Do(func() {
			if err := syscall.Flock(int(f.Fd()), syscall.LOCK_UN); err != nil {
				t.Error(err)
			}
			f.Close()
		})
	}
	t.Cleanup(release)
	return release
}

// runHeld runs args while the lock is held, lets it go with release once the
// command has waited for it a while, and returns the command's outcome. A
// command that ends while the lock is still held fails the test.
func runHeld(t *testing.T, h *harness, release func(), args ...string) outcome {
	t.Helper()
	done := make(chan outcome, 1)
	go func() { done <- h.run(args...) }()
	select {
	case out := <-done:
		t.Fatalf("%v ended while the lock was held: exit %d, stderr %q", args, out.exit, out.stderr)
	case <-time.After(300 * time.Millisecond):
	}
	release()
	return <-done
}

func TestAHeldLockIsWaitedFor(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	for i, args := range [][]string{{"config", "set", "label", "waited"}, {"machine", "rename", "waited"}, {"machine", "reset-id"}} {
		release := holdLock(t, h)
		// Reads are not blocked by the mutation lock.
		if i == 0 {
			out := h.run("config", "get", "label")
			equal(t, "exit", out.exit, 0)
			equal(t, "stdout", out.stdout, "test-host\n")
		}
		out := runHeld(t, h, release, append([]string{"--json"}, args...)...)
		equal(t, args[0]+" "+args[1]+" exit", out.exit, 0)
	}
	equal(t, "label", readSettingsFile(t, h)["label"], "waited")
}

func TestConcurrentConfigWrites(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	const n = 8
	type write struct {
		key, value string
		out        outcome
	}
	writes := make([]write, n)
	for i := range writes {
		switch i % 3 {
		case 0:
			writes[i] = write{"label", "label-" + strconv.Itoa(i), outcome{}}
		case 1:
			writes[i] = write{"ignore_system_files", "false", outcome{}}
		case 2:
			writes[i] = write{"accept_operations", "true", outcome{}}
		}
	}
	var wg sync.WaitGroup
	for i := range writes {
		wg.Add(1)
		go func() {
			defer wg.Done()
			writes[i].out = h.run("config", "set", writes[i].key, writes[i].value)
		}()
	}
	wg.Wait()

	succeeded := map[string][]string{}
	for _, w := range writes {
		switch w.out.exit {
		case 0:
			succeeded[w.key] = append(succeeded[w.key], w.value)
		default:
			t.Errorf("config set %s %s: exit %d, stderr %q", w.key, w.value, w.out.exit, w.out.stderr)
		}
	}
	if len(succeeded) == 0 {
		t.Fatal("no write succeeded")
	}
	file := readSettingsFile(t, h)
	equal(t, "version", readVersion(t, h), len(succeeded["label"])+len(succeeded["ignore_system_files"])+len(succeeded["accept_operations"]))
	equal(t, "accept_operations", file["accept_operations"], len(succeeded["accept_operations"]) > 0)
	equal(t, "ignore_system_files", file["ignore_system_files"], len(succeeded["ignore_system_files"]) == 0)
	if labels := succeeded["label"]; len(labels) > 0 {
		found := false
		for _, l := range labels {
			found = found || file["label"] == l
		}
		if !found {
			t.Errorf("label = %v, want one of %v", file["label"], labels)
		}
	} else if _, ok := file["label"]; ok {
		t.Errorf("label = %v, want none", file["label"])
	}
}
