package scan

import (
	"os"
	"path/filepath"
	"slices"
	"sort"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
)

// LibrarySkill is one directory of the library: the name agentx knows it by,
// which is the directory's own name and the name of its branch in the
// store, and what the directory holds.
type LibrarySkill struct {
	Name         string // the directory name in the library
	Path         string // <library>/<name>
	ResolvedPath string // the real directory, which differs for a symlink to a skill folder elsewhere
	ContentHash  string
}

// ReadLibrary lists the skills the library holds, sorted by name, with the
// warnings the reads produced. It reads the library the way a client that
// reads it directly does, so a hidden entry, the staging directory of an
// install included, is not a skill.
func ReadLibrary(dir string) ([]LibrarySkill, []string) {
	s := newScanner(nil)
	skills := s.librarySkills(dir)
	return skills, s.sortedWarnings()
}

// ReadLibrarySkill reads the one skill called name of the library at dir,
// by the rules of ReadLibrary. It lists the library, so that name matches a
// directory's name exactly on a file system that ignores case, and reads
// the files of that skill alone.
func ReadLibrarySkill(dir, name string) (LibrarySkill, bool) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return LibrarySkill{}, false
	}
	i := slices.IndexFunc(entries, func(e os.DirEntry) bool { return e.Name() == name })
	if i < 0 {
		return LibrarySkill{}, false
	}
	s := newScanner(nil)
	p, ok, _ := s.skillAt(dir, s.realPath(dir), entries[i])
	if !ok {
		return LibrarySkill{}, false
	}
	return librarySkillOf(p), true
}

func librarySkillOf(p occurrence) LibrarySkill {
	return LibrarySkill{
		Name:         filepath.Base(p.path),
		Path:         p.path,
		ResolvedPath: p.resolved,
		ContentHash:  p.info.hash(),
	}
}

// librarySkills lists the skills of the library at dir, sorted by name,
// through this scanner, so that a directory it listed already, as a scan
// lists the library for every client that reads it, is not read again.
func (s *scanner) librarySkills(dir string) []LibrarySkill {
	var skills []LibrarySkill
	for _, p := range s.skillsIn(dir) {
		skills = append(skills, librarySkillOf(p))
	}
	sort.Slice(skills, func(i, j int) bool { return skills[i].Name < skills[j].Name })
	return skills
}

// ContentHashAt is the content hash of the skill directory at dir, read the
// way a scan of the machine reads it, with the warnings that reading it
// produced. It is how an install validates the directory it staged against
// the version it imported.
func ContentHashAt(dir string) (contentHash string, warnings []string) {
	s := newScanner(nil)
	real, err := filepath.EvalSymlinks(dir)
	if err != nil {
		real = dir
	}
	return s.skill(real).hash(), s.sortedWarnings()
}

// PlacementDir is the directory an explicit placement in this configuration
// goes into: the client's own skills directory, which SkillsDirs lists
// first. A client whose placement is Universal's needs none of its own, see
// ReadsUniversal and LinksToUniversal, which decide before this is asked
// for.
func PlacementDir(c Client, d home.Dirs) string {
	dirs := SkillsDirs(c, d)
	if len(dirs) == 0 {
		return ""
	}
	return dirs[0]
}

// ReadsUniversal reports whether the client reads the Universal
// configuration's skills directory: its own skills directory is that
// directory, or readsUniversal names it. Universal itself does not read
// it: the directory is its own. A skills directory made a symlink to it
// does not make a client read it, see LinksToUniversal.
func ReadsUniversal(c Client, d home.Dirs) bool {
	return c.Slug() != UniversalID && slices.Contains(SkillsDirs(c, d), d.Universal)
}

// LinksToUniversal reports whether the client's own skills directory and
// Universal's are one directory through a symlink, either way round, as
// ~/.claude/skills made a link to ~/.agents/skills is. The client reads
// its own directory, but what it sees there is what Universal places: a
// command that took a skill's directory there for a placement of its own
// would replace Universal's placement with a link to itself, or delete it.
func LinksToUniversal(c Client, d home.Dirs) bool {
	return c.Slug() != UniversalID && sameDirectory(c.SkillsDir(d), d.Universal)
}

// UsesUniversal reports whether the client's placement is Universal's: it
// reads Universal's skills directory, or its own links to it.
func UsesUniversal(c Client, d home.Dirs) bool {
	return ReadsUniversal(c, d) || LinksToUniversal(c, d)
}

// sameDirectory reports whether dir leads to the same directory as other
// through a symlink, either way round. A path that does not resolve leads
// nowhere.
func sameDirectory(dir, other string) bool {
	if dir == "" || dir == other {
		return false
	}
	real, err := filepath.EvalSymlinks(other)
	if err != nil {
		return false
	}
	resolved, err := filepath.EvalSymlinks(dir)
	return err == nil && resolved == real
}
