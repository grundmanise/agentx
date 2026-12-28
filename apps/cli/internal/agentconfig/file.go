package agentconfig

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"unicode/utf8"

	"golang.org/x/sys/unix"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
)

// Absent is the hash of a file that is not there.
const Absent = "absent"

// maxFile is the largest file that is read. Instructions this long would
// fill the context of any agent.
const maxFile = 1 << 20

// Refused is an edit that cannot be made without harm to a file of the
// user's, or that the user has not seen the current text for.
type Refused struct{ Reason string }

func (e *Refused) Error() string { return e.Reason }

func refused(format string, args ...any) error {
	return &Refused{Reason: fmt.Sprintf(format, args...)}
}

// Invalid is an edit that names no option, or gives one a value it does not
// take.
type Invalid struct{ Reason string }

func (e *Invalid) Error() string { return e.Reason }

func invalid(format string, args ...any) error {
	return &Invalid{Reason: fmt.Sprintf(format, args...)}
}

// file is a file as it was read. A missing one has no text.
type file struct {
	path   string
	exists bool
	text   []byte
	info   fs.FileInfo // of what path leads to
}

func (f file) hash() string {
	if !f.exists {
		return Absent
	}
	return Hash(f.text)
}

// Hash is the hash of a file with the text.
func Hash(text []byte) string {
	sum := sha256.Sum256(text)
	return hex.EncodeToString(sum[:])
}

// read reads the file at path, through a symlink. A path whose directories
// are not there, and a symlink to nothing, are a missing file.
func (a Agent) read(path string) (file, error) {
	info, err := os.Stat(path)
	if errors.Is(err, fs.ErrNotExist) || errors.Is(err, syscall.ENOTDIR) {
		return file{path: path}, nil
	}
	if err != nil {
		return file{path: path}, refused("%s cannot be read: %s", a.tilde(path), reason(err))
	}
	f := file{path: path, exists: true, info: info}
	switch {
	case !info.Mode().IsRegular():
		return f, refused("%s is not a file", a.tilde(path))
	case info.Size() > maxFile:
		return f, refused("%s is larger than 1 MB", a.tilde(path))
	}
	in, err := os.Open(path)
	if err == nil {
		f.text, err = io.ReadAll(io.LimitReader(in, maxFile))
		in.Close()
	}
	if err != nil {
		return f, refused("%s cannot be read: %s", a.tilde(path), reason(err))
	}
	if !utf8.Valid(f.text) {
		return f, refused("%s is not a UTF-8 text", a.tilde(path))
	}
	return f, nil
}

// reason is what the system said went wrong, without the path.
func reason(err error) string {
	var path *fs.PathError
	if errors.As(err, &path) {
		return path.Err.Error()
	}
	return err.Error()
}

// write replaces the text of the file f was read from. A symlink stays one:
// the file it leads to gets the text, and keeps its permissions. A file that
// changed since it was read, or that is read-only, is left alone.
func (a Agent) write(f file, text []byte, perm fs.FileMode) error {
	if len(text) > maxFile || !utf8.Valid(text) {
		return refused("%s takes a UTF-8 text of at most 1 MB", a.tilde(f.path))
	}
	path, err := leadsTo(f.path)
	if err != nil {
		return refused("%s is a symlink that leads nowhere", a.tilde(f.path))
	}
	if f.exists {
		perm = f.info.Mode().Perm()
		if perm&0o200 == 0 || unix.Access(path, unix.W_OK) != nil {
			return refused("%s is read-only", a.tilde(path))
		}
	} else if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return refused("%s cannot be made: %s", a.tilde(filepath.Dir(path)), reason(err))
	}
	if now, err := a.read(f.path); err != nil || now.hash() != f.hash() {
		return a.changed(f.path)
	}
	err = home.WriteFile(path, text, perm)
	if errors.Is(err, fs.ErrPermission) || errors.Is(err, syscall.EROFS) {
		return refused("%s cannot be written: its folder is read-only", a.tilde(path))
	}
	return err
}

func (a Agent) changed(path string) error {
	return refused("%s changed since it was read, so it was not written", a.tilde(path))
}

// leadsTo is the path a chain of symlinks ends at, whether or not anything
// is there.
func leadsTo(path string) (string, error) {
	for range 40 {
		to, err := os.Readlink(path)
		if err != nil {
			return path, nil
		}
		if !filepath.IsAbs(to) {
			// What a relative symlink starts from is where its folder is.
			dir, err := filepath.EvalSymlinks(filepath.Dir(path))
			if err != nil {
				return "", err
			}
			to = filepath.Join(dir, to)
		}
		path = to
	}
	return "", syscall.ELOOP
}

// isLink reports whether path itself is a symlink.
func isLink(path string) bool {
	info, err := os.Lstat(path)
	return err == nil && info.Mode()&fs.ModeSymlink != 0
}

// tilde is path for a person to read, the user's home directory as ~.
func (a Agent) tilde(path string) string {
	if rest, ok := strings.CutPrefix(path, a.dirs.User+string(filepath.Separator)); ok {
		return "~/" + rest
	}
	return path
}
