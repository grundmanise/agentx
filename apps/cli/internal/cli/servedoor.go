package cli

import (
	"crypto/rand"
	"net"
	"net/http"
	"strconv"
	"time"

	"github.com/grundmanise/agentx/apps/cli/internal/proc"
	"github.com/grundmanise/agentx/apps/cli/internal/rpc"
)

// listeningEvent says where the WebSocket door of a serve is, and the
// token a client presents to it. It is written to stdout alone: the token
// is never sent through the door and never logged.
type listeningEvent struct {
	event
	URL   string `json:"url"`   // what a client connects to: ws://127.0.0.1:<port>/, the port being the one that was free
	Token string `json:"token"` // random for each serve process
}

// doorAddress is where the door opens: a free port of 127.0.0.1, so that
// it is open to this machine alone. A test takes a port that is not free.
var doorAddress = "127.0.0.1:0"

// serveDoor is the WebSocket door of one serve process: the JSON-RPC
// server and the listener it answers on.
type serveDoor struct {
	rpc  *rpc.Server
	http *http.Server
}

// openDoor listens on doorAddress, reports where with a listening event,
// and only then starts to send every event serve emits on its own through
// the door, so the token goes to stdout alone. With --json, that event is
// all stdout carries: every event after it goes through the door alone.
// The inventory is retained: it is the first thing a client that connects
// later is sent.
func (inv *invocation) openDoor(methods map[string]rpc.Method) (*serveDoor, error) {
	l, err := net.Listen("tcp", doorAddress)
	if err != nil {
		return nil, fail(exitRefused, "cannot listen on "+doorAddress+": "+err.Error(), "")
	}
	token := rand.Text()
	at := l.Addr().(*net.TCPAddr)
	bound := at.String()
	d := &serveDoor{}
	d.rpc = rpc.New(rpc.Options{
		Token:   token,
		Hosts:   []string{bound, net.JoinHostPort("localhost", strconv.Itoa(at.Port))},
		Methods: methods,
	})
	d.http = &http.Server{Handler: d.rpc, ReadHeaderTimeout: 10 * time.Second}
	go func() { _ = d.http.Serve(l) }() // ends when close closes the listener

	ev := listeningEvent{event: newEvent("listening"), URL: "ws://" + bound + "/", Token: token}
	inv.out.emit(ev)
	inv.out.print(inv.out.paint(heading, "listening"), ": ", ev.URL)
	inv.out.print(inv.out.paint(heading, "token"), ": ", ev.Token)
	inv.out.listened = inv.out.json
	inv.out.tee = d.own
	return d, nil
}

// close stops the door: no client connects any more, every run in
// progress is stopped as a cancel stops it and waited for, so that no
// command serve started outlives it, and every connection is closed.
func (d *serveDoor) close() {
	_ = d.http.Close()
	d.rpc.Close()
}

// own sends one event serve emitted on its own to every client, a log
// event as one of stderr.
func (d *serveDoor) own(ev any) {
	stream := proc.Stdout
	if _, ok := ev.(logEvent); ok {
		stream = proc.Stderr
	}
	// The inventory is the first thing a client that connects later is
	// sent, and a problem serve reported since, such as a first scan that
	// failed, follows it: a client that connects after serve failed to scan
	// still learns why no inventory comes. The startup_done comes last, so
	// a client that connects after serve's work at start ended learns it.
	keep := rpc.Passing
	switch ev.(type) {
	case inventoryEvent:
		keep = rpc.Retained
	case errorEvent:
		keep = rpc.Note
	case startupDoneEvent:
		keep = rpc.Lasting
	}
	d.rpc.Notify("event", eventParams{Stream: stream, Event: ev}, keep)
}
