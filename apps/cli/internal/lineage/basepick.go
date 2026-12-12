package lineage

// A merge of two histories of one fork, as the hub step of an update or
// a publish makes when both this machine and the hub moved on,
// records which import is the fork's base afterwards in its Agentx-Base
// trailer, since the next update from upstream merges with that import as
// its base. When both sides are on the same import, that is it. When they
// took different versions of the same upstream, the remote side's is the
// base only when it is this machine's update candidate for the skill: the
// version the last update check here found in the source, which this
// machine would take next anyway. Anything else keeps this machine's base:
// a version this machine's check never found, an older one, or bases from
// two different sources or directories. A base kept that way costs at most
// a conflict on the next update from upstream; no content is ever lost over
// it, and no time, order of import or source history is ever read to
// guess.

// comparable reports whether two different bases are two versions of one
// upstream skill: both read, both from the same source and of the same
// directory name, with different content.
func comparable(local, remote ForkLineage) bool {
	return local.Base != "" && remote.Base != "" && local.Problem == "" && remote.Problem == "" &&
		local.Import.Source == remote.Import.Source && local.Import.Dir() == remote.Import.Dir() &&
		local.Import.Hash != remote.Import.Hash
}

// PickBase is the base a merge of the local and the remote side of one fork
// records: the local base, unless the two are comparable and the remote
// base is candidate, the import commit of this machine's update candidate
// for the skill, "" when it holds none.
func PickBase(local, remote ForkLineage, candidate string) string {
	if local.Base != remote.Base && comparable(local, remote) && candidate != "" && remote.Base == candidate {
		return remote.Base
	}
	return local.Base
}
