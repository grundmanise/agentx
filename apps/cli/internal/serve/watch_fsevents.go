//go:build darwin && cgo

package serve

import (
	"errors"
	"path/filepath"
	"slices"

	"github.com/fsnotify/fsevents"

	"github.com/grundmanise/agentx/apps/cli/internal/crash"
)

// fseventsBackend watches through FSEvents, which is recursive and costs no
// descriptor per file, unlike kqueue: one stream over every directory root
// that exists now, and one with file events over the watched files,
// each restarted when its set changes. The directory stream reports the
// directory a change happened in; accept and shallowAccept keep the same
// directories the fsnotify backend would watch. The file stream reports
// the file, and only the watched files are signals.
type fseventsBackend struct {
	sig     signals
	flat    []string  // real paths of the directories watched now
	trees   []string  // real paths of the directories watched with everything below now
	shallow []Shallow // the shallow directories watched now, on their real paths
	files   []string  // the paths of the files watched now, see filePaths
	dirs    *stream
	fileS   *stream
}

// stream is one running FSEvents stream and the goroutine reading it.
type stream struct {
	es   *fsevents.EventStream
	done chan struct{} // closed to end the goroutine reading es.Events
}

func newBackend(sig signals) (backend, error) { return &fseventsBackend{sig: sig}, nil }

func (b *fseventsBackend) sync(set WatchSet) error {
	flat, err := roots(set.Dirs)
	if err != nil {
		return err
	}
	treeRoots, err := roots(set.Trees)
	if err != nil {
		return err
	}
	// FSEvents does not follow symlinks, so a directory a symlink below a
	// tree leads out of it is a root of its own, as the fsnotify backend
	// watches it.
	treeRoots = extend(flat, treeRoots)
	shallow := shallowRoots(set.Shallow)
	if b.dirs == nil || !slices.Equal(flat, b.flat) || !slices.Equal(treeRoots, b.trees) || !slices.Equal(shallow, b.shallow) {
		b.dirs.stop()
		b.dirs = nil
		b.flat, b.trees, b.shallow = flat, treeRoots, shallow
		paths := slices.Clone(flat)
		for _, t := range treeRoots {
			if !slices.Contains(paths, t) {
				paths = append(paths, t)
			}
		}
		for _, s := range shallow {
			if !slices.Contains(paths, s.Dir) {
				paths = append(paths, s.Dir)
			}
		}
		if len(paths) > 0 { // else nothing exists yet; the next sync looks again
			s, err := b.start(paths, fsevents.NoDefer|fsevents.WatchRoot, func(e fsevents.Event) bool {
				dir := filepath.Clean(e.Path)
				return e.Flags&(fsevents.MustScanSubDirs|fsevents.RootChanged) != 0 || accept(dir, flat, treeRoots) || shallowAccept(dir, shallow)
			})
			if err != nil {
				return err
			}
			b.dirs = s
		}
	}
	files := filePaths(set.Files)
	if b.fileS == nil || !slices.Equal(files, b.files) {
		b.fileS.stop()
		b.fileS = nil
		b.files = files
		if len(files) > 0 {
			s, err := b.start(files, fsevents.NoDefer|fsevents.FileEvents, func(e fsevents.Event) bool {
				return e.Flags&fsevents.MustScanSubDirs != 0 || slices.Contains(files, filepath.Clean(e.Path))
			})
			if err != nil {
				return err
			}
			b.fileS = s
		}
	}
	return nil
}

// start runs a stream over paths whose events signal a change when signal
// says so.
func (b *fseventsBackend) start(paths []string, flags fsevents.CreateFlags, signal func(fsevents.Event) bool) (*stream, error) {
	es := &fsevents.EventStream{
		Events: make(chan []fsevents.Event, 64),
		Paths:  paths,
		Flags:  flags,
	}
	if err := es.Start(); err != nil {
		return nil, err
	}
	done := make(chan struct{})
	go func() {
		defer crash.Recover(b.sig.crashed)
		for {
			select {
			case <-done:
				return
			case events := <-es.Events:
				for _, e := range events {
					// Dropped events are reported like an inotify queue overflow
					// is: a warning, then the rescan that MustScanSubDirs asks for.
					if e.Flags&(fsevents.KernelDropped|fsevents.UserDropped) != 0 {
						b.sig.failed(errors.New("fsevents dropped events"))
					}
					if signal(e) {
						b.sig.changed()
						break
					}
				}
			}
		}
	}()
	return &stream{es: es, done: done}, nil
}

// stop stops the stream before it ends the goroutine, so a callback still
// delivering a batch finds a reader; a callback after Stop finds the stream
// gone from the package's registry and delivers nothing. A nil stream is
// stopped already.
func (s *stream) stop() {
	if s != nil {
		s.es.Stop()
		close(s.done)
	}
}

func (b *fseventsBackend) close() {
	b.dirs.stop()
	b.fileS.stop()
	b.dirs, b.fileS = nil, nil
}
