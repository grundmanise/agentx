package gitx

import (
	"context"
	"os"
)

// ReadableByAnyone reports whether the repository at url answers a read that
// gives no credentials, as a public one does. A host that does not answer
// has not shown it.
func (r *Runner) ReadableByAnyone(ctx context.Context, url string) bool {
	gitDir, remove, err := throwawayRepo()
	if err != nil {
		return false
	}
	defer remove()
	ctx, cancel := context.WithTimeout(ctx, AccessBudget)
	defer cancel()
	nobody := map[string]string{"HOME": gitDir, "XDG_CONFIG_HOME": gitDir, "CURL_HOME": gitDir}
	args := append(networkConfig(), "-c", "credential.helper=", "--git-dir="+gitDir, "ls-remote", url)
	_, err = r.run(ctx, call{isolated: true, unattended: true, env: nobody}, args...)
	return err == nil
}

// CreateSync makes the repository at gitDir that holds the setups of the
// machines that save to the one at url. Only the user can read it, as what
// it holds can be a key.
func (r *Runner) CreateSync(ctx context.Context, gitDir, url string) error {
	if err := os.MkdirAll(gitDir, 0o700); err != nil {
		return err
	}
	if _, err := r.Isolated(ctx, gitDir, "init", "--quiet", "--bare", gitDir); err != nil {
		return err
	}
	for _, kv := range [][2]string{{"remote.origin.url", url}, {"remote.origin.fetch", SyncFetch}} {
		if _, err := r.Isolated(ctx, gitDir, "config", kv[0], kv[1]); err != nil {
			os.RemoveAll(gitDir)
			return err
		}
	}
	return nil
}

// Every machine saves its setup on a branch of its own, so that no save
// meets another's.
const (
	SyncBranches = "refs/heads/machines/"
	SyncRefs     = "refs/machines/"
	SyncFetch    = "+" + SyncBranches + "*:" + SyncRefs + "*"
)

// FetchSync brings in the setups every machine saved.
func (r *Runner) FetchSync(ctx context.Context, gitDir string) error {
	_, err := r.User(ctx, gitDir, append(networkConfig(), "fetch", "--quiet", "--prune", "--no-tags", "origin")...)
	return err
}

// PushSync makes commit what the machine saved.
func (r *Runner) PushSync(ctx context.Context, gitDir, commit, machine string) error {
	args := append(pushConfig(), "push", "--quiet", "--no-signed", "origin", "+"+commit+":"+SyncBranches+machine)
	_, err := r.User(ctx, gitDir, args...)
	return err
}
