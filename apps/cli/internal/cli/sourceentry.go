package cli

import (
	"slices"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
)

// sourceRefusal is why src is not a source entry agentx would write, and ""
// when it is one. Every field is held to the rule of the command that
// writes it: url and alias are both URLs of a source and are stored
// canonical; address is another address of the repository of url, as
// source.Parse writes it; pin and default_branch are refs this machine
// hands to git, which source.ValidRef exists to check before that happens;
// last_fetched and access_checked are dates agentx wrote; access is a word
// agentx writes, unknown written as no key at all. The messages name the
// entry by its url, which is canonical by the time they are reached. Pure.
func sourceRefusal(src home.Source) string {
	urls := []string{src.URL}
	if src.Alias != "" {
		urls = append(urls, src.Alias)
	}
	for _, url := range urls {
		if why := badSourceURL(url); why != "" {
			return why
		}
	}
	if src.Address != "" {
		if at, err := source.Parse(src.Address); err != nil || at != (source.Source{URL: src.URL, Address: src.Address}) {
			return src.URL + " has an address that is not one of that repository"
		}
	}
	switch {
	case src.Pin != "" && !source.ValidRef(src.Pin):
		return src.URL + " is pinned to " + clipped(src.Pin) + ", which is not a ref git accepts"
	case src.Access != "" && src.Access != home.AccessWritable && src.Access != home.AccessReadOnly:
		return src.URL + " has the access " + clipped(src.Access) + ", and agentx writes writable or read-only, or none while it is unknown"
	case src.AccessChecked != "" && !fetchTime(src.AccessChecked):
		return src.URL + " had its access checked at " + clipped(src.AccessChecked) + ", which is not RFC 3339 in UTC"
	case src.DefaultBranch != "" && !source.ValidRef(src.DefaultBranch):
		return src.URL + " has the default branch " + clipped(src.DefaultBranch) + ", which is not a ref git accepts"
	case src.LastFetched != "" && !fetchTime(src.LastFetched):
		return src.URL + " was last fetched at " + clipped(src.LastFetched) + ", which is not RFC 3339 in UTC"
	case src.Added != "" && !addedTime(src.Added):
		return src.URL + " was added at " + clipped(src.Added) + ", which is not RFC 3339 in UTC"
	}
	return ""
}

// sourcesRefusal is why sources is not a list agentx would write, "" when
// it is one: an entry sourceRefusal refuses, a source listed twice, a list
// out of order or more than one default. SetSource keeps the list sorted by
// url and holds one entry per source, so two entries for one source are a
// list agentx did not write and a pin or an alias silently lost: FindSource
// only ever sees the first. Pure.
func sourcesRefusal(sources []home.Source) string {
	seen := map[string]bool{}
	chosen := ""
	for _, src := range sources {
		if why := sourceRefusal(src); why != "" {
			return why
		}
		switch {
		case seen[src.URL]:
			return src.URL + " is listed twice"
		case src.Default && chosen != "":
			return "both " + chosen + " and " + src.URL + " are marked as the default"
		}
		if src.Default {
			chosen = src.URL
		}
		seen[src.URL] = true
	}
	if !slices.IsSortedFunc(sources, func(a, b home.Source) int { return strings.Compare(a.URL, b.URL) }) {
		return "the sources must be sorted by url"
	}
	return ""
}

// sourceOf is the whole source a settings entry names, at the pin and the
// address the entry holds.
func sourceOf(entry home.Source) source.Source {
	return source.Source{URL: entry.URL, Address: entry.Address, Ref: entry.Pin}
}
