package gitx

import (
	"context"
	"fmt"
	"strings"
)

// Worktree is one entry of git worktree list.
type Worktree struct {
	Path       string
	Head       string
	Branch     string // the full ref, such as refs/heads/skills/pdf; "" when detached or bare
	Detached   bool
	Bare       bool
	Locked     bool
	LockReason string
	Prunable   bool
}

// ParseWorktrees reads what git worktree list --porcelain -z prints: one
// record per worktree, each a run of NUL-terminated attribute lines ending
// with an empty one.
func ParseWorktrees(out string) ([]Worktree, error) {
	var list []Worktree
	var cur *Worktree
	for _, line := range strings.Split(out, "\x00") {
		if line == "" {
			cur = nil
			continue
		}
		key, value, _ := strings.Cut(line, " ")
		if key == "worktree" {
			list = append(list, Worktree{Path: value})
			cur = &list[len(list)-1]
			continue
		}
		if cur == nil {
			return nil, fmt.Errorf("git worktree list printed %q outside a worktree's record", line)
		}
		switch key {
		case "HEAD":
			cur.Head = value
		case "branch":
			cur.Branch = value
		case "detached":
			cur.Detached = true
		case "bare":
			cur.Bare = true
		case "locked":
			cur.Locked, cur.LockReason = true, value
		case "prunable":
			cur.Prunable = true
		}
	}
	return list, nil
}

// Worktrees lists the worktrees of the repository at gitDir.
func (r *Runner) Worktrees(ctx context.Context, gitDir string) ([]Worktree, error) {
	out, err := r.run(ctx, call{isolated: true}, isolatedArgs(gitDir, []string{"worktree", "list", "--porcelain", "-z"})...)
	if err != nil {
		return nil, err
	}
	return ParseWorktrees(out)
}

// PruneWorktrees drops the registrations of worktrees whose directory is
// gone. A locked worktree survives it, as a pending merge's checkout is.
func (r *Runner) PruneWorktrees(ctx context.Context, gitDir string) error {
	_, err := r.Isolated(ctx, gitDir, "worktree", "prune")
	return err
}

// CheckBranchName asks git whether name is a valid branch name, as git
// check-ref-format --branch answers it, which needs no repository.
func (r *Runner) CheckBranchName(ctx context.Context, name string) error {
	_, err := r.run(ctx, call{isolated: true}, append(isolatedConfig(), "check-ref-format", "--branch", name)...)
	return err
}
