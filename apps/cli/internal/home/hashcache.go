package home

import (
	"os"
	"path/filepath"
)

// hashCachePath is where scans keep the content hashes of the skill
// directories they read, see scan.HashCache. It has a directory of its own,
// which the serve child does not watch, so a write of it starts no rescan.
func hashCachePath(dir string) string { return filepath.Join(dir, "cache", "hashes.json") }

// ReadHashCache is what the hash cache of agentx home dir holds, nil when
// there is none or it cannot be read.
func ReadHashCache(dir string) []byte {
	b, err := os.ReadFile(hashCachePath(dir))
	if err != nil {
		return nil
	}
	return b
}

// WriteHashCache replaces the hash cache of agentx home dir with data. It
// writes nothing while agentx home does not exist, since a scan creates
// nothing. The file is renamed into place but not synced: losing it only
// makes the next scan read every skill's files again.
func WriteHashCache(dir string, data []byte) error {
	if _, err := os.Stat(dir); err != nil {
		return nil
	}
	path := hashCachePath(dir)
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	f, err := os.CreateTemp(filepath.Dir(path), "."+filepath.Base(path)+".*")
	if err != nil {
		return err
	}
	tmp := f.Name()
	_, err = f.Write(data)
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err == nil {
		err = os.Rename(tmp, path)
	}
	if err != nil {
		os.Remove(tmp)
	}
	return err
}
