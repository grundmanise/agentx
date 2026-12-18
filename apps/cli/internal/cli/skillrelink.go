package cli

import (
	"context"
	"os"
	"path/filepath"

	"github.com/spf13/cobra"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
)

func newSkillRelinkCommand(inv *invocation) *cobra.Command {
	return &cobra.Command{
		Use:         "relink <name> <folder>",
		Short:       "Tell agentx where a hub skill's folder moved to",
		Annotations: map[string]string{annotationSection: "skills"},
		Long:        "Tell agentx where a hub skill's folder moved to, or pick an empty folder to restore the skill's files there.",
		Example: examples(
			"agentx skill relink pdf ~/Code/skills/pdf", "pdf's folder moved to ~/Code/skills/pdf",
			"agentx skill relink pdf ~/.agentx/skills/pdf", "restore pdf in the library",
		),
		Args: cobra.ExactArgs(2),
		RunE: func(cmd *cobra.Command, args []string) error {
			return inv.skillRelink(cmd.Context(), args[0], args[1])
		},
	}
}

// relinking is one run of skill relink, as it is planned before the lock
// and checked again under it.
type relinking struct {
	site        forkSite
	folder      string // the skill folder to be, the library entry or a real path
	folderState string // what the folder held when it was planned
	libState    string // what the library entry held when it was planned
	write       bool   // the folder is missing or empty, and gets the branch tip
}

// skillRelink points the library entry of the hub skill called name at the
// folder arg names, see planRelink, as one journaled mutation: a ref step
// holding the branch at its tip, the tip laid out in a folder that is
// missing or empty, and the library entry made a symlink to the folder, or
// the folder itself for the library entry's own path. Then it reports the
// skill as a listing does.
func (inv *invocation) skillRelink(ctx context.Context, name, arg string) error {
	r, err := inv.planRelink(ctx, name, arg)
	if err != nil {
		return err
	}
	f := r.site
	if !r.write && r.folder != f.libPath && linksTo(r.libState, f.libPath, r.folder) || r.folder == f.libPath && !r.write && home.IsDir(r.libState) {
		return inv.reportRelinked(ctx, r, sanitised(name)+"'s skill folder is already "+quotedPath(r.folder))
	}
	err = home.Mutate(inv.dirs.Home, inv.refs(ctx), func() error {
		values, err := inv.git.Refs(ctx).RefValues(f.gitDir, []string{f.rec.Ref})
		if err != nil {
			return storeFailure(err)
		}
		folderNow, err := home.State(r.folder)
		if err != nil {
			return libraryFailure(filepath.Dir(r.folder), err)
		}
		libNow, err := home.State(f.libPath)
		if err != nil {
			return libraryFailure(inv.dirs.Library, err)
		}
		if values[f.rec.Ref] != f.rec.Commit || folderNow != r.folderState || libNow != r.libState {
			return fail(exitRefused, sanitised(name)+" changed while it was being relinked, so nothing was changed", "")
		}
		if r.folder != f.libPath {
			if err := inv.placeRefusal(r.folder, name, false); err != nil {
				return err
			}
		}
		if err := os.MkdirAll(inv.dirs.Library, 0o755); err != nil {
			return libraryFailure(inv.dirs.Library, err)
		}
		m := home.NewMutation(inv.dirs.Home)
		// The branch does not move: the step holds the journal to the tip
		// the folder is laid out from.
		m.Ref(f.gitDir, f.rec.Ref, f.rec.Commit, f.rec.Commit)
		if r.write {
			parent := filepath.Dir(r.folder)
			if err := os.MkdirAll(parent, 0o755); err != nil {
				return libraryFailure(parent, err)
			}
			sweepStaged(parent)
			staged := m.Sibling(r.folder, "staged")
			fp, err := inv.stageForkContent(ctx, f.gitDir, f.rec.Commit, f.dir, staged, "", nil)
			if err != nil {
				_ = home.RemoveTree(staged)
				return storeFailure(err)
			}
			if !home.IsAbsent(r.folderState) {
				m.Remove(r.folder, r.folderState)
			}
			m.Publish(r.folder, staged, fp)
		}
		if r.folder != f.libPath {
			if !home.IsAbsent(r.libState) {
				m.Remove(f.libPath, r.libState)
			}
			m.Link(f.libPath, r.folder)
		}
		return m.Apply(inv.refs(ctx))
	})
	if err != nil {
		return mutationFailure(err)
	}
	what := "linked " + sanitised(name) + " to " + quotedPath(r.folder)
	if r.write {
		what = "restored " + sanitised(name) + " in " + quotedPath(r.folder)
	}
	return inv.reportRelinked(ctx, r, what)
}

// planRelink finds the hub skill called name and the folder arg names, and
// runs every refusal of the relink before anything is written: a name no
// branch holds as a hub skill, a folder that is no folder, one inside
// agentx home, the library or another library entry's folder, or holding
// one, see placeRefusal, one in an agent client's own skills directory,
// see clientDirUse, one holding a SKILL.md that names another skill
// or no SKILL.md and other files, and a library entry that is the skill
// folder itself, which a link elsewhere would replace, or neither a
// directory nor a symlink.
func (inv *invocation) planRelink(ctx context.Context, name, arg string) (relinking, error) {
	if err := inv.finishJournals(ctx); err != nil {
		return relinking{}, err
	}
	gitDir, exists, err := gitx.CheckStore(ctx, inv.git, inv.dirs.Home)
	if err != nil {
		return relinking{}, storeFailure(err)
	}
	records := map[string]lineage.Record{}
	if exists {
		if records, err = lineage.List(ctx, inv.git, gitDir); err != nil {
			return relinking{}, storeFailure(err)
		}
	}
	rec, ok := records[name]
	switch {
	case !ok:
		return relinking{}, fail(exitNotFound, "no hub skill called "+sanitised(name)+" is on this machine", "")
	case rec.Kind != lineage.KindFork:
		return relinking{}, fail(exitRefused, sanitised(name)+" is not a hub skill", "")
	}
	r := relinking{site: inv.forkPlace(gitDir, rec)}
	f := &r.site
	if err := inv.findForkDir(ctx, f); err != nil {
		return relinking{}, err
	}
	path, err := inv.folderPath(arg)
	if err != nil {
		return relinking{}, err
	}
	r.folder = f.libPath
	if path != f.libPath {
		r.folder = realPath(path)
		if err := inv.placeRefusal(r.folder, name, false); err != nil {
			return relinking{}, err
		}
		if err := inv.clientDirUse(filepath.Dir(r.folder), "hold "+sanitised(name)+"'s skill folder"); err != nil {
			return relinking{}, err
		}
	}
	if r.libState, err = home.State(f.libPath); err != nil {
		return relinking{}, libraryFailure(inv.dirs.Library, err)
	}
	switch {
	case !home.IsAbsent(r.libState) && !home.IsDir(r.libState) && !home.IsLink(r.libState):
		return relinking{}, fail(exitRefused, quotedPath(f.libPath)+" is a file, so "+sanitised(name)+" cannot be relinked", "")
	case r.folder != f.libPath && home.IsDir(r.libState):
		return relinking{}, fail(exitRefused, quotedPath(f.libPath)+" already holds "+sanitised(name)+"'s skill folder", "")
	}
	if r.folderState, err = home.State(r.folder); err != nil {
		return relinking{}, libraryFailure(filepath.Dir(r.folder), err)
	}
	switch {
	case home.IsAbsent(r.folderState):
		r.write = true
	case r.folder == f.libPath && home.IsLink(r.folderState):
		r.write = true // the link gives way to the folder itself
	case !home.IsDir(r.folderState):
		return relinking{}, fail(exitRefused, quotedPath(r.folder)+" is not a folder", "")
	case emptyFolder(r.folder):
		r.write = true
	case !holdsSkillFile(r.folder):
		return relinking{}, fail(exitRefused, "no SKILL.md found at "+quotedPath(r.folder), "")
	default:
		if other := inv.otherSkillName(ctx, r); other != "" {
			return relinking{}, fail(exitRefused, "SKILL.md in "+quotedPath(r.folder)+" is named "+sanitised(other)+", not "+sanitised(name), "")
		}
	}
	return r, nil
}

// emptyFolder reports whether dir holds nothing, or nothing but system
// files, see home.IsSystemFile, such as the .DS_Store Finder leaves: plain
// files of those names, not directories or symlinks.
func emptyFolder(dir string) bool {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return false
	}
	for _, e := range entries {
		if !e.Type().IsRegular() || !home.IsSystemFile(e.Name()) {
			return false
		}
	}
	return true
}

// otherSkillName is the name the SKILL.md of r's folder gives when it is
// neither the skill's own nor the one the SKILL.md of its branch tip gives,
// and "" otherwise: a SKILL.md with no name, or one that cannot be read,
// names no other skill.
func (inv *invocation) otherSkillName(ctx context.Context, r relinking) string {
	f := r.site
	body, err := os.ReadFile(filepath.Join(r.folder, "SKILL.md"))
	if err != nil {
		return ""
	}
	named, _, err := scan.SkillFrontmatter(string(body))
	if err != nil || named == "" || named == f.name {
		return ""
	}
	if tip, err := inv.git.Isolated(ctx, f.gitDir, "cat-file", "blob", f.rec.Commit+":"+f.dir+"/SKILL.md"); err == nil {
		if own, _, err := scan.SkillFrontmatter(tip); err == nil && own == named {
			return ""
		}
	}
	return named
}

// reportRelinked reads the machine again and reports the relinked skill:
// its library_skill event and what was done, which is the result's summary
// too.
func (inv *invocation) reportRelinked(ctx context.Context, r relinking, what string) error {
	inventory, err := inv.scan(ctx, lockWait, "", false)
	if err != nil {
		return err
	}
	sc, err := inv.skillContext(ctx)
	if err != nil {
		return err
	}
	if lib, ok := librarySkill(inv.dirs.Library, r.site.name); ok {
		inv.out.emit(sc.librarySkillEventFor(ctx, inv, inventory, lib, nil))
	}
	inv.out.done(what)
	inv.summary = what
	return nil
}
