package lineage

import "testing"

func TestPickBase(t *testing.T) {
	t.Parallel()
	at := func(base, src, path, hash string) ForkLineage {
		return ForkLineage{Base: base, Import: Import{Source: src, Path: path, Hash: hash}}
	}
	const src = "https://github.com/example/skills"
	v1, v2 := at("b1", src, "pdf", "h1"), at("b2", src, "pdf", "h2")
	for _, tc := range []struct {
		name          string
		local, remote ForkLineage
		candidate     string
		want          string
	}{
		{"the same import on both sides", v1, v1, "b1", "b1"},
		{"made by skill new on both sides", ForkLineage{NoUpstream: true}, ForkLineage{NoUpstream: true}, "", ""},
		{"the remote's version is this machine's candidate", v1, v2, "b2", "b2"},
		{"no candidate here", v1, v2, "", "b1"},
		{"another candidate here", v1, v2, "b3", "b1"},
		{"the local version is the candidate", v1, v2, "b1", "b1"},
		{"another directory of the source", v1, at("b2", src, "docx", "h2"), "b2", "b1"},
		{"the same skill, moved in its source", v1, at("b2", src, "plugins/p/pdf", "h2"), "b2", "b2"},
		{"another source", v1, at("b2", "https://github.com/other/skills", "pdf", "h2"), "b2", "b1"},
		{"made by skill new here, a base there", ForkLineage{NoUpstream: true}, v2, "b2", ""},
		{"a base here, none readable there", v1, ForkLineage{Problem: "unreadable"}, "b1", "b1"},
		{"one content, two imports", v1, at("b2", src, "pdf", "h1"), "b2", "b1"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			if got := PickBase(tc.local, tc.remote, tc.candidate); got != tc.want {
				t.Errorf("PickBase = %q, want %q", got, tc.want)
			}
		})
	}
}
