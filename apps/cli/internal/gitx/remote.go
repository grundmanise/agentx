package gitx

import (
	"fmt"
	"os"
	"strings"
)

// networkConfig is what every git agentx runs against a source
// sets on top of the user's environment, whose credential helpers, SSH
// configuration and URL rewrites apply as for any git of theirs: no hook of
// theirs runs. A hooks path set in the user's global configuration belongs
// to their projects, not to the store, and a hook that waits for
// input would hang the serve child.
func networkConfig() []string { return []string{"-c", "core.hooksPath=" + os.DevNull} }

// pushConfig is networkConfig for a push of the user's environment, with
// no negotiation and none of the push options the user sets for their own
// pushes, which a server that takes none refuses. The push itself passes
// --no-signed, so that a user's push.gpgSign never asks a host that signs
// nothing for a push certificate. pack.useSparse is off so that a file
// that moved to another folder is found in the commit the host holds: the
// repository of a source has no copy of it to send.
func pushConfig() []string {
	return append(networkConfig(), "-c", "push.negotiate=false", "-c", "push.pushOption=", "-c", "pack.useSparse=false")
}

// PushStatus is what git push --porcelain reports of one ref it was asked
// to push: its flag, the two sides of the refspec, the summary and, in
// parentheses after it, the reason git gives, such as "fetch first" for a
// branch the remote moved on.
type PushStatus struct {
	Flag    byte   // ' ' pushed, '+' forced, '-' deleted, '*' new, '!' rejected, '=' up to date
	From    string // the local ref
	To      string // the remote ref
	Summary string // "1a2b3c4..5d6e7f8", "[new branch]", "[rejected]", "[up to date]"
	Reason  string // what git said in parentheses, "" when nothing
}

// Why is what git said of the ref: its reason, or its summary when it gave
// none, as a rejection is explained to the user.
func (s PushStatus) Why() string {
	if s.Reason != "" {
		return s.Reason
	}
	return s.Summary
}

// ParsePushPorcelain reads what git push --porcelain prints: a "To <url>"
// line, then one line per ref, "<flag>\t<from>:<to>\t<summary>", the
// summary followed by " (<reason>)" when git gives one, and a "Done" line
// once the remote accepted the update. Pure.
func ParsePushPorcelain(out string) ([]PushStatus, error) {
	var list []PushStatus
	for _, line := range strings.Split(out, "\n") {
		if line == "" || line == "Done" || strings.HasPrefix(line, "To ") {
			continue
		}
		fields := strings.SplitN(line, "\t", 3)
		if len(fields) != 3 || len(fields[0]) != 1 {
			return nil, fmt.Errorf("git push printed %q, which is not a ref's status", line)
		}
		from, to, ok := strings.Cut(fields[1], ":")
		if !ok {
			return nil, fmt.Errorf("git push printed %q, which names no refspec", line)
		}
		s := PushStatus{Flag: fields[0][0], From: from, To: to, Summary: fields[2]}
		if i := strings.Index(s.Summary, " ("); i >= 0 && strings.HasSuffix(s.Summary, ")") {
			s.Summary, s.Reason = s.Summary[:i], s.Summary[i+2:len(s.Summary)-1]
		}
		list = append(list, s)
	}
	return list, nil
}
