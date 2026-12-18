// Package home locates agentx home and the other directories the CLI works in.
package home

import (
	"errors"
	"path/filepath"
)

// Dirs are the roots every command works under. Home is agentx home.
type Dirs struct {
	User    string // the user's HOME, where most agent clients keep their configuration
	Home    string
	Library string // <agentx home>/skills, where agentx keeps every skill it manages; no agent reads it
	// Universal is ~/.agents/skills, the skills directory of the Universal
	// configuration, which many agent clients read besides their own.
	Universal string
	Config    string // the XDG config home, where agent clients keep user-scope configuration
	// CopilotHome is COPILOT_HOME, "" when it is not set: GitHub Copilot
	// keeps its configuration there instead of ~/.copilot.
	CopilotHome string
}

// Resolve reads AGENTX_HOME, HOME, XDG_CONFIG_HOME and
// COPILOT_HOME from env. The process environment is never consulted.
func Resolve(env map[string]string) (Dirs, error) {
	user := env["HOME"]
	if user == "" {
		return Dirs{}, errors.New("HOME is not set")
	}
	d := Dirs{
		User:   user,
		Home:   env["AGENTX_HOME"],
		Config: env["XDG_CONFIG_HOME"],
	}
	d.CopilotHome = env["COPILOT_HOME"]
	if d.Home == "" {
		d.Home = filepath.Join(user, ".agentx")
	}
	d.Library = filepath.Join(d.Home, "skills")
	d.Universal = filepath.Join(user, ".agents", "skills")
	if d.Config == "" {
		d.Config = filepath.Join(user, ".config")
	}
	return d, nil
}
