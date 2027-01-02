package gitx

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

func TestReadableByAnyone(t *testing.T) {
	t.Parallel()
	repo := filepath.Join(t.TempDir(), "setup.git")
	for _, args := range [][]string{{"init", "--quiet", "--bare", repo}, {"--git-dir=" + repo, "update-server-info"}} {
		if out, err := exec.Command("git", args...).CombinedOutput(); err != nil {
			t.Fatalf("%v: %s", err, out)
		}
	}
	files := http.FileServer(http.Dir(repo))
	for name, tc := range map[string]struct {
		serve http.HandlerFunc
		want  bool
	}{
		"public": {files.ServeHTTP, true},
		"private": {func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("WWW-Authenticate", "Basic")
			w.WriteHeader(http.StatusUnauthorized)
		}, false},
	} {
		server := httptest.NewServer(tc.serve)
		r := New(map[string]string{"PATH": os.Getenv("PATH")}, false, t.Logf)
		if got := r.ReadableByAnyone(context.Background(), server.URL); got != tc.want {
			t.Errorf("%s: %t, want %t", name, got, tc.want)
		}
		server.Close()
	}
}

func TestCreateSyncIsForTheUserAlone(t *testing.T) {
	t.Parallel()
	dir := filepath.Join(t.TempDir(), "new", "sync.git")
	r := New(map[string]string{"PATH": os.Getenv("PATH")}, false, t.Logf)
	if err := r.CreateSync(context.Background(), dir, "https://example.com/setup"); err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(dir)
	if err != nil {
		t.Fatal(err)
	}
	if got := info.Mode().Perm(); got != 0o700 {
		t.Errorf("mode %o, want 700", got)
	}
}
