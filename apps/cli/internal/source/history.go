package source

import (
	"context"
	"fmt"
	"os"
	"path/filepath"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
)

// HistoryRefPrefix is where a source's repository holds the tip its
// history was fetched at, see FetchHistory.
const HistoryRefPrefix = "refs/agentx/history/"

// HistoryRef is the ref of the source with id under HistoryRefPrefix. It is
// there only once the history was asked for.
func HistoryRef(id string) string { return HistoryRefPrefix + id }

// FetchHistory fetches every commit of the source's branch, or of its pin,
// with its trees and without blobs, onto HistoryRef. It leaves the source
// ref where it is: that one moves only with a whole fetch, see Fetch. A
// fetch of a source that holds its history brings the commits since with
// it, see depthOf, so that the repository stays whole.
func FetchHistory(ctx context.Context, r *gitx.Runner, gitDir string, s Source) error {
	name := RemoteName(s.ID())
	args := append(append(promisor(name), baseFetchArgs()...), noRefmap, "--filter=blob:none")
	if shallow(gitDir) {
		args = append(args, "--unshallow")
	}
	if _, err := fetchRefs(ctx, r, gitDir, append(args, name, refspecOnto(s, HistoryRef(s.ID())))...); err != nil {
		return fmt.Errorf("%w: %v", ErrUnreachable, err)
	}
	return nil
}

// HoldsHistory reports whether the repository at gitDir holds the whole
// history of the source with id, see FetchHistory.
func HoldsHistory(ctx context.Context, r *gitx.Runner, gitDir, id string) bool {
	if shallow(gitDir) { // as the repository of nearly every source is
		return false
	}
	refs, err := peeledRefs(ctx, r, gitDir, HistoryRef(id))
	return err == nil && refs[HistoryRef(id)].commit != ""
}

// depthOf is the depth a fetch of the source with id asks for: its commit
// alone, or, once the repository holds the history, none, since a shallow
// fetch would cut that history off at the commit it brings.
func depthOf(ctx context.Context, r *gitx.Runner, gitDir, id string) []string {
	if HoldsHistory(ctx, r, gitDir, id) {
		return nil
	}
	return []string{"--depth=1"}
}

// shallow reports whether the repository at gitDir lacks the parents of a
// commit it holds.
func shallow(gitDir string) bool {
	info, err := os.Stat(filepath.Join(gitDir, "shallow"))
	return err == nil && info.Size() > 0
}
