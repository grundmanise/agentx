package cli

import (
	"time"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
)

// recordArrivals notes in arrivals.json the skills that appeared in each
// source of results whose fetch moved its ref, see home.RecordArrivals,
// now: in a shared source, a skill folder; on the hub, a skill branch,
// such as one another machine published, by its name. A source s no
// longer holds is passed over. Every command that fetches a
// shared source calls it under the exclusive lock it records the fetch
// under, since the next fetch of the source starts from the commit this
// one brought and could not tell what appeared on the way. The file is a
// record for the inventory to report, so one that cannot be written is a
// warning: the fetch happened all the same.
func (inv *invocation) recordArrivals(s home.Settings, results []source.Result) {
	var fetched []home.FetchedSource
	for _, res := range results {
		url := res.Source.URL
		if res.Err != nil || res.Listing.Whole == nil {
			continue
		}
		i := s.FindSource(url)
		if i < 0 {
			continue
		}
		dir := func(sk source.Skill) string { return source.SkillDir(url, sk.Subpath) }
		if s.Sources[i].Hub {
			dir = func(sk source.Skill) string { return sk.Name }
		}
		f := home.FetchedSource{Source: url}
		for _, sk := range res.Listing.Whole {
			f.Skills = append(f.Skills, home.Arrival{Source: url, Dir: dir(sk), Subpath: sk.Subpath, Name: sk.Name})
		}
		for _, sk := range res.Listing.Appeared {
			f.Appeared = append(f.Appeared, dir(sk))
		}
		fetched = append(fetched, f)
	}
	if err := home.RecordArrivals(inv.dirs.Home, time.Now(), fetched); err != nil {
		inv.out.warn("could not record the skills that appeared in sources: " + err.Error())
	}
}

// dropArrivals drops from arrivals.json every skill that appeared in the
// source at url, for its removal, under the lock the removal holds. A
// file that cannot be written is a warning, as for recordArrivals.
func (inv *invocation) dropArrivals(url string) {
	if url == "" {
		return
	}
	if err := home.DropArrivals(inv.dirs.Home, url); err != nil {
		inv.out.warn("could not drop the skills that appeared in " + url + ": " + err.Error())
	}
}
