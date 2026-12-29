package source

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
	"github.com/grundmanise/agentx/apps/cli/internal/treeid"
)

// RefPrefix is where the last fetched state of every source lives in the
// store: one ref per source id.
const RefPrefix = "refs/agentx/sources/"

// StagingRefPrefix is where a fetch in flight holds the commit it is still
// filling in, one ref per fetch. A fetch reaches a source over two network
// round trips – the commit and its trees, then the SKILL.md blobs – and
// between them there is a commit the store can read whose blobs are
// not here yet. Staging keeps that commit off RefPrefix until it is whole,
// so nothing that reads a source ref can see a half fetched one.
const StagingRefPrefix = "refs/agentx/fetching/"

// RemoteName is the store remote of the source with id.
func RemoteName(id string) string { return "src-" + id }

// Ref is the store ref that holds the last fetched commit of the
// source with id.
func Ref(id string) string { return RefPrefix + id }

// StagingRef is the ref the configured refspec of the source with id
// names. Fetch stages on a ref of its own instead; this one is written only
// by the full fetch FetchObjects falls back to, which takes the remote as
// configured. Nothing reads it.
func StagingRef(id string) string { return StagingRefPrefix + id }

// stagingRunRef is the ref one fetch of the source with id stages on,
// under a name of that fetch's own: two commands fetching the same source
// at once, the serve child's update check and a source fetch among them,
// never write, read or delete each other's staging ref. The run comes
// first, since a ref under refs/agentx/fetching/<id>/ could not be written
// beside refs/agentx/fetching/<id>, which the full-fetch fallback of
// FetchObjects writes.
func stagingRunRef(run, id string) string { return StagingRefPrefix + run + "/" + id }

// newFetchRun names one fetch's staging ref.
func newFetchRun() string {
	var b [8]byte
	_, _ = rand.Read(b[:])
	return hex.EncodeToString(b[:])
}

// Errors a fetch or a listing can report; the CLI maps them to exit codes.
var (
	ErrUnreachable = errors.New("cannot fetch the source")          // network, authentication or not a repository
	ErrRefNotFound = errors.New("ref not found in the source")      // the pin names no branch, tag or commit
	ErrNotFetched  = errors.New("source not fetched")               // the store holds no ref for it
	ErrNoSubpath   = errors.New("subpath not in the source")        // the subpath is not a directory at the fetched commit
	ErrIncomplete  = errors.New("the fetched source is incomplete") // an object the listing needs is not in the store
	ErrUnsafePath  = errors.New("unsafe path in the source")        // a tree entry that could be laid out outside its directory
	ErrNotABranch  = errors.New("the source is not on a branch")    // a tag, a commit, or a remote HEAD that names no branch
	ErrNoSkill     = errors.New("no skill at the subpath")          // the subpath holds no SKILL.md file at the fetched commit
)

// NotFetched is ErrNotFetched naming the source at url, the one way a
// source the store holds no ref for is reported.
func NotFetched(url string) error { return fmt.Errorf("%w: %s", ErrNotFetched, url) }

// Skill is one installable skill of a source at its fetched commit.
type Skill struct {
	Subpath     string // the skill directory from the repository root, "" for the root
	Name        string // the frontmatter name, else the directory name
	Description string
	Tree        string // the tree id of the skill directory
}

// Listing is what a source holds at its fetched commit under a subpath.
// Previous is the commit the source ref held before this fetch, empty when
// it held none and when the listing came from List. Trees maps every
// directory of the whole commit that holds a SKILL.md, the hidden ones and
// node_modules included, to its tree id: a fetch walks all of them for the
// blob batch anyway, and an update check reads a managed skill's directory
// out of it however the skill was named when it was installed. List leaves
// it nil.
//
// A fetch that moved the source ref from one commit to another also sets
// Whole, every skill of the whole source at Commit, which is Skills when
// the listing has no subpath, and Appeared, the skills of Whole whose
// directory name, see SkillDir, no skill of the source at Previous had.
// Appeared is empty when the store no longer holds the trees of Previous,
// which maintenance drops once no ref reaches them, see
// gitx.CompactSource. A first fetch, and one that left the ref where it
// was, sets neither.
type Listing struct {
	Commit   string
	Previous string
	Skills   []Skill // sorted by subpath
	Trees    map[string]string
	Whole    []Skill // sorted by subpath
	Appeared []Skill // sorted by subpath
	// published is the object the fetch put on the source ref, and held
	// the object the ref held before it, "" for none: what Unpublish takes
	// back. Both are empty for a listing List built.
	published, held string
}

// Refspec is what remote.src-<id>.fetch holds for the source: its pinned
// ref, or the remote HEAD when it follows the remote's default branch,
// onto the source's staging ref. The left side is the record of the pin.
// The right side is the staging ref and never the source ref, so that
// refs/agentx/sources/<id> is written by the update-ref at the end of a
// fetch and by nothing else: not by a fetch this code did not make, and
// not by a refspec left behind by an older or interrupted run.
func Refspec(s Source) string { return refspecOnto(s, StagingRef(s.ID())) }

// refspecOnto is the refspec that fetches the source's pinned ref, or the
// remote HEAD, onto dst.
func refspecOnto(s Source, dst string) string {
	src := "HEAD"
	if s.Ref != "" {
		src = s.Ref
	}
	return "+" + src + ":" + dst
}

// Remote is what the store's config records about one source's
// remote, each key as git config prints it: the URL it is fetched from and
// pushed to, the refspec that records its pin, and the promisor settings of
// a partial clone. A key set more than once holds every value,
// one per line, so that it equals no single value a source wants. Any key
// can be empty, since a run killed part way through writing a remote leaves
// what it had written.
type Remote struct {
	URL      string
	Refspec  string
	Promisor string
	Filter   string
}

// RemoteOf is the remote the settings entry of a source wants. Every source
// is fetched from and pushed to at the address it was given, so that git applies
// the user's own url.<base>.insteadOf and pushInsteadOf to it. A shared
// source is fetched without blobs onto its staging ref. The hub is fetched
// whole, every fork branch onto its remote-tracking branch.
func RemoteOf(entry home.Source) Remote {
	if entry.Hub {
		return Remote{URL: entry.GitURL(), Refspec: gitx.ForkRefspec(RemoteName(ID(entry.URL)))}
	}
	return Remote{
		URL:      entry.GitURL(),
		Refspec:  Refspec(Source{URL: entry.URL, Ref: entry.Pin}),
		Promisor: "true",
		Filter:   "blob:none",
	}
}

// Configure writes the remote of the source entry names into the home
// repo, the one RemoteOf describes, with no tags. A key the remote must
// not have is unset, so that a remote written for another kind of source
// comes out as the entry wants it. It is safe to repeat and updates an existing
// remote. Callers hold the lock, since git config fails rather than waits
// for its own lock file.
func Configure(ctx context.Context, r *gitx.Runner, gitDir string, entry home.Source) error {
	name := "remote." + RemoteName(ID(entry.URL)) + "."
	want := RemoteOf(entry)
	for _, kv := range [][2]string{
		{"url", want.URL},
		{"fetch", want.Refspec},
		{"tagOpt", "--no-tags"},
		{"promisor", want.Promisor},
		{"partialclonefilter", want.Filter},
	} {
		// --replace-all, since a key a user added a second value to cannot
		// be set to one value otherwise; --unset-all exits 5 for a key that
		// is not there, which is the state it is asked for. Every other
		// status, such as 3 for a config file git cannot read or 4 for one
		// it cannot write, is a failure.
		if kv[1] != "" {
			if _, err := r.Isolated(ctx, gitDir, "config", "--replace-all", name+kv[0], kv[1]); err != nil {
				return err
			}
			continue
		}
		_, status, err := r.IsolatedStatus(ctx, gitDir, 5, "config", "--unset-all", name+kv[0])
		if err != nil {
			return err
		}
		if status != 0 && status != 5 {
			return fmt.Errorf("git config --unset-all %s%s exited %d", name, kv[0], status)
		}
	}
	return nil
}

// Remotes maps the id of every source remote of the store to what
// the config records about it, read in one config --get-regexp so that a
// run over many sources checks them all in one git process. A store
// with no source remote at all makes that command exit 1, which is the
// empty map and not a failure; a config git really cannot read fails the
// write or the fetch that follows.
func Remotes(ctx context.Context, r *gitx.Runner, gitDir string) map[string]Remote {
	remotes := map[string]Remote{}
	out, err := r.Isolated(ctx, gitDir, "config", "--get-regexp", `^remote\.src-[0-9a-f]+\.(url|fetch|promisor|partialclonefilter)$`)
	if err != nil {
		return remotes
	}
	add := func(to *string, value string) {
		if *to != "" {
			value = *to + "\n" + value
		}
		*to = value
	}
	for _, line := range strings.Split(out, "\n") {
		key, value, ok := strings.Cut(line, " ")
		if !ok {
			continue
		}
		id, field, ok := strings.Cut(strings.TrimPrefix(key, "remote.src-"), ".")
		if !ok {
			continue
		}
		remote := remotes[id]
		switch field {
		case "url":
			add(&remote.URL, value)
		case "fetch":
			add(&remote.Refspec, value)
		case "promisor":
			add(&remote.Promisor, value)
		case "partialclonefilter":
			add(&remote.Filter, value)
		}
		remotes[id] = remote
	}
	return remotes
}

// Fetch fetches the commit the source's ref names into the source's
// repository, alone and without blobs, in the user's git environment, then
// the SKILL.md blobs of every skill under the subpath in one batch, and
// returns the listing built from them. A server that cannot filter or
// serve single objects gets one full fetch of that commit instead. No
// history is fetched: the repository is shallow, and what an earlier tip
// held leaves it at the next maintenance, see gitx.CompactSource. A source
// whose history was asked for is the exception, see FetchHistory. The
// remote must be configured.
//
// Nothing of this lands on the source ref until all of it has arrived. The
// two fetches write a staging ref of this fetch alone, and the source ref
// is moved onto the fetched object in one update-ref at the end, once every
// SKILL.md blob of the new commit is in the store. A fetch that
// fails anywhere therefore leaves the source ref exactly where the last
// complete fetch left it, and no reader of a source ref – the serve child
// rebuilding its index, a concurrent listing, the next command after a
// crash – ever sees a commit whose skills cannot be listed.
func Fetch(ctx context.Context, r *gitx.Runner, gitDir string, s Source) (Listing, error) {
	return FetchWith(ctx, r, gitDir, s, nil)
}

// FetchWith is Fetch that also fetches, in the batch of the SKILL.md blobs,
// the files of the skill directories dirs of the fetched commit, for a
// caller that reads them next, so that reading them needs no network.
func FetchWith(ctx context.Context, r *gitx.Runner, gitDir string, s Source, dirs []string) (Listing, error) {
	id := s.ID()
	name := RemoteName(id)
	staging := stagingRunRef(newFetchRun(), id)
	// The refspec is built from the pin this call was given, which is the
	// pin the settings hold, rather than left to remote.<name>.fetch: a
	// remote a run was interrupted before it could write tracks a ref the
	// settings do not name, and a fetch that followed it would report one
	// pin while fetching another. --refmap= is what makes the refspec here
	// the only one, since a refspec on the command line does not replace
	// the configured one: git also updates that one opportunistically.
	fetchArgs := append(baseFetchArgs(), noRefmap)
	depth := depthOf(ctx, r, gitDir, id)
	refspec := refspecOnto(s, staging)
	// The staging ref belongs to this fetch and goes with it, whether it
	// finished or failed, so a failure leaves no ref behind and the objects
	// it brought fall to the next maintenance. Only a crash can leak one:
	// nothing reads it, and source remove deletes it. The same write drops
	// the ref the configured refspec names, as a fetch always has, which
	// nothing reads either. The deletion outlives a cancelled context: it is
	// a local ref write, and leaving the ref is worse.
	defer func() {
		drop := "delete " + staging + "\ndelete " + StagingRef(id) + "\n"
		_, _ = r.IsolatedInput(context.WithoutCancel(ctx), gitDir, strings.NewReader(drop), "update-ref", "--stdin")
	}()
	if _, err := r.User(ctx, gitDir, slices.Concat(promisor(name), fetchArgs, depth, []string{"--filter=blob:none", name, refspec})...); err != nil {
		if !strings.Contains(err.Error(), "couldn't find remote ref") {
			return Listing{}, fmt.Errorf("%w: %v", ErrUnreachable, err)
		}
		if empty, lerr := holdsNoRef(ctx, r, gitDir, name); lerr != nil || !empty {
			return Listing{}, fmt.Errorf("%w: %v", ErrRefNotFound, err)
		}
		if err := stageEmpty(ctx, r, gitDir, staging); err != nil {
			return Listing{}, err
		}
	}
	fetched, commit, previous, held, err := stagedAndPrevious(ctx, r, gitDir, staging, Ref(id))
	if err != nil || commit == "" {
		// The fetch landed, so this is the ref itself: a pin that names a
		// tag pointing at something other than a commit, never a network or
		// credential problem.
		return Listing{}, fmt.Errorf("%w: the fetched ref does not name a commit: %v", ErrRefNotFound, err)
	}
	// The SKILL.md blobs of the whole repository are fetched, not only those
	// under this command's subpath. A subpath scopes a listing and is never
	// stored, so a later listing of another part of the source, or of the
	// whole of it, must find every blob it needs already here: nothing after
	// an add reads the network.
	root, err := subtree(ctx, r, gitDir, commit, "")
	if err != nil {
		return Listing{}, err
	}
	listed, err := ReadTree(ctx, r, gitDir, root)
	if err != nil {
		return Listing{}, err
	}
	all := entriesOf(listed, root, "", false)
	if len(all) > 0 {
		if err := fetchIDs(ctx, r, gitDir, name, blobsOf(all, listed, dirs)); err != nil {
			// Filtered, but single objects are refused: take everything
			// once. No stock git server does this, since
			// uploadpack.allowFilter implies allow-any-sha1-in-want and
			// setting allowAnySHA1InWant false does not take it back, so
			// this is a hosting service's own policy layer, or a ref that
			// moved and was reclaimed between the two fetches.
			if _, err := r.User(ctx, gitDir, slices.Concat(fetchArgs, []string{"--refetch"}, depth, []string{"--no-filter", name, refspec})...); err != nil {
				return Listing{}, fmt.Errorf("%w: %v", ErrUnreachable, err)
			}
		}
		// What the source ref promises is checked before it is made: a
		// server that answers the batch without sending every object it was
		// asked for would otherwise leave a readable commit whose skills no
		// later listing can read.
		if dir, err := missingBlob(ctx, r, gitDir, all); err != nil {
			return Listing{}, err
		} else if dir != "" {
			return Listing{}, fmt.Errorf("%w: %s/SKILL.md did not arrive with the fetch", ErrIncomplete, dir)
		}
	}
	trees := make(map[string]string, len(all))
	for _, e := range all {
		trees[e.dir] = e.tree
	}
	var entries []skillEntry
	if s.Subpath == "" {
		entries = filterSkipped(all)
	} else if entries, err = skillEntries(ctx, r, gitDir, commit, s.Subpath, true); err != nil {
		return Listing{}, err
	}
	skills, err := readSkills(ctx, r, gitDir, s.URL, entries)
	if err != nil {
		return Listing{}, err
	}
	var whole, appeared []Skill
	if previous != "" && previous != commit {
		whole = skills
		if s.Subpath != "" {
			if whole, err = readSkills(ctx, r, gitDir, s.URL, filterSkipped(all)); err != nil {
				return Listing{}, err
			}
		}
		appeared = appearedSince(ctx, r, gitDir, s.URL, previous, whole)
	}
	// Whole at last: one update-ref publishes the fetch, and every reader
	// goes from the previous complete commit to this one with nothing in
	// between. The object read from the staging ref is used rather than the
	// ref itself, so that a second fetch of the same source that staged a
	// newer commit meanwhile cannot be published here unverified.
	if _, err := r.Isolated(ctx, gitDir, "update-ref", Ref(id), fetched); err != nil {
		return Listing{}, err
	}
	return Listing{Commit: commit, Previous: previous, Skills: skills, Trees: trees, Whole: whole, Appeared: appeared, published: fetched, held: held}, nil
}

// EmptyCommit is the commit the source ref of an empty repository holds: a
// commit of the empty tree with no parent, the same one everywhere. It
// exists on this machine alone and is never pushed; the first publish to
// the source writes the repository's first commit in its place.
const EmptyCommit = "21331c01d197d7e3ee004ed4015add688f63cf19"

// emptyMessage is the message of EmptyCommit.
const emptyMessage = "An empty source\n"

// holdsNoRef reports whether the remote called name is an empty
// repository, one with no branch and no tag.
func holdsNoRef(ctx context.Context, r *gitx.Runner, gitDir, name string) (bool, error) {
	out, err := r.User(ctx, gitDir, "ls-remote", name)
	return strings.TrimSpace(out) == "", err
}

// stageEmpty writes EmptyCommit onto the ref staging, where the fetch of a
// repository that holds a commit puts it.
func stageEmpty(ctx context.Context, r *gitx.Runner, gitDir, staging string) error {
	commit, err := r.IsolatedInputAt(ctx, gitDir, gitx.FixedDate, strings.NewReader(emptyMessage), "commit-tree", treeid.EmptyTree)
	if err != nil {
		return err
	}
	_, err = r.Isolated(ctx, gitDir, "update-ref", staging, strings.TrimSpace(commit))
	return err
}

// appearedSince is the skills of whole, a source's skills at the commit a
// fetch brought, whose directory name, see SkillDir, no skill of the
// source at previous had. The skills of previous are found as a listing of
// the whole source finds them, from its trees alone, which the store keeps
// until maintenance drops what no ref reaches: none appeared when they are
// gone, since a fetch that cannot tell what is new says nothing is.
func appearedSince(ctx context.Context, r *gitx.Runner, gitDir, canonical, previous string, whole []Skill) []Skill {
	root, err := subtree(ctx, r, gitDir, previous, "")
	if err != nil {
		return nil
	}
	listed, err := ReadTree(ctx, r, gitDir, root)
	if err != nil {
		return nil
	}
	held := map[string]bool{}
	for _, e := range entriesOf(listed, root, "", true) {
		held[SkillDir(canonical, e.dir)] = true
	}
	var appeared []Skill
	for _, sk := range whole {
		if !held[SkillDir(canonical, sk.Subpath)] {
			appeared = append(appeared, sk)
		}
	}
	return appeared
}

// SkillDir is the directory name of the skill at subpath in the source at
// canonical: the last segment of the subpath, and the repository's name for
// a skill at the root. With the source, it names the skill wherever the
// source moves it, see lineage.UpstreamDir.
func SkillDir(canonical, subpath string) string {
	if subpath == "" {
		return RepoName(canonical)
	}
	return path.Base(subpath)
}

// Unpublish puts the source ref of s back to what it held before the fetch
// that answered listing, for an add at another pin that published a fetch
// and then did not go through: the ref goes back to the object it held, or
// goes when the fetch was the source's first. It goes back only while it
// still holds what that fetch published, so that a later fetch is never
// undone. A listing that published nothing changes nothing.
func Unpublish(ctx context.Context, r *gitx.Runner, gitDir string, s Source, listing Listing) error {
	if listing.published == "" {
		return nil
	}
	ref := Ref(s.ID())
	args := []string{"update-ref", ref, listing.held, listing.published}
	if listing.held == "" {
		args = []string{"update-ref", "-d", ref, listing.published}
	}
	if _, err := r.Isolated(ctx, gitDir, args...); err != nil {
		// The ref moved since: another fetch published over this one,
		// and what it holds now is no longer this add's to take back.
		if now, _ := r.Isolated(ctx, gitDir, "for-each-ref", "--format=%(objectname)", ref); now != listing.published {
			return nil
		}
		return err
	}
	return nil
}

// staged reads what a fetch put on the staging ref in one for-each-ref: the
// object the ref names, which is what the source ref must end up holding,
// since a pin naming an annotated tag puts the tag object there and every
// reader peels it, and the commit it peels to, which is what the trees are
// walked from. The commit is empty for a ref that names no commit, an
// annotated tag on a tree included, and for a ref that is not there.
func staged(ctx context.Context, r *gitx.Runner, gitDir, ref string) (object, commit string, err error) {
	refs, err := peeledRefs(ctx, r, gitDir, ref)
	if err != nil {
		return "", "", err
	}
	object, commit = refs[ref].ofCommit()
	return object, commit, nil
}

// stagedAndPrevious is staged for the staging ref of a fetch, and reads in
// the same for-each-ref the commit the source ref holds, which the listing
// reports as the one the fetch moved the ref from. It is read once the
// fetch has arrived rather than before it began, which is the same commit
// unless another fetch of the same source published meanwhile; the source
// ref moves at the end of a fetch and nowhere else.
//
// previous is what rev-parse --verify --quiet <ref>^{commit} answers, as
// it was read before: empty for a source ref that is not there or that
// peels to no commit. A ref for-each-ref cannot peel to a commit in one
// step is left to rev-parse, which peels all the way; and since
// for-each-ref fails outright on a ref whose object the store
// lacks, where rev-parse only answers nothing, a failure reads the two
// refs apart, so that a broken source ref still leaves the fetch to repair
// it.
//
// held is the object the source ref names, tag or commit, for Unpublish to
// put back: empty for a ref that is not there, and for a broken one, which
// a take-back removes rather than restores.
func stagedAndPrevious(ctx context.Context, r *gitx.Runner, gitDir, staging, source string) (object, commit, previous, held string, err error) {
	peelCommit := func() string {
		id, _ := r.Isolated(ctx, gitDir, "rev-parse", "--verify", "--quiet", source+"^{commit}")
		return id
	}
	refs, err := peeledRefs(ctx, r, gitDir, staging, source)
	if err != nil {
		previous = peelCommit()
		object, commit, err = staged(ctx, r, gitDir, staging)
		return object, commit, previous, held, err
	}
	if was, ok := refs[source]; ok {
		held = was.object
		if previous = was.commit; previous == "" {
			previous = peelCommit()
		}
	}
	object, commit = refs[staging].ofCommit()
	return object, commit, previous, held, nil
}

// peeled is what a ref holds: the object it names and the commit that
// object is or, for an annotated tag, peels to in one step; commit is empty
// for anything else.
type peeled struct{ object, commit string }

// ofCommit is the object and the commit of a ref, both empty unless it
// names a commit.
func (p peeled) ofCommit() (object, commit string) {
	if p.commit == "" {
		return "", ""
	}
	return p.object, p.commit
}

// peeledRefs reads what each of refs holds in one for-each-ref. A ref that
// is not there has no entry, and one given as a pattern answers only for
// itself, not for the refs below it.
func peeledRefs(ctx context.Context, r *gitx.Runner, gitDir string, refs ...string) (map[string]peeled, error) {
	args := append([]string{"for-each-ref", "--format=%(refname) %(objectname) %(objecttype) %(*objectname) %(*objecttype)"}, refs...)
	out, err := r.Isolated(ctx, gitDir, args...)
	if err != nil {
		return nil, err
	}
	held := map[string]peeled{}
	for _, line := range strings.Split(out, "\n") {
		fields := strings.Fields(line)
		if len(fields) < 3 || !slices.Contains(refs, fields[0]) {
			continue
		}
		p := peeled{object: fields[1]}
		switch {
		case len(fields) >= 5 && fields[2] == "tag" && fields[4] == "commit": // an annotated tag: the ref holds it, the listing reads what it peels to
			p.commit = fields[3]
		case fields[2] == "commit":
			p.commit = fields[1]
		}
		held[fields[0]] = p
	}
	return held, nil
}

// List builds the listing of an already fetched source from the home
// repo alone: no network.
func List(ctx context.Context, r *gitx.Runner, gitDir string, s Source) (Listing, error) {
	// The ref is read with for-each-ref rather than with rev-parse --verify
	// --quiet, which exits non-zero both for a ref that is not there and for
	// a repository git cannot read and so cannot tell the two apart. The
	// difference is what the reader is told: a source that was never fetched
	// is exit code 5 with a hint to add it, while a store git cannot
	// read is exit code 8, and a listing that reported the second as the
	// first would send the reader to a command that fails differently again.
	// for-each-ref prints nothing and succeeds for an absent ref, and fails
	// only when git could not read the refs at all.
	commit, err := fetched(ctx, r, gitDir, s)
	if err != nil {
		return Listing{}, err
	}
	entries, err := skillEntries(ctx, r, gitDir, commit, s.Subpath, true)
	if err != nil {
		return Listing{}, err
	}
	skills, err := readSkills(ctx, r, gitDir, s.URL, entries)
	if err != nil {
		return Listing{}, err
	}
	return Listing{Commit: commit, Skills: skills}, nil
}

// fetched is the commit the source ref of s holds in its repository at
// gitDir. A repository that is not there, and a ref that is not, is
// ErrNotFetched; a repository git cannot read is that failure.
func fetched(ctx context.Context, r *gitx.Runner, gitDir string, s Source) (string, error) {
	if _, err := os.Stat(gitDir); errors.Is(err, fs.ErrNotExist) {
		return "", NotFetched(s.GitURL())
	}
	_, commit, err := staged(ctx, r, gitDir, Ref(s.ID()))
	if err != nil {
		return "", err
	}
	if commit == "" {
		return "", NotFetched(s.GitURL())
	}
	return commit, nil
}

// SkillFile is the SKILL.md of one skill of a fetched source: the commit it
// was read at, the skill's name as a listing names it, and the file's bytes.
type SkillFile struct {
	Commit  string
	Name    string
	Content string
}

// ReadSkill reads the SKILL.md of the skill in dir, the skill directory from
// the repository root as a listing's Subpath carries it, "" for the root, at
// the commit the source ref of s holds, from the store alone: no
// network. A fetch brings every SKILL.md blob, so this is one tree lookup and
// one blob read. A dir CheckPath refuses, one the commit holds no directory
// at, and one without a SKILL.md regular file are ErrNoSkill.
func ReadSkill(ctx context.Context, r *gitx.Runner, gitDir string, s Source, dir string) (SkillFile, error) {
	if dir != "" && CheckPath(dir) != nil {
		return SkillFile{}, fmt.Errorf("%w: %q", ErrNoSkill, dir)
	}
	commit, err := fetched(ctx, r, gitDir, s)
	if err != nil {
		return SkillFile{}, err
	}
	tree, err := subtree(ctx, r, gitDir, commit, dir)
	if errors.Is(err, ErrNoSubpath) {
		return SkillFile{}, fmt.Errorf("%w: %q", ErrNoSkill, dir)
	} else if err != nil {
		return SkillFile{}, err
	}
	out, err := r.Isolated(ctx, gitDir, "ls-tree", "-z", tree, "SKILL.md")
	if err != nil {
		return SkillFile{}, err
	}
	entries, err := ParseTree(out)
	if err != nil {
		return SkillFile{}, err
	}
	blob := ""
	for _, e := range entries {
		if e.Path == "SKILL.md" && IsFileMode(e.Mode) {
			blob = e.OID
		}
	}
	if blob == "" {
		return SkillFile{}, fmt.Errorf("%w: %q", ErrNoSkill, dir)
	}
	blobs, err := ReadBlobs(ctx, r, gitDir, []string{blob})
	if err != nil {
		return SkillFile{}, err
	}
	content, ok := blobs[blob]
	if !ok {
		return SkillFile{}, fmt.Errorf("%w: %s is not in the store", ErrIncomplete, path.Join(dir, "SKILL.md"))
	}
	name, _, _ := scan.SkillFrontmatter(content)
	return SkillFile{Commit: commit, Name: skillName(name, dir, s.URL), Content: content}, nil
}

// ListUnadded builds the listing of s straight from its repository, for a
// URL the settings hold no source for, and leaves nothing of it in agentx
// home: no remote, no ref, and no store where there was none. It
// makes the fetch Fetch makes, the commit and its trees without blobs, then
// the SKILL.md blobs in one batch, into a bare repository of its own in the
// temporary directory, which goes when the listing is built, whether it was
// or not, a stop included: a stop cancels the git in flight and the run
// unwinds through here. The repository is this run's alone, so the
// listing takes no lock and never blocks a scan. It holds a remote by the
// source's own name, the one Fetch fetches through, and nothing else, so
// that the user's configuration applies to this source as it would once
// added. Of that remote only its URL is written: the refspec, the promisor
// settings and --no-tags are on the command line of every fetch Fetch
// makes. The listing has no Previous and no Trees: nothing was there before
// and nothing keeps them.
func ListUnadded(ctx context.Context, r *gitx.Runner, s Source) (Listing, error) {
	dir, err := os.MkdirTemp("", "agentx-listing-*")
	if err != nil {
		return Listing{}, err
	}
	defer os.RemoveAll(dir)
	for _, args := range [][]string{
		{"init", "--bare", "--quiet"},
		{"config", "remote." + RemoteName(s.ID()) + ".url", s.GitURL()},
		// No maintenance: a fetch can start an automatic gc in the
		// background, which would still be writing into the directory as
		// it is removed.
		{"config", "gc.auto", "0"},
	} {
		if _, err := r.Isolated(ctx, dir, args...); err != nil {
			return Listing{}, err
		}
	}
	listing, err := Fetch(ctx, r, dir, s)
	if err != nil {
		return Listing{}, err
	}
	return Listing{Commit: listing.Commit, Skills: listing.Skills}, nil
}

// Configured reports whether the store holds the remote of the
// source with id. A settings entry whose remote is gone, which an
// interrupted removal leaves behind, cannot be fetched at all: git answers
// a fetch through it by naming the remote it cannot find, which is agentx's
// own name for the source and not the source.
func Configured(ctx context.Context, r *gitx.Runner, gitDir, id string) bool {
	_, err := r.Isolated(ctx, gitDir, "config", "--get", "remote."+RemoteName(id)+".url")
	return err == nil
}

// Present reports whether the store holds a remote or a ref for the
// source with id, which it can do without a settings entry when an add was
// cut short.
func Present(ctx context.Context, r *gitx.Runner, gitDir, id string) bool {
	if Configured(ctx, r, gitDir, id) {
		return true
	}
	out, err := r.Isolated(ctx, gitDir, "rev-parse", "--verify", "--quiet", Ref(id))
	return err == nil && out != ""
}

// ResolveRef asks the source itself what one of its refs names. It is the
// only way to reach a branch or a tag of a source: a fetch writes one ref
// for the whole source and carries --no-tags, so the names a repository
// publishes live nowhere in the store, whatever it has fetched.
//
// It is one ls-remote over the remote already configured for the source, so
// the URL rewrites, credential helpers and SSH configuration of the user
// apply as they do to every fetch, and the URL itself never reaches a
// command line where a credential in it could be read. Nothing is written
// and no object is brought: what comes back is an id, which the caller
// looks for in the history it has.
//
// A name that is both a branch and a tag resolves to the tag and an
// annotated tag to the commit it peels to, which is git's own resolution
// order. A ref the source does not publish is the empty string and no
// error: it is an answer about the source, not a failure to reach it.
func ResolveRef(ctx context.Context, r *gitx.Runner, gitDir string, s Source, ref string) (string, error) {
	if !ValidRef(ref) {
		return "", fmt.Errorf("%w: %q", ErrRefNotFound, ref)
	}
	names := pinNames(ref)
	// A pattern matches the tail of a ref name, so the peeled id of an
	// annotated tag has to be asked for by name: refs/tags/v1 does not match
	// refs/tags/v1^{}.
	patterns := make([]string, 0, 2*len(names))
	for _, name := range names {
		patterns = append(patterns, name, name+"^{}")
	}
	out, err := r.User(ctx, gitDir, append([]string{"ls-remote", "--quiet", RemoteName(s.ID())}, patterns...)...)
	if err != nil {
		return "", fmt.Errorf("%w: %v", ErrUnreachable, err)
	}
	found := map[string]string{}
	for _, line := range strings.Split(out, "\n") {
		if id, name, ok := strings.Cut(line, "\t"); ok {
			found[strings.TrimSpace(name)] = strings.TrimSpace(id)
		}
	}
	for _, name := range names {
		// The peeled id first: the commit an annotated tag names is a
		// version, and the tag object itself is not.
		for _, key := range []string{name + "^{}", name} {
			if id := found[key]; id != "" {
				return id, nil
			}
		}
	}
	return "", nil
}

// PushBranch is the branch of the source s a publish pushes to: the one it
// is installed from, its pin when the pin is a branch, or the branch the
// remote's HEAD names when it follows the default branch. It is one
// ls-remote --symref over the remote configured for the source, in the
// user's environment as ResolveRef's, which asks for HEAD and, with a pin,
// for the tag and the branch of its name. A pin that is a tag, a commit or
// a name the source does not publish as a branch, and a HEAD that names
// no branch, is ErrNotABranch: a version read from a tag or a commit has
// no branch to take a publish.
func PushBranch(ctx context.Context, r *gitx.Runner, gitDir string, s Source) (string, error) {
	args := []string{"ls-remote", "--symref", RemoteName(s.ID()), "HEAD"}
	if s.Ref != "" {
		if !ValidRef(s.Ref) {
			return "", fmt.Errorf("%w: %q", ErrNotABranch, s.Ref)
		}
		args = append(args, pinNames(s.Ref)...)
	}
	out, err := r.User(ctx, gitDir, args...)
	if err != nil {
		return "", fmt.Errorf("%w: %v", ErrUnreachable, err)
	}
	return parsePushBranch(out, s.Ref)
}

// FirstBranch is the branch a publish to the empty source s creates: its
// pin, or main when it follows the default branch, which a hosting service
// makes the default. A pin that is a full name of anything but a branch is
// ErrNotABranch.
func FirstBranch(s Source) (string, error) {
	switch branch, ok := strings.CutPrefix(s.Ref, "refs/heads/"); {
	case ok:
		return branch, nil
	case strings.HasPrefix(s.Ref, "refs/"):
		return "", fmt.Errorf("%w: %q", ErrNotABranch, s.Ref)
	case s.Ref != "":
		return s.Ref, nil
	}
	return "main", nil
}

// pinNames are the refs a pin may name, in git's order of resolution: the
// ref itself when it is a full name, otherwise the tag before the branch.
func pinNames(pin string) []string {
	if strings.HasPrefix(pin, "refs/") {
		return []string{pin}
	}
	return []string{"refs/tags/" + pin, "refs/heads/" + pin}
}

// parsePushBranch reads the branch a publish pushes to out of what
// ls-remote --symref printed for HEAD and the refs pin may name, see
// PushBranch: with no pin the branch HEAD's symref names, with one the
// first of pinNames the source publishes, when that is a branch. Anything
// else is ErrNotABranch. Pure.
func parsePushBranch(out, pin string) (string, error) {
	if pin == "" {
		if branch := gitx.ParseSymref(out); branch != "" {
			return branch, nil
		}
		return "", fmt.Errorf("%w: the remote's HEAD names no branch", ErrNotABranch)
	}
	held := map[string]bool{}
	for _, line := range strings.Split(out, "\n") {
		if _, name, ok := strings.Cut(line, "\t"); ok && !strings.HasPrefix(line, "ref: ") {
			held[strings.TrimSpace(name)] = true
		}
	}
	for _, name := range pinNames(pin) {
		if !held[name] {
			continue
		}
		if branch, ok := strings.CutPrefix(name, "refs/heads/"); ok {
			return branch, nil
		}
		return "", fmt.Errorf("%w: %s is %s", ErrNotABranch, pin, name)
	}
	return "", fmt.Errorf("%w: the source holds no branch %s", ErrNotABranch, pin)
}

// Remove deletes the source's remote and ref from the store, and
// every staging ref a fetch of it killed mid-flight can leave behind, so
// that removing a source leaves nothing of it under refs/agentx. The refs
// go in one update-ref transaction. The objects stay until maintenance
// reclaims them.
func Remove(ctx context.Context, r *gitx.Runner, gitDir, id string) error {
	if _, err := r.Isolated(ctx, gitDir, "config", "--get", "remote."+RemoteName(id)+".url"); err == nil {
		if _, err := r.Isolated(ctx, gitDir, "remote", "remove", RemoteName(id)); err != nil {
			return err
		}
	}
	out, err := r.Isolated(ctx, gitDir, "for-each-ref", "--format=%(refname)", StagingRefPrefix)
	if err != nil {
		return err
	}
	drop := []string{"delete " + StagingRef(id), "delete " + Ref(id)}
	for _, ref := range strings.Split(out, "\n") {
		if ref != StagingRef(id) && strings.HasSuffix(ref, "/"+id) {
			drop = append(drop, "delete "+ref)
		}
	}
	_, err = r.IsolatedInput(ctx, gitDir, strings.NewReader(strings.Join(drop, "\n")+"\n"), "update-ref", "--stdin")
	return err
}

// Commits maps the id of every source of ids whose repository holds a
// fetched commit to that commit, see RepoDir. Each repository is read in
// one for-each-ref, at most gitx.Workers at a time, and one that is not
// there yet runs no git: its source was never fetched on this machine.
func Commits(ctx context.Context, r *gitx.Runner, homeDir string, ids []string) (map[string]string, error) {
	commits := make([]string, len(ids))
	errs := make([]error, len(ids))
	slots := make(chan struct{}, gitx.Workers)
	var wg sync.WaitGroup
	for i, id := range ids {
		if !HasRepo(homeDir, id) {
			continue
		}
		wg.Add(1)
		go func() {
			defer wg.Done()
			slots <- struct{}{}
			defer func() { <-slots }()
			_, commits[i], errs[i] = staged(ctx, r, RepoDir(homeDir, id), Ref(id))
		}()
	}
	wg.Wait()
	held := map[string]string{}
	for i, id := range ids {
		if errs[i] != nil {
			return nil, fmt.Errorf("source repository %s: %w", RepoDir(homeDir, id), errs[i])
		}
		if commits[i] != "" {
			held[id] = commits[i]
		}
	}
	return held, nil
}

// TreeEntry is one entry of a tree in the store: its path below the
// tree read, its mode as git writes it (100644 and 100755 for a file,
// 040000 for a directory, 120000 for a symlink, 160000 for a submodule) and
// its object id.
type TreeEntry struct {
	Path string
	Mode string
	OID  string
}

// The tree entry modes agentx reads, as treeid computes them: the two a
// regular file has, the one a symlink has and the one a directory has. An
// import carries regular files alone, leaving a symlink and a submodule
// (160000) out; a directory on disk holds symlinks all the same.
const (
	FileMode       = treeid.FileMode
	ExecutableMode = treeid.ExecutableMode
	SymlinkMode    = treeid.SymlinkMode
	DirMode        = treeid.DirMode
)

// IsFileMode reports whether an entry of a tree is a regular file.
func IsFileMode(mode string) bool { return mode == FileMode || mode == ExecutableMode }

// TreeArgs are the arguments ReadTree runs, for a caller that runs this
// read beside another independent one.
func TreeArgs(tree string) []string { return []string{"ls-tree", "-r", "-t", "-z", tree} }

// ReadTree lists every entry below tree, directories included, in one
// ls-tree. The entries come back in git's own order, which is bytewise by
// path within each directory.
func ReadTree(ctx context.Context, r *gitx.Runner, gitDir, tree string) ([]TreeEntry, error) {
	out, err := r.Isolated(ctx, gitDir, TreeArgs(tree)...)
	if err != nil {
		return nil, err
	}
	return ParseTree(out)
}

// ParseTree reads the output of the ls-tree TreeArgs names.
func ParseTree(out string) ([]TreeEntry, error) {
	var entries []TreeEntry
	for _, line := range strings.Split(out, "\x00") {
		if line == "" {
			continue
		}
		meta, name, ok := strings.Cut(line, "\t")
		fields := strings.Fields(meta)
		if !ok || len(fields) != 3 {
			return nil, fmt.Errorf("git ls-tree: cannot parse %q", line)
		}
		entries = append(entries, TreeEntry{Path: name, Mode: fields[0], OID: fields[2]})
	}
	return entries, nil
}

// CheckPath refuses a tree entry path, as ParseTree returns it, that could
// be laid out outside the directory it is read below, or inside git's own:
// an empty or absolute path, one holding a backslash or a NUL, or one with
// an empty, ".", ".." or ".git" component, the last in any case. git never
// writes such an entry into a tree it checks out, but a source is any
// repository a user adds and a fetch does not check what it receives, so
// the names are the source's own bytes until this says otherwise. Every
// other name, one git would quote included, is carried through unchanged.
func CheckPath(p string) error {
	bad := p == "" || strings.HasPrefix(p, "/") || strings.ContainsAny(p, "\\\x00")
	for _, seg := range strings.Split(p, "/") {
		if seg == "" || seg == "." || seg == ".." || strings.EqualFold(seg, ".git") {
			bad = true
		}
	}
	if bad {
		return fmt.Errorf("%w: %q", ErrUnsafePath, p)
	}
	return nil
}

// MissingArgs are the arguments of the read that lists the objects under
// the trees the store does not hold, which is how an install learns what
// to fetch without asking git for an object that is not there: a read of a
// missing object in a partial clone either reaches for the network or
// fails, and every local read forbids the lazy fetch.
func MissingArgs(trees ...string) []string {
	return append([]string{"rev-list", "--objects", "--missing=print", "--no-object-names"}, trees...)
}

// ParseMissing reads the output of the rev-list MissingArgs names: the
// objects that are missing are the lines marked with a question mark.
func ParseMissing(out string) []string {
	var missing []string
	for _, line := range strings.Split(out, "\n") {
		if id, ok := strings.CutPrefix(strings.TrimSpace(line), "?"); ok && id != "" {
			missing = append(missing, id)
		}
	}
	return missing
}

// ReadBlobs reads the blobs with ids from the store in one cat-file
// batch and returns their content by id. An id the repository does not hold
// is left out rather than fetched: every local read forbids the lazy fetch
// of a missing object.
func ReadBlobs(ctx context.Context, r *gitx.Runner, gitDir string, ids []string) (map[string]string, error) {
	if len(ids) == 0 {
		return map[string]string{}, nil
	}
	var b strings.Builder
	for _, id := range ids {
		b.WriteString(id + "\n")
	}
	out, err := r.IsolatedInput(ctx, gitDir, strings.NewReader(b.String()), "cat-file", "--batch")
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrIncomplete, err)
	}
	return parseBatch(out)
}

// FetchObjects fetches the objects with ids from the source's remote in one
// batch, by object id on git's standard input, the way git itself fills a
// partial clone. A server that serves a filtered fetch but refuses single
// objects gets one full fetch instead, which is the same fallback a listing
// makes.
func FetchObjects(ctx context.Context, r *gitx.Runner, gitDir string, s Source, ids []string) error {
	if len(ids) == 0 {
		return nil
	}
	remote := RemoteName(s.ID())
	if err := fetchIDs(ctx, r, gitDir, remote, ids); err == nil {
		return nil
	}
	// No refspec: the fallback takes the whole remote as remote.<name>.fetch
	// configures it, so --refmap= would be refused rather than ignored.
	args := append(baseFetchArgs(), "--refetch", "--no-filter", remote)
	if _, err := r.User(ctx, gitDir, args...); err != nil {
		return fmt.Errorf("%w: %v", ErrUnreachable, err)
	}
	return nil
}

// skillEntry is one SKILL.md found in the fetched tree.
type skillEntry struct {
	dir  string // the skill directory from the repository root
	blob string // the SKILL.md blob id
	tree string // the directory's tree id
}

// skillEntries walks the tree under subpath at commit, tree objects only,
// and returns every directory holding a SKILL.md. With skip, hidden
// directories and node_modules below the subpath are left out, which is what
// a listing shows; without it every one is returned, which is what the blob
// fetch needs so that a later listing of a directory named outright still
// reads from the store alone.
func skillEntries(ctx context.Context, r *gitx.Runner, gitDir, commit, subpath string, skip bool) ([]skillEntry, error) {
	root, err := subtree(ctx, r, gitDir, commit, subpath)
	if err != nil {
		return nil, err
	}
	listed, err := ReadTree(ctx, r, gitDir, root)
	if err != nil {
		return nil, err
	}
	return entriesOf(listed, root, subpath, skip), nil
}

// entriesOf is every directory holding a SKILL.md among listed, the tree
// root read whole, each under subpath, sorted by directory.
func entriesOf(listed []TreeEntry, root, subpath string, skip bool) []skillEntry {
	trees := map[string]string{"": root}
	var entries []skillEntry
	for _, e := range listed {
		switch {
		case CheckPath(e.Path) != nil:
			// Not a directory a skill can be in: a SKILL.md below it would be
			// listed under a subpath that names another directory once cleaned.
			// An install reads the skill's own tree and refuses such an entry.
		case e.Mode == DirMode:
			trees[e.Path] = e.OID
		case path.Base(e.Path) == "SKILL.md" && IsFileMode(e.Mode):
			dir := path.Dir(e.Path)
			if dir == "." {
				dir = ""
			}
			if skip && skipped(dir) {
				continue
			}
			entries = append(entries, skillEntry{dir: path.Join(subpath, dir), blob: e.OID, tree: trees[dir]})
		}
	}
	sort.Slice(entries, func(i, j int) bool { return entries[i].dir < entries[j].dir })
	return entries
}

// Count is how many skills a listing of the whole source finds at commit:
// the directories holding a SKILL.md that List lists, from one ls-tree of
// the store, with no SKILL.md read.
func Count(ctx context.Context, r *gitx.Runner, gitDir, commit string) (int, error) {
	listed, err := ReadTree(ctx, r, gitDir, commit)
	if err != nil {
		return 0, err
	}
	return len(entriesOf(listed, "", "", true)), nil
}

// subtree is the id of the tree at subpath in commit, the whole of its tree
// for "": ErrNoSubpath when commit holds nothing there, or something other
// than a directory. One cat-file --batch-check names the object and its
// type. It cannot tell a path commit does not hold from one whose object
// the store lacks, a blob a partial clone never fetched, and says
// "missing" for both, so only then, or when git fails, do the two reads
// that tell them apart run: rev-parse resolves the path, then cat-file -t
// reads the object's type. A path a line of input cannot carry goes to
// those two reads as well.
func subtree(ctx context.Context, r *gitx.Runner, gitDir, commit, subpath string) (string, error) {
	treeish := commit + "^{tree}"
	if subpath != "" {
		treeish = commit + ":" + subpath
	}
	if !strings.ContainsAny(treeish, "\r\n") {
		out, err := r.IsolatedInput(ctx, gitDir, strings.NewReader(treeish+"\n"), "cat-file", "--batch-check=%(objectname) %(objecttype)")
		id, typ, _ := strings.Cut(strings.TrimSuffix(out, "\n"), " ")
		switch {
		case err != nil || !objectID(id):
		case typ == "tree":
			return id, nil
		case typ == "blob", typ == "commit", typ == "tag":
			return "", fmt.Errorf("%w: %q is not a directory", ErrNoSubpath, subpath)
		}
	}
	root, err := r.Isolated(ctx, gitDir, "rev-parse", "--verify", "--quiet", treeish)
	if err != nil || root == "" {
		return "", fmt.Errorf("%w: %q", ErrNoSubpath, subpath)
	}
	if typ, err := r.Isolated(ctx, gitDir, "cat-file", "-t", root); err != nil || typ != "tree" {
		return "", fmt.Errorf("%w: %q is not a directory", ErrNoSubpath, subpath)
	}
	return root, nil
}

// objectID reports whether s has the shape of an object id, sha1 or sha256.
func objectID(s string) bool {
	if len(s) != 40 && len(s) != 64 {
		return false
	}
	for i := 0; i < len(s); i++ {
		if c := s[i]; (c < '0' || c > '9') && (c < 'a' || c > 'f') {
			return false
		}
	}
	return true
}

// filterSkipped drops the entries a listing does not show, for the listing
// of a whole source built from the entries the blob fetch collected.
func filterSkipped(entries []skillEntry) []skillEntry {
	kept := make([]skillEntry, 0, len(entries))
	for _, e := range entries {
		if !skipped(e.dir) {
			kept = append(kept, e)
		}
	}
	return kept
}

// skipped reports whether a directory below the subpath is hidden or
// node_modules, at any level.
func skipped(dir string) bool {
	for _, seg := range strings.Split(dir, "/") {
		if strings.HasPrefix(seg, ".") || seg == "node_modules" {
			return true
		}
	}
	return false
}

// baseFetchArgs are the flags every fetch of a source carries: quiet, no
// tags, no FETCH_HEAD, no submodules and no forced-update report. --refmap=
// is not among them: git refuses it outright unless the same command line
// carries a refspec, so it belongs at the call sites that give one and
// nowhere else.
func baseFetchArgs() []string {
	return []string{"fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "--recurse-submodules=no", "--no-show-forced-updates"}
}

// FetchCommits fetches each commit of ids from the source s, alone, with
// its trees and without its history or its blobs, as a fetch of the
// source's tip does, in one fetch, onto refs of this call's own under
// StagingRefPrefix, which hold them until drop deletes them. It is how a
// version the source's tip no longer holds is read at a commit that holds
// it, which the remote serves by id. The commits must be object ids.
func FetchCommits(ctx context.Context, r *gitx.Runner, gitDir string, s Source, ids []string) (drop func(), err error) {
	name := RemoteName(s.ID())
	run := newFetchRun()
	var refs []string
	args := slices.Concat(promisor(name), baseFetchArgs(), []string{noRefmap}, depthOf(ctx, r, gitDir, s.ID()), []string{"--filter=blob:none", name})
	for _, id := range ids {
		ref := stagingRunRef(run, id)
		refs = append(refs, ref)
		args = append(args, id+":"+ref)
	}
	drop = func() {
		var b strings.Builder
		for _, ref := range refs {
			b.WriteString("delete " + ref + "\n")
		}
		_, _ = r.IsolatedInput(context.WithoutCancel(ctx), gitDir, strings.NewReader(b.String()), "update-ref", "--stdin")
	}
	if _, err := r.User(ctx, gitDir, args...); err != nil {
		drop()
		return func() {}, fmt.Errorf("%w: %v", ErrUnreachable, err)
	}
	return drop, nil
}

// noRefmap goes with a command-line refspec and only with one: it makes
// that refspec the only one, so that the fetch writes the ref it names and
// never the one remote.<name>.fetch configures, which git would otherwise
// update opportunistically alongside it. Given without a refspec git dies
// with "--refmap option is only meaningful with command-line refspec(s)".
const noRefmap = "--refmap="

// blobsOf is what a fetch asks for by id: the SKILL.md blob of every entry
// and every file of listed under one of the directories dirs.
func blobsOf(entries []skillEntry, listed []TreeEntry, dirs []string) []string {
	seen := map[string]bool{}
	var ids []string
	add := func(id string) {
		if !seen[id] {
			seen[id] = true
			ids = append(ids, id)
		}
	}
	for _, e := range entries {
		add(e.blob)
	}
	for _, e := range listed {
		if IsFileMode(e.Mode) && slices.ContainsFunc(dirs, func(dir string) bool { return dir == "" || strings.HasPrefix(e.Path, dir+"/") }) {
			add(e.OID)
		}
	}
	return ids
}

// fetchIDs asks the remote for the objects with ids in one batch.
func fetchIDs(ctx context.Context, r *gitx.Runner, gitDir, remote string, ids []string) error {
	var b strings.Builder
	for _, id := range ids {
		b.WriteString(id + "\n")
	}
	// The flags are the ref fetch's, without --no-show-forced-updates: this
	// fetch names objects rather than refs and updates none, so there is no
	// forced update for git to work out and none to suppress.
	args := append(promisor(remote), "-c", "fetch.negotiationAlgorithm=noop",
		"fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "--recurse-submodules=no", noRefmap, "--filter=blob:none", "--stdin", remote)
	_, err := r.UserInput(ctx, gitDir, strings.NewReader(b.String()), args...)
	return err
}

// promisor gives the remote its promisor settings on the command line of a
// fetch that filters. Such a fetch runs outside the lock, and git writes
// these settings into the store's config, and moves
// repositoryformatversion to 1, when the config lacks them: a remote source
// remove deleted while the fetch ran, or one a killed add had begun to
// write. That write could fail another command's git config, which does
// not wait for git's lock file, and would leave a remote with no URL
// behind. Given here, the remote is a promisor already and git writes
// nothing.
func promisor(remote string) []string {
	return []string{"-c", "remote." + remote + ".promisor=true", "-c", "remote." + remote + ".partialclonefilter=blob:none"}
}

// missingBlob names the directory of the first entry whose SKILL.md the
// store does not hold, and "" when it holds them all. One
// cat-file --batch-check reads the ids alone, never the content, and the
// promisor remote makes a miss an error rather than a "missing" line, since
// GIT_NO_LAZY_FETCH forbids the fetch git would otherwise run; both are a
// source that did not arrive whole.
func missingBlob(ctx context.Context, r *gitx.Runner, gitDir string, entries []skillEntry) (string, error) {
	var ids strings.Builder
	for _, e := range entries {
		ids.WriteString(e.blob + "\n")
	}
	out, err := r.IsolatedInput(ctx, gitDir, strings.NewReader(ids.String()), "cat-file", "--batch-check=%(objectname) %(objecttype)")
	if err != nil {
		return "", fmt.Errorf("%w: %v", ErrIncomplete, err)
	}
	here := map[string]bool{}
	for _, line := range strings.Split(out, "\n") {
		if fields := strings.Fields(line); len(fields) == 2 && fields[1] == "blob" {
			here[fields[0]] = true
		}
	}
	for _, e := range entries {
		if !here[e.blob] {
			return e.dir, nil
		}
	}
	return "", nil
}

// readSkills reads the SKILL.md blobs of entries from the store in
// one cat-file batch and builds the skills from their frontmatter.
func readSkills(ctx context.Context, r *gitx.Runner, gitDir, canonical string, entries []skillEntry) ([]Skill, error) {
	skills := make([]Skill, 0, len(entries))
	if len(entries) == 0 {
		return skills, nil
	}
	ids := make([]string, len(entries))
	for i, e := range entries {
		ids[i] = e.blob
	}
	blobs, err := ReadBlobs(ctx, r, gitDir, ids)
	if err != nil {
		return nil, err
	}
	for _, e := range entries {
		content, ok := blobs[e.blob]
		if !ok {
			return nil, fmt.Errorf("%w: %s/SKILL.md is not in the store", ErrIncomplete, e.dir)
		}
		name, description, _ := scan.SkillFrontmatter(content)
		skills = append(skills, Skill{Subpath: e.dir, Name: skillName(name, e.dir, canonical), Description: description, Tree: e.tree})
	}
	return skills, nil
}

// skillName is the name of the skill in dir whose SKILL.md frontmatter
// names it name: that name, else its directory's, else, for a skill at the
// root of the repository at canonical, the repository's. An unusable
// frontmatter names no skill, so its skill is named after its directory.
func skillName(name, dir, canonical string) string {
	if name != "" {
		return name
	}
	if dir == "" {
		return RepoName(canonical)
	}
	return path.Base(dir)
}

// parseBatch reads cat-file --batch output: "<id> <type> <size>\n" followed
// by the object's bytes and a newline, or "<id> missing\n".
func parseBatch(out string) (map[string]string, error) {
	blobs := map[string]string{}
	for out != "" {
		header, rest, ok := strings.Cut(out, "\n")
		if !ok {
			return nil, fmt.Errorf("git cat-file: truncated output at %q", header)
		}
		fields := strings.Fields(header)
		if len(fields) == 2 && fields[1] == "missing" {
			out = rest
			continue
		}
		if len(fields) != 3 {
			return nil, fmt.Errorf("git cat-file: cannot parse %q", header)
		}
		size, err := strconv.Atoi(fields[2])
		if err != nil || size > len(rest) {
			return nil, fmt.Errorf("git cat-file: truncated object %s", fields[0])
		}
		blobs[fields[0]] = rest[:size]
		out = strings.TrimPrefix(rest[size:], "\n")
	}
	return blobs, nil
}
