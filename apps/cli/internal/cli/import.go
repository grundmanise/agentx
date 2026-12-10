package cli

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/spf13/cobra"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
)

// The three states one entry of a snapshot is listed with: the home
// repo of this machine holds that branch at that commit, holds no branch of
// that name, or holds one that is not this entry's.
const (
	restorePresent   = "present"
	restoreMissing   = "missing"
	restoreDifferent = "different"
)

// importSkillEvent is one skill entry of a snapshot with what this
// machine held of it before the import and what the import did with it.
// It is not a librarySkillEvent: that one is a directory of the library,
// while this one is an entry of a snapshot, of a skill that may be on no
// machine at all. Its placements are the configurations the skill is
// placed in once the import is done.
type importSkillEvent struct {
	event
	snapshotSkill
	State       string `json:"state"`                  // present, missing or different, before the import
	LocalCommit string `json:"local_commit,omitempty"` // the commit the store held the name at before the import, when it held it
	Action      string `json:"action"`                 // what the import did, see importActions
	Reason      string `json:"reason,omitempty"`       // why it was skipped, for the action skipped alone
}

func newSnapshotApplyCommand(inv *invocation) *cobra.Command {
	var yes bool
	var machine string
	cmd := &cobra.Command{
		Use:         "apply (<file> | --machine cloud)",
		Short:       "Apply a snapshot: settings, skills and placements",
		Annotations: map[string]string{annotationSection: "machines", annotationSynopsis: "<file>|--machine cloud"},
		Example: examples(
			"agentx snapshot apply ~/.agents/skills/snapshot.json", "apply a snapshot file, after confirming",
			"agentx snapshot apply --machine cloud", "apply the cloud machine's snapshot",
			"agentx snapshot apply snapshot.json --yes", "apply without asking, for a script",
		),
		Long: "Apply the snapshot at <file> to this machine, after confirming: replace the\n" +
			"settings with the snapshot's, install each skill it lists that this machine\n" +
			"lacks, move each one it holds forward to the version the snapshot names, and\n" +
			"place each one in the configurations the snapshot records, in those detected\n" +
			"here.\n\n" +
			"A skill of a source is installed from that source, and a hub skill from the\n" +
			"hub. An entry with no version takes the latest one. A skill is only\n" +
			"ever moved forward: one that is ahead is kept, and one that holds edits or\n" +
			"whose history diverged is left as it is and reported, for 'agentx skill update'.\n" +
			"A skill that cannot be installed, such as an unmanaged one, is skipped with\n" +
			"the reason. A skill the snapshot does not list is left as it is, and MCP\n" +
			"servers and plugins are not applied. Settings whose hub is this\n" +
			"machine's repository, by another URL, keep this machine's URL of it.\n\n" +
			"Every source the settings name that this machine has not added, the hub\n" +
			"included, is added as 'agentx source add' adds it, at the pin the\n" +
			"settings hold. A source that cannot be reached is a warning, and the snapshot\n" +
			"is applied without it.\n\n" +
			"With --machine cloud, read the cloud machine's snapshot from the branch\n" +
			"machines/cloud of the hub instead of a file, fetching that one branch and\n" +
			"pushing nothing, so a credential that can only read is enough, and apply it\n" +
			"as a file's.\n\n" +
			"The command asks once before it changes anything. Pass --yes to apply without\n" +
			"asking, which is required whenever it cannot ask: with --json, or when either\n" +
			"stream is not a terminal.",
		Args: func(cmd *cobra.Command, args []string) error {
			return importArgs(args, machine)
		},
		RunE: func(cmd *cobra.Command, args []string) error {
			path := ""
			if len(args) > 0 {
				path = args[0]
			}
			return inv.importSnapshot(cmd.Context(), path, machine, yes, cmd.InOrStdin())
		},
	}
	cmd.Flags().BoolVar(&yes, "yes", false, "apply the snapshot without asking")
	cmd.Flags().StringVar(&machine, "machine", "", "read the cloud machine's snapshot from the branch machines/cloud of the hub instead of a file; only cloud is accepted")
	return cmd
}

// importSnapshot reads a snapshot and applies it, see applySnapshot. The
// snapshot is the file at path, or, when machine names the cloud machine,
// what its branch on the hub holds, see importMachine, whose name,
// machines/cloud, then stands for the file in every line.
//
// The snapshot is read and validated whole before anything is locked, so
// that a snapshot agentx will not accept costs the machine nothing at all.
func (inv *invocation) importSnapshot(ctx context.Context, path, machine string, yes bool, in io.Reader) error {
	var doc snapshot
	var err error
	if machine != "" {
		doc, path, err = inv.importMachine(ctx, machine)
	} else {
		doc, err = readExport(path)
	}
	if err != nil {
		return err
	}
	return inv.applySnapshot(ctx, path, doc, yes, in)
}

// forgetAccess takes out of s what another machine found it could do at
// each source. Rights are a machine's own, a matter of its credentials and
// SSH keys, so an import keeps every other field of a source and writes
// none of its access: this machine checks it again when it adds or fetches
// the source.
func forgetAccess(s *home.Settings) {
	for i := range s.Sources {
		s.Sources[i].Access, s.Sources[i].AccessChecked = "", ""
	}
}

// documentLimit bounds the file an import reads. A document is the settings
// plus a few hundred bytes per skill, so a machine with thousands of them
// is still far under this; a file above it does not describe a machine, it
// carries a value somebody chose to be large. Reading it would write a
// settings file that every later command then reads and writes whole, and
// export it again twice the size. No field bound has to be guessed at for
// a field nobody thought of: this one holds them all.
const documentLimit = 8 << 20

// errTooLarge marks a document above that bound.
var errTooLarge = errors.New("larger than the limit")

// readDocument reads at most documentLimit bytes of path. The bound is read
// rather than stat'ed so that nothing between the two can change, and so
// that a file that grows while it is read is refused rather than truncated.
func readDocument(path string) ([]byte, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, documentLimit+1))
	if err != nil {
		return nil, err
	}
	if len(b) > documentLimit {
		return nil, errTooLarge
	}
	return b, nil
}

// readExport reads the snapshot at path and refuses anything that is not
// one this agentx can restore. Every refusal happens here, before the lock
// and before any write: a file that is truncated, that is not JSON, that is
// of another schema version, the export document of version 1 an earlier
// agentx wrote included, that carries a field this version does not know,
// that holds no settings or that holds settings agentx would not write
// itself leaves the settings on disk exactly as they were.
func readExport(path string) (snapshot, error) {
	b, err := readDocument(path)
	switch {
	case errors.Is(err, fs.ErrNotExist):
		return snapshot{}, fail(exitNotFound, path+" does not exist", "give the path of a snapshot 'agentx snapshot save' wrote")
	case errors.Is(err, errTooLarge):
		return snapshot{}, fail(exitRefused,
			fmt.Sprintf("%s is larger than %d bytes, which is more than any machine's settings and skills come to", path, documentLimit),
			"give the path of a snapshot 'agentx snapshot save' wrote")
	case err != nil:
		return snapshot{}, fail(exitRefused, "read "+path+": "+err.Error(), "give the path of a snapshot 'agentx snapshot save' wrote")
	}
	return decodeSnapshot(path, b)
}

// decodeSnapshot reads b, the snapshot path names, a file or a machine's
// branch on the hub, as readExport describes. A snapshot is one
// machine's whole state, so it always holds that machine's settings, and
// the entries of hub skills are read against the hub they
// set.
func decodeSnapshot(path string, b []byte) (snapshot, error) {
	// The version is read first and on its own: a document of a schema this
	// CLI does not know is refused for that reason rather than for whichever
	// field of it happens to have changed.
	var envelope struct {
		SchemaVersion *int            `json:"schema_version"`
		Settings      json.RawMessage `json:"settings"`
	}
	if err := json.Unmarshal(b, &envelope); err != nil {
		return snapshot{}, notAnExport(path, err.Error())
	}
	snap := snapshot{Settings: home.DefaultSettings()} // a field left out reads as a settings file reads it
	switch {
	case envelope.SchemaVersion == nil:
		return snapshot{}, notAnExport(path, "it carries no schema_version")
	case *envelope.SchemaVersion != snapshotSchemaVersion && !slices.Contains(readableSnapshotVersions, *envelope.SchemaVersion):
		return snapshot{}, fail(exitRefused,
			fmt.Sprintf("%s is a snapshot of schema version %d, and this agentx reads version %d", path, *envelope.SchemaVersion, snapshotSchemaVersion),
			"save it again on that machine with this version of agentx, or upgrade agentx here")
	case len(envelope.Settings) == 0 || string(envelope.Settings) == "null":
		return snapshot{}, notAnExport(path, "it carries no settings")
	}
	if err := decodeStrictly(b, &snap); err != nil {
		return snapshot{}, notAnExport(path, err.Error())
	}
	home.Normalise(&snap.Settings) // a snapshot may leave out what a settings file agentx wrote always holds
	if err := validSettings(path, snap.Settings); err != nil {
		return snapshot{}, err
	}
	if err := validEntries(path, snap.Skills, documentHub(snap.Settings)); err != nil {
		return snapshot{}, err
	}
	for i := range snap.Skills {
		if snap.Skills[i].Kind == "" {
			snap.Skills[i].Kind = lineage.KindManaged
		}
	}
	for i := range snap.MCPServers {
		upgradeServer(&snap.MCPServers[i])
	}
	return snap, nil
}

// upgradeServer moves the one signature and tools a version 2 or 3 snapshot
// holds on a server into its one version, which each of its declarations
// answered with, so that the snapshot is written again as this version
// writes it.
func upgradeServer(srv *snapshotServer) {
	legacy := srv.LegacySignature
	if legacy == "" {
		return
	}
	if legacy != scan.NoSignature && len(srv.Versions) == 0 {
		srv.Versions = []snapshotVersion{{Signature: legacy, Tools: srv.LegacyTools}}
	}
	for i := range srv.Occurrences {
		if srv.Occurrences[i].Signature == "" {
			srv.Occurrences[i].Signature = legacy
		}
	}
	srv.LegacySignature, srv.LegacyTools = "", nil
}

// decodeStrictly decodes b into v, refusing a field v does not know, since
// a field this version does not know is a document it cannot restore
// whole. What follows the value is refused by the read of the version,
// which reads b whole.
func decodeStrictly(b []byte, v any) error {
	dec := json.NewDecoder(bytes.NewReader(b))
	dec.DisallowUnknownFields()
	return dec.Decode(v)
}

// notAnExport refuses a file that is not a snapshot this agentx reads. The
// reason often quotes the file, a field name or a character of it, so it is
// sanitised the way every value agentx did not write is before it is
// printed: a snapshot from another machine may hold anything.
func notAnExport(path, why string) error {
	return fail(exitRefused, path+" is not an agentx snapshot: "+sanitised(why), notAnExportHint)
}

// notAnExportHint is the hint of notAnExport, which a machine's branch
// replaces with its own.
const notAnExportHint = "give the path of a snapshot 'agentx snapshot save' wrote"

// validSettings refuses a settings object agentx would not have written
// itself, since importing it would leave the machine with a settings file
// its own commands then refuse.
//
// Every field is checked, and not only the ones a command would notice.
// An import is the one route by which a string somebody else chose reaches
// the settings file, so a field nothing else in the CLI ever writes – the
// source `alias` is one – has this gate and no other in front of it, and
// the rule that guards the normal path has to guard this one too. The
// source URLs are why that matters beyond the schema: a URL carrying a
// user or a token never reaches the settings by any other route, and an
// import may not be the one that puts one there.
func validSettings(path string, s home.Settings) error {
	for _, check := range []func(home.Settings) string{
		badSchemaVersion, badLabel, badDisabledConfigurations, badCopyConfigurations, badSources, badCopyMode,
	} {
		if why := check(s); why != "" {
			return fail(exitRefused, path+" holds settings agentx cannot write: "+sanitised(why),
				"fix the snapshot, or save it again on the machine it came from")
		}
	}
	return nil
}

// Each check below answers with the reason the settings are not ones agentx
// would write, and "" when that part of them is sound.

func badSchemaVersion(s home.Settings) string {
	if s.SchemaVersion != settingsSchemaVersion {
		return fmt.Sprintf("their schema_version is %d, and this agentx writes %d", s.SchemaVersion, settingsSchemaVersion)
	}
	return ""
}

// badLabel holds the label to the rule config set label and machine rename
// are held to, so that a settings file agentx wrote round trips and one it
// would refuse to write is refused here.
func badLabel(s home.Settings) string {
	if s.Label == "" {
		return "" // absent until it is set, and the hostname stands in
	}
	if err := validLabel(s.Label); err != nil {
		return err.Error()
	}
	return ""
}

// badDisabledConfigurations: config disable writes a detected
// configuration id and keeps the list sorted. Membership of the registry
// is not what is checked – a document written on a machine with a client
// this build has no entry for names a configuration that is real there –
// but the shape and the order are.
func badDisabledConfigurations(s home.Settings) string {
	return badConfigurationList("disabled_configurations", s.DisabledConfigurations, "is disabled twice")
}

// badCopyConfigurations holds copy_configurations, which config placement
// writes, to the rule of disabled_configurations.
func badCopyConfigurations(s home.Settings) string {
	return badConfigurationList("copy_configurations", s.CopyConfigurations, "places copies twice")
}

// badConfigurationList checks one list of configuration ids the settings
// hold under key: each of the shape of one, none twice, and sorted. twice
// is what is said of an id listed twice.
func badConfigurationList(key string, ids []string, twice string) string {
	seen := map[string]bool{}
	for _, id := range ids {
		switch {
		case !configurationID(id):
			return key + " holds " + clipped(id) + ", which is not a configuration id"
		case seen[id]:
			return id + " " + twice
		}
		seen[id] = true
	}
	if !slices.IsSorted(ids) {
		return key + " must be sorted"
	}
	return ""
}

// badSources holds every field of every entry, and the list as a whole, to
// what agentx writes, see sourcesRefusal. An SSH host is read as itself:
// an import reads no SSH configuration.
func badSources(s home.Settings) string {
	return sourcesRefusal(s.Sources, nil)
}

// badSourceURL holds one URL of a source entry to the canonical form. The
// reason never repeats what was given: an input carrying a user or a token
// is exactly what this refuses, and source.Parse redacts what it names, so
// the canonical URL it parsed to is what the message carries.
func badSourceURL(raw string) string {
	parsed, err := source.Parse(raw)
	if err != nil {
		return err.Error()
	}
	if parsed.URL != raw || parsed.Subpath != "" || parsed.Ref != "" {
		return parsed.URL + " must be stored as the canonical URL of a source alone"
	}
	return ""
}

// fetchTime reports whether v is the spelling source add and source fetch
// write: RFC 3339 in UTC, to the second.
func fetchTime(v string) bool {
	t, err := time.Parse(time.RFC3339, v)
	return err == nil && t.UTC().Format(time.RFC3339) == v
}

// addedTime reports whether v is when a source was added: RFC 3339 in UTC,
// spelled as home.AddedLayout or to the second.
func addedTime(v string) bool {
	t, err := time.Parse(time.RFC3339, v)
	return err == nil && (t.UTC().Format(home.AddedLayout) == v || t.UTC().Format(time.RFC3339) == v)
}

// badCopyMode checks what copy_mode says and how it is spelled. agentx
// writes it by marshalling the map it holds, so the object is sorted by
// key, holds no key twice and holds no skill whose list of configurations
// is empty: SetCopyModes drops that entry rather than writing it. A
// document that spells it otherwise, JSON null included, says something
// the settings file agentx writes cannot say, and copy_mode is kept as raw
// JSON precisely so that a write does not lose it: what is imported is
// read back and written out again for good.
func badCopyMode(s home.Settings) string {
	modes, err := s.CopyModes()
	if err != nil {
		return "copy_mode must map skill names to configuration ids"
	}
	names := make([]string, 0, len(modes))
	for name := range modes {
		names = append(names, name)
	}
	sort.Strings(names)
	for _, name := range names {
		if nameRefusal(name) != "" {
			return "copy_mode holds " + clipped(name) + ", which is no name a skill of the library has"
		}
		if len(modes[name]) == 0 {
			return "copy_mode holds " + name + " with no configuration, which agentx removes rather than writes"
		}
		for _, id := range modes[name] {
			if !configurationID(id) {
				return "copy_mode copies " + name + " to " + clipped(id) + ", which is not a configuration id"
			}
		}
	}
	canonical, err := json.Marshal(modes)
	if err != nil {
		return "copy_mode must map skill names to configuration ids"
	}
	var compact bytes.Buffer
	if err := json.Compact(&compact, s.CopyMode); err != nil || !bytes.Equal(compact.Bytes(), canonical) {
		return "copy_mode must be written the way agentx writes it: an object, sorted, each skill once"
	}
	return ""
}

// documentHub is the URL of the hub the settings of a
// document set, "" when they set none.
func documentHub(s home.Settings) string {
	entry, _ := hubEntry(s)
	return entry.URL
}

// hubRecord reports whether e is a hub skill, which a fork
// branch holds: a managed entry whose source names the repository of the
// hub the snapshot is read against, hub, or that has no
// source at all, as hub skills have none while no hub is
// set. Every other managed entry is a skill of a shared source, whose
// import branch holds it. The repository decides and not its spelling,
// every host read as itself, see hubRepository: a computer that
// reaches the hub over SSH and the cloud machine that reaches
// it over HTTPS name one repository.
func hubRecord(e snapshotSkill, hub string) bool {
	return e.Kind != lineage.KindUnmanaged && (e.Source == "" || hubRepository(e.Source, hub))
}

// hubRepository reports whether url names the repository of the
// hub at the URL hub: its URL, or another of the same host and path,
// over HTTPS or over SSH, see sameRepository. Every host is read as
// itself, as a snapshot is read on whatever machine, with no SSH
// configuration of its own: no alias resolves. A hub of "" is no
// hub, which no URL names. Pure.
func hubRepository(url, hub string) bool {
	return hub != "" && (url == hub || sameRepository(url, hub, nil))
}

// keepHubRemote puts the hub of here, this machine's
// settings, in place of the one the settings s an import writes set, when
// both name one repository, see hubRepository: the URL is how this
// machine reaches it, over SSH or over HTTPS, with its own credential, and
// what it found it can do there is this machine's too. Settings that set
// a hub of another repository, or none, keep theirs, as every
// other field of them is kept. The sources stay sorted by URL. Pure.
func keepHubRemote(s *home.Settings, here home.Settings) {
	mine, ok := hubEntry(here)
	if !ok {
		return
	}
	for i, src := range s.Sources {
		if src.Hub && hubRepository(src.URL, mine.URL) {
			s.Sources[i] = mine
			slices.SortFunc(s.Sources, func(a, b home.Source) int { return strings.Compare(a.URL, b.URL) })
			return
		}
	}
}

// recordedImport is the upstream version an entry names, see
// snapshotSkill: the source's for a skill of a shared source, the
// upstream's for a hub skill, and whether it names any field of one.
func recordedImport(e snapshotSkill, hubSkill bool) (lineage.Import, bool) {
	source, subpath := e.Source, e.Subpath
	if hubSkill {
		source, subpath = e.Upstream, e.UpstreamSubpath
	}
	i := lineage.Import{Source: source, Hash: e.SourceHash}
	if subpath != nil {
		i.Path = *subpath
	}
	return i, source != "" || subpath != nil || e.SourceHash != ""
}

// validEntries refuses skill entries that are not ones agentx could act
// on: a name no branch of the library namespace can carry, a name given
// twice, a kind other than managed and unmanaged, placements that are not
// configuration ids as agentx writes them, a commit that is not an object
// id, a source commit on an entry that is not an exact one of a shared
// source's skill, or lineage that the trailer reader would not accept. hub is the
// hub the snapshot is read against, which tells hub skills
// from a shared source's, see hubRecord: a hub skill carries no
// subpath and names its upstream version, if any, in its upstream fields;
// a shared source's carries its subpath and no upstream, and names its
// version in its source fields. An unmanaged skill carries no source and
// no version at all. An entry with no commit follows the latest version and
// names no other part of one. The trailers are checked by the gate every
// import commit passes before it is written, which is that reader itself on
// the message the commit would carry, so an exact entry this command
// accepts is exactly one a branch could hold.
func validEntries(path string, skills []snapshotSkill, hub string) error {
	refuse := func(why string) error {
		return fail(exitRefused, path+" lists a skill agentx cannot read: "+sanitised(why),
			"fix the snapshot, or save it again on the machine it came from")
	}
	seen := map[string]bool{}
	for i, e := range skills {
		switch {
		case nameRefusal(e.Name) != "":
			// Not "no name a branch can carry": a branch carries
			// nested/deeper perfectly well, and it is the library, which
			// holds one directory per skill, that cannot.
			return refuse(fmt.Sprintf("the entry at position %d is named %q, which is not a name the library and a branch can both hold", i+1, clipped(e.Name)))
		case seen[e.Name]:
			return refuse(e.Name + " is listed twice")
		case e.Kind != "" && e.Kind != lineage.KindManaged && e.Kind != lineage.KindUnmanaged:
			return refuse("the kind of " + e.Name + " is neither " + lineage.KindManaged + " nor " + lineage.KindUnmanaged)
		case e.Commit != "" && !lineage.IsObjectID(e.Commit):
			return refuse(e.Name + " does not name the commit its branch points at")
		case e.SourceCommit != "" && !lineage.IsObjectID(e.SourceCommit):
			return refuse(e.Name + " does not name a commit of its source")
		case e.SourceCommit != "" && (e.Commit == "" || e.SourceHash == "" || e.Subpath == nil):
			return refuse(e.Name + " names a commit of its source, which only an exact entry of a shared source's skill has")
		}
		seen[e.Name] = true
		if why := placementsRefusal(e); why != "" {
			return refuse(why)
		}
		if e.Kind == lineage.KindUnmanaged {
			if e.ForkID != "" || e.Commit != "" || e.Source != "" || e.Subpath != nil || e.Upstream != "" ||
				e.UpstreamSubpath != nil || e.SourceHash != "" || e.SourceCommit != "" {
				return refuse(e.Name + " is unmanaged, which has no source and no version")
			}
			continue
		}
		hubSkill := hubRecord(e, hub)
		switch {
		case hubSkill && e.Subpath != nil:
			return refuse(e.Name + " is a hub skill, and hub skills have no subpath")
		case !hubSkill && (e.Upstream != "" || e.UpstreamSubpath != nil):
			return refuse(e.Name + " names an upstream, which only hub skills have")
		case !hubSkill && e.ForkID != "":
			return refuse(e.Name + " names a fork id, which only hub skills have")
		case e.ForkID != "" && !lineage.IsForkID(e.ForkID):
			return refuse(e.Name + " names a fork id that is not one")
		case !hubSkill && e.Subpath == nil:
			return refuse(e.Name + " names its source and not its folder in it, the subpath")
		}
		imported, named := recordedImport(e, hubSkill)
		if e.Commit == "" {
			if e.SourceHash != "" || e.Upstream != "" || e.UpstreamSubpath != nil {
				return refuse(e.Name + " names no commit, so it follows the latest version, and names part of a version all the same")
			}
			// A source and a folder of it, held to the same reader as an
			// exact entry's, with a version that is only there to make
			// the message whole.
			imported.Hash = strings.Repeat("0", 64)
			if !hubSkill && lineage.Unrecordable(imported) != "" {
				return refuse(e.Name + " does not name the canonical URL of a source and a folder of it")
			}
			continue
		}
		if !named && hubSkill {
			continue // a branch with no imported version: a skill made by skill new
		}
		if lineage.Unrecordable(imported) != "" {
			return refuse(e.Name + " does not carry the lineage of one upstream version")
		}
	}
	return nil
}

// placementsRefusal holds the placements of an entry to what agentx
// writes: a list, [] for none, of configuration ids, sorted, each once.
// Membership of the registry is not what is checked – a snapshot of a
// machine with a client this build has no entry for names a configuration
// that is real there – but the shape and the order are.
func placementsRefusal(e snapshotSkill) string {
	if e.Placements == nil {
		return e.Name + " lists no placements: an entry names the configurations it is placed in, [] for none"
	}
	for i, id := range e.Placements {
		switch {
		case !configurationID(id):
			return e.Name + " is placed in " + clipped(id) + ", which is not a configuration id"
		case i > 0 && e.Placements[i-1] >= id:
			return "the placements of " + e.Name + " must be sorted, each configuration once"
		}
	}
	return ""
}

// restoreStates compares every entry of the snapshot with what the home
// repo of this machine holds under that name, in the namespace the entry
// belongs in: hub skills, see hubRecord, under skills/, and a shared
// source's under managed/. A branch in that namespace at the same commit is
// the version the entry names, and at any commit for an entry that follows
// the latest version, which only an update can tell apart; a name the repo
// does not hold at all is missing; a name it holds otherwise, at another
// commit or in the other namespace, is different, and the commit it holds
// is reported beside it. A hub skill the repo holds no branch of is also
// held when the hub holds it, as remote lists the remote-tracking branches
// by name: a machine that set the hub and fetched it holds every skill
// published there, so such an entry reads present when its remote-tracking
// branch is at its commit and different when that is at another. An
// unmanaged skill has no branch anywhere: it is different when the repo
// holds a branch of its name and missing otherwise. A machine with no
// store holds nothing, and creating one is not this command's to do,
// so every entry is then missing.
func restoreStates(skills []snapshotSkill, records map[string]lineage.Record, remote map[string]string, hub string) []importSkillEvent {
	states := make([]importSkillEvent, 0, len(skills))
	for _, e := range skills {
		st := importSkillEvent{event: newEvent("import_skill"), snapshotSkill: e, State: restoreMissing}
		have, local := records[e.Name]
		if e.Kind == lineage.KindUnmanaged {
			if local {
				st.LocalCommit, st.State = have.Commit, restoreDifferent
			}
			states = append(states, st)
			continue
		}
		kind := lineage.KindManaged
		if hubRecord(e, hub) {
			kind = lineage.KindFork
		}
		if there := remote[e.Name]; !local && there != "" && kind == lineage.KindFork {
			have, local = lineage.Record{Kind: lineage.KindFork, Commit: there}, true
		}
		if local {
			st.LocalCommit = have.Commit
			st.State = restoreDifferent
			if have.Kind == kind && (e.Commit == "" || have.Commit == e.Commit) {
				st.State = restorePresent
			}
		}
		states = append(states, st)
	}
	return states
}

// remoteTips is what the hub held of every fork as the last
// fetch left it, see lineage.ListRemote: none on a machine with no home
// repo, or with no hub set.
func (inv *invocation) remoteTips(ctx context.Context) (map[string]string, error) {
	_, remote, ok, err := inv.hubSource()
	if err != nil || !ok {
		return nil, err
	}
	gitDir, exists, err := gitx.CheckStore(ctx, inv.git, inv.dirs.Home)
	if err != nil {
		return nil, storeFailure(err)
	}
	if !exists {
		return nil, nil
	}
	tips, err := lineage.ListRemote(ctx, inv.git, gitDir, remote)
	if err != nil {
		return nil, storeFailure(err)
	}
	return tips, nil
}

// confirmImport asks once before anything is changed or fetched. An import
// overwrites what only this machine decides, the settings, and writes the
// library and the placements, so it is never the default answer: without
// --yes the command asks, and where it cannot ask it refuses rather than
// assuming. It can ask only when a person is there to answer, which is when
// the run is not in JSON mode and both the stream the question goes to and
// the stream the answer comes from are terminals. The desktop app and every
// script are on the other side of that line and pass --yes.
func (inv *invocation) confirmImport(path string, doc snapshot, in io.Reader, yes bool) error {
	if yes {
		return nil
	}
	if inv.out.json || !isTerminal(in) || !isTerminal(inv.out.stdout) {
		does := "replaces the settings in " + home.SettingsPath(inv.dirs.Home)
		if len(doc.Skills) > 0 {
			does += " and installs, updates and places the skills of " + path
		}
		return fail(exitRefused, "importing "+does+", and there is no terminal to confirm at",
			"run it again with --yes to import without asking")
	}
	return inv.askToImport(path, doc, in)
}

// askToImport puts the question and reads the answer. Anything but yes is a
// refusal: the answer to a question about changing the machine is yes or it
// is no, and a stream that ends without one has not said yes. The read
// error is not looked at for the same reason: what was read stands on its
// own, and a line that ended in end-of-file rather than a newline is an
// answer like any other.
func (inv *invocation) askToImport(path string, doc snapshot, in io.Reader) error {
	whose := "those"
	if doc.Machine != nil && doc.Machine.Label != "" {
		whose += " of " + sanitised(doc.Machine.Label)
	}
	question := "Replace the settings in " + home.SettingsPath(inv.dirs.Home) + " with " + whose + " from " + path
	if n := len(doc.Skills); n > 0 {
		question += ", and install, update and place its " + plural(n, "skill")
	}
	inv.out.prompt(question + "? [y/N] ")
	answer, _ := bufio.NewReader(in).ReadString('\n')
	switch strings.ToLower(strings.TrimSpace(answer)) {
	case "y", "yes":
		return nil
	}
	return fail(exitRefused, "the import was declined: nothing was changed",
		"run it again with --yes to import without asking")
}

// printImported writes the report of an import: the confirmation, then
// one section for each kind of change the import made, each section only
// when it has items: the skills added, updated, whose placements changed
// and skipped, each by its name with the agents it is placed in now or the
// reason of the skip; the sources added, and those that could not be added
// with the source add of each; then the agents enabled, and last how many skills
// were up to date already. Every value the snapshot supplies is sanitised:
// agentx did not write it, and a file handed from another machine may hold
// anything. settings are the settings the import wrote, and run what it did
// with their sources.
func (inv *invocation) printImported(states []importSkillEvent, settings home.Settings, run *applyRun) {
	out := inv.out
	out.done("Snapshot applied")
	names := map[string]string{}
	var enabled []string
	for _, c := range scan.Detect(inv.dirs) {
		names[c.Slug()] = c.Name()
		if !containsString(settings.DisabledConfigurations, c.Slug()) {
			enabled = append(enabled, c.Name())
		}
	}
	by := map[string][]importSkillEvent{}
	for _, st := range states {
		by[st.Action] = append(by[st.Action], st)
	}
	printSkillSection(out, "Skills added", by[importInstalled], names)
	printSkillSection(out, "Skills updated", by[importUpdated], names)
	printSkillSection(out, "Placements changed", append(by[importPlaced], by[importUnplaced]...), names)
	if skipped := by[importSkipped]; len(skipped) > 0 {
		printSection(out, "Skills skipped", len(skipped))
		t := &table{}
		for _, st := range skipped {
			name, reason := sanitised(st.Name), sanitised(st.Reason)
			t.add(c(name, plain), c(strings.TrimPrefix(reason, name+" "), warnStyle))
		}
		out.render(t, "  ")
	}
	var added []sourceEvent
	var failed []home.Source
	for _, src := range settings.Sources {
		if ev, ok := run.added[src.URL]; ok {
			added = append(added, ev)
		}
		if _, ok := run.failed[src.URL]; ok {
			failed = append(failed, src)
		}
	}
	if len(added) > 0 {
		printSection(out, "Sources added", len(added))
		t := &table{}
		for _, ev := range added {
			kind := c("", muted)
			if ev.Hub {
				kind = c("hub", muted)
			}
			t.add(c(sanitised(ev.URL), plain), kind)
		}
		out.render(t, "  ")
	}
	if len(failed) > 0 {
		printSection(out, "Sources not added", len(failed))
		for _, src := range failed {
			out.print("  ", out.paint(label, sourceAddLine(src)))
		}
	}
	out.print()
	out.print(out.paint(heading, "Agents enabled"))
	if len(enabled) == 0 {
		out.print("  ", out.paint(muted, "none"))
	} else {
		out.print("  ", strings.Join(enabled, ", "))
	}
	if kept := len(by[importKept]); kept > 0 {
		out.print()
		out.print(out.paint(muted, plural(kept, "skill")+" already up to date"))
	}
}

// printSection writes the heading of one section of the report: a blank
// line, then the title with the number of its items.
func printSection(out *writer, title string, n int) {
	out.print()
	out.print(out.paint(heading, fmt.Sprintf("%s (%d)", title, n)))
}

// printSkillSection writes one section of skills, each with the agents it
// is placed in once the import is done, by name where the configuration is
// detected here and by id otherwise; nothing when there are none.
func printSkillSection(out *writer, title string, states []importSkillEvent, names map[string]string) {
	if len(states) == 0 {
		return
	}
	printSection(out, title, len(states))
	t := &table{}
	for _, st := range states {
		agents := c("not placed", muted)
		if len(st.Placements) > 0 {
			shown := make([]string, 0, len(st.Placements))
			for _, id := range st.Placements {
				if name, ok := names[id]; ok {
					id = name
				}
				shown = append(shown, id)
			}
			agents = c(strings.Join(shown, ", "), plain)
		}
		t.add(c(sanitised(st.Name), plain), agents)
	}
	out.render(t, "  ")
}

// unadded is the sources of settings, the settings an import just wrote,
// that this machine has not added: those it holds no remote of, in the
// source's repository or, for the hub, in the store, or a remote that is
// not the one the entry wants, as an import of
// settings naming another pin leaves it, and those it never fetched, whose
// source ref it does not hold or, for the hub, of which it holds
// no remote-tracking branch and no record of a fetch, see forkCount. An
// import restores the settings entry of a source alone, so on the machine
// an import makes every source is one of these, and the import adds each
// one. A source whose remote is there, as this machine wrote it, and that
// was fetched needs nothing, so a second import of an unchanged snapshot
// reaches no remote for it. The sources are in the settings' order.
func (inv *invocation) unadded(ctx context.Context, settings home.Settings) ([]home.Source, error) {
	gitDir, exists, err := gitx.CheckStore(ctx, inv.git, inv.dirs.Home)
	if err != nil {
		return nil, storeFailure(err)
	}
	var remotes map[string]source.Remote
	if exists {
		remotes = source.Remotes(ctx, inv.git, gitDir)
	}
	var ids []string
	for _, src := range settings.Sources {
		if !src.Hub {
			ids = append(ids, source.ID(src.URL))
		}
	}
	commits, err := source.Commits(ctx, inv.git, inv.dirs.Home, ids)
	if err != nil {
		return nil, storeFailure(err)
	}
	var missing []home.Source
	for _, src := range settings.Sources {
		id := source.ID(src.URL)
		r, ok := remotes[id]
		if !src.Hub && commits[id] != "" {
			r, ok = source.Remotes(ctx, inv.git, source.RepoDir(inv.dirs.Home, id))[id]
		}
		inLine, fetched := ok && r == source.RemoteOf(src), commits[id] != ""
		if inLine && src.Hub {
			if _, fetched, err = inv.forkCount(ctx, gitDir, src, source.RemoteName(id)); err != nil {
				return nil, storeFailure(err)
			}
		}
		if inLine && fetched {
			continue
		}
		missing = append(missing, src)
	}
	return missing, nil
}

// sourceAddLine is the command that adds src again as the settings hold
// it, every word of it quoted for a POSIX shell.
func sourceAddLine(src home.Source) string {
	line := "agentx source add " + sourceAddArg(src.URL, src.Pin)
	if src.Hub {
		line = "agentx source add " + shellWord(sanitised(src.URL)) + " --hub"
	}
	return line
}

// sourceAddArg is the argument of a source add that adds a source again as
// the settings hold it: the URL, with the pin when there is one, sanitised
// and quoted for a POSIX shell. Every line that tells the user to add a
// source the settings already hold writes it this way, so that following
// one keeps the pin.
func sourceAddArg(url, pin string) string {
	arg := sanitised(url)
	if pin != "" {
		arg += "#" + sanitised(pin)
	}
	return shellWord(arg)
}

// shellSafe is characters a POSIX shell takes literally wherever they stand
// in a word, # too but for the first place, where it opens a comment. The
// list is short on purpose: a character left off it costs a pair of quotes,
// one wrongly on it runs a command.
const shellSafe = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._/:@%+=,#-"

// shellWord makes text a line tells the user to run into the one word a
// POSIX shell reads back as that text. The text comes from an export or
// from the name of a library directory, and a URL, a pin and a name agentx
// accepts may still hold $, &, ; or a quote, so pasted bare it could run a
// command of its own or hand agentx another argument. Text of safe
// characters alone prints as it is; anything else is single quoted, the one
// quoting in which nothing is special, with each single quote it holds
// closed, escaped and reopened.
func shellWord(text string) string {
	if text != "" && text[0] != '#' && strings.IndexFunc(text, func(r rune) bool { return !strings.ContainsRune(shellSafe, r) }) < 0 {
		return text
	}
	return "'" + strings.ReplaceAll(text, "'", `'\''`) + "'"
}

// importSummary is what the result event says the import did: how many
// skills took each action and how many sources were added, or not, leaving
// out every count of none.
func importSummary(states []importSkillEvent, run *applyRun) string {
	counts := map[string]int{}
	for _, st := range states {
		counts[st.Action]++
	}
	var parts []string
	for _, p := range []struct {
		n    int
		what string
	}{
		{counts[importInstalled], " added"},
		{counts[importUpdated], " updated"},
		{counts[importPlaced] + counts[importUnplaced], " placed differently"},
		{counts[importSkipped], " skipped"},
		{counts[importKept], " already up to date"},
	} {
		if p.n > 0 {
			parts = append(parts, plural(p.n, "skill")+p.what)
		}
	}
	if n := len(run.added); n > 0 {
		parts = append(parts, plural(n, "source")+" added")
	}
	if n := len(run.failed); n > 0 {
		parts = append(parts, plural(n, "source")+" not added")
	}
	if len(parts) == 0 {
		return "snapshot applied"
	}
	return "snapshot applied: " + strings.Join(parts, ", ")
}
