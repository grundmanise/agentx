package scan

import (
	"path/filepath"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
)

// TestBuiltInSkillsAreMarked: a skill in a client's built-in skills
// directory, or in a plugin the client installed itself, is a built-in
// occurrence; a skill in the client's own skills directory, or in a plugin
// from any other marketplace, is not.
func TestBuiltInSkillsAreMarked(t *testing.T) {
	t.Parallel()
	user := t.TempDir()
	d := home.Dirs{
		User:    user,
		Home:    filepath.Join(user, ".agentx"),
		Library: filepath.Join(user, ".agents", "skills"),
		Config:  filepath.Join(user, ".config"),
	}
	skill := func(dir, name string) {
		mkdir(t, filepath.Join(dir, name))
		write(t, filepath.Join(dir, name, "SKILL.md"), "---\nname: "+name+"\ndescription: d\n---\n\n"+name+"\n")
	}
	codex := filepath.Join(user, ".codex")
	skill(filepath.Join(codex, "skills"), "own")
	skill(filepath.Join(codex, "skills", ".system"), "skill-creator")
	skill(filepath.Join(codex, "plugins", "cache", "openai-bundled", "visualize", "1.0.0", "skills"), "visualize")
	skill(filepath.Join(codex, "plugins", "cache", "openai-primary-runtime", "pdf", "26.1.0", "skills"), "pdf")
	skill(filepath.Join(codex, "plugins", "cache", "openai-curated", "github", "c6ea566d", "skills"), "gh-fix-ci")
	write(t, filepath.Join(codex, "config.toml"), "[plugins.\"github@openai-curated\"]\nenabled = true\n")
	skill(filepath.Join(user, ".cursor", "skills-cursor"), "create-rule")
	skill(filepath.Join(user, ".cursor", "skills"), "notes")

	inventory, _ := Read(Options{Dirs: d, MachineID: "m"}).Inventory()
	want := map[string]bool{
		"own": false, "skill-creator": true, "visualize": true, "pdf": true,
		"gh-fix-ci": false, "create-rule": true, "notes": false,
	}
	got := map[string]bool{}
	for _, node := range inventory.Skills {
		for _, o := range node.Occurrences {
			got[node.Name] = o.BuiltIn
		}
	}
	for name, builtIn := range want {
		if b, ok := got[name]; !ok || b != builtIn {
			t.Errorf("%s: found %v, built in %v; want built in %v", name, ok, b, builtIn)
		}
	}
}
