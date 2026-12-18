package scan

import (
	"github.com/grundmanise/agentx/apps/cli/internal/home"
)

// projectUniversal is the project-scope counterpart of the Universal
// configuration's skills directory, relative to a project root.
const projectUniversal = ".agents/skills"

// readsUniversal names the clients that read the Universal configuration's
// skills directory besides their own, each with whether it does on this
// machine. A client reads its own directory and, when listed here,
// Universal's; agentx does not model a client reading another client's
// directory.
//
// Copilot CLI reads ~/.agents/skills since 1.0.11, except when COPILOT_HOME is
// set (since 1.0.66).
var readsUniversal = map[string]func(home.Dirs) bool{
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
// Universal's when c reads it too. A client that reads Universal's sees
// what is placed there and has no placement of its own.
func SkillsDirs(c Client, d home.Dirs) []string {
	dirs := []string{c.SkillsDir(d)}
	if reads, ok := readsUniversal[c.Slug()]; ok && reads(d) && dirs[0] != d.Universal {
		dirs = append(dirs, d.Universal)
	}
	return dirs
}

// ProjectSkillsDirs are the project-scope skills directories c reads,
// relative to a project root: its own, then the project's .agents/skills
// when c reads Universal's.
func ProjectSkillsDirs(c Client) []string {
	dirs := []string{c.ProjectSkillsDir()}
	if _, ok := readsUniversal[c.Slug()]; ok && dirs[0] != projectUniversal {
		dirs = append(dirs, projectUniversal)
	}
	return dirs
}
