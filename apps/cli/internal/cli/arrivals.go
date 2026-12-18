package cli

import (
	"time"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/source"
)

// recordArrivals notes in arrivals.json the skills that appeared in each
// shared source of results whose fetch moved its ref, see
// home.RecordArrivals, now. A source s no longer holds is passed over, and
// so is the hub, whose fetch lists no skill. Every command that fetches a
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
		if i := s.FindSource(url); i < 0 || s.Sources[i].Hub {
			continue
		}
		f := home.FetchedSource{Source: url}
		for _, sk := range res.Listing.Whole {
			f.Skills = append(f.Skills, home.Arrival{Source: url, Dir: source.SkillDir(url, sk.Subpath), Subpath: sk.Subpath, Name: sk.Name})
		}
		for _, sk := range res.Listing.Appeared {
			f.Appeared = append(f.Appeared, source.SkillDir(url, sk.Subpath))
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
