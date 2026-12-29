package scan

import (
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/agentconfig"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
)

// Options is what one scan needs besides the filesystem.
type Options struct {
	Dirs       home.Dirs
	MachineID  string
	Label      string
	InstanceID string
	Project    string              // absolute project root; empty scans user scope only
	Copies     []string            // configuration ids whose new placements are copies
	CopyMode   map[string][]string // skill directory name to the configuration ids holding a copy
	Origins    map[string]Origin   // library skill name to where it comes from, for the managed skills and the hub skills
	Library    bool                // also list the library's own directories, for an inventory that reports them
	Hashes     *HashCache          // the content hashes of earlier scans; nil reads every skill's files
}

// Inventory is the complete result of one scan of one machine, the
// inventory event without its envelope.
type Inventory struct {
	InstanceID     string          `json:"instance_id"`
	ScanCounter    int             `json:"scan_counter"`
	Machine        Machine         `json:"machine"`                   // id, label and library from the scan; the rest filled in by the caller
	Settings       Settings        `json:"settings"`                  // filled in by the caller, from the machine settings
	Sources        []Source        `json:"sources"`                   // filled in by the caller, from the machine settings and the store
	UpdatesChecked string          `json:"updates_checked,omitempty"` // filled in by the caller: when an update check last ended well, RFC 3339 in UTC
	Configurations []Configuration `json:"configurations"`
	Skills         []Skill         `json:"skills"`
	Library        []LibraryEntry  `json:"library"`   // filled in by the caller, which reads the lineage
	Installs       []home.Install  `json:"installs"`  // filled in by the caller, as installs.json holds them
	Arrivals       []home.Arrival  `json:"arrivals"`  // filled in by the caller, as arrivals.json holds them
	Sets           []Set           `json:"sets"`      // filled in by the caller, from sets.json
	Adoptable      []Adoptable     `json:"adoptable"` // filled in by the caller, from the other tools' install records
	MCPServers     []Server        `json:"mcp_servers"`
	Plugins        []Plugin        `json:"plugins"`
	Edges          []Edge          `json:"edges"`
	Warnings       []string        `json:"warnings"`

	joined *joined
}

// Machine is this machine: its id and label, and where agentx keeps its
// files on it, as AGENTX_HOME resolved them, and the Universal
// configuration's skills directory.
type Machine struct {
	ID           string `json:"id"`
	Label        string `json:"label"`
	Derivation   string `json:"derivation"`
	Home         string `json:"home"`
	SettingsFile string `json:"settings_file"`
	Library      string `json:"library"`
	Universal    string `json:"universal"`
}

// Settings are the machine settings no other field of the inventory
// carries: the label is the machine's, the sources are the inventory's
// own, copy_configurations is each configuration's placement, and copy_mode is each library placement's mode.
type Settings struct {
	IgnoreSystemFiles bool   `json:"ignore_system_files"`
	SkillsFolder      string `json:"skills_folder,omitempty"` // the default skills folder, absent while it is the library
	Telemetry         string `json:"telemetry,omitempty"`     // on or off; empty until answered
	AnonymousID       string `json:"anonymous_id,omitempty"`  // the id usage data is sent under, while telemetry is on
}

// Source is one source of the machine settings, as source list reports it:
// what its settings entry records and what the store holds of it.
type Source struct {
	ID            string `json:"id"`
	URL           string `json:"url"`
	Address       string `json:"address,omitempty"` // what git fetches from and pushes to, absent when it is the canonical URL
	Alias         string `json:"alias,omitempty"`
	Hub           bool   `json:"hub,omitempty"`     // the hub
	Default       bool   `json:"default,omitempty"` // the source a first publish goes to unless it names another
	Pin           string `json:"pin,omitempty"`
	Access        string `json:"access,omitempty"`         // writable, read-only or unknown; absent on a removal's event, which says only what went
	AccessChecked string `json:"access_checked,omitempty"` // when access was last checked
	DefaultBranch string `json:"default_branch,omitempty"` // the branch the remote's HEAD named at the last look; shown, never followed
	LastFetched   string `json:"last_fetched,omitempty"`
	Added         string `json:"added,omitempty"`  // when the source was first added
	Commit        string `json:"commit,omitempty"` // the fetched commit; absent when the store holds no ref
	Skills        *int   `json:"skills,omitempty"` // how many skills it holds at its commit, absent before a fetch; under the subpath of a listing, how many the listing found; for the hub, its skill branches as its last fetch found them
}

// Configuration is one agent configuration on this machine, named by its
// agent's id, which is unique within a scan: the edges to its servers and
// the occurrences of its servers name it by that id. The skill and plugin
// folders its agent reads are what join it to the occurrences of skills
// and plugins, which name no configuration.
type Configuration struct {
	ID             string          `json:"id"`
	Client         string          `json:"client"`
	Name           string          `json:"name"`
	Path           string          `json:"path"`
	Placement      string          `json:"placement"` // what agentx places there: symlink, copy, or universal for a client that reads Universal's skills directory or whose skills directory links to it
	ReadsUniversal bool            `json:"reads_universal"`
	SkillDirs      []string        `json:"skill_dirs"`      // the skill directories its agent reads, absolute and sorted: its own, Universal's when it reads it, its built-in skills directory, and a project's under scan --project
	PluginDirs     []string        `json:"plugin_dirs"`     // the plugin folders its agent reads, absolute and sorted: the folder of each plugin its client installed or finds
	EnabledPlugins map[string]bool `json:"enabled_plugins"` // by plugin logical id, whether its client records the plugin as turned on or off; a plugin it records neither for is absent
	Files          *AgentFiles     `json:"files"`           // the agent's own files; null for a client whose files agentx does not know, and in a scan without --json
}

// AgentFiles is what an agent client is set up with, in its own files.
type AgentFiles struct {
	agentconfig.Facts
	LastChange *AgentChange `json:"last_change"` // the last one agentx recorded; null for none
}

// AgentChange is when an agent's files changed, and who changed an option.
type AgentChange struct {
	At string `json:"at"`           // RFC 3339 in UTC
	By string `json:"by,omitempty"` // you or outside; absent for an instructions file
}

// ReadsPlugin reports whether the agent reads the plugin folder at path.
func (c Configuration) ReadsPlugin(path string) bool { return slices.Contains(c.PluginDirs, path) }

// PluginOff reports whether the client records the plugin as turned off.
func (c Configuration) PluginOff(logical string) bool {
	on, ok := c.EnabledPlugins[logical]
	return ok && !on
}

// Skill is one skill on this machine, named by its origin and its name:
// every path the scan found it at is one of its occurrences, and every
// content hash found there one of its versions. Its identity holds no
// version and no path, so an edit or a move leaves it the same skill;
// telling versions apart is for a view.
type Skill struct {
	PhysicalID  string            `json:"physical_id"`
	LogicalID   string            `json:"logical_id"`
	Name        string            `json:"name"` // the name in its logical id: the skill's directory name, or its name in its source
	Origin      SkillOrigin       `json:"origin"`
	Versions    []SkillVersion    `json:"versions"`    // one per content hash its occurrences hold, sorted by content hash
	Occurrences []SkillOccurrence `json:"occurrences"` // sorted by id
}

// The kinds of a skill's origin.
const (
	OriginSource  = "source"  // a skill of a shared source, installed into the library
	OriginHub     = "hub"     // a hub skill
	OriginPlugin  = "plugin"  // a plugin's skill
	OriginAgent   = "agent"   // a skill an agent client installed itself, in its built-in skills directory
	OriginMachine = "machine" // every other skill, this machine's own
)

// SkillOrigin is where a skill comes from, the first part of its logical id.
type SkillOrigin struct {
	Kind          string `json:"kind"`                    // source, hub, plugin, agent or machine
	Source        string `json:"source,omitempty"`        // the canonical URL, for a skill of a source
	Plugin        string `json:"plugin,omitempty"`        // the plugin's logical id, for a plugin's skill
	Configuration string `json:"configuration,omitempty"` // the configuration whose agent installed it, for an agent's skill
}

// SkillVersion is one content version of a skill found on this machine.
type SkillVersion struct {
	ContentHash string `json:"content_hash"`
	Description string `json:"description"`    // what its SKILL.md frontmatter says
	Name        string `json:"name,omitempty"` // the name its SKILL.md frontmatter gives, absent when it gives none
}

// Origin is where a library skill comes from, as its lineage says: what the
// scan names the library entry, every symlink that resolves to it and every
// copy agentx keeps of it by.
type Origin struct {
	Kind   string // OriginSource or OriginHub
	Source string // the canonical URL, for OriginSource
	Name   string // its name in its source, or the hub skill's name
}

// The kinds of a skill occurrence or a library placement: what is at its
// path.
const (
	KindSymlink   = "symlink"
	KindCopy      = "copy"
	KindDirectory = "directory"
)

// The placement modes of a configuration: what agentx places into it. A
// configuration copy_configurations lists gets copies, any other a symlink
// to the library, and one whose client reads Universal's skills directory,
// or whose own links to it, has Universal's placement for its own.
const (
	PlacementSymlink   = "symlink"
	PlacementCopy      = "copy"
	PlacementUniversal = "universal"
)

// SkillOccurrence is one path on this machine where a skill is. It names
// no configuration: which agents see it follows from the skill directories
// each configuration reads, see Inventory.Sightings.
type SkillOccurrence struct {
	ID           string `json:"id"`
	Path         string `json:"path"`
	ResolvedPath string `json:"resolved_path"`
	Kind         string `json:"kind"` // symlink, copy or directory
	ContentHash  string `json:"content_hash"`
}

// LibraryEntry is one skill directory of the library as agentx reports it:
// what it is called, what agentx knows it as, where it came from, how it
// stands against the version it came from and where it is seen from. It is
// what the library_skill event carries and what an inventory lists under
// library, one shape in both, so that the desktop app reading inventories and
// a script reading skill list are told the same thing about a skill. A skill
// node is something else: one content version found anywhere on the
// machine, which knows nothing of lineage.
type LibraryEntry struct {
	Name            string             `json:"name"`
	Kind            string             `json:"kind"`                       // managed or unmanaged
	Source          string             `json:"source,omitempty"`           // the canonical URL of the source it is published to
	Subpath         *string            `json:"subpath,omitempty"`          // the directory in the source, "" for its root
	Upstream        string             `json:"upstream,omitempty"`         // the canonical URL a forked skill came from
	UpstreamSubpath *string            `json:"upstream_subpath,omitempty"` // the directory in the upstream, "" for its root
	SourceHash      string             `json:"source_hash,omitempty"`      // the content hash of the base version
	ContentHash     string             `json:"content_hash"`               // what the library holds now
	State           string             `json:"state,omitempty"`            // current or modified, for a managed skill whose directory is its checkout
	Drift           []string           `json:"drift,omitempty"`            // the drift states beside state, for a managed skill
	Candidate       *LibraryCandidate  `json:"candidate,omitempty"`        // the update the last check found, from its source or its upstream
	HubAhead        *LibraryHubAhead   `json:"hub_ahead,omitempty"`        // what another machine published to the hub that a fork's branch lacks
	PendingMerge    bool               `json:"pending_merge,omitempty"`    // an update left a merge pending, read from <agentx home>/merges/<name>
	SkillFolder     string             `json:"skill_folder,omitempty"`     // the skill's folder as its library entry names it: the absolute path the entry is a symlink to, or, for a hub skill, the entry itself; while folder_missing, the path it expected
	FolderMissing   bool               `json:"folder_missing,omitempty"`   // the folder the library entry is a symlink to is gone, or, for a hub skill, the entry itself
	Placements      []LibraryPlacement `json:"placements"`
}

// Set is one of the user's sets of skills: its skills by logical id, one
// that is no longer on this machine included, in the order they were added.
type Set struct {
	Name   string   `json:"name"`
	Color  string   `json:"color"`
	Skills []string `json:"skills"`
}

// Adoptable is what one other tool installed on this machine from one
// source, as agentx skill import judges that tool's install records: the
// skills it can adopt, the ones agentx manages already and the ones it
// cannot adopt. They are facts only: matching a name to a library entry or
// to a skill node is the reader's.
type Adoptable struct {
	Tool    string            `json:"tool"`              // the tool whose records name them: vercel or skillshare
	Source  string            `json:"source,omitempty"`  // the canonical URL of the source the records name; absent for the records that name none agentx can install from
	Skills  []string          `json:"skills"`            // the names of the skills an import can adopt, sorted
	Managed []string          `json:"managed,omitempty"` // the names of the skills agentx manages already, sorted
	Refused []RefusedAdoption `json:"refused,omitempty"` // the skills an import cannot adopt, sorted by name
	As      map[string]string `json:"as,omitempty"`      // by the name of a skill above, the name an import gives it, the one its SKILL.md gives, when the tool named it otherwise
}

// RefusedAdoption is one skill another tool installed that agentx skill
// import cannot adopt.
type RefusedAdoption struct {
	Name   string `json:"name"`
	Reason string `json:"reason"`         // what is in the way, as a code
	Path   string `json:"path,omitempty"` // the path the reason is about, when it is not the skill's library path: the folder a symlink leads to, the tool's folder, the folder with the name, the .git
	Link   string `json:"link,omitempty"` // the symlink, for one that is not at the skill's library path
}

// LibraryCandidate is the update the last update check found for a managed
// skill or a fork: the newer upstream version its candidate ref pins, by
// the content hash that version's import commit records.
type LibraryCandidate struct {
	ContentHash string `json:"content_hash"`
}

// LibraryHubAhead is what the hub holds of a fork that its branch here
// lacks, as the last fetch of the hub left its remote-tracking branch: the
// commits another machine published, which the hub step of the fork's
// update takes in. Commit is that branch's tip, and Time its committer
// time, when the other machine recorded it.
type LibraryHubAhead struct {
	Commit string `json:"commit"`
	Time   string `json:"time,omitempty"` // RFC 3339 in UTC
}

// LibraryPlacement is one way a configuration sees a library skill: mode is
// what agentx keeps for it, kind is what is on disk now.
type LibraryPlacement struct {
	Configuration string `json:"configuration"`
	Path          string `json:"path"`
	Mode          string `json:"mode"` // symlink, copy or universal
	Kind          string `json:"kind"` // symlink, copy, directory or universal
}

// Server is one MCP server on this machine, whatever it exposed: the same
// server declared in several configurations is one node with several
// occurrences, and what each declaration answered with is one of its
// versions. The node's identity does not depend on a version, so it stays
// the same when the server changes; telling versions apart is for a view.
type Server struct {
	PhysicalID  string             `json:"physical_id"`
	LogicalID   string             `json:"logical_id"`
	Name        string             `json:"name"`
	Versions    []ServerVersion    `json:"versions"` // one per signature a declaration answered with, sorted by signature
	Occurrences []ServerOccurrence `json:"occurrences"`
}

// ServerVersion is one signature a server answered a handshake with, and
// what it exposed then.
type ServerVersion struct {
	Signature   string      `json:"signature"`
	SignatureAt string      `json:"signature_at"`    // when it was last taken, RFC 3339
	Tools       []home.Tool `json:"tools,omitempty"` // what the server exposed, sorted by kind then name
}

// ServerOccurrence is one declaration of a server in one configuration file.
// Environment and header values are never recorded, only their names.
type ServerOccurrence struct {
	ID            string          `json:"id"`
	Name          string          `json:"name"` // the key it is declared under
	Configuration string          `json:"configuration"`
	ConfigFile    string          `json:"config_file"`
	Command       string          `json:"command"`
	Args          []string        `json:"args"`
	EnvKeys       []string        `json:"env_keys"`
	URL           string          `json:"url"`
	HeaderKeys    []string        `json:"header_keys"`
	Transport     string          `json:"transport"`
	Signature     string          `json:"signature"` // the version this declaration answered with, or NoSignature
	Handshake     bool            `json:"handshake"` // whether this scan handshook the server
	HandshakeErr  *HandshakeError `json:"handshake_error,omitempty"`
	Plugin        string          `json:"plugin,omitempty"`
	Enabled       *bool           `json:"enabled,omitempty"` // false only when the client records the server as turned off
	Secret        bool            `json:"secret,omitempty"`  // the command, its arguments or the URL holds a credential
}

// HandshakeError is why the last handshake of a declaration failed: this
// scan's, else the one the handshakes file keeps.
type HandshakeError struct {
	Reason  string `json:"reason"` // one of the mcp reasons
	Message string `json:"message"`
	Hint    string `json:"hint"`
	Stored  bool   `json:"-"` // the handshakes file keeps it: no handshake of this scan failed so
}

// Plugin is one plugin on this machine, whatever its versions: the same
// plugin installed in several folders, by several clients or in several
// versions, is one node with one occurrence per folder. Its identity holds
// no version and no configuration, so an update or a second install leaves
// it the same plugin; telling installs apart is for a view.
type Plugin struct {
	PhysicalID  string             `json:"physical_id"`
	LogicalID   string             `json:"logical_id"`
	Name        string             `json:"name"`
	Marketplace string             `json:"marketplace"`
	BuiltIn     bool               `json:"built_in,omitempty"` // the client installs it itself: it comes from a marketplace the client ships
	Occurrences []PluginOccurrence `json:"occurrences"`        // sorted by id
}

// PluginOccurrence is one folder on this machine where a plugin is
// installed: its version there and what the files there declare. It names
// no configuration: which agents read it follows from the plugin folders
// each configuration reads, see Inventory.PluginReaders.
type PluginOccurrence struct {
	ID      string `json:"id"`
	Path    string `json:"path"`
	Version string `json:"version"`
	Hooks   []Hook `json:"hooks"`          // the hooks it declares, sorted by event then name
	Icon    string `json:"icon,omitempty"` // its own icon as a data URL, when its manifest names one inside the plugin
	URL     string `json:"url,omitempty"`  // an http or https URL where it can be seen, when one is known
}

type Edge struct {
	From string `json:"from"`
	To   string `json:"to"`
}

// Read performs the local reads of one scan under the caller's shared lock.
// Nothing is written; what cannot be read becomes a warning. Handshake the
// declared servers outside the lock, then compose with Inventory.
func Read(o Options) *Scan {
	b := &Scan{
		Options: o,
		scanner: newScanner(o.Hashes),
		nodes:   map[string]*Skill{},
		placed:  map[string]bool{},
		servers: map[string]*Server{},
		plugins: map[string]*Plugin{},
		seen:    map[string]bool{},
		inventory: Inventory{
			joined:         &joined{},
			InstanceID:     o.InstanceID,
			ScanCounter:    1,
			Machine:        Machine{ID: o.MachineID, Label: o.Label, Library: o.Dirs.Library, Universal: o.Dirs.Universal},
			Sources:        []Source{},
			Configurations: []Configuration{},
			Skills:         []Skill{},
			Library:        []LibraryEntry{},
			Installs:       []home.Install{},
			Arrivals:       []home.Arrival{},
			Sets:           []Set{},
			Adoptable:      []Adoptable{},
			MCPServers:     []Server{},
			Plugins:        []Plugin{},
			Edges:          []Edge{},
		},
	}
	for _, c := range Detect(o.Dirs) {
		dirs := SkillsDirs(c, o.Dirs)
		conf := Configuration{
			ID:             c.Slug(),
			Client:         c.Slug(),
			Name:           c.Name(),
			Path:           c.ConfigDir(o.Dirs),
			Placement:      PlacementSymlink,
			ReadsUniversal: ReadsUniversal(c, o.Dirs),
		}
		switch {
		case conf.ReadsUniversal, LinksToUniversal(c, o.Dirs):
			conf.Placement = PlacementUniversal
		case slices.Contains(o.Copies, conf.ID):
			conf.Placement = PlacementCopy
		}
		for _, dir := range dirs {
			inUniversal := dir == o.Dirs.Universal || sameDirectory(dir, o.Dirs.Universal)
			for _, p := range b.skillsIn(dir) {
				b.later(pendingAdd{conf: conf, found: p, user: true, universal: inUniversal})
			}
		}
		conf.SkillDirs = slices.Clone(dirs)
		if bi, ok := c.(builtInSkills); ok {
			dir := bi.BuiltInSkillsDir(o.Dirs)
			conf.SkillDirs = append(conf.SkillDirs, dir)
			for _, p := range b.skillsIn(dir) {
				b.later(pendingAdd{conf: conf, found: p, user: true, builtIn: true})
			}
		}
		if o.Project != "" {
			for _, rel := range ProjectSkillsDirs(c) {
				dir := filepath.Join(o.Project, rel)
				conf.SkillDirs = append(conf.SkillDirs, dir)
				for _, p := range b.skillsIn(dir) {
					b.later(pendingAdd{conf: conf, found: p})
				}
			}
		}
		slices.Sort(conf.SkillDirs)
		conf.SkillDirs = slices.Compact(conf.SkillDirs)
		plugins := c.Plugins(o.Dirs, b.warn)
		conf.PluginDirs, conf.EnabledPlugins = []string{}, map[string]bool{}
		for _, p := range plugins {
			conf.PluginDirs = append(conf.PluginDirs, p.Path)
			if p.Enabled != nil {
				conf.EnabledPlugins[pluginLogicalID(p)] = *p.Enabled
			}
		}
		slices.Sort(conf.PluginDirs)
		conf.PluginDirs = slices.Compact(conf.PluginDirs)
		b.inventory.Configurations = append(b.inventory.Configurations, conf)
		b.inventory.Edges = append(b.inventory.Edges, Edge{From: o.MachineID, To: conf.ID})
		for _, cfg := range c.MCPConfigs(o.Dirs) {
			b.addServers(conf, cfg, "", "", nil, false)
		}
		for _, p := range plugins {
			b.addPlugin(conf, p)
		}
	}
	// The library's own directories are where its skills are, whether or
	// not any agent sees them: an occurrence no configuration reads.
	for _, p := range b.skillsIn(o.Dirs.Library) {
		b.later(pendingAdd{found: p, user: true})
	}
	for _, a := range b.adds {
		skill := b.add(a)
		if a.plugin != nil {
			b.edge(a.plugin.PhysicalID, skill.PhysicalID)
		}
	}
	b.adds = nil
	if o.Library {
		b.library = b.librarySkills(o.Dirs.Library)
	}
	var err error
	if b.stored, err = home.LoadHandshakes(o.Dirs.Home); err != nil {
		b.warn(err.Error() + ", ignored")
	}
	return b
}

// Scan is one scan between its local reads and its inventory.
type Scan struct {
	Options
	*scanner
	nodes     map[string]*Skill  // by physical id
	placed    map[string]bool    // skill occurrence ids already recorded
	libraryAt map[string]string  // the library's skill names by the real path of each, read once add needs them
	servers   map[string]*Server // by physical id
	plugins   map[string]*Plugin // by physical id
	seen      map[string]bool    // server and plugin occurrence ids and edges already recorded
	declared  []*declaration
	stored    map[string]home.Handshake // from the handshakes file, by occurrence id (by logical id from an earlier agentx)
	library   []LibrarySkill            // the library's own directories, read only when Options.Library asks
	adds      []pendingAdd              // the skill occurrences found, recorded once their skills are hashed
	inventory Inventory
}

// pendingAdd is one skill occurrence the scan found, recorded by add once the
// scan has found every skill, so that they are hashed side by side rather
// than one after another.
type pendingAdd struct {
	conf      Configuration // the configuration whose skill directory, or whose plugin, holds it
	found     occurrence
	user      bool    // in a user-scope skill directory of conf, not a project's
	builtIn   bool    // in the built-in skills directory of conf
	universal bool    // in Universal's skills directory, directly or through a link to it
	plugin    *Plugin // the plugin that holds it, for an edge from the plugin
}

// later records a skill occurrence for add.
func (s *Scan) later(a pendingAdd) { s.adds = append(s.adds, a) }

// Library is the skills the library held when Read ran, sorted by name, or
// nothing when Options.Library did not ask for them. They are read by the
// scan's own reads, under the lock Read runs under and through the same
// cache: a library a client reads directly is listed once and each of its
// skills hashed once, however many times the scan comes across it, and what
// could not be read in it is one of the scan's warnings.
func (s *Scan) Library() []LibrarySkill { return s.library }

// Warn adds a warning of the caller's own to the inventory, for something it
// reads beside the scan, under the same lock, and could not. It is sorted in
// with the scan's own warnings when Inventory composes them and, like them,
// never fails the scan.
func (s *Scan) Warn(message string) { s.warn(message) }

// Inventory composes the inventory, once per Scan, and returns it with the
// handshakes this scan took, those that failed among them, by occurrence
// id, for the handshakes file.
func (s *Scan) Inventory() (Inventory, map[string]home.Handshake) {
	fresh := s.composeServers()
	return s.finish(), fresh
}

// add records one occurrence of a skill and returns the skill's node.
func (s *Scan) add(a pendingAdd) *Skill {
	p := a.found
	hash := p.info.hash()
	kind := s.kind(a)
	logical, name, origin := s.origin(a, kind)
	physical := id("skill", logical, s.MachineID)
	node, ok := s.nodes[physical]
	if !ok {
		node = &Skill{PhysicalID: physical, LogicalID: logical, Name: name, Origin: origin}
		s.nodes[physical] = node
	}
	if !slices.ContainsFunc(node.Versions, func(v SkillVersion) bool { return v.ContentHash == hash }) {
		node.Versions = append(node.Versions, SkillVersion{ContentHash: hash, Description: p.info.description, Name: p.info.fileName})
	}
	occurrenceID := id("occurrence", physical, s.portable(p.path))
	if !s.placed[occurrenceID] {
		s.placed[occurrenceID] = true
		node.Occurrences = append(node.Occurrences, SkillOccurrence{ID: occurrenceID, Path: p.path, ResolvedPath: p.resolved, Kind: kind, ContentHash: hash})
	} else if i := slices.IndexFunc(node.Occurrences, func(at SkillOccurrence) bool { return at.ID == occurrenceID }); kind == KindCopy && i >= 0 {
		node.Occurrences[i].Kind = kind
	}
	return node
}

// SourceSkillID is the logical id of the skill whose directory in the shared
// source with the canonical URL url is named dir.
func SourceSkillID(url, dir string) string { return id("skill", OriginSource, url, dir) }

// HubSkillID is the logical id of the hub skill called name.
func HubSkillID(name string) string { return id("skill", OriginHub, name) }

// MachineSkillID is the logical id of the machine's own skill whose
// directory is named dir, on the machine with the id machine.
func MachineSkillID(machine, dir string) string { return id("skill", OriginMachine, machine, dir) }

// LocalPluginSkillID is the logical id of the skill whose directory is named
// dir in the plugin with the logical id plugin, which comes from no
// marketplace, on the machine with the id machine.
func LocalPluginSkillID(machine, plugin, dir string) string {
	return id("skill", OriginPlugin, plugin, dir, machine)
}

// origin is the logical id of the skill at an occurrence, the name in it and
// where the skill comes from: a plugin's skill by the plugin, a skill in an
// agent's built-in skills directory by the agent, a library skill by what
// its lineage says, and every other skill by this machine, each with the
// skill's directory name.
func (s *Scan) origin(a pendingAdd, kind string) (logical, name string, origin SkillOrigin) {
	name = filepath.Base(a.found.path)
	switch {
	case a.plugin != nil:
		origin = SkillOrigin{Kind: OriginPlugin, Plugin: a.plugin.LogicalID}
		if a.plugin.Marketplace == "" {
			return LocalPluginSkillID(s.MachineID, a.plugin.LogicalID, name), name, origin
		}
		return id("skill", OriginPlugin, a.plugin.LogicalID, name), name, origin
	case a.builtIn:
		return id("skill", OriginAgent, a.conf.ID, name), name, SkillOrigin{Kind: OriginAgent, Configuration: a.conf.ID}
	}
	if lib, ok := s.librarySkill(a.found, kind); ok {
		name = lib
		switch o := s.Origins[lib]; o.Kind {
		case OriginSource:
			return SourceSkillID(o.Source, o.Name), o.Name, SkillOrigin{Kind: OriginSource, Source: o.Source}
		case OriginHub:
			return HubSkillID(o.Name), o.Name, SkillOrigin{Kind: OriginHub}
		}
	}
	return MachineSkillID(s.MachineID, name), name, SkillOrigin{Kind: OriginMachine}
}

// librarySkill is the name of the library skill an occurrence is: the
// library entry itself, a path that resolves to it, or a copy agentx keeps
// of it.
func (s *Scan) librarySkill(p occurrence, kind string) (string, bool) {
	if kind == KindCopy {
		return filepath.Base(p.path), true
	}
	if s.libraryAt == nil {
		s.libraryAt = map[string]string{}
		entries, err := os.ReadDir(s.Dirs.Library)
		if err != nil {
			entries = nil
		}
		for _, e := range entries {
			if strings.HasPrefix(e.Name(), ".") {
				continue
			}
			if real := s.realPath(filepath.Join(s.Dirs.Library, e.Name())); real != "" {
				s.libraryAt[real] = e.Name()
			}
		}
	}
	name, ok := s.libraryAt[p.resolved]
	return name, ok
}

func (s *Scan) edge(from, to string) {
	if key := from + ">" + to; !s.seen[key] {
		s.seen[key] = true
		s.inventory.Edges = append(s.inventory.Edges, Edge{From: from, To: to})
	}
}

// kind is what an occurrence is: a symlink, a copy copy_mode records, or a
// directory. A copy in Universal's skills directory is Universal's, whichever
// configuration sees it there.
func (s *Scan) kind(a pendingAdd) string {
	holder := a.conf.ID
	if a.universal {
		holder = UniversalID
	}
	switch {
	case a.found.symlink:
		return KindSymlink
	case a.user && !a.builtIn && slices.Contains(s.CopyMode[filepath.Base(a.found.path)], holder):
		return KindCopy
	}
	return KindDirectory
}

// portable replaces the user's HOME with ~ so an identity does not depend
// on where the home directory is.
func (s *Scan) portable(path string) string {
	if path == s.Dirs.User {
		return "~"
	}
	if rest, ok := strings.CutPrefix(path, s.Dirs.User+string(filepath.Separator)); ok {
		return "~/" + filepath.ToSlash(rest)
	}
	return path
}

// finish orders everything so two scans of one machine are byte-identical.
func (s *Scan) finish() Inventory {
	for _, node := range s.nodes {
		sort.Slice(node.Occurrences, func(i, j int) bool { return node.Occurrences[i].ID < node.Occurrences[j].ID })
		sort.Slice(node.Versions, func(i, j int) bool { return node.Versions[i].ContentHash < node.Versions[j].ContentHash })
		s.inventory.Skills = append(s.inventory.Skills, *node)
	}
	sort.Slice(s.inventory.Skills, func(i, j int) bool { return s.inventory.Skills[i].PhysicalID < s.inventory.Skills[j].PhysicalID })
	for _, node := range s.servers {
		sort.Slice(node.Occurrences, func(i, j int) bool { return node.Occurrences[i].ID < node.Occurrences[j].ID })
		sort.Slice(node.Versions, func(i, j int) bool { return node.Versions[i].Signature < node.Versions[j].Signature })
		s.inventory.MCPServers = append(s.inventory.MCPServers, *node)
	}
	sort.Slice(s.inventory.MCPServers, func(i, j int) bool {
		return s.inventory.MCPServers[i].PhysicalID < s.inventory.MCPServers[j].PhysicalID
	})
	for _, node := range s.plugins {
		sort.Slice(node.Occurrences, func(i, j int) bool { return node.Occurrences[i].ID < node.Occurrences[j].ID })
		s.inventory.Plugins = append(s.inventory.Plugins, *node)
	}
	sort.Slice(s.inventory.Plugins, func(i, j int) bool { return s.inventory.Plugins[i].PhysicalID < s.inventory.Plugins[j].PhysicalID })
	sort.Slice(s.inventory.Edges, func(i, j int) bool {
		if s.inventory.Edges[i].From != s.inventory.Edges[j].From {
			return s.inventory.Edges[i].From < s.inventory.Edges[j].From
		}
		return s.inventory.Edges[i].To < s.inventory.Edges[j].To
	})
	s.inventory.Warnings = s.sortedWarnings()
	return s.inventory
}
