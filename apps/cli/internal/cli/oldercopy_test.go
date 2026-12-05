package cli

import "testing"

// TestRawFiles reads git log --raw -z: both blob ids of each change count,
// under the path below the skill's directory, and a deletion's empty id
// and a path outside the directory do not.
func TestRawFiles(t *testing.T) {
	t.Parallel()
	const (
		a    = "1111111111111111111111111111111111111111"
		b    = "2222222222222222222222222222222222222222"
		none = "0000000000000000000000000000000000000000"
	)
	out := ":100644 100644 " + a + " " + b + " M\x00skills/alpha/SKILL.md\x00" +
		"\n:000000 100644 " + none + " " + a + " A\x00skills/alpha/ref/notes.md\x00" +
		":100644 000000 " + b + " " + none + " D\x00skills/alpha-two/SKILL.md\x00"
	for _, tc := range []struct {
		subpath string
		want    []string
	}{
		{"skills/alpha", []string{"SKILL.md\x00" + a, "SKILL.md\x00" + b, "ref/notes.md\x00" + a}},
		{"", []string{"skills/alpha/SKILL.md\x00" + a, "skills/alpha/SKILL.md\x00" + b, "skills/alpha/ref/notes.md\x00" + a, "skills/alpha-two/SKILL.md\x00" + b}},
	} {
		got := rawFiles(out, tc.subpath)
		if len(got) != len(tc.want) {
			t.Errorf("subpath %q: %d files, want %d: %v", tc.subpath, len(got), len(tc.want), got)
		}
		for _, w := range tc.want {
			if !got[w] {
				t.Errorf("subpath %q: %q missing", tc.subpath, w)
			}
		}
	}
}
