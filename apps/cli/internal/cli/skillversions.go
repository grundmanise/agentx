package cli

import (
	"context"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
)

// skillVersionEvent is one version of a managed skill that this machine's
// library held: the import commit its branch moved to, and when. The
// store's reflog of the branch records every move, so the list starts
// when the branch was created, at the skill's add, and ends at the
// version the library holds now.
type skillVersionEvent struct {
	event
	Name        string `json:"name"`
	Commit      string `json:"commit"`
	ContentHash string `json:"content_hash,omitempty"`
	Time        string `json:"time,omitempty"`  // when the branch moved to this version on this machine, RFC 3339 in UTC; absent when git recorded the fixed date
	First       bool   `json:"first,omitempty"` // the version the branch was created at, the oldest the reflog holds
}

// versionLogFormat is what git log -g writes of each reflog entry for
// parseVersionLog: a byte no field begins with, then the commit, the
// reflog selector with its time in epoch seconds and the raw message,
// each ending in a NUL.
const versionLogFormat = "--format=%x01%H%x00%gd%x00%B%x00"

// fixedEpoch is gitx.FixedDate in epoch seconds: the date of the moves an
// agentx that wrote every ref update with that date recorded, which says
// nothing about when they happened.
const fixedEpoch = 946684800

// versionLogEntry is one entry of a branch's reflog, as git log -g wrote it.
type versionLogEntry struct {
	commit, message string
	at              time.Time
}

// versionsOf lists the versions of the managed skill called name that the
// library of this machine held, newest first, read from the reflog of its
// import branch rec in one git log -g. Two entries in a row at the same
// commit are one version, at the older one's time. Nothing is written.
func (inv *invocation) versionsOf(ctx context.Context, gitDir string, rec lineage.Record, name string) error {
	out, err := inv.git.Isolated(ctx, gitDir, "log", "-g", "--date=unix", versionLogFormat, rec.Ref)
	if err != nil {
		return storeFailure(err)
	}
	entries, err := parseVersionLog(out)
	if err != nil {
		return storeFailure(err)
	}
	entries = distinctVersions(entries)
	for i, e := range entries {
		ev := skillVersionEvent{event: newEvent("skill_version"), Name: name, Commit: e.commit, First: i == len(entries)-1}
		when := "unknown"
		if e.at.Unix() != fixedEpoch {
			ev.Time = e.at.UTC().Format(time.RFC3339)
			when = e.at.Local().Format("2006-01-02 15:04")
		}
		if imp, err := lineage.Parse(e.message); err == nil {
			ev.ContentHash = imp.Hash
		}
		inv.out.emit(ev)
		inv.out.print(inv.out.paint(noteStyle, short(e.commit)), "  ", when)
	}
	inv.summary = sanitised(name) + " has " + plural(len(entries), "version")
	return nil
}

// parseVersionLog reads git log -g's output in versionLogFormat with
// --date=unix: each entry's commit, the time in its selector, <ref>@{<epoch>},
// and its message. Pure.
func parseVersionLog(out string) ([]versionLogEntry, error) {
	fields := strings.Split(out, "\x00")
	var entries []versionLogEntry
	for i := 0; i < len(fields); i += 3 {
		head := strings.TrimLeft(fields[i], "\n")
		if head == "" {
			continue
		}
		if !strings.HasPrefix(head, "\x01") || i+2 >= len(fields) {
			return nil, fmt.Errorf("git log -g: cannot read an entry at %q", head)
		}
		selector := fields[i+1]
		at := strings.LastIndex(selector, "@{")
		if at < 0 || !strings.HasSuffix(selector, "}") {
			return nil, fmt.Errorf("git log -g: no time in %q", selector)
		}
		epoch, err := strconv.ParseInt(selector[at+2:len(selector)-1], 10, 64)
		if err != nil {
			return nil, fmt.Errorf("git log -g: no time in %q", selector)
		}
		entries = append(entries, versionLogEntry{commit: head[1:], message: fields[i+2], at: time.Unix(epoch, 0)})
	}
	return entries, nil
}

// distinctVersions drops each entry, newest first, that holds the commit
// of the entry right after it, the older one: the branch did not change
// version there. Pure.
func distinctVersions(entries []versionLogEntry) []versionLogEntry {
	var kept []versionLogEntry
	for i, e := range entries {
		if i+1 < len(entries) && entries[i+1].commit == e.commit {
			continue
		}
		kept = append(kept, e)
	}
	return kept
}
