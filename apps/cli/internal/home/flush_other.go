//go:build !darwin

package home

import "os"

// writeout flushes f to the disk. Only macOS has a cheaper flush that a
// Barrier completes, see flush_darwin.go.
func writeout(f *os.File) error { return Sync(f) }

// barrier has nothing to complete where writeout is a full flush.
func barrier([]string) error { return nil }
