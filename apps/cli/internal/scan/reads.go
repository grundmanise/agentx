package scan

import (
	"github.com/grundmanise/agentx/apps/cli/internal/home"
)

// projectLibrary is the project-scope counterpart of the library, relative
// to a project root.
const projectLibrary = ".agents/skills"

// readsTheLibrary names the clients that read the library besides their
// own skills directory, each with whether it does on this machine. A
// client reads its own directory and, when listed here, the library;
// agentx does not model a client reading another client's directory.
//
// Copilot CLI reads the library since 1.0.11, except when COPILOT_HOME is
// set (since 1.0.66).
var readsTheLibrary = map[string]func(home.Dirs) bool{
	"cline":          always,
	"codex":          always,
	"cursor":         always,
	"devin":          always,
	"gemini-cli":     always,
	"github-copilot": func(d home.Dirs) bool { return d.CopilotHome == "" },
	"grok":           always,
	"opencode":       always,
}

func always(home.Dirs) bool { return true }

// SkillsDirs are the user-scope skills directories c reads: its own, then
// the library when c reads it too. A client that reads the library needs
// no placement of a library skill in its own directory.
func SkillsDirs(c Client, d home.Dirs) []string {
	dirs := []string{c.SkillsDir(d)}
	if reads, ok := readsTheLibrary[c.Slug()]; ok && reads(d) && dirs[0] != d.Library {
		dirs = append(dirs, d.Library)
	}
	return dirs
}

// ProjectSkillsDirs are the project-scope skills directories c reads,
// relative to a project root: its own, then the project's .agents/skills
// when c reads the library.
func ProjectSkillsDirs(c Client) []string {
	dirs := []string{c.ProjectSkillsDir()}
	if _, ok := readsTheLibrary[c.Slug()]; ok && dirs[0] != projectLibrary {
		dirs = append(dirs, projectLibrary)
	}
	return dirs
}
