package scan

import (
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
)

// TestSkillsAreNamedByTheirOrigin: a skill's logical id is its origin and
// its name. A plugin's skill is the plugin's, with the machine for a plugin
// without a marketplace; a skill in a client's built-in skills directory is
// the client's; a library skill, through its library entry, a symlink to it
// or a copy agentx keeps of it, is what its lineage says; every other skill
// is this machine's. One skill is one node, its occurrences every path it
// is at and its versions every content hash there. The configurations that
// see an occurrence, and whether their agent installed it, are the join of
// the configurations' skill directories with the occurrences.
func TestSkillsAreNamedByTheirOrigin(t *testing.T) {
	t.Parallel()
	user := t.TempDir()
	d := home.Dirs{
		User:      user,
		Home:      filepath.Join(user, ".agentx"),
		Library:   filepath.Join(user, ".agentx", "skills"),
		Universal: filepath.Join(user, ".agents", "skills"),
		Config:    filepath.Join(user, ".config"),
	}
	skill := func(dir, name, body string) {
		mkdir(t, filepath.Join(dir, name))
		write(t, filepath.Join(dir, name, "SKILL.md"), "---\nname: "+name+"\ndescription: "+body+"\n---\n\n"+body+"\n")
	}
	link := func(target, path string) {
		mkdir(t, filepath.Dir(path))
		if err := os.Symlink(target, path); err != nil {
			t.Fatal(err)
		}
	}
	codex := filepath.Join(user, ".codex")
	claude := filepath.Join(user, ".claude")
	skill(filepath.Join(codex, "skills"), "own", "own")
	skill(filepath.Join(codex, "skills", ".system"), "skill-creator", "creator")
	skill(filepath.Join(codex, "plugins", "cache", "openai-bundled", "visualize", "1.0.0", "skills"), "visualize", "visualize")
	skill(filepath.Join(codex, "plugins", "cache", "openai-curated", "github", "c6ea566d", "skills"), "gh-fix-ci", "fix")
	write(t, filepath.Join(codex, "config.toml"), "[plugins.\"github@openai-curated\"]\nenabled = true\n")
	skill(d.Library, "commit", "commit")
	skill(d.Library, "notes", "notes")
	skill(d.Library, "draft", "draft")
	for _, name := range []string{"commit", "notes", "draft"} {
		link(filepath.Join(d.Library, name), filepath.Join(d.Universal, name))
	}
	link(filepath.Join(d.Library, "commit"), filepath.Join(claude, "skills", "commit"))
	skill(filepath.Join(claude, "skills"), "notes", "notes edited")
	skill(filepath.Join(claude, "skills"), "draft", "draft displaced")

	inventory, _ := Read(Options{
		Dirs:      d,
		MachineID: "m",
		Copies:    []string{"claude-code"},
		CopyMode:  map[string][]string{"notes": {"claude-code"}},
		Origins: map[string]Origin{
			"commit": {Kind: OriginSource, Source: "https://github.com/acme/skills", Name: "git-commit"},
			"notes":  {Kind: OriginOwn, Name: "notes"},
		},
	}).Inventory()

	github := id("plugin", "openai-curated", "github")
	want := map[string]struct {
		logical string
		origin  SkillOrigin
	}{
		"own":           {id("skill", "machine", "m", "own"), SkillOrigin{Kind: OriginMachine}},
		"skill-creator": {id("skill", "agent", "codex", "skill-creator"), SkillOrigin{Kind: OriginAgent, Configuration: "codex"}},
		"visualize":     {id("skill", "plugin", id("plugin", "openai-bundled", "visualize"), "visualize"), SkillOrigin{Kind: OriginPlugin, Plugin: id("plugin", "openai-bundled", "visualize")}},
		"gh-fix-ci":     {id("skill", "plugin", github, "gh-fix-ci"), SkillOrigin{Kind: OriginPlugin, Plugin: github}},
		"git-commit":    {id("skill", "source", "https://github.com/acme/skills", "git-commit"), SkillOrigin{Kind: OriginSource, Source: "https://github.com/acme/skills"}},
		"notes":         {id("skill", "own", "notes"), SkillOrigin{Kind: OriginOwn}},
		"draft":         {id("skill", "machine", "m", "draft"), SkillOrigin{Kind: OriginMachine}},
	}
	nodes := map[string]Skill{}
	for _, node := range inventory.Skills {
		nodes[node.Name] = node
	}
	if len(nodes) != len(inventory.Skills) || len(nodes) != len(want) {
		t.Errorf("found %d skills, %d names, want %d", len(inventory.Skills), len(nodes), len(want))
	}
	for name, w := range want {
		node := nodes[name]
		if node.LogicalID != w.logical || node.Origin != w.origin || node.PhysicalID != id("skill", w.logical, "m") {
			t.Errorf("%s: logical id %s, origin %+v, physical id %s; want %s, %+v", name, node.LogicalID, node.Origin, node.PhysicalID, w.logical, w.origin)
		}
	}

	// The library entry, Universal's symlink to it and claude-code's are
	// one skill at three paths; the copy kept of a skill of this machine
	// holds a second version, and so does a directory of an unmanaged
	// library skill's name.
	commit := nodes["git-commit"]
	if len(commit.Occurrences) != 3 || len(commit.Versions) != 1 {
		t.Errorf("git-commit: occurrences %+v, versions %+v; want 3 occurrences of 1 version", commit.Occurrences, commit.Versions)
	}
	if draft := nodes["draft"]; len(draft.Occurrences) != 3 || len(draft.Versions) != 2 {
		t.Errorf("draft: occurrences %+v, versions %+v; want 3 occurrences of 2 versions", draft.Occurrences, draft.Versions)
	}
	notes := nodes["notes"]
	var kinds []string
	for _, p := range notes.Occurrences {
		kinds = append(kinds, p.Kind)
		if p.ID != id("occurrence", notes.PhysicalID, "~/"+filepath.ToSlash(p.Path[len(user)+1:])) {
			t.Errorf("notes: occurrence id %s at %s", p.ID, p.Path)
		}
	}
	slices.Sort(kinds)
	if !slices.Equal(kinds, []string{KindCopy, KindDirectory, KindSymlink}) || len(notes.Versions) != 2 || notes.Versions[0].ContentHash > notes.Versions[1].ContentHash {
		t.Errorf("notes: occurrence kinds %v, versions %+v; want a copy, the library directory and Universal's symlink, two versions by content hash", kinds, notes.Versions)
	}

	// Which configurations see each occurrence, and whether their agent
	// installed it itself.
	codexDirs := []string{d.Universal, filepath.Join(codex, "skills"), filepath.Join(codex, "skills", ".system")}
	for _, conf := range inventory.Configurations {
		if conf.ID == "codex" && !slices.Equal(conf.SkillDirs, codexDirs) {
			t.Errorf("codex: skill dirs %v, want %v", conf.SkillDirs, codexDirs)
		}
	}
	seen := map[string][]string{}
	for _, s := range inventory.Sightings() {
		tag := s.Configuration
		if s.BuiltIn {
			tag += " built in"
		}
		if s.Plugin != "" {
			tag += " " + s.Plugin
		}
		seen[s.Skill.Name] = append(seen[s.Skill.Name], tag)
	}
	for name, configurations := range map[string][]string{
		"own":           {"codex"},
		"skill-creator": {"codex built in"},
		"visualize":     {"codex built in visualize"},
		"gh-fix-ci":     {"codex github"},
		"git-commit":    {"claude-code", "codex", "universal"},
		"notes":         {"claude-code", "codex", "universal"},
		"draft":         {"claude-code", "codex", "universal"},
	} {
		if !slices.Equal(seen[name], configurations) {
			t.Errorf("%s: seen by %v, want %v", name, seen[name], configurations)
		}
	}
}
