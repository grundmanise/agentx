package scan

import (
	"os"
	"path/filepath"
	"slices"
	"sync"
	"testing"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
)

// TestReadHashesEachLibrarySkillOnce holds a scan to one hash per library
// skill. A scan that lists the library reads it through the same cache as
// the clients that read Universal's placements of it, Codex and Gemini CLI
// among them, and as a placement that links into it, so however many ways
// the scan comes across a library skill, its files are read and hashed
// once. A scan, and every rescan of serve, pays that once per skill;
// reading the library a second time, through a scanner of its own, would
// pay it again for every client that reaches it.
//
// It swaps hashSkill to count the hashes, so it does not run beside
// another test of this package that scans.
func TestReadHashesEachLibrarySkillOnce(t *testing.T) {
	tests := []struct {
		name        string
		dirs        []string // the client configuration directories under the home
		links       []string // library skills ~/.claude/skills links to
		description string   // what the case is about
	}{
		{
			name: "no client reads Universal", dirs: []string{".claude"},
			description: "only the scan's own read of the library reaches it",
		},
		{
			name: "codex reads Universal", dirs: []string{".claude", ".codex"},
			description: "Codex lists Universal's skills directory, which links into the library, as one of its own",
		},
		{
			name: "gemini cli reads Universal", dirs: []string{".claude", ".gemini"},
			description: "Gemini CLI lists Universal's skills directory, which links into the library, as one of its own",
		},
		{
			name: "every way at once", dirs: []string{".claude", ".codex", ".gemini"}, links: []string{"alpha"},
			description: "two clients and Universal read its placements and a placement of Claude Code links into it, so alpha is reached many ways",
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			user := t.TempDir()
			d := home.Dirs{
				User:      user,
				Home:      filepath.Join(user, ".agentx"),
				Library:   filepath.Join(user, ".agentx", "skills"),
				Universal: filepath.Join(user, ".agents", "skills"),
				Config:    filepath.Join(user, ".config"),
			}
			mkdir(t, d.Universal)
			for _, name := range []string{"alpha", "beta"} {
				dir := filepath.Join(d.Library, name)
				mkdir(t, dir)
				write(t, filepath.Join(dir, "SKILL.md"), "---\nname: "+name+"\ndescription: a library skill\n---\n\n"+name+"\n")
				if err := os.Symlink(dir, filepath.Join(d.Universal, name)); err != nil {
					t.Fatal(err)
				}
			}
			for _, dir := range tt.dirs {
				mkdir(t, filepath.Join(user, dir))
			}
			for _, name := range tt.links {
				mkdir(t, filepath.Join(user, ".claude", "skills"))
				if err := os.Symlink(filepath.Join(d.Library, name), filepath.Join(user, ".claude", "skills", name)); err != nil {
					t.Fatal(err)
				}
			}

			hashes := countHashes(t)
			lib := Read(Options{Dirs: d, MachineID: "m", Library: true}).Library()
			if len(lib) != 2 || lib[0].Name != "alpha" || lib[1].Name != "beta" {
				t.Fatalf("%s: library = %v, want alpha and beta", tt.description, lib)
			}
			for _, s := range lib {
				if n := hashes[s.ResolvedPath]; n != 1 {
					t.Errorf("%s: %s hashed %d times, want 1", tt.description, s.Name, n)
				}
			}
		})
	}
}

// TestReadLibrarySkillFindsWhatReadLibraryLists: reading one skill finds it
// where ReadLibrary lists it, with the same content hash, finds nothing
// under any other name, and hashes no other skill.
//
// It swaps hashSkill to count the hashes, so it does not run beside
// another test of this package that scans.
func TestReadLibrarySkillFindsWhatReadLibraryLists(t *testing.T) {
	root := t.TempDir()
	library, elsewhere := filepath.Join(root, "library"), filepath.Join(root, "elsewhere")
	for _, dir := range []string{
		filepath.Join(library, "alpha"), filepath.Join(library, "beta"), filepath.Join(library, ".hidden"),
		filepath.Join(library, "node_modules"), filepath.Join(library, "alpha", "nested"), elsewhere,
	} {
		mkdir(t, dir)
		write(t, filepath.Join(dir, "SKILL.md"), "---\nname: "+filepath.Base(dir)+"\n---\n")
	}
	mkdir(t, filepath.Join(library, "empty"))
	write(t, filepath.Join(library, "file"), "")
	for name, target := range map[string]string{"linked": elsewhere, "dangling": filepath.Join(root, "gone")} {
		if err := os.Symlink(target, filepath.Join(library, name)); err != nil {
			t.Fatal(err)
		}
	}
	listed := map[string]LibrarySkill{}
	skills, _ := ReadLibrary(library)
	for _, s := range skills {
		listed[s.Name] = s
	}
	if len(listed) != 3 {
		t.Fatalf("ReadLibrary lists %v, want alpha, beta and linked", listed)
	}

	hashes := countHashes(t)
	for _, name := range []string{
		"alpha", "beta", "linked", "Alpha", ".hidden", "node_modules", "empty", "file", "dangling", "absent",
		"", ".", "..", "alpha/nested", "../elsewhere",
	} {
		clear(hashes)
		got, ok := ReadLibrarySkill(library, name)
		want, held := listed[name]
		if ok != held || got != want {
			t.Errorf("ReadLibrarySkill(%q) = %v, %t, want %v, %t", name, got, ok, want, held)
		}
		if held {
			delete(hashes, want.ResolvedPath)
		}
		if len(hashes) > 0 {
			t.Errorf("reading %q hashed %v as well", name, hashes)
		}
	}
	if _, ok := ReadLibrarySkill(filepath.Join(root, "gone"), "alpha"); ok {
		t.Error("a library that does not exist holds alpha")
	}
}

// countHashes counts, until the test ends, how many times each skill
// directory is hashed, by its real path.
func countHashes(t *testing.T) map[string]int {
	t.Helper()
	real := hashSkill
	t.Cleanup(func() { hashSkill = real })
	hashes := map[string]int{}
	var mu sync.Mutex
	hashSkill = func(root string, cache *HashCache, warn func(string)) string {
		mu.Lock()
		hashes[root]++
		mu.Unlock()
		return real(root, cache, warn)
	}
	return hashes
}

func mkdir(t *testing.T, dir string) {
	t.Helper()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
}

func write(t *testing.T, path, content string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

// TestSameDirectoryEitherWay: a skills directory links to Universal's
// when it leads to that directory through a symlink, either way round. The
// directory's own path, a directory of its own, one that does not resolve
// and any directory when Universal's does not resolve do not.
func TestSameDirectoryEitherWay(t *testing.T) {
	t.Parallel()
	link := func(t *testing.T, target, path string) {
		t.Helper()
		if err := os.Symlink(target, path); err != nil {
			t.Fatal(err)
		}
	}
	for _, tt := range []struct {
		name  string
		setup func(t *testing.T, universal, skills string) // skills is a client's skills directory
		want  bool
	}{
		{"a skills directory linked to the universal", func(t *testing.T, universal, skills string) {
			mkdir(t, universal)
			link(t, universal, skills)
		}, true},
		{"the universal linked to a skills directory", func(t *testing.T, universal, skills string) {
			mkdir(t, skills)
			link(t, skills, universal)
		}, true},
		{"a skills directory of its own", func(t *testing.T, universal, skills string) {
			mkdir(t, universal)
			mkdir(t, skills)
		}, false},
		{"a skills directory that does not exist", func(t *testing.T, universal, _ string) {
			mkdir(t, universal)
		}, false},
		{"a universal that does not resolve", func(t *testing.T, _, skills string) {
			mkdir(t, skills)
		}, false},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			user := t.TempDir()
			universal := filepath.Join(user, ".agents", "skills")
			skills := filepath.Join(user, ".claude", "skills")
			mkdir(t, filepath.Dir(universal))
			mkdir(t, filepath.Dir(skills))
			tt.setup(t, universal, skills)
			if got := sameDirectory(skills, universal); got != tt.want {
				t.Errorf("sameDirectory(%s, %s) = %t, want %t", skills, universal, got, tt.want)
			}
			if sameDirectory(universal, universal) {
				t.Errorf("the universal's own path links to itself")
			}
		})
	}
}

// TestALinkedSkillsDirectoryDoesNotReadUniversal: Claude Code with
// ~/.claude/skills made a link to ~/.agents/skills reads its own directory,
// not Universal's; only readsUniversal makes a client read it. Its
// placement is Universal's all the same, and Universal reads its own.
func TestALinkedSkillsDirectoryDoesNotReadUniversal(t *testing.T) {
	t.Parallel()
	user := t.TempDir()
	d := home.Dirs{User: user, Universal: filepath.Join(user, ".agents", "skills")}
	mkdir(t, d.Universal)
	mkdir(t, filepath.Join(user, ".claude"))
	if err := os.Symlink(d.Universal, filepath.Join(user, ".claude", "skills")); err != nil {
		t.Fatal(err)
	}
	c, _ := Lookup("claude-code")
	if ReadsUniversal(c, d) {
		t.Error("claude-code reads Universal's skills directory through its linked one")
	}
	if !LinksToUniversal(c, d) || !UsesUniversal(c, d) {
		t.Error("claude-code's skills directory does not link to Universal's")
	}
	codex, _ := Lookup("codex")
	if !ReadsUniversal(codex, d) || LinksToUniversal(codex, d) {
		t.Errorf("codex: reads %t, links %t, want true, false", ReadsUniversal(codex, d), LinksToUniversal(codex, d))
	}
	u, _ := Lookup(UniversalID)
	if UsesUniversal(u, d) {
		t.Error("Universal's placement is its own, not Universal's")
	}
}

// TestSkillsDirsOfTheClientsThatReadUniversal pins which user skills
// directories the clients read, as their docs and sources say, and so
// whether agentx places a skill for them or counts Universal's placement as
// theirs.
func TestSkillsDirsOfTheClientsThatReadUniversal(t *testing.T) {
	t.Parallel()
	d := home.Dirs{User: "/u", Home: "/u/.agentx", Library: "/u/.agentx/skills", Universal: "/u/.agents/skills", Config: "/u/.config"}
	withCopilotHome := d
	withCopilotHome.CopilotHome = "/elsewhere/copilot"
	tests := []struct {
		slug  string
		dirs  home.Dirs
		want  []string
		reads bool
	}{
		{"claude-code", d, []string{"/u/.claude/skills"}, false},
		{"codex", d, []string{"/u/.codex/skills", "/u/.agents/skills"}, true},
		{"gemini-cli", d, []string{"/u/.gemini/skills", "/u/.agents/skills"}, true},
		{"cursor", d, []string{"/u/.cursor/skills", "/u/.agents/skills"}, true},
		{"github-copilot", d, []string{"/u/.copilot/skills", "/u/.agents/skills"}, true},
		{"github-copilot", withCopilotHome, []string{"/elsewhere/copilot/skills"}, false},
		{"opencode", d, []string{"/u/.config/opencode/skills", "/u/.agents/skills"}, true},
		{"cline", d, []string{"/u/.cline/skills", "/u/.agents/skills"}, true},
		{"devin", d, []string{"/u/.config/devin/skills", "/u/.agents/skills"}, true},
		{"antigravity", d, []string{"/u/.gemini/config/skills"}, false},
		{"antigravity-cli", d, []string{"/u/.gemini/antigravity-cli/skills"}, false},
		{"warp", d, []string{"/u/.agents/skills"}, true},
		{"universal", d, []string{"/u/.agents/skills"}, false},
	}
	for _, tt := range tests {
		c, ok := Lookup(tt.slug)
		if !ok {
			t.Fatalf("no client %s", tt.slug)
		}
		if got := SkillsDirs(c, tt.dirs); !slices.Equal(got, tt.want) {
			t.Errorf("%s with COPILOT_HOME %q: skills dirs = %v, want %v", tt.slug, tt.dirs.CopilotHome, got, tt.want)
		}
		if got := ReadsUniversal(c, tt.dirs); got != tt.reads {
			t.Errorf("%s with COPILOT_HOME %q: reads Universal = %v, want %v", tt.slug, tt.dirs.CopilotHome, got, tt.reads)
		}
	}
	c, _ := Lookup("github-copilot")
	if got := c.ConfigDir(withCopilotHome); got != "/elsewhere/copilot" {
		t.Errorf("Copilot's configuration directory with COPILOT_HOME = %s, want /elsewhere/copilot", got)
	}
}

// TestProjectSkillsDirsFollowUniversal covers the project-scope
// directories: a client's own project directory, then the project's
// .agents/skills for a client that reads Universal's.
func TestProjectSkillsDirsFollowUniversal(t *testing.T) {
	t.Parallel()
	tests := []struct {
		slug string
		want []string
	}{
		{"claude-code", []string{".claude/skills"}},
		{"codex", []string{".codex/skills", ".agents/skills"}},
		{"cursor", []string{".cursor/skills", ".agents/skills"}},
		{"github-copilot", []string{".github/skills", ".agents/skills"}},
		{"opencode", []string{".agents/skills"}},
		{"devin", []string{".devin/skills", ".agents/skills"}},
	}
	for _, tt := range tests {
		c, ok := Lookup(tt.slug)
		if !ok {
			t.Fatalf("no client %s", tt.slug)
		}
		if got := ProjectSkillsDirs(c); !slices.Equal(got, tt.want) {
			t.Errorf("%s: project skills dirs = %v, want %v", tt.slug, got, tt.want)
		}
	}
}

// TestReadsUniversalNamesRegisteredClients guards readsUniversal: every
// client it lists is one the registry knows.
func TestReadsUniversalNamesRegisteredClients(t *testing.T) {
	t.Parallel()
	for slug := range readsUniversal {
		if _, ok := Lookup(slug); !ok {
			t.Errorf("readsUniversal lists %s, which the registry does not know", slug)
		}
	}
}
