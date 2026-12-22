package scan

import "github.com/grundmanise/agentx/apps/cli/internal/home"

// UniversalID is the id of the Universal configuration.
const UniversalID = "universal"

// universal is the Universal configuration: ~/.agents/skills, the skills
// directory many agent clients read besides their own, see readsUniversal.
// It is no agent of its own. agentx places skills there as it places them in
// any agent's skills directory, and every client that reads it sees what is
// placed there. It is detected when one of those clients is, or a client
// whose skills directory is a link to it, see Detect.
type universal struct{}

func (universal) Slug() string                                      { return UniversalID }
func (universal) Name() string                                      { return "Universal" }
func (universal) ConfigDir(d home.Dirs) string                      { return d.Universal }
func (universal) SkillsDir(d home.Dirs) string                      { return d.Universal }
func (universal) ProjectSkillsDir() string                          { return projectUniversal }
func (universal) MCPConfigs(home.Dirs) []MCPConfig                  { return nil }
func (universal) Plugins(home.Dirs, func(string)) []InstalledPlugin { return nil }
func (universal) PluginInputs(home.Dirs) Inputs                     { return Inputs{} }
