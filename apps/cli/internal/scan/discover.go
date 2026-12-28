package scan

import (
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
)

// skillInfo is what one skill directory yields, cached by its real path so
// a skill seen through several occurrences is read and hashed once. Its
// content hash is computed beside the scan, see skill, and is read through
// hash.
type skillInfo struct {
	name, description string
	fileName          string // the name its SKILL.md frontmatter gives, "" when it gives none
	contentHash       string
	done              chan struct{} // closed once contentHash and warnings are set
	warnings          []string      // what hashing it warned of, for the scanner to take in
}

// hash is the skill's content hash, once it is computed.
func (i *skillInfo) hash() string {
	<-i.done
	return i.contentHash
}

// occurrence is one skill found in one skills directory.
type occurrence struct {
	path     string // as the client sees it
	resolved string // the real directory
	symlink  bool
	info     *skillInfo
}

// scanner reads skills directories with every directory canonicalised once.
type scanner struct {
	hashes   *HashCache        // nil hashes every skill's files
	walkers  chan struct{}     // one slot per skill being hashed at once
	canon    map[string]string // path to real path, "" when it does not resolve
	skills   map[string]*skillInfo
	listings map[string][]occurrence
	warnings map[string]bool
}

func newScanner(hashes *HashCache) *scanner {
	return &scanner{
		hashes:   hashes,
		walkers:  make(chan struct{}, hashWorkers),
		canon:    map[string]string{},
		skills:   map[string]*skillInfo{},
		listings: map[string][]occurrence{},
		warnings: map[string]bool{},
	}
}

func (s *scanner) warn(msg string) { s.warnings[msg] = true }

// settle waits for every skill being hashed and takes in what hashing them
// warned of.
func (s *scanner) settle() {
	for _, info := range s.skills {
		<-info.done
		for _, w := range info.warnings {
			s.warn(w)
		}
		info.warnings = nil
	}
}

func (s *scanner) sortedWarnings() []string {
	s.settle()
	out := make([]string, 0, len(s.warnings))
	for w := range s.warnings {
		out = append(out, w)
	}
	sort.Strings(out)
	return out
}

// realPath canonicalises path once; a path that does not resolve is "".
func (s *scanner) realPath(path string) string {
	if real, ok := s.canon[path]; ok {
		return real
	}
	real, err := filepath.EvalSymlinks(path)
	if err != nil {
		real = ""
	}
	s.canon[path] = real
	return real
}

// skillsIn lists the skills in one skills directory: every child directory,
// or symlink to one, that holds a SKILL.md. Hidden entries and node_modules
// are skipped; the broken symlinks are one warning naming them. A missing
// directory is empty.
func (s *scanner) skillsIn(dir string) []occurrence {
	if found, ok := s.listings[dir]; ok {
		return found
	}
	var found []occurrence
	entries, err := os.ReadDir(dir)
	if err != nil {
		if !os.IsNotExist(err) {
			s.warn(err.Error() + ", skipped")
		}
		s.listings[dir] = nil
		return nil
	}
	realDir := s.realPath(dir)
	var broken []string
	for _, e := range entries {
		p, ok, dangling := s.skillAt(dir, realDir, e)
		if dangling {
			broken = append(broken, e.Name())
		}
		if ok {
			found = append(found, p)
		}
	}
	if len(broken) == 1 {
		s.warn(filepath.Join(dir, broken[0]) + ": broken symlink, skipped")
	} else if len(broken) > 1 {
		s.warn(dir + ": " + strconv.Itoa(len(broken)) + " broken symlinks (" + strings.Join(broken, ", ") + "), skipped")
	}
	s.listings[dir] = found
	return found
}

// skillAt reads the entry e of the skills directory dir, realDir being its
// real path. ok is false for an entry that is no skill, see skillsIn, and
// dangling says that it is a broken symlink.
func (s *scanner) skillAt(dir, realDir string, e os.DirEntry) (p occurrence, ok, dangling bool) {
	name := e.Name()
	if strings.HasPrefix(name, ".") || name == "node_modules" {
		return occurrence{}, false, false
	}
	path := filepath.Join(dir, name)
	symlink := e.Type()&os.ModeSymlink != 0
	resolved := filepath.Join(realDir, name)
	if symlink {
		if resolved = s.realPath(path); resolved == "" {
			return occurrence{}, false, true
		}
	} else if !e.IsDir() {
		return occurrence{}, false, false
	}
	if info, err := os.Stat(resolved); err != nil || !info.IsDir() {
		return occurrence{}, false, false
	}
	if info, err := os.Stat(filepath.Join(resolved, "SKILL.md")); err != nil || !info.Mode().IsRegular() {
		return occurrence{}, false, false
	}
	return occurrence{path: path, resolved: resolved, symlink: symlink, info: s.skill(resolved)}, true, false
}

// pluginSkills lists the skills at a path a plugin names: the path itself
// when it holds a SKILL.md, as a manifest may name each skill, else the
// skills directory it is.
func (s *scanner) pluginSkills(dir string) []occurrence {
	if info, err := os.Stat(filepath.Join(dir, "SKILL.md")); err != nil || !info.Mode().IsRegular() {
		return s.skillsIn(dir)
	}
	resolved := s.realPath(dir)
	link, err := os.Lstat(dir)
	symlink := err == nil && link.Mode()&os.ModeSymlink != 0
	return []occurrence{{path: dir, resolved: resolved, symlink: symlink, info: s.skill(resolved)}}
}

// hashSkill is the one way a scanner content-hashes a skill directory, so
// what a scan costs in hashing is one thing a test can count. Hashing reads
// every file a skill holds, and that is the cost a scan pays once per real
// directory however many ways it reaches it: a library skill is reached
// through every client that reads Universal's skills directory, through
// each placement that links to it and through the scan's own read of the
// library, and every way after the first is answered from the cache skill
// keeps.
var hashSkill = contentHash

// hashWorkers is how many skills a scan hashes at once. Listing and stating
// a skill's files is most of a scan on macOS, and spreading it over four
// halves it there; more gain nothing.
const hashWorkers = 4

// skill reads the skill at real path dir, once, and starts hashing it
// beside the scan.
func (s *scanner) skill(dir string) *skillInfo {
	if info, ok := s.skills[dir]; ok {
		return info
	}
	skillMD := filepath.Join(dir, "SKILL.md")
	fm := frontmatter{}
	if b, err := os.ReadFile(skillMD); err != nil {
		s.warn(err.Error() + ", using the directory name")
	} else if fm, err = parseFrontmatter(string(b)); err != nil {
		s.warn(skillMD + ": " + err.Error() + ", using the directory name")
	} else if fm.name == "" {
		s.warn(skillMD + ": frontmatter has no name, using the directory name")
	}
	info := &skillInfo{
		name:        fm.name,
		fileName:    fm.name,
		description: fm.description,
		done:        make(chan struct{}),
	}
	if info.name == "" {
		info.name = filepath.Base(dir)
	}
	s.skills[dir] = info
	go func() {
		s.walkers <- struct{}{}
		defer func() { <-s.walkers }()
		info.contentHash = hashSkill(dir, s.hashes, func(w string) { info.warnings = append(info.warnings, w) })
		close(info.done)
	}()
	return info
}
