package cli

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/spf13/cobra"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/mcp"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
)

type inventoryEvent struct {
	event
	scan.Inventory
}

func newScanCommand(inv *invocation) *cobra.Command {
	var project, configuration string
	var handshake bool
	cmd := &cobra.Command{
		Use:         "scan",
		Short:       "Inventory the clients, their skills, MCP servers and plugins",
		Annotations: map[string]string{annotationSection: "diagnostics"},
		Args:        cobra.NoArgs,
		Example: examples(
			"agentx scan", "inventory every client on this machine",
			"agentx scan --project .", "also the project-scope skills under this directory",
			"agentx scan --handshake", "also connect to each MCP server and record its tools",
			"agentx scan --json", "the inventory as JSON events, for a script",
		),
		RunE: func(cmd *cobra.Command, args []string) error {
			inv.testPanic()
			if configuration != "" {
				if err := inv.detectedConfiguration(configuration); err != nil {
					return err
				}
			}
			inventory, err := inv.inventory(cmd.Context(), project, handshake)
			if err != nil {
				return err
			}
			inv.out.emit(inventoryEvent{event: newEvent("inventory"), Inventory: inventory})
			if inv.out.json {
				return nil
			}
			inv.printInventory(inventory, project)
			return inv.offerTelemetry(cmd.Context(), cmd.InOrStdin())
		},
	}
	cmd.Flags().StringVar(&project, "project", "", "also inventory the project-scope skills under this directory, read-only")
	cmd.Flags().StringVar(&configuration, "configuration", "", "the configuration that changed; the whole machine is scanned regardless")
	cmd.Flags().BoolVar(&handshake, "handshake", false, "start or connect to every MCP server and record the tools, prompts and resources it exposes")
	return cmd
}

// handshakeTimeout is the budget per server: ten seconds, or
// AGENTX_HANDSHAKE_TIMEOUT, a duration such as 500ms, for tests and diagnosis.
const handshakeTimeout = 10 * time.Second

// scan inventories the machine under the shared lock, waiting for a mutation
// in progress until it ends or ctx is done, then, with
// handshake, connects to every declared server outside the lock and stores
// what each exposed. The machine id is read first: storing a random one takes
// the exclusive lock. An unfinished mutation journal found under the shared
// lock is recovered under the exclusive one, and the reads start over: no
// inventory is composed from half-applied state.
//
// Its inventory lists no library: it is the scan a command runs for the
// placements it reports, after its own change for a mutation such as skill
// add or skill remove, and on its own for a read-only command such as skill
// list or export. Each of those commands takes the lineage it needs itself,
// once, if it needs any. The inventory a scan or serve emits is inventory's,
// which lists the library too.
func (inv *invocation) scan(ctx context.Context, project string, handshake bool) (scan.Inventory, error) {
	return inv.scanMachine(ctx, project, handshake, false, false)
}

// inventory is the scan that is emitted, by agentx scan and by
// every scan of agentx serve: the scan above, with the library listed as
// agentx skill list lists it and the installs as installs.json holds
// them. The lineage it takes is read under the same
// shared lock as the settings and the filesystem, in one for-each-ref, so an
// inventory never pairs a library directory with lineage from either side
// of a mutation; and an inventory carries drift, which the desktop app takes
// from the inventory alone.
//
// The library's directories are read either way, so that a scan warns
// about the same library directories with and without --json. Its lineage
// is read only for an inventory emitted as JSON, the one output that lists
// the entries: without --json nothing prints them, so a text scan runs no
// git for them and cannot fail on the store.
//
// A store git cannot read costs the inventory its library and
// nothing else. The library is listed empty and one warning carries git's
// error and sends the reader to agentx doctor and to the store it
// names, while the configurations, the skills, the servers and the plugins
// the scan read stand: neither agentx scan nor a serve reads the home
// repo for any of them, and a serve whose every scan failed on it would
// leave the desktop app with no inventory at all. The warning names the
// repo as well as doctor because git's error is the diagnosis: doctor
// checks that the repo opens, and a repo that opens can still hold a
// branch whose commit is gone. Listing the library without its lineage
// instead would call every managed skill unmanaged, which is not true.
// skill list, which exists to report the lineage, still fails on it.
func (inv *invocation) inventory(ctx context.Context, project string, handshake bool) (scan.Inventory, error) {
	return inv.scanMachine(ctx, project, handshake, true, false)
}

// scanMachine is scan and inventory, the library read when library says so.
// With identified, the library's skills carry the logical ids their lineage
// gives them, as in the inventory that lists the library, and a store git
// cannot read is an error.
func (inv *invocation) scanMachine(ctx context.Context, project string, handshake, library, identified bool) (scan.Inventory, error) {
	timeout := handshakeTimeout
	if v := inv.env["AGENTX_HANDSHAKE_TIMEOUT"]; handshake && v != "" {
		d, err := time.ParseDuration(v)
		if err != nil || d <= 0 {
			return scan.Inventory{}, fail(exitUsage, "AGENTX_HANDSHAKE_TIMEOUT "+v+" is not a duration", "set it like 10s or 500ms, or unset it")
		}
		timeout = d
	}
	if project != "" {
		abs, err := filepath.Abs(project)
		if err != nil {
			return scan.Inventory{}, err
		}
		if info, err := os.Stat(abs); err != nil || !info.IsDir() {
			return scan.Inventory{}, fail(exitNotFound, "project directory "+abs+" does not exist", "pass the root of a repository to --project")
		}
		project = abs
	}
	machineID, derivation, err := home.MachineID(ctx, inv.dirs.Home, inv.env, inv.refs(ctx))
	if err != nil {
		return scan.Inventory{}, err
	}
	listed := library && inv.out.json // whether the inventory's library entries are built and emitted
	var sc *scan.Scan
	var listing *skillContext // what the library entries are built from, read with the rest; nil lists none
	var installs []home.Install
	var arrivals []home.Arrival
	sets := []scan.Set{}                  // the user's sets, when listed
	var machine scan.Machine              // this machine and where agentx keeps its files, when listed
	var settings scan.Settings            // the settings nothing else in the inventory carries, when listed
	var sources []scan.Source             // the sources of the settings, when listed
	var files map[string]*scan.AgentFiles // what each configuration's agent is set up with, by its id, when listed
	var checked string                    // when an update check last ended well, when listed and one did
	var adoptable []scan.Adoptable        // the skills the other tools installed, when the lineage was read
	for sc == nil {
		var journals []string
		err = home.ReadLocked(ctx, inv.dirs.Home, func() error {
			var err error
			if journals, err = home.Journals(inv.dirs.Home); err != nil || len(journals) > 0 {
				return err
			}
			s, err := inv.loadSettings()
			if err != nil {
				return err
			}
			var copyMode map[string][]string
			if err := json.Unmarshal(s.CopyMode, &copyMode); err != nil {
				return fail(exitInternal, "parse "+home.SettingsPath(inv.dirs.Home)+": copy_mode must map skill names to configuration ids", "fix copy_mode in the settings file")
			}
			// The lineage names each library skill by its origin, so it is
			// read before the scan that names every skill.
			var records map[string]lineage.Record
			var recordsErr error
			if listed || identified {
				records, recordsErr = inv.lineageRecords(ctx)
			}
			if identified && recordsErr != nil {
				return recordsErr
			}
			sc = scan.Read(scan.Options{
				Dirs:       inv.dirs,
				MachineID:  machineID,
				Label:      inv.label(s),
				InstanceID: inv.instanceID(),
				Project:    project,
				Copies:     s.CopyConfigurations,
				CopyMode:   copyMode,
				Origins:    origins(records),
				Library:    library,
				Hashes:     inv.hashCache(),
			})
			inv.keepHashes()
			if !listed {
				return nil
			}
			// The settings and the machine, from the settings this scan
			// read; the sources below are read under this lock too, so
			// that a source being added or removed is never seen half
			// written.
			settings = scan.Settings{IgnoreSystemFiles: s.IgnoreSystemFiles, Telemetry: s.Telemetry, SkillsFolder: s.SkillsFolder}
			if inv.carriesAnonymousID(s) {
				settings.AnonymousID = anonymousID(machineID)
			}
			machine = inv.machineOf(machineID, derivation, s)
			if at, ok := home.Checked(inv.dirs.Home); ok {
				checked = at.UTC().Format(time.RFC3339)
			}
			// When each skill last entered and left the library, as the
			// commands that did it recorded, read under the lock they write
			// it under and listed as it is stored.
			if installs, err = home.LoadInstalls(inv.dirs.Home); err != nil {
				sc.Warn(err.Error() + ", ignored")
				installs = []home.Install{}
			}
			// The skills that appeared in the sources, as the fetches
			// recorded them, read the same way.
			if arrivals, err = home.LoadArrivals(inv.dirs.Home); err != nil {
				sc.Warn(err.Error() + ", ignored")
				arrivals = []home.Arrival{}
			}
			if files, err = inv.agentFiles(); err != nil {
				return err
			}
			// The user's sets, read the same way.
			stored, err := home.LoadSets(inv.dirs.Home)
			if err != nil {
				sc.Warn(err.Error() + ", ignored")
			}
			sets = inventorySets(stored)
			if !inv.forksWarned {
				// Read, not written, under serve, where the update check
				// reads it at the same time.
				inv.forksWarned = true // the inventory's warnings name them
			}
			var f *failure
			switch err := recordsErr; {
			case err == nil:
				// What the drift is judged from is read here, under the
				// lock the library was read under, so that an entry never
				// pairs the library's directory with placements or content
				// from the other side of a mutation.
				read := newSkillContext(inv, records, s, copyMode)
				read.observeAll(ctx, inv, sc.Library())
				listing = &read
				// A managed skill the library no longer holds has no entry
				// and so no drift; the warnings are how the desktop app
				// learns that it is gone.
				for _, w := range read.absentWarnings(inv, sc.Library()) {
					sc.Warn(w)
				}
				// The other tools' records are judged against the lineage
				// and the settings of this lock, so that an inventory never
				// calls a skill adoptable that it lists as managed.
				adoptable = inv.adoptable(records, s, sc.Warn)
			case errors.As(err, &f) && f.status == exitStore && ctx.Err() == nil && !inv.git.StoppedChild():
				// The store's own answer, and not a stop that killed
				// the git reading it: that is the run's to answer for.
				sc.Warn(f.message + "; the library is not listed, run 'agentx doctor' and check the store it names")
			default:
				return err
			}
			// A store the library could not be read from says so in the
			// library's warning, and the sources go without its facts.
			var sourcesErr error
			if sources, sourcesErr = inv.sourcesOf(ctx, s); sourcesErr != nil && f == nil {
				sc.Warn(sourcesErr.Error() + "; the sources are listed without what the store holds of them")
			}
			return nil
		})
		if err == nil && len(journals) > 0 {
			inv.out.debugf("recovering %s", strings.Join(journals, ", "))
			err = home.Recover(ctx, inv.dirs.Home, inv.refs(ctx))
		}
		if err != nil {
			return scan.Inventory{}, err
		}
	}
	if handshake {
		sc.Handshake(ctx, scan.HandshakeOptions{Env: inv.env, Timeout: timeout, Version: cliVersion, Debug: inv.out.debugf})
	}
	inventory, fresh := sc.Inventory()
	if installs != nil {
		inventory.Installs = installs
	}
	if arrivals != nil {
		inventory.Arrivals = arrivals
	}
	inventory.Sets = sets
	if listed {
		inventory.Machine, inventory.Settings, inventory.Sources, inventory.UpdatesChecked = machine, settings, sources, checked
	}
	for i := range inventory.Configurations {
		conf := &inventory.Configurations[i]
		conf.Files = files[conf.ID]
	}
	if adoptable != nil {
		inventory.Adoptable = adoptable
	}
	if listing != nil {
		for _, lib := range sc.Library() {
			inventory.Library = append(inventory.Library, listing.librarySkillEventFor(ctx, inv, inventory, lib, nil).LibraryEntry)
		}
		for _, ev := range listing.folderMissingEntries(inv, sc.Library()) {
			inventory.Library = append(inventory.Library, ev.LibraryEntry)
		}
		slices.SortStableFunc(inventory.Library, func(a, b scan.LibraryEntry) int { return strings.Compare(a.Name, b.Name) })
	}
	if len(fresh) > 0 {
		if err := home.SaveHandshakes(ctx, inv.dirs.Home, inv.refs(ctx), fresh); err != nil {
			return scan.Inventory{}, err
		}
	}
	return inventory, nil
}

// inventorySets are sets as an inventory lists them.
func inventorySets(sets []home.Set) []scan.Set {
	listed := make([]scan.Set, 0, len(sets))
	for _, s := range sets {
		ids := make([]string, 0, len(s.Skills))
		for _, sk := range s.Skills {
			ids = append(ids, sk.ID)
		}
		listed = append(listed, scan.Set{Name: s.Name, Color: s.Color, Skills: ids, Disabled: s.Disabled})
	}
	return listed
}

// instanceID is fresh per process; AGENTX_INSTANCE_ID fixes it for tests.
func (inv *invocation) instanceID() string {
	if inv.instance == "" {
		if inv.instance = inv.env["AGENTX_INSTANCE_ID"]; inv.instance == "" {
			var b [16]byte
			rand.Read(b[:])
			inv.instance = hex.EncodeToString(b[:])
		}
	}
	return inv.instance
}

// detectedConfiguration is nil when slug names a detected configuration, else
// a not-found failure listing the detected ones.
func (inv *invocation) detectedConfiguration(slug string) error {
	var slugs []string
	for _, c := range scan.Detect(inv.dirs) {
		if c.Slug() == slug {
			return nil
		}
		slugs = append(slugs, c.Slug())
	}
	hint := "no configuration is detected; install an agent client first"
	if len(slugs) > 0 {
		hint = "detected configurations: " + strings.Join(slugs, ", ")
	}
	return fail(exitNotFound, fmt.Sprintf("configuration %q is not detected", slug), hint)
}

// The scopes an occurrence is shown in: a client's user-scope skills
// directories, or a project's under scan --project.
const (
	scopeUser    = "user"
	scopeProject = "project"
)

// printInventory writes the human inventory: one summary line counting the
// machine, then one section per configuration with its skills, servers and
// plugins as labelled blocks, a skill's occurrences under the project
// directory, when one was scanned, in the project scope. Warnings go to
// stderr, followed by one hint per kind of handshake failure.
func (inv *invocation) printInventory(inventory scan.Inventory, project string) {
	out := inv.out
	// Counts per configuration and, keyed by configuration and plugin name,
	// per plugin: what each one carries.
	nSkills, nServers, nPlugins := map[string]int{}, map[string]int{}, map[string]int{}
	pluginSkills, pluginServers := map[string]int{}, map[string]int{}
	skills := map[string]*table{} // name, kind, scope, path
	if project != "" {
		if abs, err := filepath.Abs(project); err == nil {
			project = abs + string(filepath.Separator)
		}
	}
	for _, o := range inventory.Sightings() {
		nSkills[o.Configuration]++
		if o.Plugin != "" {
			pluginSkills[o.Configuration+"\x00"+o.Plugin]++
		}
		scope := scopeUser
		if project != "" && strings.HasPrefix(o.Path, project) {
			scope = scopeProject
		}
		// An occurrence's path carries the names of the directories it
		// runs through, which a skill, a plugin or a source chose, so
		// it is text agentx did not write. It is quoted rather than
		// sanitised: a path is there to be copied, and a space where a
		// control character was names nothing on disk.
		path := quotedPath(o.Path)
		if o.Kind == scan.KindSymlink {
			path += out.paint(muted, " -> "+quotedPath(o.ResolvedPath))
		}
		if o.Plugin != "" {
			path += "  " + out.paint(tagStyle, "(plugin "+sanitised(o.Plugin)+")")
		}
		if o.BuiltIn {
			path += "  " + out.paint(tagStyle, "(built in)")
		}
		// A skill's name is its directory's, or its name in its source,
		// which whoever made the skill chose, so it is sanitised like
		// every other text agentx did not write.
		block(skills, o.Configuration).add(c(sanitised(o.Skill.Name), heading), c(o.Kind, muted), c(scope, muted), c(path, plain))
	}
	servers := map[string]*table{} // name, transport, command line or URL, what a handshake found, why it failed, (disabled)
	var hints []string             // one per kind of handshake failure, in the order met
	for _, s := range inventory.MCPServers {
		for _, o := range s.Occurrences {
			nServers[o.Configuration]++
			if o.Plugin != "" {
				pluginServers[o.Configuration+"\x00"+o.Plugin]++
			}
			// The URL, the command and its arguments are a declaration in
			// a configuration file, which a plugin or anything else that
			// writes one supplies. The command line is sanitised rather
			// than quoted: joining the arguments with spaces has already
			// made it something to read rather than something to run.
			what := sanitised(o.URL)
			if o.Command != "" {
				what = sanitised(strings.Join(append([]string{o.Command}, o.Args...), " "))
			}
			if o.Plugin != "" {
				what += "  " + out.paint(tagStyle, "(plugin "+sanitised(o.Plugin)+")")
			}
			cells := []cell{c(sanitised(s.Name), heading), c(o.Transport, muted), c(what, plain)}
			if n := len(s.ToolsOf(o)); n > 0 {
				cells = append(cells, c(plural(n, "tool"), noteStyle))
			}
			if e := o.HandshakeErr; e != nil {
				cells = append(cells, c(handshakeLabels[e.Reason], warnStyle))
				if h := handshakeLabels[e.Reason] + ": " + e.Hint; !e.Stored && !slices.Contains(hints, h) {
					hints = append(hints, h)
				}
			}
			if o.Enabled != nil && !*o.Enabled {
				cells = append(cells, c("(disabled)", warnStyle))
			}
			block(servers, o.Configuration).add(cells...)
		}
	}
	plugins := map[string]*table{} // name, version, what it provides, (disabled)
	for _, p := range inventory.Plugins {
		for _, at := range p.Occurrences {
			for _, conf := range inventory.PluginReaders(at.Path) {
				nPlugins[conf.ID]++
				cells := []cell{c(sanitised(p.Name), heading), c(sanitised(at.Version), plain)}
				if provides := counts(pluginSkills[conf.ID+"\x00"+p.Name], "skill", pluginServers[conf.ID+"\x00"+p.Name], "server"); provides != "" {
					cells = append(cells, c(provides, noteStyle))
				}
				if conf.PluginOff(p.LogicalID) {
					cells = append(cells, c("(disabled)", warnStyle))
				}
				block(plugins, conf.ID).add(cells...)
			}
		}
	}
	if len(inventory.Configurations) == 0 {
		out.print(out.paint(warnStyle, "No agent configurations detected."))
		out.print(out.paint(muted, "A configuration is detected by its directory, such as ~/.claude or ~/.cursor; check HOME."))
		return
	}
	out.print(out.paint(noteStyle.Bold(true), plural(len(inventory.Configurations), "configuration")+", "+
		plural(len(inventory.Skills), "skill")+", "+plural(len(inventory.MCPServers), "server")+", "+plural(len(inventory.Plugins), "plugin")+" detected"))
	for _, conf := range inventory.Configurations {
		out.print("")
		line := []string{out.paint(heading, conf.Name), " ", out.paint(muted, "("+conf.ID+")"), "  ", conf.Path}
		if has := counts(nSkills[conf.ID], "skill", nServers[conf.ID], "server", nPlugins[conf.ID], "plugin"); has != "" {
			line = append(line, "  ", out.paint(noteStyle, has))
		}
		out.print(line...)
		empty := true
		for _, b := range []struct {
			name string
			rows map[string]*table
		}{{"skills", skills}, {"servers", servers}, {"plugins", plugins}} {
			t, ok := b.rows[conf.ID]
			if !ok {
				continue
			}
			empty = false
			out.print("  ", out.paint(label, b.name+":"))
			t.sortRows()
			out.render(t, "    ")
		}
		if empty {
			out.print("  ", out.paint(muted, "no skills, servers or plugins"))
		}
	}
	for _, w := range inventory.Warnings {
		out.warn(w)
	}
	for _, h := range hints {
		out.hint(h)
	}
}

// handshakeLabels say on a server's row why its handshake failed.
var handshakeLabels = map[string]string{
	mcp.ReasonUnauthorized: "needs sign-in",
	mcp.ReasonUnreachable:  "unreachable",
	mcp.ReasonNotFound:     "command not found",
	mcp.ReasonTimeout:      "timed out",
	mcp.ReasonFailed:       "handshake failed",
}

// counts joins the non-zero counts of pairs of count and noun, so that a
// heading says what is there and nothing about what is not: "2 skills,
// 1 server", or "" when every count is zero.
func counts(pairs ...any) string {
	var parts []string
	for i := 0; i+1 < len(pairs); i += 2 {
		if n := pairs[i].(int); n > 0 {
			parts = append(parts, plural(n, pairs[i+1].(string)))
		}
	}
	return strings.Join(parts, ", ")
}

// block returns the table for configuration id in m, creating it on first use.
func block(m map[string]*table, id string) *table {
	t, ok := m[id]
	if !ok {
		t = &table{}
		m[id] = t
	}
	return t
}

// hashCache is the cache of content hashes the scans of this process share,
// loaded from agentx home by the first of them, so that serve's rescans
// read a skill's files only when they changed, and a command that scans
// reads them only when they changed since the last scan of any command.
func (inv *invocation) hashCache() *scan.HashCache {
	inv.hashesOnce.Do(func() { inv.hashes = scan.NewHashCache(home.ReadHashCache(inv.dirs.Home)) })
	return inv.hashes
}

// keepHashes writes the cache back after a scan, when the scan changed it.
// A cache that cannot be written only costs the next scan its reads.
func (inv *invocation) keepHashes() {
	if b := inv.hashCache().Marshal(); b != nil {
		if err := home.WriteHashCache(inv.dirs.Home, b); err != nil {
			inv.out.debugf("hash cache: %v", err)
		}
	}
}

// origins are where the library skills records holds come from, by name: a
// managed skill's source and the directory its import commit holds it
// under, and the name of a skill of this machine. An unmanaged skill, and a
// managed one whose import commit carries no lineage, has none: the scan
// names it by this machine.
func origins(records map[string]lineage.Record) map[string]scan.Origin {
	out := map[string]scan.Origin{}
	for name, rec := range records {
		switch {
		case rec.Kind == lineage.KindFork:
			out[name] = scan.Origin{Kind: scan.OriginOwn, Name: name}
		case rec.Kind == lineage.KindManaged && rec.HasImport:
			out[name] = scan.Origin{Kind: scan.OriginSource, Source: rec.Import.Source, Name: rec.Import.Dir()}
		}
	}
	return out
}
