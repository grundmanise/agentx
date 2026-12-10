package scan

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"strconv"
	"sync"
)

// HashCache keeps the content hash of each skill directory a scan read,
// with a stamp of its files, so that a later scan reads a skill's files only
// when the stamp changed. The stamp is what git's index trusts to say a file
// is unchanged without reading it: for every file, its path, size,
// modification time, change time and inode. An edit in place moves the
// times, a file replaced by another moves the inode, and a file added or
// removed changes the list. A scan still lists and stats every file, which
// it does to find them anyway; what the cache saves is opening and reading
// them.
//
// One HashCache serves a whole process, the scans of serve among them, and
// is safe for concurrent use.
type HashCache struct {
	mu      sync.Mutex
	entries map[string]hashEntry // by the skill's real directory
	used    map[string]bool      // the entries read or written since the last Marshal
	changed bool
}

type hashEntry struct {
	Stamp string `json:"stamp"`
	Hash  string `json:"hash"`
}

// NewHashCache is a cache holding what data, a Marshal of an earlier one,
// holds; data that is not one is an empty cache.
func NewHashCache(data []byte) *HashCache {
	c := &HashCache{entries: map[string]hashEntry{}, used: map[string]bool{}}
	if len(data) > 0 && json.Unmarshal(data, &c.entries) != nil || c.entries == nil {
		c.entries = map[string]hashEntry{}
	}
	return c
}

func (c *HashCache) lookup(dir, stamp string) (string, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	e, ok := c.entries[dir]
	if !ok || e.Stamp != stamp {
		return "", false
	}
	c.used[dir] = true
	return e.Hash, true
}

func (c *HashCache) store(dir, stamp, hash string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.entries[dir] = hashEntry{Stamp: stamp, Hash: hash}
	c.used[dir] = true
	c.changed = true
}

// Marshal is the cache to keep, holding the directories read since the
// last Marshal and nothing else, since every scan reads the whole machine;
// nil when that is what was loaded, so there is nothing to write.
func (c *HashCache) Marshal() []byte {
	c.mu.Lock()
	defer c.mu.Unlock()
	if !c.changed && len(c.used) == len(c.entries) {
		c.used = map[string]bool{}
		return nil
	}
	kept := make(map[string]hashEntry, len(c.used))
	for dir := range c.used {
		kept[dir] = c.entries[dir]
	}
	c.entries, c.used, c.changed = kept, map[string]bool{}, false
	b, _ := json.Marshal(kept)
	return b
}

// stamp is the stamp of the files of one skill, sorted by path.
func stamp(files []walkedFile) string {
	h := sha256.New()
	for _, f := range files {
		h.Write([]byte(f.rel))
		for _, n := range []int64{f.size, f.mtime, f.ctime, int64(f.ino)} {
			h.Write([]byte{0})
			h.Write([]byte(strconv.FormatInt(n, 10)))
		}
		h.Write([]byte{0})
	}
	return hex.EncodeToString(h.Sum(nil))
}
