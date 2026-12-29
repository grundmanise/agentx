// Package agentconfig reads and edits the files an agent client is set up
// with: its configuration file, option by option, and its global
// instruction files. An edit changes what it is about and nothing else, and
// a file that does not parse is never written.
package agentconfig

import (
	"path/filepath"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
)

// UniversalID is the agent whose one file is the universal file.
const UniversalID = "universal"

// The ways an agent client comes to read the universal file.
const (
	ReadsAlways = "always" // it reads the file itself
	ReadsImport = "import" // its own instructions file has a line that imports it
	ReadsOption = "option" // its configuration file lists it
	ReadsLink   = "link"   // its own instructions file is a symlink to it
)

// Agent is one agent client whose files agentx knows.
type Agent struct {
	ID   string
	dir  string // its configuration directory
	dirs home.Dirs
	client
}

// client is what the maker of an agent client documents about its files.
type client struct {
	// config are the paths of the configuration file, relative to the
	// configuration directory: the first that exists is the file, and the
	// last one is made when none does. Empty for a client without one.
	config []string
	format string
	// instructions are the global instruction files, the first one the file
	// agentx writes when there is none.
	instructions []string
	// instead is a file the client reads in place of them unless it is empty.
	instead string
	// rules are folders of more instruction files, by the pattern of a name.
	rules []rules
	// reads is how it comes to read the universal file, empty for a client
	// agentx cannot make read it.
	reads string
	// account is what the client calls the instructions it keeps in the
	// user's account, where agentx cannot read them.
	account string
	// inApp is whether the client is an app that keeps its other options in
	// itself, where agentx cannot read them.
	inApp bool
}

// rules is a folder of instruction files.
type rules struct {
	dir    string
	suffix string
	deep   bool // folders in it are read too
}

var clients = map[string]client{
	"claude-code": {
		config: []string{"settings.json"}, format: JSON,
		instructions: []string{"CLAUDE.md"}, rules: []rules{{"rules", ".md", true}}, reads: ReadsImport,
	},
	"codex": {
		config: []string{"config.toml"}, format: TOML,
		instructions: []string{"AGENTS.md"}, instead: "AGENTS.override.md", reads: ReadsLink,
	},
	"grok": {
		config: []string{"config.toml"}, format: TOML,
		instructions: []string{"AGENTS.md", "Agents.md", "AGENT.md", "CLAUDE.md", "Claude.md", "CLAUDE.local.md"},
		rules:        []rules{{"rules", ".md", false}}, reads: ReadsLink,
	},
	"cursor": {
		config: []string{"permissions.json"}, format: JSON, inApp: true,
		rules: []rules{{"rules", ".mdc", true}}, account: "User Rules",
	},
	"github-copilot": {
		config: []string{"settings.json"}, format: JSON,
		instructions: []string{"copilot-instructions.md"}, rules: []rules{{"instructions", ".instructions.md", true}}, reads: ReadsLink,
	},
	"gemini-cli": {
		config: []string{"settings.json"}, format: JSON,
		instructions: []string{"GEMINI.md"}, reads: ReadsLink,
	},
	"antigravity-cli": {
		config: []string{"settings.json"}, format: JSON,
		instructions: []string{"../AGENTS.md", "../GEMINI.md", "../config/AGENTS.md", "../config/GEMINI.md"},
		rules:        []rules{{"../config/rules", ".md", false}}, reads: ReadsLink,
	},
	"devin": {
		config: []string{"config.json"}, format: JSON,
		instructions: []string{"AGENTS.md", "AGENT.md"}, reads: ReadsLink,
	},
	"opencode": {
		config: []string{"opencode.jsonc", "opencode.json"}, format: JSON,
		instructions: []string{"AGENTS.md"}, reads: ReadsOption,
	},
	"junie": {
		config: []string{"config.json"}, format: JSON,
		instructions: []string{"AGENTS.md"}, reads: ReadsLink,
	},
	"cline": {
		config: []string{"data/settings/global-settings.json"}, format: JSON,
		rules: []rules{{"rules", ".md", false}, {"../Cline/Rules", ".md", false}}, reads: ReadsAlways,
	},
}

// For is the agent of the client id with the configuration directory dir.
// ok is false for a client whose files agentx does not know.
func For(id, dir string, d home.Dirs) (a Agent, ok bool) {
	if id == UniversalID {
		file := UniversalFile(d)
		return Agent{ID: id, dir: filepath.Dir(file), dirs: d, client: client{instructions: []string{filepath.Base(file)}}}, true
	}
	c, ok := clients[id]
	if !ok {
		return Agent{}, false
	}
	return Agent{ID: id, dir: dir, dirs: d, client: c}, true
}

// AccountInstructions is what the client calls the instructions it keeps in
// the user's account, "" for a client that keeps none there.
func (a Agent) AccountInstructions() string { return a.account }

// OptionsInApp is whether the client keeps options in its app, beside those
// of its configuration file.
func (a Agent) OptionsInApp() bool { return a.inApp }

// UniversalFile is ~/.agents/AGENTS.md, the instructions every agent can
// read.
func UniversalFile(d home.Dirs) string {
	return filepath.Join(filepath.Dir(d.Universal), "AGENTS.md")
}
