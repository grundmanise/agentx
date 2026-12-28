package home

import (
	"io/fs"
	"os"
	"path/filepath"
)

// writeAtomic replaces path with data by temp file, fsync, rename and
// directory fsync, so a reader sees either the old content or the new,
// never a partial file, and the new file survives a crash.
func writeAtomic(path string, data []byte) error { return WriteFile(path, data, 0o600) }

// WriteFile is writeAtomic for a file with the permissions perm, such as one
// of the user's that keeps those it has.
func WriteFile(path string, data []byte, perm fs.FileMode) error {
	f, err := os.CreateTemp(filepath.Dir(path), "."+filepath.Base(path)+".*")
	if err != nil {
		return err
	}
	tmp := f.Name()
	_, err = f.Write(data)
	if err == nil && perm != 0o600 {
		err = f.Chmod(perm)
	}
	if err == nil {
		err = Sync(f)
	}
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err == nil {
		err = renameSynced(tmp, path)
	}
	if err != nil {
		os.Remove(tmp)
	}
	return err
}

// renameSynced renames from over to and fsyncs to's directory, so the
// rename is durable.
func renameSynced(from, to string) error {
	if err := os.Rename(from, to); err != nil {
		return err
	}
	return syncDir(filepath.Dir(to))
}

// SyncTree flushes every directory of a staged tree whose files were
// written with Writeout, then makes the whole tree durable at once, so that
// the names and bytes it holds survive a crash before the rename that
// publishes it.
func SyncTree(root string) error {
	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil || !d.IsDir() {
			return err
		}
		return writeoutDir(path)
	})
	if err != nil {
		return err
	}
	return barrier([]string{root})
}

// Writeout hands f's writes to the disk, for a file of a staged tree: the
// SyncTree that follows makes them durable.
func Writeout(f *os.File) error { return writeout(f) }

// renameWrittenOut is renameSynced for a step of a journal, whose
// directories apply and recovery make durable at once, see barrier.
func renameWrittenOut(from, to string) error {
	if err := os.Rename(from, to); err != nil {
		return err
	}
	return writeoutDir(filepath.Dir(to))
}

// writeoutDir is syncDir handing the directory to the disk, see writeout.
func writeoutDir(dir string) error {
	d, err := os.Open(dir)
	if err != nil {
		return err
	}
	defer d.Close()
	return writeout(d)
}

// RemoveTree removes path and everything under it, as os.RemoveAll does,
// and also a directory in it that is read-only, as a directory git ignores
// in a skill may be: one RemoveAll cannot empty is made writable, and
// readable, before it is removed again. It reports what still stops the
// removal.
func RemoveTree(path string) error {
	if os.RemoveAll(path) == nil {
		return nil
	}
	_ = filepath.WalkDir(path, func(p string, d fs.DirEntry, err error) error {
		if err == nil && d.IsDir() {
			if info, err := d.Info(); err == nil {
				_ = os.Chmod(p, info.Mode().Perm()|0o700)
			}
		}
		return nil
	})
	return os.RemoveAll(path)
}

// syncDir fsyncs a directory, so that a name created or removed in it
// survives a crash.
func syncDir(dir string) error {
	d, err := os.Open(dir)
	if err != nil {
		return err
	}
	defer d.Close()
	return Sync(d)
}

// flushes says whether a write is flushed to the disk before it counts as
// made. Only tests turn it off, see SkipFlushesInTests.
var flushes = true

// SkipFlushesInTests stops every flush to the disk that Sync makes, for the
// rest of the process. A test stops a process at most, never the machine,
// and what a stopped process wrote stays in the page cache either way,
// while on macOS each flush drains the disk's own cache (F_FULLFSYNC), and
// the CLI's tests make tens of thousands of them. Call it before any test
// runs.
func SkipFlushesInTests() {
	flushes = false
}

// Sync flushes f to the disk, file or directory, so that what was written
// to it, or the names created or removed in it, survive a crash.
func Sync(f *os.File) error {
	if !flushes {
		return nil
	}
	return f.Sync()
}
