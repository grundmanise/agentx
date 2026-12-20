package cli

import (
	"bytes"
	"context"
	"encoding/json"
	"flag"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
)

// suiteParallel is how many tests of this package run at once when go test
// is not given -parallel; a run that gives it gets what it asked for. go
// test's own default is one test per CPU, which fits tests that keep a CPU
// busy, but a test here mostly waits on the git processes it starts, and
// four tests on four CPUs left about a quarter of the CPU time unused. On
// that machine the suite took about 12% less time at eight tests at once
// than at six and 24% less than at four; ten took less again, twelve no
// less than ten. Eight rather than ten leaves room for the three CPUs of a
// macOS runner, where starting a process costs more. The count is fixed
// rather than derived from the machine so that a laptop, a sixteen-core
// runner and CI run the same number of tests beside each other.
//
// Every test calls t.Parallel() unless it cannot share the process with
// another test for one of these reasons:
//
//   - it calls t.Setenv or t.Chdir, which change the process for every test;
//   - it swaps a package variable for the length of a run;
//   - it measures how long a run takes, which tests running beside it would
//     change.
//
// go test runs every test that has not asked to be parallel before it
// resumes the ones that have, one after another, so such a test has the
// process to itself.
//
// Tests share one process, where every real agentx run is a process of its
// own, and so they share file descriptors: a fork duplicates every
// descriptor open in the process until the child execs. home.Unlock
// releases the lock of agentx home through its descriptor for that reason,
// so a lock does not outlive its holder in another test's child. A file
// that another test's child still holds open for writing cannot be run,
// which is why a test writes every executable it runs with testshim.Write:
// no child is forked while that file is open.
const suiteParallel = 8

// setParallel runs suiteParallel tests at once unless -parallel says how
// many.
func setParallel() {
	flag.Parse()
	given := false
	flag.Visit(func(f *flag.Flag) { given = given || f.Name == "test.parallel" })
	if !given {
		_ = flag.Set("test.parallel", strconv.Itoa(suiteParallel))
	}
}

// harness drives Run against a temporary home. Every test goes through it;
// no test touches the real home or reads the process environment.
type harness struct {
	t       *testing.T
	env     map[string]string
	home    string // the user's HOME
	agentx  string // AGENTX_HOME
	library string // <AGENTX_HOME>/skills
	// universal is ~/.agents/skills, the Universal configuration's skills
	// directory, made by a test that detects a client reading it.
	universal string
	config    string // XDG_CONFIG_HOME
	// maintain lets serve maintain the store when it starts. Serve
	// does once a day, and a test's serve is told the home was maintained
	// just now unless the test is about maintenance, so that the git
	// processes a test counts are its own.
	maintain bool
}

func newHarness(t *testing.T) *harness {
	t.Helper()
	// The real path: on macOS the temporary directory is a symlink into
	// /private, and the scan reports symlink targets on their real path.
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	h := &harness{
		t:         t,
		home:      filepath.Join(root, "home"),
		agentx:    filepath.Join(root, "agentx"),
		library:   filepath.Join(root, "agentx", "skills"),
		universal: filepath.Join(root, "home", ".agents", "skills"),
		config:    filepath.Join(root, "config"),
	}
	for _, dir := range []string{h.home, h.agentx, h.library, h.config} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	// PATH is the one value taken from the test process: commands under test
	// still read it from the map, and tests that need another git replace it.
	h.env = map[string]string{
		"PATH":            os.Getenv("PATH"),
		"HOME":            h.home,
		"AGENTX_HOME":     h.agentx,
		"XDG_CONFIG_HOME": h.config,
		// Copilot reads ~/.agents/skills unless COPILOT_HOME is set: set to the
		// directory it uses by default, Copilot keeps a placement of its own,
		// a client beside Claude Code that agentx places into.
		"COPILOT_HOME":       filepath.Join(h.home, ".copilot"),
		"AGENTX_HOSTNAME":    "test-host",
		"AGENTX_PLATFORM_ID": "platform-test",
	}
	return h
}

type outcome struct {
	exit   int
	stdout string
	stderr string
}

func (h *harness) run(args ...string) outcome {
	h.t.Helper()
	var stdout, stderr bytes.Buffer
	exit := Run(context.Background(), args, h.env, strings.NewReader(""), &stdout, &stderr)
	return outcome{exit: exit, stdout: stdout.String(), stderr: stderr.String()}
}

// mustRun runs a command the rest of the test has no meaning without and
// fails on the spot when it does not work. A setup step checked with equal
// only reports; the test then runs on and indexes what the failed command
// did not write, and the panic that follows, an index out of range on an
// empty list, is what gets reported instead of the exit code that explains
// everything.
func (h *harness) mustRun(args ...string) outcome {
	h.t.Helper()
	out := h.run(args...)
	if out.exit != 0 {
		h.t.Fatalf("agentx %s: exit %d\n%s%s", strings.Join(args, " "), out.exit, out.stdout, out.stderr)
	}
	return out
}

// setHub makes the repository at url the hub of h, as the
// user does, and fails on the spot when it does not work.
func (h *harness) setHub(url string) outcome {
	h.t.Helper()
	return h.mustRun("source", "add", url, "--hub")
}

// runDeadline bounds a run started with start. It is longer than
// serveDeadline because such a run may be deliberately waiting rather than
// hanging: a take-back waits for the agentx lock for seconds on purpose.
const runDeadline = 30 * time.Second

// runProc is one command running in a goroutine, so that a test can act
// while it is still going. Its stderr is watched for a line as the run
// writes it, which is how a test reaches a point of a run that has no other
// signal: await returns once the line is out, wait once Run returned.
// Nothing here sleeps.
type runProc struct {
	t      *testing.T
	done   chan struct{}
	exit   int          // read only after done
	stdout bytes.Buffer // read only after done
	log    *logWatch
}

// logWatch is the stderr of a runProc: every write is kept, and the first
// one that completes want closes hit.
type logWatch struct {
	mu   sync.Mutex
	buf  bytes.Buffer
	want string
	hit  chan struct{}
	seen bool
}

func (w *logWatch) Write(p []byte) (int, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	n, err := w.buf.Write(p)
	if !w.seen && w.want != "" && strings.Contains(w.buf.String(), w.want) {
		w.seen = true
		close(w.hit)
	}
	return n, err
}

func (w *logWatch) text() string {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.buf.String()
}

// start runs args against the harness home in a goroutine, watching stderr
// for watch as the run writes it. Every start is waited for when the test
// ends, so no run outlives it.
func (h *harness) start(watch string, args ...string) *runProc {
	h.t.Helper()
	p := &runProc{t: h.t, done: make(chan struct{}), log: &logWatch{want: watch, hit: make(chan struct{})}}
	go func() {
		p.exit = Run(context.Background(), args, h.env, strings.NewReader(""), &p.stdout, p.log)
		close(p.done)
	}()
	h.t.Cleanup(func() { p.wait() })
	return p
}

// await blocks until the run wrote the watched line; a run that ended
// without it fails the test, rather than leaving the test to time out.
func (p *runProc) await() {
	p.t.Helper()
	select {
	case <-p.log.hit:
	case <-p.done:
		p.t.Fatalf("the run ended without writing %q:\n%s", p.log.want, p.log.text())
	case <-time.After(runDeadline):
		p.t.Fatalf("no %q within %s:\n%s", p.log.want, runDeadline, p.log.text())
	}
}

// wait returns the outcome once Run returned.
func (p *runProc) wait() outcome {
	p.t.Helper()
	select {
	case <-p.done:
	case <-time.After(runDeadline):
		p.t.Fatalf("the run did not end within %s:\n%s", runDeadline, p.log.text())
	}
	return outcome{exit: p.exit, stdout: p.stdout.String(), stderr: p.log.text()}
}

type jsonEvent map[string]any

// events parses NDJSON, failing the test on any line that is not one JSON object.
func (h *harness) events(text string) []jsonEvent {
	h.t.Helper()
	if text == "" {
		return nil
	}
	var events []jsonEvent
	for _, line := range strings.Split(strings.TrimSuffix(text, "\n"), "\n") {
		var e jsonEvent
		if err := json.Unmarshal([]byte(line), &e); err != nil {
			h.t.Fatalf("not a JSON event: %q: %v", line, err)
		}
		checkEvent(h.t, e)
		events = append(events, e)
	}
	return events
}

// types lists the event types in order; every event must carry the current schema_version.
func (h *harness) types(events []jsonEvent) []string {
	h.t.Helper()
	var types []string
	for _, e := range events {
		if e["schema_version"] != float64(schemaVersion) {
			h.t.Errorf("event %v: schema_version = %v, want %d", e, e["schema_version"], schemaVersion)
		}
		types = append(types, e["type"].(string))
	}
	return types
}

func equal(t *testing.T, what string, got, want any) {
	t.Helper()
	if got != want {
		t.Errorf("%s = %#v, want %#v", what, got, want)
	}
}

func contains(t *testing.T, what, text, sub string) {
	t.Helper()
	if !strings.Contains(text, sub) {
		t.Errorf("%s does not contain %q:\n%s", what, sub, text)
	}
}

// serveProc is one `agentx serve` run in a goroutine, driven through its
// door. Every wait is a channel or a read, never a sleep: send writes a
// message to the door, request a JSON-RPC request, next reads the next
// event of serve's own, close ends stdin and cancelRun ends the context;
// both return the exit code once Run returned. stderr can be read while
// serve runs: what serve does on its timer and logs there has no event to
// wait for, so a test polls for it with awaitTrue.
//
// With --json, serve writes the listening event on stdout, first, and the
// harness connects to the door it names before serve goes on, so that it
// misses nothing serve sends; a first line that is anything else is held in
// lines with a prefix no JSON parses, and any line after it fails the test,
// since stdout carries the listening event alone. lines then holds what the door sends: each of
// serve's own events as the event itself, taken out of its notification,
// so that a test reads them as a one-shot command's events are read, and a
// response, and a notification of a run, as the message it is. The log
// events the door sends too are left out: stderr holds them. A message
// that is no JSON-RPC message is held with a prefix that no JSON parses,
// so that the test that reads it fails on it. Without --json, lines holds
// the lines of stdout.
type serveProc struct {
	t      *testing.T
	stdin  *os.File
	lines  chan string
	done   chan struct{} // closed once Run returned
	exit   int           // read only after done
	stdout serveStdout
	stderr lockedBuffer
	cancel context.CancelFunc
	door   chan jsonEvent // the listening event, see listening
	// passInventories has response pass over inventory events too, for a
	// test about something else while sources are added or fetched beside
	// serve: each changes the inventory's sources.
	passInventories bool

	mu        sync.Mutex
	seen      map[string]int  // every event of serve's own the door sent so far, by type, the ones lines leaves out included
	client    *websocket.Conn // the harness's client of the door, once serve listens with --json
	wrote     bool            // whether serve has written a line on stdout
	connected chan struct{}   // closed once client is set
}

// serveStdout is serve's stdout in the harness: it hands each line, whole,
// to line, in the goroutine that wrote it.
type serveStdout struct {
	mu      sync.Mutex
	partial []byte
	line    func(string)
}

func (o *serveStdout) Write(b []byte) (int, error) {
	o.mu.Lock()
	o.partial = append(o.partial, b...)
	var lines []string
	for {
		i := bytes.IndexByte(o.partial, '\n')
		if i < 0 {
			break
		}
		lines = append(lines, string(o.partial[:i]))
		o.partial = o.partial[i+1:]
	}
	o.mu.Unlock()
	for _, line := range lines {
		o.line(line)
	}
	return len(b), nil
}

// emitted is how many events of type typ the door has sent so far, an
// inventory the harness dropped for its times included.
func (p *serveProc) emitted(typ string) int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.seen[typ]
}

// withoutFetchTimes is an inventory event as a key that leaves out its
// counter, the times its sources were fetched and checked and the time of
// the last update check: ok is false for any other line. Each serve starts
// with an update check that fetches every source, which gives an inventory
// that differs from the one before in those times alone, whenever the check
// ends. The harness drops such an inventory, so that a test about anything
// else reads the messages it is about; a test about the fetch times reads
// them from the settings, and one about the time of a check from the
// inventory that carries what the check found.
func withoutFetchTimes(line string) (key string, ok bool) {
	var e map[string]any
	if json.Unmarshal([]byte(line), &e) != nil || e["type"] != "inventory" {
		return "", false
	}
	delete(e, "scan_counter")
	delete(e, "updates_checked")
	sources, _ := e["sources"].([]any)
	for _, s := range sources {
		if m, isMap := s.(map[string]any); isMap {
			delete(m, "last_fetched")
			delete(m, "access_checked")
		}
	}
	b, err := json.Marshal(e)
	if err != nil {
		return "", false
	}
	return string(b), true
}

// lockedBuffer is a bytes.Buffer that one goroutine can write while another
// reads it.
type lockedBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (b *lockedBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.Write(p)
}

func (b *lockedBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.String()
}

const serveDeadline = 10 * time.Second

func (h *harness) serve(t *testing.T, args ...string) *serveProc {
	t.Helper()
	if !h.maintain {
		if err := home.SetMaintained(h.agentx, time.Now()); err != nil {
			t.Fatal(err)
		}
	}
	inR, inW, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	p := &serveProc{t: t, stdin: inW, lines: make(chan string, 4096), done: make(chan struct{}), cancel: cancel, door: make(chan jsonEvent, 1), seen: map[string]int{}, connected: make(chan struct{})}
	if slices.Contains(args, "--json") {
		p.stdout.line = p.listened
	} else {
		p.stdout.line = func(line string) { p.lines <- line }
	}
	go func() {
		p.exit = Run(ctx, append([]string{"serve"}, args...), h.env, inR, &p.stdout, &p.stderr)
		inR.Close()
		p.mu.Lock()
		if p.client == nil {
			close(p.lines)
		}
		p.mu.Unlock()
		close(p.done)
	}()
	t.Cleanup(func() { // no serve outlives its test, whichever way the test ended
		cancel()
		inW.Close()
		p.wait()
	})
	return p
}

// listened takes the first line serve writes on stdout with --json, the
// listening event, and connects to the door it names before serve goes on,
// as serve waits for the write. What the door sends goes to lines from
// then on, see serveProc.
func (p *serveProc) listened(line string) {
	if p.wrote {
		p.t.Errorf("serve wrote on stdout after its first line: %s", line)
		return
	}
	p.wrote = true
	var door jsonEvent
	if json.Unmarshal([]byte(line), &door) != nil || door["type"] != "listening" {
		p.lines <- "not the listening event first: " + line
		return
	}
	url, _ := door["url"].(string)
	token, _ := door["token"].(string)
	ctx, cancel := context.WithTimeout(context.Background(), serveDeadline)
	defer cancel()
	ws, _, err := websocket.Dial(ctx, url+"?token="+token, nil)
	if err != nil {
		p.t.Errorf("cannot connect to the door: %v", err)
		return
	}
	ws.SetReadLimit(-1)
	p.mu.Lock()
	p.client = ws
	p.mu.Unlock()
	close(p.connected)
	p.t.Cleanup(func() { _ = ws.CloseNow() })
	p.door <- door
	go p.read(ws)
}

// read hands what the door sends to lines until the door closes.
func (p *serveProc) read(ws *websocket.Conn) {
	defer close(p.lines)
	var last string // the last inventory passed on, without its fetch times
	for {
		_, data, err := ws.Read(context.Background())
		if err != nil {
			return
		}
		line, ok := ownEvent(string(data))
		if !ok {
			continue
		}
		var e struct {
			Type string `json:"type"`
		}
		if json.Unmarshal([]byte(line), &e) == nil && e.Type != "" {
			p.mu.Lock()
			p.seen[e.Type]++
			p.mu.Unlock()
		}
		if key, ok := withoutFetchTimes(line); ok {
			if key == last {
				continue
			}
			last = key
		}
		p.lines <- line
	}
}

// ownEvent is a message the door sent as lines holds it, see serveProc,
// and false for a log event, which lines leaves out.
func ownEvent(message string) (string, bool) {
	var m struct {
		JSONRPC string          `json:"jsonrpc"`
		ID      json.RawMessage `json:"id"`
		Method  string          `json:"method"`
		Params  struct {
			ID     json.RawMessage `json:"id"`
			Stream string          `json:"stream"`
			Event  json.RawMessage `json:"event"`
		} `json:"params"`
	}
	switch err := json.Unmarshal([]byte(message), &m); {
	case err != nil || m.JSONRPC != "2.0":
		return "not a JSON-RPC message: " + message, true
	case m.Method == "event" && m.ID == nil && m.Params.ID == nil:
		switch {
		case m.Params.Stream == "stderr":
			return "", false
		case m.Params.Stream != "stdout" || m.Params.Event == nil:
			return "not an event of serve's own: " + message, true
		}
		return string(m.Params.Event), true
	}
	return message, true
}

// listening returns the listening event serve wrote first, which tells
// where its door is.
func (p *serveProc) listening() jsonEvent {
	p.t.Helper()
	select {
	case e := <-p.door:
		checkEvent(p.t, e)
		return e
	case <-time.After(serveDeadline):
		p.t.Fatalf("no listening event within %s", serveDeadline)
	}
	return nil
}

// send writes one message to the door, once the harness is connected.
func (p *serveProc) send(message string) {
	p.t.Helper()
	select {
	case <-p.connected:
	case <-time.After(serveDeadline):
		p.t.Fatalf("serve did not listen within %s", serveDeadline)
	}
	p.mu.Lock()
	ws := p.client
	p.mu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), serveDeadline)
	defer cancel()
	if err := ws.Write(ctx, websocket.MessageText, []byte(message)); err != nil {
		p.t.Fatal(err)
	}
}

// request sends a JSON-RPC request, or a notification when id is nil.
func (p *serveProc) request(id any, method string, params any) {
	p.t.Helper()
	m := map[string]any{"jsonrpc": "2.0", "method": method}
	if id != nil {
		m["id"] = id
	}
	if params != nil {
		m["params"] = params
	}
	b, err := json.Marshal(m)
	if err != nil {
		p.t.Fatal(err)
	}
	p.send(string(b))
}

// refresh sends a refresh request.
func (p *serveProc) refresh(id string) {
	p.t.Helper()
	p.request(id, "refresh", nil)
}

// response reads the response to the request with id, which must be the
// next message but for the events next passes over. It returns its result
// or its error.
func (p *serveProc) response(id any) (result, rpcError jsonEvent) {
	p.t.Helper()
	deadline := time.After(serveDeadline)
	for {
		select {
		case line, ok := <-p.lines:
			if !ok {
				p.t.Fatalf("serve ended before the response to %v", id)
			}
			var m jsonEvent
			if err := json.Unmarshal([]byte(line), &m); err != nil {
				p.t.Fatalf("not a JSON message: %q: %v", line, err)
			}
			if m["jsonrpc"] == nil && (m["type"] == "update_check" || m["type"] == "startup_done" || p.passInventories && m["type"] == "inventory") {
				continue
			}
			if m["jsonrpc"] != "2.0" || m["id"] != id {
				p.t.Fatalf("next message = %v, want the response to %v", m, id)
			}
			result, _ = m["result"].(map[string]any)
			rpcError, _ = m["error"].(map[string]any)
			return result, rpcError
		case <-deadline:
			p.t.Fatalf("no response to %v within %s", id, serveDeadline)
		}
	}
}

// refreshed sends a refresh request and returns its result, which must be
// the next message but for the events next passes over.
func (p *serveProc) refreshed(id string) jsonEvent {
	p.t.Helper()
	p.refresh(id)
	return p.answered(id)
}

// answered reads the response to the request with id, as response does,
// which must carry a result, and returns it.
func (p *serveProc) answered(id any) jsonEvent {
	p.t.Helper()
	result, rpcError := p.response(id)
	if rpcError != nil {
		p.t.Fatalf("the request %v was answered with error %v", id, rpcError)
	}
	return result
}

// next returns the next event of serve's own, which must be of type typ. The
// update_check that ends an update check of serve no inventory follows,
// whenever that check ends, and the startup_done that ends serve's work at
// start are passed over unless typ asks for one: most tests are about what
// comes around them.
func (p *serveProc) next(typ string) jsonEvent {
	p.t.Helper()
	deadline := time.After(serveDeadline)
	for {
		select {
		case line, ok := <-p.lines:
			if !ok {
				p.t.Fatalf("serve ended before a %s event", typ)
			}
			var e jsonEvent
			if err := json.Unmarshal([]byte(line), &e); err != nil {
				p.t.Fatalf("not a JSON event: %q: %v", line, err)
			}
			checkEvent(p.t, e)
			if e["schema_version"] != float64(schemaVersion) {
				p.t.Errorf("event %v: schema_version = %v, want %d", e, e["schema_version"], schemaVersion)
			}
			if (e["type"] == "update_check" || e["type"] == "startup_done") && e["type"] != typ {
				continue
			}
			if e["type"] != typ {
				p.t.Fatalf("next event = %v, want type %s", e, typ)
			}
			return e
		case <-deadline:
			p.t.Fatalf("no %s event within %s", typ, serveDeadline)
		}
	}
}

// startedUp reads serve's messages up to its startup_done, passing over
// every other.
func (p *serveProc) startedUp() {
	p.t.Helper()
	deadline := time.After(serveDeadline)
	for {
		select {
		case line, ok := <-p.lines:
			if !ok {
				p.t.Fatal("serve ended before its startup_done")
			}
			var e jsonEvent
			if json.Unmarshal([]byte(line), &e) == nil && e["type"] == "startup_done" {
				return
			}
		case <-deadline:
			p.t.Fatalf("no startup_done within %s", serveDeadline)
		}
	}
}

// line reads the next stdout line, which must be want: the text output of
// one event, where next reads the JSON one.
func (p *serveProc) line(want string) {
	p.t.Helper()
	select {
	case line, ok := <-p.lines:
		if !ok {
			p.t.Fatalf("serve ended before the line %q", want)
		}
		if line != want {
			p.t.Errorf("line = %q, want %q", line, want)
		}
	case <-time.After(serveDeadline):
		p.t.Fatalf("no line %q within %s", want, serveDeadline)
	}
}

// lineStarting reads the next stdout line, which must start with prefix,
// and returns it.
func (p *serveProc) lineStarting(prefix string) string {
	p.t.Helper()
	select {
	case line, ok := <-p.lines:
		if !ok {
			p.t.Fatalf("serve ended before a line %q...", prefix)
		}
		if !strings.HasPrefix(line, prefix) {
			p.t.Errorf("line = %q, want one starting %q", line, prefix)
		}
		return line
	case <-time.After(serveDeadline):
		p.t.Fatalf("no line %q... within %s", prefix, serveDeadline)
	}
	return ""
}

// close ends stdin and returns the exit code once Run returned.
func (p *serveProc) close() int {
	p.t.Helper()
	p.stdin.Close()
	return p.wait()
}

// cancelRun cancels the context and returns the exit code once Run returned.
func (p *serveProc) cancelRun() int {
	p.t.Helper()
	p.cancel()
	return p.wait()
}

func (p *serveProc) wait() int {
	p.t.Helper()
	select {
	case <-p.done:
		return p.exit
	case <-time.After(serveDeadline):
		p.t.Fatalf("serve did not end within %s", serveDeadline)
	}
	return -1
}

// hiddenEntries are the entries of dir whose names start with .agentx-,
// which is what a mutation stages and retains beside a live path: after a
// mutation that finished, whether at once or by recovery, there are none.
func hiddenEntries(t *testing.T, dir string) []string {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), ".agentx-") {
			names = append(names, e.Name())
		}
	}
	return names
}

func executable(t *testing.T, path string) bool {
	t.Helper()
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	return info.Mode()&0o100 != 0
}

// withFile is files with one more.
func withFile(files map[string]string, path, content string) map[string]string {
	with := map[string]string{path: content}
	for p, c := range files {
		with[p] = c
	}
	return with
}

// killedChild runs the child process test, which reads the skill it works
// on from the variable env, under a git wrapper whose body is script, in
// which %GIT% is the real git and %MUTATIONS% the journal directory, and
// returns what the child printed once the wrapper killed it. The harness
// PATH is left as it was when the child is gone.
func killedChild(t *testing.T, h *harness, test, env, name, script string) string {
	t.Helper()
	real, err := exec.LookPath("git")
	if err != nil {
		t.Fatal(err)
	}
	path := h.env["PATH"]
	defer func() { h.env["PATH"] = path }()
	stubGit(t, h, "#!/bin/sh"+strings.NewReplacer("%MUTATIONS%", shellWord(filepath.Join(h.agentx, "mutations")), "%GIT%", real).Replace(script))
	child := exec.Command(os.Args[0], "-test.run=^"+test+"$", "-test.v")
	child.Env = append(os.Environ(), env+"="+name)
	for k, v := range h.env {
		child.Env = append(child.Env, k+"="+v)
	}
	out, err := child.CombinedOutput()
	if err == nil {
		t.Fatalf("the child was not killed:\n%s", out)
	}
	return string(out)
}

// journalStep is one step of a journal as the file records it.
type journalStep struct {
	Kind     string `json:"kind"`
	Path     string `json:"path"`
	Ref      string `json:"ref"`
	Old      string `json:"old"`
	New      string `json:"new"`
	Staged   string `json:"staged"`
	Retained string `json:"retained"`
}

// readJournal is the steps of the one journal waiting in agentx home.
func readJournal(t *testing.T, h *harness) []journalStep {
	t.Helper()
	paths, err := filepath.Glob(filepath.Join(h.agentx, "mutations", "*.json"))
	if err != nil || len(paths) != 1 {
		t.Fatalf("%d journals, want 1: %v", len(paths), err)
	}
	b, err := os.ReadFile(paths[0])
	if err != nil {
		t.Fatal(err)
	}
	var j struct {
		Steps []journalStep `json:"steps"`
	}
	if err := json.Unmarshal(b, &j); err != nil {
		t.Fatalf("the journal is not JSON: %v", err)
	}
	return j.Steps
}

// journalKinds is readJournal with the kinds of its steps in order, comma
// separated: the step list a command's recovery test pins.
func journalKinds(t *testing.T, h *harness) ([]journalStep, string) {
	t.Helper()
	steps := readJournal(t, h)
	kinds := make([]string, len(steps))
	for i, s := range steps {
		kinds[i] = s.Kind
	}
	return steps, strings.Join(kinds, ", ")
}

// applySteps does what a process that went on would have done with the
// first n path steps of the journal, which is what one killed after the nth
// of them leaves: the live paths part way through, the journal as it was
// written. Its ref step moves nothing, so the path steps are all there is.
func applySteps(t *testing.T, steps []journalStep, n int) {
	t.Helper()
	for _, s := range steps {
		if s.Kind == "ref" {
			continue
		}
		if n == 0 {
			return
		}
		n--
		var err error
		switch {
		case s.Kind == "remove" && s.Retained != "":
			err = os.Rename(s.Path, s.Retained)
		case s.Kind == "remove":
			err = os.Remove(s.Path)
		case s.Kind == "publish":
			err = os.Rename(s.Staged, s.Path)
		case s.Kind == "link":
			err = os.Symlink(strings.TrimPrefix(s.New, "link:"), s.Path)
		}
		if err != nil {
			t.Fatalf("applying the %s step at %s: %v", s.Kind, s.Path, err)
		}
	}
}

// editSettings changes the settings of h's home as edit says, under the
// lock of the home, as a command's write takes it.
func editSettings(t *testing.T, h *harness, edit func(*home.Settings)) {
	t.Helper()
	if err := home.Mutate(t.Context(), h.agentx, nil, func() error {
		s, err := home.LoadSettings(h.agentx)
		if err != nil {
			return err
		}
		edit(&s)
		return home.SaveSettings(h.agentx, s)
	}); err != nil {
		t.Fatal(err)
	}
}
