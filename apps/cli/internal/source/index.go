package source

import (
	"context"
	"sort"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
)

// Index is the skill list of every source of this machine, held in memory
// so that a search is answered without a git process and without the lock.
// It is never changed in place: a rebuild is a new Index, and BuildIndex
// returns the one it was given when nothing changed.
type Index struct {
	Sources []Indexed          // sorted by canonical URL
	read    map[string]reading // what this build made of each source, keyed by its URL and commit
}

// reading is what one build made of one source at one commit: the skills
// the store held for it, none for a source not fetched yet.
// A source whose listing failed has no reading at all, so the next build
// reads it again instead of serving an empty listing for as long as the ref
// stands still: the failure is the store's answer now, not a
// property of the commit.
type reading struct {
	skills []Skill
}

// readingAt is what the build that produced idx made of the source that key
// names, and whether it made anything of it. A nil index has nothing.
func (idx *Index) readingAt(key string) (reading, bool) {
	if idx == nil {
		return reading{}, false
	}
	got, ok := idx.read[key]
	return got, ok
}

// Indexed is one source in the index at the commit its ref holds.
type Indexed struct {
	URL    string
	Commit string  // empty when the source has not been fetched
	Skills []Skill // as List reads them, sorted by subpath
}

// Match is one search result: a skill and the source it is in. The source
// is named by its canonical URL, which is what `agentx skill add` takes and
// what `agentx source list` prints, so a result can be acted on as it is.
type Match struct {
	Source      string `json:"source"`
	Subpath     string `json:"subpath"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Tree        string `json:"tree"`
}

// Search lists the skills whose name or description contains query, compared
// case-insensitively, sorted by source canonical URL, then name, then
// subpath. Nothing matching is an empty, non-nil slice, and so is a search
// of a nil index. It reads memory only.
func (idx *Index) Search(query string) []Match {
	matches := []Match{}
	if idx == nil {
		return matches
	}
	q := strings.ToLower(query)
	for _, src := range idx.Sources {
		for _, s := range src.Skills {
			if strings.Contains(strings.ToLower(s.Name), q) || strings.Contains(strings.ToLower(s.Description), q) {
				matches = append(matches, Match{Source: src.URL, Subpath: s.Subpath, Name: s.Name, Description: s.Description, Tree: s.Tree})
			}
		}
	}
	sort.Slice(matches, func(i, j int) bool {
		a, b := matches[i], matches[j]
		if a.Source != b.Source {
			return a.Source < b.Source
		}
		if a.Name != b.Name {
			return a.Name < b.Name
		}
		return a.Subpath < b.Subpath
	})
	return matches
}

// Listing is the source at url as the index holds it, and whether the
// index holds a listing of it: false for a URL that is no source of
// the index and for a source the store could not list. It reads memory only.
func (idx *Index) Listing(url string) (Indexed, bool) {
	if idx == nil {
		return Indexed{}, false
	}
	for _, src := range idx.Sources {
		if src.URL == url {
			_, listed := idx.read[src.URL+"\x00"+src.Commit]
			return src, listed
		}
	}
	return Indexed{}, false
}

// BuildIndex lists the skills of every source in urls, the canonical URLs
// the machine settings hold, from the repositories of agentx home at homeDir
// alone, each source's own: no network, and the whole of each source rather
// than a subpath, since a subpath scopes one listing and is never stored.
//
// prev is the index of the previous build. The commits of the sources are
// read one for-each-ref per source, in parallel, see Commits, and a source
// still at the commit prev read it at keeps prev's skills rather than being
// listed again; when every source is, prev itself is returned and nothing
// else runs, so a rescan that follows a change elsewhere on the machine
// costs those reads alone, and a machine with no source fetched costs none.
// A source prev could not list is listed again whatever its commit, so an
// index built while the store could not answer for one source recovers on
// the next build rather than holding that source empty until its ref moves.
// warnings, sorted, name the sources the store cannot list whole, by every
// build, since each lists them again. A source never fetched is no warning:
// it is in the index with no skills, and the update check that fetches it
// says when it cannot.
func BuildIndex(ctx context.Context, r *gitx.Runner, homeDir string, urls []string, prev *Index) (idx *Index, warnings []string, err error) {
	idx = &Index{Sources: []Indexed{}, read: map[string]reading{}}
	if len(urls) == 0 {
		return idx, nil, nil
	}
	ids := make([]string, len(urls))
	for i, url := range urls {
		ids[i] = ID(url)
	}
	commits, err := Commits(ctx, r, homeDir, ids)
	if err != nil {
		return nil, nil, err
	}
	seen := map[string]bool{}
	for _, url := range urls {
		if url == "" || seen[url] {
			continue
		}
		seen[url] = true
		idx.Sources = append(idx.Sources, Indexed{URL: url, Commit: commits[ID(url)], Skills: []Skill{}})
	}
	sort.Slice(idx.Sources, func(i, j int) bool { return idx.Sources[i].URL < idx.Sources[j].URL })
	// Every source served from prev and no source gone or arrived means the
	// index prev holds is this one, so prev is returned as it is and nothing
	// ran but the for-each-ref above.
	unchanged := prev != nil && len(prev.Sources) == len(idx.Sources)
	for i := range idx.Sources {
		src := &idx.Sources[i]
		key := src.URL + "\x00" + src.Commit
		got, ok := prev.readingAt(key)
		if !ok {
			unchanged = false
			var failed string
			if got, failed = readSource(ctx, r, RepoDir(homeDir, ID(src.URL)), src.URL, src.Commit); failed != "" {
				// Deliberately not remembered: the next build asks the
				// store again rather than caching what it could not
				// answer.
				warnings = append(warnings, failed)
				continue
			}
		}
		idx.read[key] = got
		src.Skills = got.skills
	}
	if unchanged {
		return prev, nil, nil
	}
	sort.Strings(warnings)
	return idx, warnings, nil
}

// readSource lists one source of the index from the store. It
// returns the reading to remember, or, when the store could not
// answer for the source at all, the warning that says so and no reading.
func readSource(ctx context.Context, r *gitx.Runner, gitDir, url, commit string) (reading, string) {
	if commit == "" {
		// Not a failure to try again: nothing but a fetch gives an unfetched
		// source a ref, and a fetch moves it, which is a reading of its own.
		return reading{skills: []Skill{}}, ""
	}
	listing, err := List(ctx, r, gitDir, Source{URL: url})
	if err != nil {
		return reading{}, "source " + url + ": " + err.Error() + ", its skills cannot be searched"
	}
	return reading{skills: listing.Skills}, ""
}
