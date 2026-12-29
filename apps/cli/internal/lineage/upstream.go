package lineage

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/treeid"
)

// A fork published to a source says where it came from in a file of its
// folder, since the source's history is not agentx's: UpstreamFile, an
// ordinary file of the skill, published and updated as any other. A machine
// that can write to the source follows the upstream the file names, see
// Record.Upstream; every other one reads an ordinary skill of the source.

// UpstreamFile is the file in a published fork's folder that names its
// upstream.
const UpstreamFile = ".agentx-origin.json"

// Upstream is what UpstreamFile holds: the skill a published fork was
// forked from, and the version of it the fork last took in.
type Upstream struct {
	Source string `json:"source"` // the canonical URL of the upstream's source
	Path   string `json:"path"`   // the skill's directory there, "" for the root
	Commit string `json:"commit"` // a commit of that source that holds the version
	Hash   string `json:"hash"`   // the content hash of the version
}

// Import is the lineage of the version u names.
func (u Upstream) Import() Import { return Import{Source: u.Source, Path: u.Path, Hash: u.Hash} }

// File is u as UpstreamFile holds it.
func (u Upstream) File() []byte {
	b, _ := json.MarshalIndent(u, "", "  ") // four strings always marshal
	return append(b, '\n')
}

// ParseUpstream reads what UpstreamFile holds. ok is false for a file that
// names no version agentx could record, and the skill then has no upstream.
func ParseUpstream(b []byte) (u Upstream, ok bool) {
	if json.Unmarshal(b, &u) != nil || !u.valid() {
		return Upstream{}, false
	}
	return u, true
}

func (u Upstream) valid() bool { return IsObjectID(u.Commit) && Unrecordable(u.Import()) == "" }

// UpstreamPrefix is where the update a check found in the upstream of a
// published fork waits until it is merged, see UpstreamUpdate. The skill's
// own source has its candidate beside it, see CandidatePrefix.
const UpstreamPrefix = "refs/agentx/upstream/"

// UpstreamRef is the upstream update of the published fork called name.
func UpstreamRef(name string) string { return UpstreamPrefix + name }

// UpstreamUpdate is a newer version of a published fork's upstream, as the
// commit the merge into the fork's folder takes for theirs. The commit
// holds the version under the fork's own directory name, with an
// UpstreamFile that names it, and its one parent, the merge base, holds the
// version the fork last took in the same way. So the merge itself moves the
// fork's UpstreamFile on.
type UpstreamUpdate struct {
	Commit string   `json:"-"`
	Parent string   `json:"-"`
	Base   Upstream `json:"base"` // the version the fork last took in
	Next   Upstream `json:"next"` // the newer one
}

// parseUpdate reads the update the commit with message and parent holds, ok
// false for a commit WriteUpstream did not write.
func parseUpdate(commit, parent, message string) (u UpstreamUpdate, ok bool) {
	_, body, _ := strings.Cut(message, "\n\n")
	if json.Unmarshal([]byte(body), &u) != nil || !u.Base.valid() || !u.Next.valid() || !IsObjectID(parent) {
		return UpstreamUpdate{}, false
	}
	u.Commit, u.Parent = commit, parent
	return u, true
}

// WriteUpstream writes the update from base to next into the store at
// gitDir for a fork published under the directory name dir. The two import
// commits hold the versions.
func WriteUpstream(ctx context.Context, r *gitx.Runner, gitDir, dir string, base, next Upstream, baseImport, nextImport string) (UpstreamUpdate, error) {
	u := UpstreamUpdate{Base: base, Next: next}
	commit := func(version Upstream, imported, parent, message string) (string, error) {
		file := gitx.TreeEdit{Path: UpstreamFile, Mode: treeid.FileMode, Content: version.File()}
		tree, err := r.EditTree(ctx, gitDir, imported+":"+version.Import().Dir(), []gitx.TreeEdit{file})
		if err != nil {
			return "", err
		}
		return CommitDir(ctx, r, gitDir, dir, tree, parent, message)
	}
	message, err := json.Marshal(u)
	if err != nil {
		return u, err
	}
	if u.Parent, err = commit(base, baseImport, "", "upstream content "+abbrev(base.Hash)+"\n"); err != nil {
		return u, err
	}
	u.Commit, err = commit(next, nextImport, u.Parent, "upstream content "+abbrev(next.Hash)+"\n\n"+string(message)+"\n")
	return u, err
}

// ReadUpstream reads the update commit holds, as a pending merge names it,
// ok false for a commit WriteUpstream did not write.
func ReadUpstream(ctx context.Context, r *gitx.Runner, gitDir, commit string) (u UpstreamUpdate, ok bool, err error) {
	out, err := r.Isolated(ctx, gitDir, "log", "-1", "--format=%P%n%B", commit)
	if err != nil {
		return u, false, err
	}
	parent, message, _ := strings.Cut(out, "\n")
	u, ok = parseUpdate(commit, parent, message)
	return u, ok, nil
}

// UpstreamCandidate is the update of the upstream a published fork follows,
// ok false when it follows none, no check found one, the fork's folder took
// another version in since that check, or the fork's own source no longer
// holds it.
func (rec Record) UpstreamCandidate() (UpstreamUpdate, bool) {
	if rec.Upstream == nil || rec.UpstreamUpdate == nil || rec.UpstreamRemoved != "" || rec.UpstreamUpdate.Base != *rec.Upstream {
		return UpstreamUpdate{}, false
	}
	return *rec.UpstreamUpdate, true
}

// UpstreamCommit is the commit the skill's upstream ref holds, "" when it
// holds none.
func (rec Record) UpstreamCommit() string {
	if rec.UpstreamUpdate == nil {
		return ""
	}
	return rec.UpstreamUpdate.Commit
}
