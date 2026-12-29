package source_test

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
)

// TestAFetchWritesNoConfig: a fetch runs outside agentx's lock, so it never
// writes the store's config, where it could fail another command's
// git config and leave a remote behind. git's fetch with --filter writes a
// remote's promisor settings, and moves repositoryformatversion to 1, when
// the config lacks them: a remote source remove deleted while the fetch
// ran, or one a killed add had begun to write.
func TestAFetchWritesNoConfig(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	for _, c := range []struct {
		name    string
		remote  func(t *testing.T, git *gitx.Runner, gitDir string, src source.Source)
		fetched bool
	}{
		{"a remote taken out while it fetched", func(*testing.T, *gitx.Runner, string, source.Source) {}, false},
		{"a remote with only its URL", func(t *testing.T, git *gitx.Runner, gitDir string, src source.Source) {
			if _, err := git.Isolated(ctx, gitDir, "config", "remote."+source.RemoteName(src.ID())+".url", src.URL); err != nil {
				t.Fatal(err)
			}
		}, true},
		{"a whole remote", func(t *testing.T, git *gitx.Runner, gitDir string, src source.Source) {
			if err := source.Configure(ctx, git, gitDir, home.Source{URL: src.URL, Pin: src.Ref}); err != nil {
				t.Fatal(err)
			}
		}, true},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			up := newRepo(t, t.TempDir(), "skills")
			up.run("config", "uploadpack.allowFilter", "true")
			up.skill("skills/alpha", "alpha", "The first skill")
			up.commit()
			git, gitDir := store(t)
			src := source.Source{URL: up.url}
			c.remote(t, git, gitDir, src)
			config := filepath.Join(gitDir, "config")
			before, err := os.ReadFile(config)
			if err != nil {
				t.Fatal(err)
			}
			_, err = source.Fetch(ctx, git, gitDir, src)
			if (err == nil) != c.fetched {
				t.Errorf("fetch error = %v, want fetched %v", err, c.fetched)
			}
			after, err := os.ReadFile(config)
			if err != nil {
				t.Fatal(err)
			}
			if string(after) != string(before) {
				t.Errorf("the fetch wrote the store's config:\n--- before\n%s--- after\n%s", before, after)
			}
		})
	}
}

// TestConfigureWritesTheRemote configures one source's remote and reads it
// back as the entry wants it: a key a user gave a second value is set to
// one again.
func TestConfigureWritesTheRemote(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	git, gitDir := store(t)
	const url = "https://github.com/acme/skills"
	id := source.ID(url)
	key := "remote." + source.RemoteName(id) + "."
	if _, err := git.Isolated(ctx, gitDir, "config", "--add", key+"fetch", "+refs/heads/x:refs/x"); err != nil {
		t.Fatal(err)
	}
	if err := source.Configure(ctx, git, gitDir, home.Source{URL: url, Pin: "v1"}); err != nil {
		t.Fatal(err)
	}
	want := source.Remote{URL: url, Refspec: "+v1:" + source.StagingRef(id), Promisor: "true", Filter: "blob:none"}
	if got := source.Remotes(ctx, git, gitDir)[id]; got != want {
		t.Errorf("the remote reads back as %+v, want %+v", got, want)
	}
	if tag, err := git.Isolated(ctx, gitDir, "config", "--get", key+"tagOpt"); err != nil || tag != "--no-tags" {
		t.Errorf("tagOpt = %q, %v", tag, err)
	}
}

// TestAFetchWaitsForAnotherOfItsSource: git keeps shallow.lock while a fetch
// downloads, and a second fetch goes on once it is gone.
func TestAFetchWaitsForAnotherOfItsSource(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	up := newRepo(t, t.TempDir(), "skills")
	up.skill("skills/alpha", "alpha", "The first skill")
	up.commit()
	git, gitDir := store(t)
	src := source.Source{URL: up.url}
	if err := source.Configure(ctx, git, gitDir, home.Source{URL: src.URL}); err != nil {
		t.Fatal(err)
	}
	lock := filepath.Join(gitDir, "shallow.lock")
	if err := os.WriteFile(lock, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	released := time.AfterFunc(300*time.Millisecond, func() { _ = os.Remove(lock) })
	t.Cleanup(func() { released.Stop() })
	if _, err := source.Fetch(ctx, git, gitDir, src); err != nil {
		t.Fatal(err)
	}
}
