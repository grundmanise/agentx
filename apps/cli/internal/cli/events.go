package cli

import (
	"encoding/json"
	"fmt"
	"io"
	"strings"
	"sync"

	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
)

// schemaVersion is the output schema every event carries. Bump it when an
// event changes incompatibly.
const schemaVersion = 9

// event is the envelope every JSON line starts with. Event structs embed it.
type event struct {
	Type          string `json:"type"`
	SchemaVersion int    `json:"schema_version"`
}

func newEvent(typ string) event { return event{Type: typ, SchemaVersion: schemaVersion} }

// eventKind is the kind an event reports for a skill whose lineage record
// is of kind k: managed for a skill with a branch in either namespace, a
// fork's included, and unmanaged for one with none. A fork branch is how
// the store keeps hub skills, not a kind of skill: what tells
// them from the skills of a shared source is their source, see
// skillOrigin. The commands themselves decide on the record's kind.
func eventKind(k string) string {
	if k == lineage.KindManaged || k == lineage.KindFork {
		return lineage.KindManaged
	}
	return lineage.KindUnmanaged
}

// skillOrigin is what every event that names a skill's origin reports of
// the skill whose lineage record is rec, hub being the URL of the
// hub, "" when none is set: its kind, see eventKind; its
// source, where it is published to, with the directory there; and its
// upstream, where a forked skill came from and takes its updates from,
// with the directory there.
//
// A managed skill of a shared source is published to the source its import
// commit names, at the directory it names, and has an upstream when it is a
// published fork this machine follows it for, see followUpstreams. Hub skills,
// the ones a fork branch holds, are published to the hub, at no directory,
// and have no source while no hub is set; one made by skill fork of a skill
// of a shared source carries the upstream its base import commit names,
// which its lineage read by the walk holds, or, for the record of its base
// version that Record.ForkBase builds, the record's own import. A skill
// made by skill new, or forked from a skill with no upstream, has none. An
// unmanaged skill has neither.
func skillOrigin(rec lineage.Record, hub string) (kind, source string, subpath *string, upstream string, upstreamSubpath *string) {
	kind = eventKind(rec.Kind)
	switch rec.Kind {
	case lineage.KindManaged:
		if rec.HasImport {
			source, subpath = rec.Import.Source, ptr(rec.Import.Path)
		}
		if rec.Upstream != nil {
			upstream, upstreamSubpath = rec.Upstream.Source, ptr(rec.Upstream.Path)
		}
	case lineage.KindFork:
		source = hub
		switch {
		case rec.Fork != nil:
			if rec.Fork.Base != "" {
				upstream, upstreamSubpath = rec.Fork.Import.Source, ptr(rec.Fork.Import.Path)
			}
		case rec.HasImport:
			upstream, upstreamSubpath = rec.Import.Source, ptr(rec.Import.Path)
		}
	}
	return kind, source, subpath, upstream, upstreamSubpath
}

// ptr is a pointer to a copy of s, for a field whose empty value is
// carried rather than left out.
func ptr(s string) *string { return &s }

// The levels of a log event.
const (
	levelError = "error"
	levelWarn  = "warn"
	levelDebug = "debug"
)

type logEvent struct {
	event
	Level   string `json:"level"`
	Message string `json:"message"`
	Skill   string `json:"skill,omitempty"` // the skill a warning of a run over several skills is about, see writer.about
}

type errorEvent struct {
	event
	Code    string `json:"code"`
	Message string `json:"message"`
	Hint    string `json:"hint,omitempty"`
	Skill   string `json:"skill,omitempty"` // the skill a run over several skills gave up on, see writer.skillFailed; absent for the run's own error
}

type resultEvent struct {
	event
	OK      bool   `json:"ok"`
	Summary string `json:"summary,omitempty"`
}

// writer is the one place output is written. In JSON mode stdout carries
// NDJSON events and stderr carries log events; otherwise stdout carries text
// and tables and stderr carries plain log lines. Methods that do not apply
// to the current mode do nothing, so a command calls all of them.
//
// Human text is painted per stream: a stream that is a terminal gets colour
// unless NO_COLOR or --color says otherwise, a pipe gets the same text bare.
//
// Every human line this writer puts on stderr (a warning and the line under
// it, a hint, an error and its hint, an info or a debug line) is sanitised
// here rather than by whoever built it. A message is plain text by the time
// it arrives: agentx paints the level prefix and nothing else, so there is
// no escape sequence of its own to lose, and one rule at the one exit covers
// the callers that relay what a source, a git or a configuration file said,
// including the ones not written yet. Stdout is the other way round: a table
// cell may already carry the SGR it was painted with, which this writer
// could not tell from a source's, so a cell is sanitised where it is built,
// before it is painted. Neither applies in JSON mode, where an event carries
// what was read and the encoder escapes it.
//
// Serve reports from its loop and from the requests of its door, each on a
// goroutine of its own, so every write of one event or one line is made
// under mu and lands whole.
type writer struct {
	stdout  io.Writer
	stderr  io.Writer
	env     map[string]string
	json    bool
	verbose bool
	color   string // the --color flag: on, off, or empty when left out
	mu      sync.Mutex
	inkMu   sync.Mutex
	outInk  *ink // decided on first use, once the flags are parsed
	errInk  *ink

	// caught, when set, is handed every event emit is given, in either
	// mode, before it is written: a command that runs the work of another
	// inside it reads what that one reported, see quietlyCatching.
	caught func(ev any)

	// skill, when set, is the skill every warning written meanwhile is
	// about, which its log event names, see about.
	skill string

	// listened is set once serve has written its listening event with
	// --json: stdout carries nothing more, see openDoor, and the failure
	// the run ends with goes to stderr as a log event too, see failRun, so
	// that whoever started serve can read why it ended.
	listened bool

	// tee, when set, is handed every event emit is given, in either mode
	// and after listened too, when stdout no longer carries them, and every
	// log event. Serve sets it for good, to send its own events through its
	// door, see serveDoor; caught is set for the length of one inner run.
	tee func(ev any)
}

// teed hands ev to tee.
func (w *writer) teed(ev any) {
	if w.tee != nil {
		w.tee(ev)
	}
}

// logged hands a log event to tee and, in JSON mode, writes it to stderr.
// It reports whether it wrote it: otherwise the caller writes the line a
// person reads.
func (w *writer) logged(ev logEvent) bool {
	w.teed(ev)
	if w.json {
		w.line(w.stderr, ev)
	}
	return w.json
}

// out is the ink for stdout; err the ink for stderr.
func (w *writer) out() ink { return w.inkFor(&w.outInk, w.stdout) }
func (w *writer) err() ink { return w.inkFor(&w.errInk, w.stderr) }

func (w *writer) inkFor(cached **ink, stream io.Writer) ink {
	w.inkMu.Lock()
	defer w.inkMu.Unlock()
	if *cached == nil {
		k := colorMode(w.color).resolve(stream, w.env)
		*cached = &k
	}
	return **cached
}

// emit writes one event line in JSON mode.
func (w *writer) emit(ev any) {
	if w.caught != nil {
		w.caught(ev)
	}
	w.teed(ev)
	if w.json && !w.listened {
		w.line(w.stdout, ev)
	}
}

// print writes one human line to stdout from parts that are joined as they
// are; it does nothing in JSON mode.
func (w *writer) print(parts ...string) {
	if w.json {
		return
	}
	var b strings.Builder
	for _, p := range parts {
		b.WriteString(p)
	}
	b.WriteByte('\n')
	w.write(w.stdout, b.String())
}

// prompt writes a question to stdout without a newline, so the answer is
// typed after it; it does nothing in JSON mode, where nothing but events
// may reach stdout. Only a command that has decided a person is there to
// answer calls it.
func (w *writer) prompt(text string) {
	if !w.json {
		w.write(w.stdout, text)
	}
}

// paint styles s for stdout.
func (w *writer) paint(st style, s string) string { return w.out().paint(st, s) }

// render writes t to stdout with indent before every row; nothing in JSON mode.
func (w *writer) render(t *table, indent string) {
	if !w.json {
		t.render(w.stdout, w.out(), indent)
	}
}

// done confirms a change on stdout: a green check and the message.
func (w *writer) done(msg string) {
	w.print(w.paint(okStyle, glyphOK), " ", msg)
}

// hint says on stderr what to do about the warnings above it; in JSON mode
// the inventory carries the hints.
func (w *writer) hint(msg string) {
	if !w.json {
		w.write(w.stderr, fmt.Sprintf("%s %s\n", w.err().paint(warnStyle, "hint:"), sanitised(msg)))
	}
}

// about makes every warning written until the returned function is called
// one about the skill called name: with --json its log event names it, so
// that a client of a run over several skills shows the warning with the
// skill. The text is the same either way.
func (w *writer) about(name string) (restore func()) {
	w.mu.Lock()
	before := w.skill
	w.skill = name
	w.mu.Unlock()
	return func() {
		w.mu.Lock()
		w.skill = before
		w.mu.Unlock()
	}
}

// warnEvent is the log event of a warning, naming the skill it is about,
// see about.
func (w *writer) warnEvent(msg string) logEvent {
	w.mu.Lock()
	defer w.mu.Unlock()
	return logEvent{event: newEvent("log"), Level: levelWarn, Message: msg, Skill: w.skill}
}

// warn logs at warn level.
func (w *writer) warn(msg string) {
	if w.logged(w.warnEvent(msg)) {
		return
	}
	w.write(w.stderr, fmt.Sprintf("%s %s\n", w.err().paint(warnStyle, "warning:"), sanitised(msg)))
}

// warnWith logs at warn level with a second line that says what to do
// about it, indented under the warning and written with it in one write. A
// log event carries no hint, so in JSON mode the one event's message holds
// both, joined by "; ", and a script finds the way on where a person does.
func (w *writer) warnWith(msg, next string) {
	if w.logged(w.warnEvent(msg + "; " + next)) {
		return
	}
	w.write(w.stderr, fmt.Sprintf("%s %s\n  %s\n", w.err().paint(warnStyle, "warning:"), sanitised(msg), sanitised(next)))
}

// debugf logs at debug level, shown only with --verbose.
func (w *writer) debugf(format string, args ...any) {
	if !w.verbose {
		return
	}
	msg := fmt.Sprintf(format, args...)
	if w.logged(logEvent{event: newEvent("log"), Level: levelDebug, Message: msg}) {
		return
	}
	w.write(w.stderr, fmt.Sprintf("%s %s\n", w.err().paint(muted, "debug:"), sanitised(msg)))
}

// skillFailed reports one skill a run over several gave up on while the
// run goes on: with --json an error event naming the skill, the run's own
// error still to come; otherwise a warning naming it.
func (w *writer) skillFailed(name string, f *failure) {
	if w.json {
		w.emit(errorEvent{event: newEvent("error"), Code: f.status.code, Message: f.message, Hint: f.hint, Skill: name})
		return
	}
	w.warn(namedReason(name, f.message))
}

func (w *writer) fail(f *failure) {
	if w.json {
		w.emit(errorEvent{event: newEvent("error"), Code: f.status.code, Message: f.message, Hint: f.hint})
		return
	}
	k := w.err()
	text := fmt.Sprintf("%s %s\n", k.paint(failStyle, "error:"), sanitised(f.message))
	if f.hint != "" {
		text += fmt.Sprintf("%s %s\n", k.paint(warnStyle, "hint:"), sanitised(f.hint))
	}
	w.write(w.stderr, text)
}

// failRun reports the failure a run ends with and terminates the event
// stream. Once serve has listened with --json, the failure is also a log
// event at level error on stderr, the one stream left to say it on.
func (w *writer) failRun(f *failure) {
	w.fail(f)
	if w.json && w.listened {
		w.line(w.stderr, logEvent{event: newEvent("log"), Level: levelError, Message: f.message})
	}
	w.result(false, f.message)
}

// result terminates the event stream; it is emitted exactly once per run.
func (w *writer) result(ok bool, summary string) {
	w.emit(resultEvent{event: newEvent("result"), OK: ok, Summary: summary})
}

func (w *writer) line(out io.Writer, ev any) {
	b, err := json.Marshal(ev)
	if err != nil {
		panic(err) // events are plain structs; marshalling cannot fail
	}
	w.write(out, string(b)+"\n")
}

// write puts text on out in one write under the lock; a failed write
// surfaces through the exit code, not per line.
func (w *writer) write(out io.Writer, text string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	_, _ = io.WriteString(out, text)
}
