//go:build !darwin || !cgo

package serve

import (
	"errors"
	"fmt"
	"io/fs"
	"path/filepath"
	"slices"
	"sync"

	"github.com/fsnotify/fsnotify"

	"github.com/grundmanise/agentx/apps/cli/internal/crash"
)

// fsnotifyBackend keeps one non-recursive watch per directory, since the
// watcher library is not recursive: on Linux one inotify watch each, on
// macOS without cgo one kqueue descriptor per directory and per file in it.
// A directory that does not exist is waited for in its nearest existing
// parent, and a file in its directory: there only a change to the entry on
// the way to one, or to the file, is a signal.
type fsnotifyBackend struct {
	w       *fsnotify.Watcher
	watched map[string]bool // real paths with a watch

	mu      sync.Mutex
	parents map[string]map[string]bool // real paths watched only for a missing directory or a file, to the names of the entries in them that are signals
}

func newBackend(sig signals) (backend, error) {
	w, err := fsnotify.NewWatcher()
	if err != nil {
		return nil, err
	}
	b := &fsnotifyBackend{w: w, watched: map[string]bool{}}
	events, errs := w.Events, w.Errors
	go func() { // until Close closes both channels
		defer crash.Recover(sig.crashed)
		for events != nil || errs != nil {
			select {
			case e, ok := <-events:
				if !ok {
					events = nil
					continue
				}
				if b.signals(e.Name) {
					sig.changed()
				}
			case err, ok := <-errs:
				if !ok {
					errs = nil
					continue
				}
				sig.failed(err)
			}
		}
	}()
	return b, nil
}

// signals reports whether a change to the entry at path is a change signal:
// it is, unless it is in a parent watched only for a missing directory or a
// file and is neither on the way to one, nor that file, nor a watched
// directory.
func (b *fsnotifyBackend) signals(path string) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	names, ok := b.parents[filepath.Dir(path)]
	return !ok || names[filepath.Base(path)]
}

// sync adds a watch for every directory that exists now and lacks one, and
// for the nearest existing parent of every one that does not, and drops the
// watches of directories that disappeared. A file is watched through its
// directory, where only a change to the file is a signal, unless the
// directory is watched whole anyway. A watch fsnotify has already dropped
// with its directory is dropped again without complaint.
func (b *fsnotifyBackend) sync(set watchSet) error {
	want, err := roots(set.dirs)
	if err != nil {
		return err
	}
	seen := map[string]bool{}
	for _, r := range want {
		seen[r] = true
	}
	for _, tree := range set.trees {
		real, err := filepath.EvalSymlinks(tree)
		if err != nil {
			continue // missing: not in want either
		}
		want = subdirs(real, want, seen)
	}
	reached := map[string]int{}
	for _, s := range shallowRoots(set.shallow) {
		if !seen[s.Dir] {
			seen[s.Dir] = true
			want = append(want, s.Dir)
		}
		if left, ok := reached[s.Dir]; !ok || left < s.Depth {
			reached[s.Dir] = s.Depth
			want = within(s.Dir, s.Depth, want, seen, reached)
		}
	}
	parents := map[string]map[string]bool{}
	waitIn := func(parent, name string) {
		if seen[parent] {
			return
		}
		if parents[parent] == nil {
			parents[parent] = map[string]bool{}
			want = append(want, parent)
		}
		parents[parent][name] = true
	}
	missing := slices.Concat(set.dirs, set.trees)
	for _, s := range set.shallow {
		missing = append(missing, s.Dir)
	}
	for _, file := range filePaths(set.files) {
		if dir, err := filepath.EvalSymlinks(filepath.Dir(file)); err == nil {
			waitIn(dir, filepath.Base(file))
		} else {
			missing = append(missing, filepath.Dir(file))
		}
	}
	for _, dir := range missing {
		if parent, name, ok := nearest(dir); ok {
			waitIn(parent, name)
		}
	}
	for _, real := range want {
		if names := parents[filepath.Dir(real)]; names != nil {
			names[filepath.Base(real)] = true
		}
	}
	for parent := range parents {
		seen[parent] = true
	}
	b.mu.Lock()
	b.parents = parents
	b.mu.Unlock()
	for real := range b.watched {
		if !seen[real] {
			_ = b.w.Remove(real) // ErrNonExistentWatch when the directory went away first
			delete(b.watched, real)
		}
	}
	for _, real := range want {
		if b.watched[real] {
			continue
		}
		if err := b.w.Add(real); err != nil {
			return fmt.Errorf("watch %s: %w", real, err)
		}
		b.watched[real] = true
	}
	return nil
}

func (b *fsnotifyBackend) close() { _ = b.w.Close() }

// nearest finds the real path of the nearest existing parent of dir when
// dir does not exist, and the name below it on the way to dir.
func nearest(dir string) (parent, name string, ok bool) {
	if _, err := filepath.EvalSymlinks(dir); !errors.Is(err, fs.ErrNotExist) {
		return "", "", false
	}
	for {
		up := filepath.Dir(dir)
		if up == dir {
			return "", "", false
		}
		real, err := filepath.EvalSymlinks(up)
		if err == nil {
			return real, filepath.Base(dir), true
		}
		if !errors.Is(err, fs.ErrNotExist) {
			return "", "", false
		}
		dir = up
	}
}
