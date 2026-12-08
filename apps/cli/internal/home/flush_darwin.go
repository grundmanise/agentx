package home

import (
	"errors"
	"os"
	"syscall"
)

// writeout hands what was written to f to the disk with a plain fsync, which
// on macOS does not wait for the disk's own cache: Sync's F_FULLFSYNC does,
// and drains that whole cache each time. A Barrier after a run of writeouts
// drains it once for all of them.
func writeout(f *os.File) error {
	if !flushes {
		return nil
	}
	rc, err := f.SyscallConn()
	if err != nil {
		return err
	}
	var syncErr error
	if err := rc.Control(func(fd uintptr) {
		for {
			if syncErr = syscall.Fsync(int(fd)); !errors.Is(syncErr, syscall.EINTR) {
				return
			}
		}
	}); err != nil {
		return err
	}
	return syncErr
}

// barrier makes every write handed to the disks of paths so far durable:
// one F_FULLFSYNC for each disk among them.
func barrier(paths []string) error {
	if !flushes {
		return nil
	}
	done := map[int32]bool{}
	for _, p := range paths {
		var st syscall.Stat_t
		if err := syscall.Stat(p, &st); err != nil {
			if errors.Is(err, syscall.ENOENT) {
				continue
			}
			return err
		}
		if done[st.Dev] {
			continue
		}
		done[st.Dev] = true
		f, err := os.Open(p)
		if err != nil {
			return err
		}
		err = f.Sync()
		if closeErr := f.Close(); err == nil {
			err = closeErr
		}
		if err != nil {
			return err
		}
	}
	return nil
}
