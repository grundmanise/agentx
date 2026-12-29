package home

import (
	"cmp"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"time"
)

// Install is when one skill last entered the library of this machine and
// when it last left it, kept in installs.json by the skill's logical asset
// (ADR 0027): a skill of a source by the source's canonical URL and the
// skill's directory name in it, a skill of this machine by its name. A
// skill its source moves to another folder keeps its entry, and a renamed
// one is another skill. Only the last of each is kept: an add overwrites
// added and leaves removed as it was, and a removal the other way round. An
// unmanaged skill has no entry, since nothing but its content says which
// skill it is. For a skill of a source it also keeps the version this
// machine last installed or updated it to, by its content hash, with a
// commit of the source that holds that version: a source's repository holds
// only its latest commit, so this is what lets a snapshot name the commit
// another machine fetches that version at. For a fork of this machine it
// keeps the version of its upstream it last took in the same way, which its
// first publish names. The file is a record of facts
// this machine saw happen, one writer for each machine.
type Install struct {
	Source       string `json:"source,omitempty"`        // the canonical URL of the source, for a skill of one
	Dir          string `json:"dir,omitempty"`           // the skill's directory name in that source, the repository's name for one at its root
	Name         string `json:"name"`                    // the name of a skill of this machine; for a skill of a source, the library name it last had on this machine
	Added        string `json:"added,omitempty"`         // RFC 3339 in UTC; absent when this machine never saw it added
	Removed      string `json:"removed,omitempty"`       // RFC 3339 in UTC; absent when this machine never saw it removed
	Hash         string `json:"hash,omitempty"`          // the content hash of the version last installed or updated to
	SourceCommit string `json:"source_commit,omitempty"` // a commit of the source that holds that version
}

// SourceInstall is the logical asset of the skill called name in the library
// whose directory in the source with the canonical URL url is named dir,
// for RecordInstalls.
func SourceInstall(name, url, dir string) Install {
	return Install{Source: url, Dir: dir, Name: name}
}

// OwnInstall is the logical asset of the skill of this machine called name,
// for RecordInstalls.
func OwnInstall(name string) Install { return Install{Name: name} }

// asset is the key an entry is kept by; "" for one that names no logical
// asset, which is never recorded.
func (i Install) asset() string {
	switch {
	case i.Source != "" && i.Dir != "":
		return "source\x00" + i.Source + "\x00" + i.Dir
	case i.Source == "" && i.Name != "":
		return "own\x00" + i.Name
	}
	return ""
}

func installsPath(dir string) string { return filepath.Join(dir, "installs.json") }

// LoadInstalls reads the installs file, its entries in the order they are
// stored; a missing file is empty.
func LoadInstalls(dir string) ([]Install, error) {
	path := installsPath(dir)
	b, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return []Install{}, nil
	}
	if err != nil {
		return nil, err
	}
	var list []Install
	if err := json.Unmarshal(b, &list); err != nil {
		return nil, fmt.Errorf("parse %s: not an installs file", path)
	}
	if list == nil {
		list = []Install{}
	}
	return list, nil
}

// RecordInstalls stamps at on every skill of added as the time it entered
// the library and on every skill of removed as the time it left it, and
// takes the name each one carries as its name, as a journaled replacement
// of the installs file. A skill of added that carries a version, its hash
// and source commit, has that version recorded too, see RecordVersions.
// Call it under the exclusive lock, once the mutation that added or
// removed the skills is applied. An entry that names no logical asset is
// passed over. The file is derived state, so the version file is not
// touched here: the mutation it follows rewrites it.
func RecordInstalls(dir string, at time.Time, added, removed []Install) error {
	if len(added)+len(removed) == 0 {
		return nil
	}
	when := at.UTC().Format(time.RFC3339)
	return recordInto(dir, func(stamp func([]Install, func(*Install, Install))) {
		stamp(added, func(e *Install, c Install) {
			e.Added = when
			if c.Hash != "" {
				e.Hash, e.SourceCommit = c.Hash, c.SourceCommit
			}
		})
		stamp(removed, func(e *Install, _ Install) { e.Removed = when })
	})
}

// RecordVersions records the version every skill of versions is at now,
// its hash and source commit, and takes the name each one carries as its
// name, leaving its dates as they were, as RecordInstalls writes the
// file. An update calls it once its mutation is applied.
func RecordVersions(dir string, versions []Install) error {
	if len(versions) == 0 {
		return nil
	}
	return recordInto(dir, func(stamp func([]Install, func(*Install, Install))) {
		stamp(versions, func(e *Install, c Install) { e.Hash, e.SourceCommit = c.Hash, c.SourceCommit })
	})
}

// recordInto reads the installs file, lets changes stamp entries onto it,
// each change onto the entry of its logical asset, made when there is
// none, and replaces the file with the result, sorted.
func recordInto(dir string, changes func(stamp func([]Install, func(*Install, Install)))) error {
	stored, err := LoadInstalls(dir)
	if err != nil {
		stored = []Install{} // an unreadable file is replaced
	}
	changes(func(list []Install, set func(*Install, Install)) {
		for _, c := range list {
			key := c.asset()
			if key == "" {
				continue
			}
			i := slices.IndexFunc(stored, func(e Install) bool { return e.asset() == key })
			if i < 0 {
				stored = append(stored, Install{Source: c.Source, Dir: c.Dir})
				i = len(stored) - 1
			}
			stored[i].Name = c.Name
			set(&stored[i], c)
		}
	})
	slices.SortFunc(stored, func(a, b Install) int {
		return cmp.Or(cmp.Compare(a.Source, b.Source), cmp.Compare(a.Dir, b.Dir), cmp.Compare(a.Name, b.Name))
	})
	b, err := json.MarshalIndent(stored, "", "  ")
	if err != nil {
		return err
	}
	return replaceFile(dir, installsPath(dir), append(b, '\n'))
}
