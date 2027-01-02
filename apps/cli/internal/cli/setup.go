package cli

import (
	"context"
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/grundmanise/agentx/apps/cli/internal/agentconfig"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
)

// setupSchemaVersion is the version of the setup document agentx writes and
// reads.
const setupSchemaVersion = 1

// setup is everything agentx sync carries from one machine to another: the
// settings, the sets, the skills with their versions and placements, and the
// files of the agents. The synced repository holds one for each machine, and
// a file agentx sync export wrote is one. Two setups of an unchanged machine
// are byte-identical.
type setup struct {
	SchemaVersion int                  `json:"schema_version"`
	Machine       exportMachine        `json:"machine"`
	Home          string               `json:"home"` // the user's home directory there, which the files name
	Settings      home.Settings        `json:"settings"`
	Sets          []home.Set           `json:"sets"`
	Disabled      []home.DisabledSkill `json:"disabled_skills"`
	Skills        []setupSkill         `json:"skills"`
	Agents        []setupAgent         `json:"agents"`
}

// setupSkill is one skill of the library. Files are what its folder holds
// when no source has that: a skill of the machine's own, one created by hand
// and one that holds edits.
type setupSkill struct {
	snapshotSkill
	Files []setupSkillFile `json:"files,omitempty"`
}

// setupSkillFile is one file of a skill: its text, its bytes when it is no
// text, or where it leads when it is a symlink.
type setupSkillFile struct {
	Path       string `json:"path"` // with / as the separator
	Text       string `json:"text,omitempty"`
	Data       []byte `json:"data,omitempty"`
	Link       string `json:"link,omitempty"`
	Executable bool   `json:"executable,omitempty"`
}

// setupAgent is the files one agent is set up with.
type setupAgent struct {
	ID    string      `json:"id"`
	Name  string      `json:"name"`
	Files []setupFile `json:"files"`
}

// setupFile is one of them. Path starts at the agent's configuration
// directory. Universal is a symlink to the universal file. MCPServers is all
// that is kept of a file that holds more than a setup: the sign-in state of
// Claude Code is beside its servers. Error is why the file could not be
// read, and then it is left alone where the setup is applied.
type setupFile struct {
	Path       string          `json:"path"`
	Text       string          `json:"text,omitempty"`
	Universal  bool            `json:"universal,omitempty"`
	MCPServers json.RawMessage `json:"mcp_servers,omitempty"`
	Error      string          `json:"error,omitempty"`
}

// skillFilesLimit is the most the files of one skill come to in a setup. A
// git host refuses a file of 100 MB, and the setup is one file.
const skillFilesLimit = 10 << 20

// setup reads the setup of this machine.
func (inv *invocation) setup(ctx context.Context) (setup, error) {
	snap, err := inv.snapshot(ctx)
	if err != nil {
		return setup{}, err
	}
	sets, err := inv.loadSetsFile()
	if err != nil {
		return setup{}, err
	}
	doc := setup{
		SchemaVersion: setupSchemaVersion, Machine: *snap.Machine, Home: inv.dirs.User, Settings: snap.Settings,
		Sets: sets.Sets, Disabled: sets.Disabled, Skills: []setupSkill{}, Agents: []setupAgent{},
	}
	if doc.Disabled == nil {
		doc.Disabled = []home.DisabledSkill{}
	}
	for i := range doc.Settings.Sources {
		doc.Settings.Sources[i].LastFetched = "" // a fetch here changes nothing of the setup
	}
	states, err := inv.skillStates(ctx)
	if err != nil {
		return setup{}, err
	}
	for _, e := range snap.Skills {
		sk := setupSkill{snapshotSkill: e}
		if e.own() || e.Kind == lineage.KindUnmanaged || states[e.Name].State == stateModified {
			if sk.Files, err = readSetupSkill(inv.libraryPath(e.Name)); err != nil {
				inv.out.warn("left " + sanitised(e.Name) + " out of the setup: " + err.Error())
				continue
			}
		}
		doc.Skills = append(doc.Skills, sk)
	}
	for _, sa := range inv.setupAgents() {
		doc.Agents = append(doc.Agents, sa.read())
	}
	return doc, nil
}

// skillStates is every skill of the library as skill list has it, by name.
func (inv *invocation) skillStates(ctx context.Context) (map[string]librarySkillEvent, error) {
	sc, err := inv.skillContext(ctx)
	if err != nil {
		return nil, err
	}
	inventory, err := inv.scan(ctx, "", false)
	if err != nil {
		return nil, err
	}
	states := map[string]librarySkillEvent{}
	for name, lib := range librarySkills(inv.dirs.Library) {
		states[name] = sc.librarySkillEventFor(ctx, inv, inventory, lib, nil)
	}
	return states, nil
}

// readSetupSkill reads the files of the skill folder at dir. What a skill
// never holds, see leftOutOfSkill, is not read.
func readSetupSkill(dir string) ([]setupSkillFile, error) {
	dir, err := filepath.EvalSymlinks(dir)
	if err != nil {
		return nil, err
	}
	var files []setupSkillFile
	size := int64(0)
	err = filepath.WalkDir(dir, func(path string, d fs.DirEntry, err error) error {
		switch {
		case err != nil:
			return err
		case path == dir:
			return nil
		case leftOutOfSkill(d.Name()) && d.IsDir():
			return filepath.SkipDir
		case leftOutOfSkill(d.Name()) || d.IsDir():
			return nil
		}
		rel, err := filepath.Rel(dir, path)
		if err != nil {
			return err
		}
		f := setupSkillFile{Path: filepath.ToSlash(rel)}
		info, err := d.Info()
		if err != nil {
			return err
		}
		switch {
		case d.Type()&fs.ModeSymlink != 0:
			if f.Link, err = os.Readlink(path); err != nil {
				return err
			}
		case d.Type().IsRegular():
			if size += info.Size(); size > skillFilesLimit {
				return fmt.Errorf("its files are larger than %d MB", skillFilesLimit>>20)
			}
			b, err := os.ReadFile(path)
			if err != nil {
				return err
			}
			f.Executable = info.Mode()&0o100 != 0
			if utf8.Valid(b) {
				f.Text = string(b)
			} else {
				f.Data = b
			}
		default:
			return nil
		}
		files = append(files, f)
		return nil
	})
	return files, err
}

// leftOutOfSkill reports whether a file or folder of the name is no part of
// a skill: git's own, and what the system leaves in folders.
func leftOutOfSkill(name string) bool {
	return strings.EqualFold(name, ".git") || home.IsSystemFile(name)
}

// agentSetup is one agent of this machine with the files it is set up with.
type agentSetup struct {
	client scan.Client
	agent  agentconfig.Agent
	mcp    []string // the files that declare its MCP servers and are none of the agent's others
}

// setupAgents are the universal agent and every detected one.
func (inv *invocation) setupAgents() []agentSetup {
	universal, _ := scan.Lookup(scan.UniversalID)
	var out []agentSetup
	for _, c := range append([]scan.Client{universal}, scan.Detect(inv.dirs)...) {
		if slices.ContainsFunc(out, func(sa agentSetup) bool { return sa.client.Slug() == c.Slug() }) {
			continue
		}
		dir := c.ConfigDir(inv.dirs)
		a, ok := agentconfig.For(c.Slug(), dir, inv.dirs)
		if !ok {
			a = agentconfig.Plain(c.Slug(), dir, inv.dirs)
		}
		sa := agentSetup{client: c, agent: a}
		for _, config := range c.MCPConfigs(inv.dirs) {
			// Grok Build reads Cursor's file too, which is Cursor's.
			borrowed := c.Slug() == "grok" && !strings.HasPrefix(config.Path, dir+string(filepath.Separator))
			if !borrowed && !a.Takes(config.Path) && !slices.Contains(sa.mcp, config.Path) {
				sa.mcp = append(sa.mcp, config.Path)
			}
		}
		out = append(out, sa)
	}
	return out
}

// mcpMember is the member of the file at path that holds the MCP servers,
// for a file that holds more than a setup carries: ~/.claude.json has the
// sign-in state and the projects of Claude Code too. "" for any other file.
func (sa agentSetup) mcpMember(path string) string {
	if sa.client.Slug() == "claude-code" && slices.Contains(sa.mcp, path) {
		return "mcpServers"
	}
	return ""
}

// read reads the files of the agent.
func (sa agentSetup) read() setupAgent {
	out := setupAgent{ID: sa.client.Slug(), Name: sa.client.Name(), Files: []setupFile{}}
	for _, path := range slices.Concat(sa.agent.Files(), sa.mcp) {
		f := setupFile{Path: sa.agent.Relative(path)}
		var err error
		var exists bool
		if member := sa.mcpMember(path); member != "" {
			f.MCPServers, err = sa.agent.ReadMember(path, member)
			exists = f.MCPServers != nil
		} else {
			f.Text, exists, f.Universal, err = sa.agent.ReadFile(path)
		}
		switch {
		case err != nil:
			f = setupFile{Path: f.Path, Error: err.Error()}
		case !exists:
			continue
		}
		out.Files = append(out.Files, f)
	}
	return out
}

// takes reports whether path is a file a setup may give the agent: one it is
// set up with, and no other, whatever a setup says.
func (sa agentSetup) takes(path string) bool {
	return slices.Contains(sa.mcp, path) || sa.agent.Takes(path)
}

// marshalSetup is the setup as it is saved and exported.
func marshalSetup(doc setup) ([]byte, error) {
	b, err := json.MarshalIndent(doc, "", "  ")
	if err != nil {
		return nil, fail(exitInternal, err.Error(), "")
	}
	return append(b, '\n'), nil
}

// decodeSetup reads b, the setup origin names, and refuses one agentx would
// not have written.
func decodeSetup(origin string, b []byte) (setup, error) {
	bad := func(why string) error {
		return fail(exitRefused, origin+" is not a setup agentx can apply: "+sanitised(why), "")
	}
	var envelope struct {
		SchemaVersion int `json:"schema_version"`
	}
	if err := json.Unmarshal(b, &envelope); err != nil {
		return setup{}, bad(err.Error())
	}
	if envelope.SchemaVersion != setupSchemaVersion {
		return setup{}, bad(fmt.Sprintf("its schema version is %d, and this agentx reads version %d", envelope.SchemaVersion, setupSchemaVersion))
	}
	doc := setup{Settings: home.DefaultSettings()}
	if err := decodeStrictly(b, &doc); err != nil {
		return setup{}, bad(err.Error())
	}
	home.Normalise(&doc.Settings)
	if err := validSettings(origin, doc.Settings); err != nil {
		return setup{}, err
	}
	if err := validEntries(origin, snapshotSkillsOf(doc)); err != nil {
		return setup{}, err
	}
	for _, sk := range doc.Skills {
		if (sk.own() || sk.Kind == lineage.KindUnmanaged) && len(sk.Files) == 0 {
			return setup{}, bad(sk.Name + " has no files")
		}
		if why := badSkillFiles(sk.Files); why != "" {
			return setup{}, bad(sk.Name + " " + why)
		}
	}
	return doc, nil
}

func snapshotSkillsOf(doc setup) []snapshotSkill {
	out := make([]snapshotSkill, len(doc.Skills))
	for i, sk := range doc.Skills {
		out[i] = sk.snapshotSkill
	}
	return out
}

// badSkillFiles is why the files cannot be written under a skill folder:
// each stays in it, and none lies below another.
func badSkillFiles(files []setupSkillFile) string {
	paths := map[string]bool{}
	for _, f := range files {
		local := filepath.FromSlash(f.Path)
		parts := strings.Split(f.Path, "/")
		if !filepath.IsLocal(local) || filepath.Clean(local) != local || slices.ContainsFunc(parts, leftOutOfSkill) || paths[f.Path] {
			return "holds " + clipped(f.Path) + ", which is no file of a skill"
		}
		paths[f.Path] = true
	}
	for path := range paths {
		for dir := filepath.ToSlash(filepath.Dir(path)); dir != "."; dir = filepath.ToSlash(filepath.Dir(dir)) {
			if paths[dir] {
				return "holds " + clipped(dir) + " as a file and as a folder"
			}
		}
	}
	return ""
}

// movedHome is text with the home directory from, where it names one, as to:
// followed by nothing that would make it part of another name.
func movedHome(text, from, to string) string {
	if from == "" || from == to {
		return text
	}
	named := regexp.MustCompile(regexp.QuoteMeta(from) + `($|[^A-Za-z0-9._-])`)
	return named.ReplaceAllString(text, strings.ReplaceAll(to, "$", "$$")+"$1")
}
