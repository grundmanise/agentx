package skillshare

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
)

// ManifestName is the file Skillshare keeps in a client's skills directory
// to record what it placed there.
const ManifestName = ".skillshare-manifest.json"

// UneditedCopy reports whether the skill directory at path is a copy
// Skillshare made and nobody edited: the manifest beside it records the
// directory's name with the checksum its files still have. A manifest or a
// file that cannot be read tells nothing.
func UneditedCopy(path string) bool {
	b, err := readBounded(filepath.Join(filepath.Dir(path), ManifestName))
	if err != nil {
		return false
	}
	var manifest struct {
		Managed map[string]string `json:"managed"`
	}
	if json.Unmarshal(b, &manifest) != nil {
		return false
	}
	recorded := manifest.Managed[filepath.Base(path)]
	if recorded == "" {
		return false
	}
	sum, err := checksum(path)
	return err == nil && sum == recorded
}

// checksum is the checksum Skillshare records for a copy of dir: SHA-256
// over the path and the content of every file, each followed by a zero
// byte, the paths relative to dir and sorted. Skillshare leaves a .git
// directory out and copies what a symlink leads to, so a directory that
// holds a .git directory, a symlink or anything else that is no file is not
// as it left it.
func checksum(dir string) (string, error) {
	var files []string
	err := filepath.WalkDir(dir, func(path string, d fs.DirEntry, err error) error {
		switch {
		case err != nil:
			return err
		case d.IsDir() && d.Name() == ".git":
			return fs.ErrInvalid
		case d.IsDir():
			return nil
		case !d.Type().IsRegular():
			return fs.ErrInvalid
		}
		rel, err := filepath.Rel(dir, path)
		files = append(files, filepath.ToSlash(rel))
		return err
	})
	if err != nil {
		return "", err
	}
	slices.Sort(files)
	h := sha256.New()
	for _, rel := range files {
		_, _ = io.WriteString(h, rel+"\x00")
		if err := hashFile(h, filepath.Join(dir, filepath.FromSlash(rel))); err != nil {
			return "", err
		}
		_, _ = h.Write([]byte{0})
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

func hashFile(w io.Writer, path string) error {
	f, err := os.Open(path)
	if err != nil {
		return err
	}
	defer f.Close()
	_, err = io.Copy(w, f)
	return err
}
