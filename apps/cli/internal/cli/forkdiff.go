package cli

import (
	"context"
	"fmt"
	"path/filepath"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/treeid"
)

// forkCommit is a commit of the store a fork's folder is compared
// with or put back to, as a user named it: the commit, and the tree of the
// skill's directory in it.
type forkCommit struct {
	id  string
	dir string // the skill's directory
	sub string // the tree of <id>:<dir>
}

// version is the skill directory c holds, as a version the skill folder is
// compared with: git loads the directory's tree, and a folder whose
// in-process tree id is that tree holds it with no git at all.
func (c forkCommit) version() version {
	return version{load: c.id + ":" + c.dir, holds: func(id string) bool { return id == c.sub }}
}

// resolveForkCommit finds the commit arg names, an id or anything else git
// reads as one, for the fork f, in one cat-file of the store: the
// commit itself and its tree at the fork's skill directory. A name that is
// no commit, or several, is exit code 6, and so is a commit that holds no
// skill directory under the fork's directory name, which the fork's
// content cannot be compared with.
func (inv *invocation) resolveForkCommit(ctx context.Context, f forkSite, arg string) (forkCommit, error) {
	unknown := fail(exitRefused, "the store holds no commit "+sanitised(arg),
		"name a commit by its id, as '"+skillCommand("history", f.name)+"' lists them")
	if strings.ContainsAny(arg, "\r\n\x00") {
		return forkCommit{}, unknown
	}
	query := arg + "^{commit}\n" + arg + "^{commit}:" + f.dir + "\n"
	out, err := inv.git.IsolatedInput(ctx, f.gitDir, strings.NewReader(query), "cat-file", "--batch-check=%(objectname) %(objecttype)")
	if err != nil {
		return forkCommit{}, storeFailure(err)
	}
	lines := strings.Split(strings.TrimSuffix(out, "\n"), "\n")
	if len(lines) != 2 {
		return forkCommit{}, storeFailure(fmt.Errorf("git cat-file answered %q for two names", out))
	}
	commit, commitType, _ := strings.Cut(lines[0], " ")
	switch {
	case strings.HasSuffix(lines[0], " ambiguous"):
		return forkCommit{}, fail(exitRefused, sanitised(arg)+" names more than one object of the store",
			"give more of the commit id")
	case commitType != "commit":
		return forkCommit{}, unknown
	}
	c := forkCommit{id: commit, dir: f.dir}
	sub, subType, _ := strings.Cut(lines[1], " ")
	if subType != "tree" {
		return forkCommit{}, fail(exitRefused, "commit "+short(c.id)+" holds no skill directory "+quotedPath(f.dir)+" to compare "+sanitised(f.name)+" with",
			"name a commit of "+sanitised(f.name)+"'s history, as '"+skillCommand("history", f.name)+"' lists them")
	}
	c.sub = sub
	return c, nil
}

// forkDiff shows how the skill of this machine whose branch is rec differs
// from the commit that created it, see createdAt, so edits an update or a
// fork recorded stay in the diff until the skill is published, or, when
// commit names one, from that commit, any commit of the store whose tree
// holds the skill's directory. Every path is relative to the skill folder.
//
// The folder is compared as state compares it with the tip: its tree id
// in process first, and a folder holding the version costs no git;
// otherwise git runs with the folder as its work tree, over a throwaway
// index loaded from the commit's skill directory, so every ignore rule of
// the skill applies, and a file git ignores is never in the diff. Nothing
// is written to the folder.
//
// What git cannot record, a repository nested in the folder or a named
// pipe, is left out with a warning, unless an ignore rule covers it, and
// counted in the line, as for a managed skill.
func (inv *invocation) forkDiff(ctx context.Context, gitDir string, rec lineage.Record, commit string) error {
	f, err := inv.forkSiteOf(ctx, gitDir, rec)
	if err != nil {
		return err
	}
	v, at, against := f.version(), commit, ""
	if commit == "" {
		if rec, err = inv.withLineage(ctx, gitDir, rec); err != nil {
			return err
		}
		at, against = createdAt(rec), "its creation commit "
		if rec.Fork.Created == "" {
			against = "its last commit "
		}
		against += short(at)
	}
	if commit != "" || at != rec.Commit {
		c, err := inv.resolveForkCommit(ctx, f, at)
		if err != nil {
			return err
		}
		v = c.version()
		if commit != "" {
			against = "commit " + short(c.id)
		}
	}
	t, err := treeid.Read(f.folder)
	if err != nil {
		return libraryFailure(f.folder, err)
	}
	subject := diffSubject{plain: f.name, painted: inv.out.paint(heading, sanitised(f.name))}
	if fastHolds(t, inv.systemFilesIgnored(), v) {
		inv.reportDiff(subject, f.name, against, nil, 0)
		return nil
	}
	files, left, err := inv.diffForkDir(ctx, f, t, v)
	if err != nil {
		return storeFailure(err)
	}
	for _, p := range left {
		inv.out.warn(quotedPath(filepath.Join(f.folder, filepath.FromSlash(p))) + " cannot be recorded by git and is left out of the diff")
	}
	inv.reportDiff(subject, f.name, against, files, len(left))
	return nil
}

// withLineage is the skill of this machine rec with its history read, see
// lineage.ReadForks.
func (inv *invocation) withLineage(ctx context.Context, gitDir string, rec lineage.Record) (lineage.Record, error) {
	if rec.Fork != nil {
		return rec, nil
	}
	recs := map[string]lineage.Record{rec.Name: rec}
	if err := lineage.ReadForks(ctx, inv.git, gitDir, recs, inv.forkWalks); err != nil {
		return rec, storeFailure(err)
	}
	return recs[rec.Name], nil
}

// diffForkDir is the diff of the skill folder of f, read as t, against v,
// and the paths of the folder git cannot record that no ignore rule
// covers, which the diff leaves out.
func (inv *invocation) diffForkDir(ctx context.Context, f forkSite, t treeid.Tree, v version) ([]fileDiff, []string, error) {
	wt, err := inv.openWorkTree(ctx, f.gitDir, f.folder)
	if err != nil {
		return nil, nil, err
	}
	defer wt.Close()
	if err := wt.Load(ctx, v.load); err != nil {
		return nil, nil, err
	}
	var left []string
	if len(t.Unrecordable) > 0 {
		covered, err := wt.CheckIgnore(ctx, t.Unrecordable)
		if err != nil {
			return nil, nil, err
		}
		for _, p := range t.Unrecordable {
			if !underIgnored(p, covered) {
				left = append(left, p)
			}
		}
	}
	if err := wt.AddAll(ctx); err != nil {
		return nil, nil, err
	}
	status, patch, err := wt.DiffCached(ctx, v.load)
	if err != nil {
		return nil, nil, err
	}
	files, err := parseDiff(status, patch)
	return files, left, err
}
