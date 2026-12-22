package serve

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/crash"
)

// watcher signals changes in the directories and files serve cares about,
// through events and errors. When it cannot be set up, or a directory
// cannot be watched later, serve reports the error and stops watching.
type watcher struct {
	b   backend
	set WatchSet

	events <-chan struct{}
	errors <-chan error
}

// Shallow is a directory watched with its subdirectories Depth levels
// down: a change in any of them is a signal, a change further below is
// not. Depth 0 is the directory alone.
type Shallow struct {
	Dir   string
	Depth int
}

// WatchSet is what serve watches: Dirs alone, every directory below each
// of Trees, each of Shallow as deep as it says, and Files, which are
// watched without the rest of their directories.
type WatchSet struct {
	Dirs, Trees []string
	Shallow     []Shallow
	Files       []string
}

// Sees reports whether a change to the entry at path is a change signal,
// with the directories and files that exist now watched: path is one of
// Files, or its directory is one serve watches.
func (set WatchSet) Sees(path string) bool {
	dir, err := filepath.EvalSymlinks(filepath.Dir(path))
	if err != nil {
		return false
	}
	if slices.Contains(filePaths(set.Files), filepath.Join(dir, filepath.Base(path))) {
		return true
	}
	want, _, err := watchedDirs(set)
	return err == nil && slices.Contains(want, dir)
}

// watchedDirs are the real paths of the directories set watches whole now,
// in order and each once: Dirs and Trees, every directory below a tree,
// following symlinks, and each of Shallow with its subdirectories as deep
// as it says. seen holds them all.
func watchedDirs(set WatchSet) (want []string, seen map[string]bool, err error) {
	want, err = roots(slices.Concat(set.Dirs, set.Trees))
	if err != nil {
		return nil, nil, err
	}
	seen = map[string]bool{}
	for _, r := range want {
		seen[r] = true
	}
	for _, tree := range set.Trees {
		real, err := filepath.EvalSymlinks(tree)
		if err != nil {
			continue // missing: not in want either
		}
		want = subdirs(real, want, seen)
	}
	reached := map[string]int{}
	for _, s := range shallowRoots(set.Shallow) {
		if !seen[s.Dir] {
			seen[s.Dir] = true
			want = append(want, s.Dir)
		}
		if left, ok := reached[s.Dir]; !ok || left < s.Depth {
			reached[s.Dir] = s.Depth
			want = within(s.Dir, s.Depth, want, seen, reached)
		}
	}
	return want, seen, nil
}

// backend is one platform's way of watching: one fsnotify watch per
// directory everywhere, FSEvents streams over the whole set on macOS built
// with cgo. Both deliver through signals.
type backend interface {
	// sync brings the watches in line with the directories and files that
	// exist now.
	sync(set WatchSet) error
	close()
}

// signals is where a backend delivers: at most one pending change signal
// and one pending error, since the loop coalesces changes anyway and warns
// once per error it reads.
type signals struct {
	events  chan<- struct{}
	errors  chan<- error
	crashed func(*crash.Panic) // what a panic on the backend's goroutine is handed to
}

func (s signals) changed() {
	select {
	case s.events <- struct{}{}:
	default:
	}
}

func (s signals) failed(err error) {
	select {
	case s.errors <- err:
	default:
	}
}

// newWatcher watches set.
func newWatcher(set WatchSet, crashed func(*crash.Panic)) (*watcher, error) {
	events := make(chan struct{}, 1)
	errs := make(chan error, 1)
	b, err := newBackend(signals{events: events, errors: errs, crashed: crashed})
	if err != nil {
		return nil, err
	}
	ws := &watcher{b: b, set: set, events: events, errors: errs}
	if err := ws.sync(); err != nil {
		ws.close()
		return nil, err
	}
	return ws, nil
}

// sync brings the watches in line with the directories that exist now: one
// that appeared is watched from now on, one that disappeared is dropped.
func (ws *watcher) sync() error { return ws.b.sync(ws.set) }

func (ws *watcher) close() { ws.b.close() }

// roots resolves dirs to the real paths that exist now, in order and each
// once; a directory that does not exist is left out and tried again on the
// next sync. Any other failure to resolve one is an error.
func roots(dirs []string) ([]string, error) {
	var real []string
	seen := map[string]bool{}
	for _, dir := range dirs {
		r, err := filepath.EvalSymlinks(dir)
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return nil, fmt.Errorf("watch %s: %w", dir, err)
		}
		if !seen[r] {
			seen[r] = true
			real = append(real, r)
		}
	}
	return real, nil
}

// skipped reports whether a directory entry is left out of a tree, as
// discovery leaves it out: hidden entries and node_modules.
func skipped(name string) bool {
	return strings.HasPrefix(name, ".") || name == "node_modules"
}

// subdirs appends the real path of every directory below dir, following
// symlinks, to want, skipping hidden directories and node_modules as
// discovery does; seen keeps each real path once, which also ends a symlink
// loop. A directory that cannot be read or resolved is left out: the scan
// reports it.
func subdirs(dir string, want []string, seen map[string]bool) []string {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return want
	}
	for _, e := range entries {
		name := e.Name()
		if skipped(name) {
			continue
		}
		if !e.IsDir() && e.Type()&fs.ModeSymlink == 0 {
			continue
		}
		real, err := filepath.EvalSymlinks(filepath.Join(dir, name))
		if err != nil || seen[real] {
			continue
		}
		if info, err := os.Stat(real); err != nil || !info.IsDir() {
			continue
		}
		seen[real] = true
		want = append(want, real)
		want = subdirs(real, want, seen)
	}
	return want
}

// extend appends to trees the directories below them that a recursive watch
// over them misses because it does not follow symlinks: every real path
// subdirs reaches that accept does not already cover, so one reached through
// a symlink out of every tree or through a skipped directory, in order and
// each once. A subdirectory of one is below it and left out. flat and trees
// are real paths; the result is a fresh slice.
func extend(flat, trees []string) []string {
	seen := map[string]bool{}
	for _, r := range flat {
		seen[r] = true
	}
	for _, t := range trees {
		seen[t] = true
	}
	all := slices.Clone(trees)
	for _, t := range trees {
		for _, dir := range subdirs(t, nil, seen) {
			if !accept(dir, flat, all) {
				all = append(all, dir)
			}
		}
	}
	return all
}

// accept reports whether a change in the directory dir is a change signal:
// dir is one of the flat directories, or one of the trees, or below a tree
// without a skipped directory on the way. flat and trees are real paths.
func accept(dir string, flat, trees []string) bool {
	for _, f := range flat {
		if dir == f {
			return true
		}
	}
	for _, t := range trees {
		rel, err := filepath.Rel(t, dir)
		if err != nil || rel == ".." || strings.HasPrefix(rel, "../") || filepath.IsAbs(rel) {
			continue
		}
		if rel == "." {
			return true
		}
		ok := true
		for _, name := range strings.Split(rel, string(filepath.Separator)) {
			if skipped(name) {
				ok = false
				break
			}
		}
		if ok {
			return true
		}
	}
	return false
}

// within appends the real path of every directory below dir down to depth
// levels, following symlinks and skipping hidden directories and
// node_modules as subdirs does; seen keeps each real path once. reached
// holds how many levels below each real path were walked already, so a
// directory reached again with more levels left, through another root or
// a symlink, is walked deeper.
func within(dir string, depth int, want []string, seen map[string]bool, reached map[string]int) []string {
	if depth <= 0 {
		return want
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return want
	}
	for _, e := range entries {
		if skipped(e.Name()) || (!e.IsDir() && e.Type()&fs.ModeSymlink == 0) {
			continue
		}
		real, err := filepath.EvalSymlinks(filepath.Join(dir, e.Name()))
		if err != nil {
			continue
		}
		if left, ok := reached[real]; ok && left >= depth-1 {
			continue
		}
		if info, err := os.Stat(real); err != nil || !info.IsDir() {
			continue
		}
		reached[real] = depth - 1
		if !seen[real] {
			seen[real] = true
			want = append(want, real)
		}
		want = within(real, depth-1, want, seen, reached)
	}
	return want
}

// filePaths are the paths a change to file shows up at, each once: the
// path itself, with its directory resolved when that exists, and the real
// path of the file it leads to when it is a symlink.
func filePaths(files []string) []string {
	var paths []string
	add := func(path string) {
		if !slices.Contains(paths, path) {
			paths = append(paths, path)
		}
	}
	for _, file := range files {
		if dir, err := filepath.EvalSymlinks(filepath.Dir(file)); err == nil {
			add(filepath.Join(dir, filepath.Base(file)))
		} else {
			add(file)
		}
		if real, err := filepath.EvalSymlinks(file); err == nil {
			add(real)
		}
	}
	return paths
}

// shallowAccept reports whether a change in the directory dir is a signal
// for one of shallow, whose Dir is a real path: dir is that directory or
// below it no deeper than its Depth, without a skipped directory on the way.
func shallowAccept(dir string, shallow []Shallow) bool {
	for _, s := range shallow {
		rel, err := filepath.Rel(s.Dir, dir)
		if err != nil || rel == ".." || strings.HasPrefix(rel, "../") || filepath.IsAbs(rel) {
			continue
		}
		if rel == "." {
			return true
		}
		names := strings.Split(rel, string(filepath.Separator))
		if len(names) <= s.Depth && !slices.ContainsFunc(names, skipped) {
			return true
		}
	}
	return false
}

// shallowRoots resolves the directories of shallow to the real paths that
// exist now, in order and each once, as roots does, each as deep as the
// deepest of them that resolves to it.
func shallowRoots(shallow []Shallow) []Shallow {
	var real []Shallow
	for _, s := range shallow {
		dir, err := filepath.EvalSymlinks(s.Dir)
		if err != nil {
			continue
		}
		if i := slices.IndexFunc(real, func(r Shallow) bool { return r.Dir == dir }); i >= 0 {
			real[i].Depth = max(real[i].Depth, s.Depth)
			continue
		}
		real = append(real, Shallow{Dir: dir, Depth: s.Depth})
	}
	return real
}
