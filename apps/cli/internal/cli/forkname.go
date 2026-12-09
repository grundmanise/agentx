package cli

import (
	"context"
	"regexp"
	"sort"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
)

// forkName is the Agent Skills name grammar, which every name agentx gives
// a fork or a skill made by skill new follows: lowercase letters, digits
// and hyphens, with no hyphen at the start or the end and no two in a row.
// It is a strict subset of the names git accepts for a branch. A name agentx
// takes as it finds it, an imported folder's or a hub branch's, need not
// follow it, see heldNameRefusal: Skillshare's owner__skill folders don't.
var forkName = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)

// forkNameLimit is the longest name the grammar allows.
const forkNameLimit = 64

// forkNameRule is the grammar as a refusal states it.
const forkNameRule = "use 1 to 64 lowercase letters, digits and hyphens, with no hyphen at the start or end and no two in a row"

// forkNameRefusal is "" for a name agentx can give a fork, and otherwise
// the refusal of the name, the rule it breaks included.
func forkNameRefusal(name string) string {
	if len(name) > forkNameLimit || !forkName.MatchString(name) {
		return sanitised(name) + " is not a valid skill name: " + forkNameRule
	}
	return ""
}

// heldNameRefusal is "" for a name the library can hold a hub skill's
// directory under and the store its branch, see nameRefusal, and otherwise
// the refusal of the name. It is all a name agentx takes as it finds it has
// to meet: the folder name of a skill it imports, and the name of a hub
// branch it installs. Two such names that differ only by case are kept
// apart by nameTaken.
func heldNameRefusal(name string) string {
	if why := nameRefusal(name); why != "" {
		return sanitised(name) + " " + why
	}
	return ""
}

// nameTaken finds the branch of either namespace whose name is name, or
// differs from it only by case, other than the one called except, which is
// the source's own branch of a fork, "" for none. The comparison ignores
// case because the store may sit on a file system that does, where
// two such branches would be one.
func nameTaken(records map[string]lineage.Record, name, except string) (lineage.Record, bool) {
	names := make([]string, 0, len(records))
	for n := range records {
		names = append(names, n)
	}
	sort.Strings(names) // the same answer every time, should two differ by case from name
	for _, n := range names {
		if n != except && strings.EqualFold(n, name) {
			return records[n], true
		}
	}
	return lineage.Record{}, false
}

// checkForkName refuses, with exit code 6, a name agentx cannot hold a hub
// skill under: one the library or the store cannot hold, see
// heldNameRefusal, one git would not take for a branch, which that already
// rules out and git is asked about all the same, and one the store already
// holds a branch of, in either namespace and whatever its case. A caller
// that names a new skill checks forkName first. records are the home
// repo's branches; except is the source's own, see nameTaken; hint is what
// the refusal of a taken name says to do.
func (inv *invocation) checkForkName(ctx context.Context, records map[string]lineage.Record, name, except, hint string) error {
	if refusal := heldNameRefusal(name); refusal != "" {
		return fail(exitRefused, refusal, "choose a name such as my-skill")
	}
	if err := inv.git.CheckBranchName(ctx, strings.TrimPrefix(lineage.ForkRef(name), "refs/heads/")); err != nil {
		return fail(exitRefused, name+" is not a name git accepts for a branch: "+err.Error(), "choose a name such as my-skill")
	}
	return takenRefusal(records, name, except, hint)
}

// takenRefusal is the refusal of a name the store holds a branch of,
// nil when it holds none. It is read again under the lock, where nothing but
// the branches can have changed.
func takenRefusal(records map[string]lineage.Record, name, except, hint string) error {
	rec, taken := nameTaken(records, name, except)
	if !taken {
		return nil
	}
	what := "a skill of a shared source"
	if rec.Kind == lineage.KindFork {
		what = "a hub skill"
	}
	message := "the store already holds " + sanitised(rec.Name) + " as " + what
	if rec.Name != name {
		message += ", which differs from " + name + " only by case"
	}
	return fail(exitRefused, message, hint)
}
