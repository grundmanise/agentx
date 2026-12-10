package scan

import (
	"path/filepath"
	"slices"
	"sort"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
)

// Options is what one scan needs besides the filesystem.
type Options struct {
	Dirs       home.Dirs
	MachineID  string
	Label      string
	InstanceID string
	Project    string              // absolute project root; empty scans user scope only
	Disabled   []string            // configuration ids the user disabled
	Copies     []string            // configuration ids whose new placements are copies
	CopyMode   map[string][]string // skill directory name to the configuration ids holding a copy
	Library    bool                // also list the library's own directories, for an inventory that reports them
	Hashes     *HashCache          // the content hashes of earlier scans; nil reads every skill's files
}

// Inventory is the complete result of one scan of one machine, the
// inventory event without its envelope.
type Inventory struct {
	InstanceID     string          `json:"instance_id"`
	ScanCounter    int             `json:"scan_counter"`
	Machine        Machine         `json:"machine"`                   // id and label from the scan; the rest filled in by the caller
	Settings       Settings        `json:"settings"`                  // filled in by the caller, from the machine settings
	Sources        []Source        `json:"sources"`                   // filled in by the caller, from the machine settings and the store
	UpdatesChecked string          `json:"updates_checked,omitempty"` // filled in by the caller: when an update check last ended well, RFC 3339 in UTC
	Configurations []Configuration `json:"configurations"`
	Skills         []Skill         `json:"skills"`
	Library        []LibraryEntry  `json:"library"`   // filled in by the caller, which reads the lineage
	Installs       []home.Install  `json:"installs"`  // filled in by the caller, as installs.json holds them
	Adoptable      []Adoptable     `json:"adoptable"` // filled in by the caller, from the other tools' install records
	MCPServers     []Server        `json:"mcp_servers"`
	Plugins        []Plugin        `json:"plugins"`
	Edges          []Edge          `json:"edges"`
	Warnings       []string        `json:"warnings"`
}

// Machine is this machine: its id and label, and where agentx keeps its
// files on it, as AGENTX_HOME and AGENTX_LIBRARY resolved them.
type Machine struct {
	ID           string `json:"id"`
	Label        string `json:"label"`
	Derivation   string `json:"derivation"`
	Home         string `json:"home"`
	SettingsFile string `json:"settings_file"`
	Library      string `json:"library"`
}

// Settings are the machine settings no other field of the inventory
// carries: the label is the machine's, the sources are the inventory's
// own, the configuration lists are each configuration's enabled and
// placement, and copy_mode is each library placement's mode.
type Settings struct {
	IgnoreSystemFiles bool   `json:"ignore_system_files"`
	Telemetry         string `json:"telemetry,omitempty"`    // on or off; empty until answered
	AnonymousID       string `json:"anonymous_id,omitempty"` // the id usage data is sent under, while telemetry is on
}

// Source is one source of the machine settings, as source list reports it:
// what its settings entry records and what the store holds of it.
type Source struct {
	ID            string `json:"id"`
	URL           string `json:"url"`
	Alias         string `json:"alias,omitempty"`
	Hub           bool   `json:"hub,omitempty"` // the hub
	Pin           string `json:"pin,omitempty"`
	Access        string `json:"access,omitempty"`         // writable, read-only or unknown; absent on a removal's event, which says only what went
	AccessChecked string `json:"access_checked,omitempty"` // when access was last checked
	DefaultBranch string `json:"default_branch,omitempty"` // the branch the remote's HEAD named at the last look; shown, never followed
	LastFetched   string `json:"last_fetched,omitempty"`
	Added         string `json:"added,omitempty"`  // when the source was first added
	Commit        string `json:"commit,omitempty"` // the fetched commit; absent when the store holds no ref
	Skills        *int   `json:"skills,omitempty"` // how many skills it holds at its commit, absent before a fetch; under the subpath of a listing, how many the listing found; for the hub, its skill branches as its last fetch found them
}

type Configuration struct {
	ID           string `json:"id"`
	Client       string `json:"client"`
	Name         string `json:"name"`
	Path         string `json:"path"`
	Enabled      bool   `json:"enabled"`
	Placement    string `json:"placement"` // what agentx places there: symlink, copy, or library for a client that reads the library or whose skills directory links to it
	ReadsLibrary bool   `json:"reads_library"`
	PhysicalID   string `json:"physical_id"`
	LogicalID    string `json:"logical_id"`
}

type Skill struct {
	PhysicalID  string       `json:"physical_id"`
	LogicalID   string       `json:"logical_id"`
	Name        string       `json:"name"`
	Description string       `json:"description"`
	ContentHash string       `json:"content_hash"`
	Occurrences []Occurrence `json:"occurrences"`
}

// The kinds of an occurrence: what is at its placement path.
const (
	KindSymlink   = "symlink"
	KindCopy      = "copy"
	KindDirectory = "directory"
)

// The placement modes of a configuration: what agentx places into it. A
// configuration copy_configurations lists gets copies, any other a symlink
// to the library, and one whose client reads the library has the library
// entry for its placement.
const (
	PlacementSymlink = "symlink"
	PlacementCopy    = "copy"
	PlacementLibrary = "library"
)

// The scopes of an occurrence: a client's user-scope skills directories,
// or a project's under scan --project.
const (
	ScopeUser    = "user"
	ScopeProject = "project"
)

type Occurrence struct {
	ID            string `json:"id"`
	Configuration string `json:"configuration"`
	Path          string `json:"path"`
	ResolvedPath  string `json:"resolved_path"`
	Kind          string `json:"kind"` // symlink, copy or directory
	Scope         string `json:"scope"`
	Plugin        string `json:"plugin,omitempty"` // the plugin the placement belongs to
	// BuiltIn says the client installed the placement itself: it is in the
	// client's built-in skills directory, or in a plugin the client installed.
	BuiltIn bool `json:"built_in,omitempty"`
	// AlsoAt are the other paths the configuration reaches the same
	// directory through, sorted, as Cursor reaches a library skill through
	// a link to it in ~/.cursor/skills too; the client loads it once.
	AlsoAt []string `json:"also_at,omitempty"`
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
	ForkID          string             `json:"fork_id,omitempty"`          // a hub skill's permanent id, from the commit that created it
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
	Placements      []LibraryPlacement `json:"placements"`
	Universal       []string           `json:"universal"` // every detected universal client, which sees the skill whatever its placements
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
	Mode          string `json:"mode"` // symlink, copy or library
	Kind          string `json:"kind"` // symlink, copy, directory or library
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
}

// HandshakeError is why the last handshake of a declaration failed: this
// scan's, else the one the handshakes file keeps.
type HandshakeError struct {
	Reason  string `json:"reason"` // one of the mcp reasons
	Message string `json:"message"`
	Hint    string `json:"hint"`
	Stored  bool   `json:"-"` // the handshakes file keeps it: no handshake of this scan failed so
}

// Plugin is one plugin bundle installed in one configuration, in one version.
type Plugin struct {
	PhysicalID    string `json:"physical_id"`
	LogicalID     string `json:"logical_id"`
	Name          string `json:"name"`
	Marketplace   string `json:"marketplace"`
	Version       string `json:"version"`
	Configuration string `json:"configuration"`
	Path          string `json:"path"`
	Enabled       *bool  `json:"enabled,omitempty"` // only for a client that records it
	Hooks         []Hook `json:"hooks"`             // the hooks it declares, sorted by event then name
	Icon          string `json:"icon,omitempty"`    // its own icon as a data URL, when its manifest names one inside the plugin
	URL           string `json:"url,omitempty"`     // an http or https URL where it can be seen, when one is known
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
		servers: map[string]*Server{},
		plugins: map[string]bool{},
		seen:    map[string]bool{},
		inventory: Inventory{
			InstanceID:     o.InstanceID,
			ScanCounter:    1,
			Machine:        Machine{ID: o.MachineID, Label: o.Label},
			Sources:        []Source{},
			Configurations: []Configuration{},
			Skills:         []Skill{},
			Library:        []LibraryEntry{},
			Installs:       []home.Install{},
			Adoptable:      []Adoptable{},
			MCPServers:     []Server{},
			Plugins:        []Plugin{},
			Edges:          []Edge{},
		},
	}
	for _, c := range Detect(o.Dirs) {
		dirs := SkillsDirs(c, o.Dirs)
		conf := Configuration{
			ID:           c.Slug(),
			Client:       c.Slug(),
			Name:         c.Name(),
			Path:         c.ConfigDir(o.Dirs),
			Enabled:      !slices.Contains(o.Disabled, c.Slug()),
			Placement:    PlacementSymlink,
			ReadsLibrary: ReadsLibrary(c, o.Dirs),
		}
		switch {
		case conf.ReadsLibrary, LinksToLibrary(c, o.Dirs):
			conf.Placement = PlacementLibrary
		case slices.Contains(o.Copies, conf.ID):
			conf.Placement = PlacementCopy
		}
		conf.PhysicalID = id("configuration", o.MachineID, conf.ID, b.portable(conf.Path))
		conf.LogicalID = conf.PhysicalID
		b.inventory.Configurations = append(b.inventory.Configurations, conf)
		b.inventory.Edges = append(b.inventory.Edges, Edge{From: o.MachineID, To: conf.PhysicalID})
		for _, l := range b.loadedOnce(dirs, o.Dirs.Library) {
			b.later(conf, l.placement, ScopeUser, "", "", false, l.also...)
		}
		if bi, ok := c.(builtInSkills); ok {
			for _, p := range b.skillsIn(bi.BuiltInSkillsDir(o.Dirs)) {
				b.later(conf, p, ScopeUser, "", "", true)
			}
		}
		if o.Project != "" {
			var project []string
			for _, rel := range ProjectSkillsDirs(c) {
				project = append(project, filepath.Join(o.Project, rel))
			}
			for _, l := range b.loadedOnce(project, filepath.Join(o.Project, projectLibrary)) {
				b.later(conf, l.placement, ScopeProject, "", "", false, l.also...)
			}
		}
		for _, cfg := range c.MCPConfigs(o.Dirs) {
			b.addServers(conf, cfg, "", "", nil, false)
		}
		for _, p := range c.Plugins(o.Dirs, b.warn) {
			b.addPlugin(conf, p)
		}
	}
	for _, a := range b.adds {
		skill := b.add(a.conf, a.placement, a.scope, a.plugin, a.builtIn, a.also...)
		if a.pluginID != "" {
			b.edge(a.pluginID, skill.PhysicalID)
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
	nodes     map[string]*Skill  // by content hash
	servers   map[string]*Server // by physical id
	plugins   map[string]bool    // physical ids already recorded
	seen      map[string]bool    // occurrence and edge ids already recorded
	declared  []*declaration
	stored    map[string]home.Handshake // from the handshakes file, by occurrence id (by logical id from an earlier agentx)
	library   []LibrarySkill            // the library's own directories, read only when Options.Library asks
	adds      []pendingAdd              // the placements found, recorded once their skills are hashed
	inventory Inventory
}

// pendingAdd is one placement the scan found, recorded by add once the
// scan has found every skill, so that they are hashed side by side rather
// than one after another.
type pendingAdd struct {
	conf                    Configuration
	placement               placement
	scope, plugin, pluginID string
	builtIn                 bool
	also                    []string
}

// later records a placement for add, and for an edge from the plugin with
// physical id pluginID when it is one's.
func (s *Scan) later(conf Configuration, p placement, scope, plugin, pluginID string, builtIn bool, also ...string) {
	s.adds = append(s.adds, pendingAdd{conf: conf, placement: p, scope: scope, plugin: plugin, pluginID: pluginID, builtIn: builtIn, also: also})
}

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

// add records one placement of a skill inside conf, owned by plugin when
// the placement is inside one, and returns the skill's node.
func (s *Scan) add(conf Configuration, p placement, scope, plugin string, builtIn bool, also ...string) *Skill {
	hash := p.info.hash()
	node, ok := s.nodes[hash]
	if !ok {
		node = &Skill{
			LogicalID:   id("skill", "content", hash),
			Name:        p.info.name,
			Description: p.info.description,
			ContentHash: hash,
		}
		node.PhysicalID = id("skill", node.LogicalID, s.MachineID, hash)
		s.nodes[hash] = node
	}
	occ := Occurrence{
		Configuration: conf.ID,
		Path:          p.path,
		ResolvedPath:  p.resolved,
		Kind:          s.kind(conf, p, scope),
		Scope:         scope,
		Plugin:        plugin,
		BuiltIn:       builtIn,
		AlsoAt:        also,
	}
	occ.ID = id("occurrence", conf.PhysicalID, node.PhysicalID, scope, s.portable(p.path))
	if !s.seen[occ.ID] {
		s.seen[occ.ID] = true
		node.Occurrences = append(node.Occurrences, occ)
	}
	s.edge(conf.PhysicalID, node.PhysicalID)
	return node
}

func (s *Scan) edge(from, to string) {
	if key := from + ">" + to; !s.seen[key] {
		s.seen[key] = true
		s.inventory.Edges = append(s.inventory.Edges, Edge{From: from, To: to})
	}
}

func (s *Scan) kind(conf Configuration, p placement, scope string) string {
	switch {
	case p.symlink:
		return KindSymlink
	case scope == ScopeUser && slices.Contains(s.CopyMode[filepath.Base(p.path)], conf.ID):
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
