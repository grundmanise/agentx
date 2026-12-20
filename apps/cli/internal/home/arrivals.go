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

// Arrival is when a fetch of this machine first found a skill in a shared
// source that the commit the source was fetched at before did not hold,
// kept in arrivals.json by the skill's logical asset (ADR 0027): the
// source's canonical URL and the skill's directory name in it, the
// repository's name for one at its root, as an Install of it names it. A
// skill the source holds when it is added never arrives. An entry stays
// while the source holds the skill, its folder and name following the
// source's, and goes with it: when a fetch finds the source no longer
// holds it, and when the source is removed. The file is a record of facts
// this machine saw happen, one writer for each machine; which of them
// still count as new is the reader's to decide.
type Arrival struct {
	Source  string `json:"source"`  // the canonical URL of the source
	Dir     string `json:"dir"`     // the skill's directory name in that source, the repository's name for one at its root
	Subpath string `json:"subpath"` // where the source holds it now, "" for its root
	Name    string `json:"name"`    // its name in the source
	Time    string `json:"time"`    // RFC 3339 in UTC: when this machine's fetch first found it
}

// FetchedSource is what one fetch that moved a shared source found there,
// for RecordArrivals: Skills, every skill the source holds now, each with
// its Dir, Subpath and Name, and Appeared, the directory names of those the
// commit it moved from did not hold.
type FetchedSource struct {
	Source   string
	Skills   []Arrival
	Appeared []string
}

func arrivalsPath(dir string) string { return filepath.Join(dir, "arrivals.json") }

// LoadArrivals reads the arrivals file, its entries in the order they are
// stored; a missing file is empty.
func LoadArrivals(dir string) ([]Arrival, error) {
	path := arrivalsPath(dir)
	b, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return []Arrival{}, nil
	}
	if err != nil {
		return nil, err
	}
	var list []Arrival
	if err := json.Unmarshal(b, &list); err != nil {
		return nil, fmt.Errorf("parse %s: not an arrivals file", path)
	}
	if list == nil {
		list = []Arrival{}
	}
	return list, nil
}

// RecordArrivals stamps at on every skill that appeared in a source of
// fetched and has no entry yet, drops the entries of those sources whose
// skill they no longer hold, and takes the folder and name each kept one
// has now. Call it under the exclusive lock the fetch is recorded under.
// The file is written whole or not at all, and not when nothing changed;
// no journal covers it: losing it only loses which skills arrived.
func RecordArrivals(dir string, at time.Time, fetched []FetchedSource) error {
	if len(fetched) == 0 {
		return nil
	}
	return rewriteArrivals(dir, func(stored []Arrival) []Arrival {
		return mergeArrivals(stored, at.UTC().Format(time.RFC3339), fetched)
	})
}

// DropArrivals drops every entry of the source with the canonical URL
// source, as RecordArrivals writes the file, for a removal of the source.
func DropArrivals(dir, source string) error {
	return rewriteArrivals(dir, func(stored []Arrival) []Arrival {
		return slices.DeleteFunc(slices.Clone(stored), func(a Arrival) bool { return a.Source == source })
	})
}

// rewriteArrivals replaces the arrivals file with what change makes of its
// entries, unless that is what it holds already. A file that cannot be
// read is replaced.
func rewriteArrivals(dir string, change func([]Arrival) []Arrival) error {
	stored, err := LoadArrivals(dir)
	unreadable := err != nil
	if unreadable {
		stored = []Arrival{}
	}
	list := change(stored)
	if !unreadable && slices.Equal(list, stored) {
		return nil
	}
	b, err := json.MarshalIndent(list, "", "  ")
	if err != nil {
		return err
	}
	return writeAtomic(arrivalsPath(dir), append(b, '\n'))
}

// mergeArrivals is stored with what fetched found, see RecordArrivals, at
// the time when, sorted by source and dir. A skill is matched by its
// directory name, so that one its source moved to another folder keeps
// its entry; of two skills of one source with the same directory name, the
// first in Skills is the one an entry follows.
func mergeArrivals(stored []Arrival, when string, fetched []FetchedSource) []Arrival {
	merged := slices.Clone(stored)
	for _, f := range fetched {
		now := map[string]Arrival{}
		for _, sk := range f.Skills {
			if _, ok := now[sk.Dir]; !ok {
				now[sk.Dir] = sk
			}
		}
		kept := map[string]bool{}
		merged = slices.DeleteFunc(merged, func(a Arrival) bool {
			_, held := now[a.Dir]
			return a.Source == f.Source && !held
		})
		for i, a := range merged {
			if a.Source == f.Source {
				merged[i].Subpath, merged[i].Name = now[a.Dir].Subpath, now[a.Dir].Name
				kept[a.Dir] = true
			}
		}
		for _, d := range f.Appeared {
			sk, ok := now[d]
			if !ok || kept[d] {
				continue
			}
			merged = append(merged, Arrival{Source: f.Source, Dir: d, Subpath: sk.Subpath, Name: sk.Name, Time: when})
			kept[d] = true
		}
	}
	slices.SortStableFunc(merged, func(a, b Arrival) int {
		return cmp.Or(cmp.Compare(a.Source, b.Source), cmp.Compare(a.Dir, b.Dir))
	})
	return merged
}
