package scan

import (
	"os"
	"syscall"
)

// changeStamp is a file's change time, in nanoseconds, and its inode.
func changeStamp(info os.FileInfo) (int64, uint64) {
	st, ok := info.Sys().(*syscall.Stat_t)
	if !ok {
		return 0, 0
	}
	return st.Ctimespec.Nano(), st.Ino
}
