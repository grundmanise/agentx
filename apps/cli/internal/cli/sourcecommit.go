package cli

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
)

// sourceCommit is one commit a command adds to the branch of a source, as
// it goes: written on the commit the branch was fetched at, under the
// user's own git identity with no trailer of agentx's, and pushed leased on
// that commit, so a branch that moved since is never pushed over.
type sourceCommit struct {
	name    string // the skill the commit is about
	done    string // what the command does to it, as a refusal says it: published, renamed
	again   string // the command that runs it again, for the hint of a refusal; "" for no hints
	message string
	entry   home.Source // the settings entry of the source
	ident   gitx.Ident
	repo    string // the repository of the source, see source.RepoDir
	tip     string // the commit the source's branch was fetched at
	branch  string // the branch of the source the commit goes to
	commit  string // the commit the branch holds once it is pushed
}

// source is the source the commit goes to.
func (c *sourceCommit) source() source.Source {
	return sourceOf(c.entry)
}

// hint is hint for a command that gives hints, and "" for any other.
func (c *sourceCommit) hint(hint string) string {
	if c.again == "" {
		return ""
	}
	return hint
}

// openSource fetches the source of c alone and checks it as skill
// check-updates does, and reads the commit the fetch left its branch at.
func (inv *invocation) openSource(ctx context.Context, c *sourceCommit) *failure {
	url := c.entry.URL
	rep, err := inv.checkUpdates(ctx, false, url)
	if err != nil {
		return inv.sharedFailure(err)
	}
	for _, cf := range rep.failures {
		if cf.fetch && cf.source == url {
			return cf.f
		}
	}
	if rep.idle { // the source was removed while the check ran
		return refuse(exitNotFound, shownURL(url)+" was removed from this machine, so "+c.name+" cannot be "+c.done,
			c.hint("run 'agentx source add "+sourceAddArg(c.entry.GitURL(), "")+"' to add it again, then publish again")).wrap(errSourceRemoved)
	}
	c.repo = inv.sourceRepo(url)
	out, err := inv.git.Isolated(ctx, c.repo, "rev-parse", "--verify", "--end-of-options", source.Ref(source.ID(url))+"^{commit}")
	if err != nil {
		return inv.sharedFailure(storeFailure(err))
	}
	c.tip = strings.TrimSpace(out)
	return nil
}

// findBranch finds the branch the commit goes to: the one the source
// follows, or for an empty source the one the push creates.
func (inv *invocation) findBranch(ctx context.Context, c *sourceCommit) *failure {
	url := c.entry.URL
	var branch string
	var err error
	if c.tip == source.EmptyCommit {
		branch, err = source.FirstBranch(c.source())
	} else {
		branch, err = source.PushBranch(ctx, inv.git, c.repo, c.source())
	}
	switch {
	case errors.Is(err, source.ErrNotABranch):
		return refuse(exitRefused, c.name+" has no branch of "+shownURL(url)+" to publish to: "+trimGit(err.Error()),
			c.hint("add the source at the branch to publish to with 'agentx source add "+sanitised(url)+"#<branch>', then update the skill from it and publish again"))
	case err != nil:
		return unreachableSource(url, err)
	}
	c.branch = branch
	return nil
}

// commitTree writes the commit of c, whose root tree is root, on the commit
// the source was fetched at, in the source's repository.
func (inv *invocation) commitTree(ctx context.Context, c *sourceCommit, root string) *failure {
	var parents []string // none for the first commit of an empty source
	if c.tip != source.EmptyCommit {
		parents = []string{c.tip}
	}
	commit, err := inv.git.CommitTreeAs(ctx, c.repo, c.ident, gitDate(time.Now(), inv.env["TZ"]), root, parents, c.message+"\n")
	if err != nil {
		return inv.sharedFailure(storeFailure(err))
	}
	c.commit = commit
	return nil
}

// commitChanges writes the commit of c, which makes changes to the folders
// of the source and to nothing else. Every tree of changes is one the
// source's repository holds.
func (inv *invocation) commitChanges(ctx context.Context, c *sourceCommit, changes []gitx.TreeChange) *failure {
	root, err := inv.git.ReplaceTrees(ctx, c.repo, c.tip, changes)
	if err != nil {
		return inv.sharedFailure(storeFailure(err))
	}
	return inv.commitTree(ctx, c, root)
}

// pushChanges pushes the commit commitChanges wrote of changes, writing it
// first when c has none. A branch that moved since it was fetched is fetched
// again, once: changes go on top of it when it holds at each of their paths
// what it held, and are refused when it does not.
func (inv *invocation) pushChanges(ctx context.Context, c *sourceCommit, changes []gitx.TreeChange) *failure {
	for retried := false; ; retried = true {
		if c.commit == "" {
			if f := inv.commitChanges(ctx, c, changes); f != nil {
				return f
			}
		}
		outcome, f := inv.pushCommit(ctx, c)
		if f == nil || outcome != publishMoved || retried {
			return f
		}
		before := c.tip
		if f := inv.openSource(ctx, c); f != nil {
			return f
		}
		for _, ch := range changes {
			_, was, err := inv.entryAt(ctx, c.repo, before, ch.Path)
			if err != nil {
				return inv.sharedFailure(storeFailure(err))
			}
			_, is, err := inv.entryAt(ctx, c.repo, c.tip, ch.Path)
			if err != nil {
				return inv.sharedFailure(storeFailure(err))
			}
			if is != was {
				return refuse(exitRefused, shownURL(c.entry.URL)+" changed "+quotedPath(ch.Path)+" meanwhile, so "+c.name+" was not "+c.done, "").wrap(errSourceMoved)
			}
		}
		c.commit = ""
	}
}

// pushCommit pushes the commit of c to its branch, once, leased on the
// commit the branch was fetched at, and reads what the source answered as a
// publish outcome, see gitx.ClassifyPush: a branch that moved since is
// moved; one the host declined, by a hook, a protected branch or a rule of
// its own, is exit code 6 naming its reason; one this machine may not push
// to is exit code 3, and so is a push git could not make and one whose
// answer is not known, the host's failure or no status for the branch.
// Nothing is ever pushed again with force.
func (inv *invocation) pushCommit(ctx context.Context, c *sourceCommit) (string, *failure) {
	url := c.entry.URL
	lease := c.tip
	if lease == source.EmptyCommit {
		lease = "" // the branch must not be there
	}
	s, found, stderr, exit, err := inv.git.PushBranch(ctx, c.repo, source.RemoteName(source.ID(url)), c.commit, c.branch, lease)
	if err != nil {
		return publishRefused, unreachableSource(url, err)
	}
	again := "run '" + c.again + "' again"
	switch class, reason := gitx.ClassifyPush(s, found, stderr, exit); {
	case class == gitx.PushPushed:
		return publishPushed, nil
	case class == gitx.PushUpToDate:
		return publishUpToDate, nil
	case class == gitx.PushMoved:
		return publishMoved, refuse(exitRefused, shownURL(url)+" moved "+c.branch+" since it was fetched, so "+c.name+" was not "+c.done,
			c.hint(again+", which checks the source first and says what to do when it changed "+c.name))
	case class == gitx.PushDeclined:
		return publishDeclined, refuse(exitRefused, shownURL(url)+" declined "+c.branch+": "+sanitised(reason),
			c.hint("once "+shownURL(url)+" takes it, "+again))
	case class == gitx.PushDenied:
		return publishDenied, refuse(exitSource, shownURL(url)+" did not let this machine push "+c.branch+": "+sanitised(reason),
			c.hint(deniedHint(gitx.DeniedFix(reason))+", then "+again))
	case found || exit == 0: // the host answered, but not that it took the branch
		return publishRefused, refuse(exitSource, "whether "+shownURL(url)+" took "+c.branch+" is not known: "+sanitised(reason),
			c.hint(again+"; if the source took it, that finishes the publish"))
	default:
		return publishRefused, unreachableSource(url, errors.New(reason))
	}
}

// followCommit moves the source's own ref to the commit pushed, so that the
// source lists what it holds now before its next fetch.
func (inv *invocation) followCommit(c *sourceCommit) {
	if c.commit == c.tip {
		return
	}
	if _, err := inv.git.Isolated(context.Background(), c.repo, "update-ref", source.Ref(source.ID(c.entry.URL)), c.commit, c.tip); err != nil {
		inv.out.debugf("the ref of %s stays where it was fetched: %v", c.entry.URL, err)
	}
}

// unreachableSource is a shared source a publish could not reach, exit
// code 3.
func unreachableSource(url string, err error) *failure {
	return refuse(exitSource, "cannot reach "+shownURL(url)+": "+trimGit(err.Error()),
		"check the URL and that you can reach it with git; a private repository needs a git credential helper (git config credential.helper) or an SSH key")
}

// entryAt is what git calls the entry commit holds at the path at, tree or
// blob, and its id, both "" when it holds none.
func (inv *invocation) entryAt(ctx context.Context, gitDir, commit, at string) (kind, id string, err error) {
	out, err := inv.git.Isolated(ctx, gitDir, "ls-tree", "-z", commit, "--", at)
	if err != nil {
		return "", "", err
	}
	meta, _, _ := strings.Cut(out, "\t")
	if fields := strings.Fields(meta); len(fields) == 3 {
		return fields[1], fields[2], nil
	}
	return "", "", nil
}
