package home

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

// How a machine id was derived, as agentx machine reports it.
const (
	DerivedPlatform = "platform" // HMAC over the platform id and the uid
	DerivedRandom   = "random"   // generated once and kept in machine.json
)

func machinePath(dir string) string { return filepath.Join(dir, "machine.json") }

// MachineID returns this machine's id and how it was derived. A stored random
// id wins over a platform id; without either, a random id is generated once,
// under the lock, and stored. Set AGENTX_PLATFORM_ID in env to fix the
// platform id, or to empty to declare that there is none. u is what the
// lock's recovery needs for the ref steps of an unfinished install.
func MachineID(ctx context.Context, dir string, env map[string]string, u RefUpdater) (id, derivation string, err error) {
	if id, err := storedMachineID(dir); id != "" || err != nil {
		return id, DerivedRandom, err
	}
	if pid := platformID(env); pid != "" {
		return platformMachineID(pid), DerivedPlatform, nil
	}
	err = mutate(ctx, dir, u, false, func() error { // the file is derived state: no version bump
		if id, err = storedMachineID(dir); id != "" || err != nil { // stored meanwhile by another command
			return err
		}
		id, err = ResetMachineID(dir, nil)
		return err
	})
	return id, DerivedRandom, err
}

// KnownMachineID is the id MachineID returns when it has nothing to write:
// the stored one, else the platform one, else "" for a machine whose id
// would have to be generated first. Help text reads it, so that printing
// help takes no lock and creates no file.
func KnownMachineID(dir string, env map[string]string) (string, error) {
	if id, err := storedMachineID(dir); id != "" || err != nil {
		return id, err
	}
	if pid := platformID(env); pid != "" {
		return platformMachineID(pid), nil
	}
	return "", nil
}

// platformMachineID derives the machine id from the platform id and the uid.
func platformMachineID(pid string) string {
	mac := hmac.New(sha256.New, []byte("agentx-machine-id/v1"))
	fmt.Fprintf(mac, "%s\n%d", pid, os.Getuid())
	return hex.EncodeToString(mac.Sum(nil))[:32]
}

// storedMachineID reads the id in machine.json; a missing file is "" and no error.
func storedMachineID(dir string) (string, error) {
	path := machinePath(dir)
	b, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	var m struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(b, &m); err != nil || m.ID == "" {
		return "", fmt.Errorf("parse %s: not a machine file", path)
	}
	return m.ID, nil
}

// ResetMachineID stores a new random id in machine.json and returns it. From
// then on the machine id is random even where a platform id exists. with,
// when set, stages on the mutation that stores the id what changes with it.
// The caller holds the lock.
func ResetMachineID(dir string, with func(m *Mutation, id string)) (string, error) {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	id := hex.EncodeToString(b[:])
	m := NewMutation(dir)
	if err := m.ReplaceFile(machinePath(dir), []byte(`{"id": "`+id+`"}`+"\n")); err != nil {
		return "", err
	}
	if with != nil {
		with(m, id)
	}
	return id, m.Apply(nil) // no ref step
}

func platformID(env map[string]string) string {
	if id, ok := env["AGENTX_PLATFORM_ID"]; ok {
		return id
	}
	if b, err := os.ReadFile("/etc/machine-id"); err == nil {
		return strings.TrimSpace(string(b))
	}
	if runtime.GOOS == "darwin" {
		out, err := exec.Command("ioreg", "-rd1", "-c", "IOPlatformExpertDevice").Output()
		if err == nil {
			for _, line := range strings.Split(string(out), "\n") {
				if _, v, ok := strings.Cut(line, `"IOPlatformUUID" = "`); ok {
					return strings.TrimSuffix(strings.TrimSpace(v), `"`)
				}
			}
		}
	}
	return ""
}

// Hostname is the default machine label: AGENTX_HOSTNAME from env when set,
// else what the operating system reports.
func Hostname(env map[string]string) string {
	if h := env["AGENTX_HOSTNAME"]; h != "" {
		return h
	}
	if h, err := os.Hostname(); err == nil {
		return h
	}
	return "machine"
}
