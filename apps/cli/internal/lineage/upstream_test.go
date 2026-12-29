package lineage

import (
	"strings"
	"testing"
)

// TestParseUpstream reads back the file agentx writes, and takes no upstream
// from one that names none it could follow.
func TestParseUpstream(t *testing.T) {
	t.Parallel()
	up := Upstream{Source: "https://github.com/acme/skills", Path: "skills/pdf", Commit: strings.Repeat("a", 40), Hash: strings.Repeat("b", 64)}
	if got, ok := ParseUpstream(up.File()); !ok || got != up {
		t.Errorf("ParseUpstream(File()) = %+v, %v, want %+v", got, ok, up)
	}
	noCommit, badPath := up, up
	noCommit.Commit = "main"
	badPath.Path = "../pdf"
	for name, body := range map[string]string{
		"empty": "", "no JSON": "{", "another shape": "[]", "nothing named": "{}",
		"no commit": string(noCommit.File()), "a path outside the source": string(badPath.File()),
	} {
		if got, ok := ParseUpstream([]byte(body)); ok {
			t.Errorf("%s: ParseUpstream = %+v, want none", name, got)
		}
	}
}
