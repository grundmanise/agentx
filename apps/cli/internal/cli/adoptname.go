package cli

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"slices"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/lineage"
	"github.com/grundmanise/agentx/apps/cli/internal/scan"
)

// skillFileName is the name the SKILL.md in dir gives its skill, and ""
// when it gives none, cannot be read, or gives one the library cannot
// hold.
func skillFileName(dir string) string {
	b, err := os.ReadFile(filepath.Join(dir, "SKILL.md"))
	if err != nil {
		return ""
	}
	name, _, err := scan.SkillFrontmatter(string(b))
	if err != nil || nameRefusal(name) != "" {
		return ""
	}
	return name
}

// listedName is the name the record's tool gave the skill, which its
// folders carry until an import renames them.
func (r record) listedName() string {
	if r.alias != "" {
		return r.alias
	}
	return r.name
}

// renamedNote is what an import says of a skill whose folders it renamed
// to the name its SKILL.md gives.
func renamedNote(name, to string) string {
	return sanitised(name) + ": renamed to " + sanitised(to) + " to match its SKILL.md"
}

// keptNote is what an import says of a skill whose SKILL.md gives a name
// that is taken, so its folders keep theirs.
func keptNote(name, to string) string {
	return sanitised(name) + ": its SKILL.md names it " + sanitised(to) + ", which is taken, so it keeps the name " + sanitised(name)
}

// fileNameOf is the name an import gives the unmanaged skill called name,
// whose folder is dir: the one its SKILL.md gives, when that differs and
// nothing holds it, else name. taken says the SKILL.md gives another name
// that something holds: a branch of the store, the library or an agent
// client's own skills directory. Reads the machine and writes nothing.
func (inv *invocation) fileNameOf(name, dir string, records map[string]lineage.Record) (to string, taken bool) {
	want := skillFileName(dir)
	if want == "" || want == name {
		return name, false
	}
	if _, held := nameTaken(records, want, ""); held || lexists(inv.libraryPath(want)) {
		return name, true
	}
	for _, t := range inv.detectedTargets() {
		if t.dir != "" && lexists(filepath.Join(t.dir, want)) {
			return name, true
		}
	}
	return want, false
}

// looseFolder is the folder of the unmanaged skill called name: the
// library entry, else the first agent client's skills directory that
// holds it, and "" when nothing does.
func (inv *invocation) looseFolder(name string) string {
	if lib := inv.libraryPath(name); lexists(lib) {
		return lib
	}
	if dirs, _ := inv.adoptSites(name); len(dirs) > 0 {
		return dirs[0].path
	}
	return ""
}

// alignLoose renames every folder of the unmanaged skill called name to
// the name its SKILL.md gives, when that differs, in one journaled
// mutation, and returns the name the skill has after it: the library
// entry and the folders and symlinks of agent clients' own skills
// directories. A name that is taken is said in a warning and the folders
// keep theirs. It runs once the adoption under the old name is planned, so
// a skill an import refuses keeps its folders as they are.
func (inv *invocation) alignLoose(ctx context.Context, name string) (string, error) {
	if nameRefusal(name) != "" {
		return name, nil
	}
	folder := inv.looseFolder(name)
	if folder == "" {
		return name, nil
	}
	records, err := inv.lineageRecords(ctx)
	if err != nil {
		return name, err
	}
	to, taken := inv.fileNameOf(name, folder, records)
	if taken {
		inv.out.warn(keptNote(name, skillFileName(folder)))
	}
	if to == name {
		return name, nil
	}
	err = home.Mutate(inv.dirs.Home, inv.refs(ctx), func() error {
		m := home.NewMutation(inv.dirs.Home)
		lib, libTo := inv.libraryPath(name), inv.libraryPath(to)
		moved := map[string]string{}
		if lexists(lib) {
			if err := renameStep(m, lib, libTo); err != nil {
				return err
			}
			moved[lib] = libTo
		}
		dirs, links := inv.adoptSites(name)
		for _, d := range dirs {
			renamed := filepath.Join(filepath.Dir(d.path), to)
			if err := renameStep(m, d.path, renamed); err != nil {
				return err
			}
			moved[d.path] = renamed
		}
		for _, link := range links {
			state, err := home.State(link)
			if err != nil {
				return libraryFailure(filepath.Dir(link), err)
			}
			target := linkedFolder(link)
			if renamed, ok := moved[target]; ok {
				target = renamed
			}
			m.Remove(link, state)
			m.Link(filepath.Join(filepath.Dir(link), to), target)
		}
		return m.Apply(inv.refs(ctx))
	})
	if err != nil {
		if errors.Is(err, home.ErrMovedBeforeApply) {
			return name, adoptChanged(name)
		}
		return name, mutationFailure(err)
	}
	inv.out.warn(renamedNote(name, to))
	return to, nil
}

// alignFolder renames folder, a skill folder named to agentx skill import
// outside every skills directory, to the name its SKILL.md gives, when that
// differs, and returns where the folder is after it. A library entry that
// links to it follows it. A name that is taken is said in a warning and
// the folder keeps its name.
func (inv *invocation) alignFolder(ctx context.Context, folder string) (string, error) {
	name := filepath.Base(folder)
	records, err := inv.lineageRecords(ctx)
	if err != nil {
		return folder, err
	}
	to, taken := inv.fileNameOf(name, folder, records)
	renamed := filepath.Join(filepath.Dir(folder), to)
	if !taken && to != name && lexists(renamed) {
		taken = true
	}
	if taken {
		inv.out.warn(keptNote(name, skillFileName(folder)))
		return folder, nil
	}
	if to == name {
		return folder, nil
	}
	err = home.Mutate(inv.dirs.Home, inv.refs(ctx), func() error {
		m := home.NewMutation(inv.dirs.Home)
		if err := renameStep(m, folder, renamed); err != nil {
			return err
		}
		lib := inv.libraryPath(name)
		if state, err := home.State(lib); err == nil && linksTo(state, lib, folder) {
			m.Remove(lib, state)
			m.Link(inv.libraryPath(to), renamed)
		}
		return m.Apply(inv.refs(ctx))
	})
	if err != nil {
		if errors.Is(err, home.ErrMovedBeforeApply) {
			return folder, adoptChanged(name)
		}
		return folder, mutationFailure(err)
	}
	inv.out.warn(renamedNote(name, to))
	return renamed, nil
}

// renameStep records that the directory from moves to to beside it.
func renameStep(m *home.Mutation, from, to string) error {
	state, err := home.State(from)
	if err != nil {
		return libraryFailure(filepath.Dir(from), err)
	}
	fp, isDir := home.DirFingerprint(state)
	if !isDir {
		return libraryFailure(filepath.Dir(from), errors.New(quotedPath(from)+" is no folder"))
	}
	m.Move(from, to, fp)
	return nil
}

// planAligned is fk, the adoption of the unmanaged skill called name, once
// its folders carry the name its SKILL.md gives, planned again under that
// name when alignLoose renamed them.
func (inv *invocation) planAligned(ctx context.Context, fk *forking, name string) (*forking, error) {
	as, err := inv.alignLoose(ctx, name)
	if err != nil || as == name {
		return fk, err
	}
	return inv.planAdoption(ctx, as, adoptChanged(as))
}

// alignFolders is folders, each renamed by alignFolder.
func (inv *invocation) alignFolders(ctx context.Context, folders []string) ([]string, error) {
	aligned := slices.Clone(folders)
	for i, folder := range aligned {
		var err error
		if aligned[i], err = inv.alignFolder(ctx, folder); err != nil {
			return nil, err
		}
	}
	return aligned, nil
}
