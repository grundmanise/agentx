package home

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// adoption is the shape of a skill adopted out of a client's skills
// directory, which a second client holds the same directory of: the fork's
// branch created, the first client's directory moved into the library as
// the skill's folder, that client's symlink to the library where its
// directory was, and the second client's directory removed for the same
// symlink.
type adoption struct {
	install
	other string // the second client's skills directory
}

func newAdoption(t *testing.T, name string) (adoption, refs) {
	t.Helper()
	in, u := newInstall(t)
	a := adoption{install: in, other: filepath.Join(filepath.Dir(filepath.Dir(in.place)), "other", "skills")}
	for _, dir := range []string{filepath.Join(a.place, name), filepath.Join(a.other, name)} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "SKILL.md"), []byte("mine\n"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return a, u
}

func (a adoption) adoptionOf(t *testing.T, name string) *Mutation {
	t.Helper()
	from, dup, lib := filepath.Join(a.place, name), filepath.Join(a.other, name), filepath.Join(a.library, name)
	fp, err := Fingerprint(from)
	if err != nil {
		t.Fatal(err)
	}
	m := NewMutation(a.dir)
	m.Ref(a.gitDir, "refs/heads/skills/"+name, "", "fork-"+name)
	m.Move(from, lib, fp)
	m.Link(from, lib)
	m.Remove(dup, dirOf+fp)
	m.Link(dup, lib)
	return m
}

// adopted reports what of an adoption is not in place.
func (a adoption) adopted(u refs, name string) []string {
	var missing []string
	if u[a.gitDir+" refs/heads/skills/"+name] != "fork-"+name {
		missing = append(missing, "the fork's branch")
	}
	lib := filepath.Join(a.library, name)
	if b, err := os.ReadFile(filepath.Join(lib, "SKILL.md")); err != nil || string(b) != "mine\n" {
		missing = append(missing, "the moved SKILL.md")
	}
	for _, client := range []string{a.place, a.other} {
		if target, err := os.Readlink(filepath.Join(client, name)); err != nil || target != lib {
			missing = append(missing, "the symlink in "+client)
		}
		if entries, _ := os.ReadDir(client); len(entries) != 1 {
			missing = append(missing, "something is left beside the symlink in "+client)
		}
	}
	if left, _ := Journals(a.dir); len(left) > 0 {
		missing = append(missing, "the journal is still there")
	}
	return missing
}

// TestAdoptionRecoversFromEveryBoundary stops an adoption after each step
// and checks that recovery finishes it, twice over without repeating
// anything: the directory that moved is in the library, the one that held
// the same content is gone, and both clients have the library's symlink.
func TestAdoptionRecoversFromEveryBoundary(t *testing.T) {
	t.Parallel()
	total := 0
	{
		a, _ := newAdoption(t, "alpha")
		total = a.adoptionOf(t, "alpha").steps()
	}
	for stop := 0; stop <= total; stop++ {
		t.Run(fmt.Sprintf("after %d steps", stop), func(t *testing.T) {
			t.Parallel()
			a, u := newAdoption(t, "alpha")
			m := a.adoptionOf(t, "alpha")
			if err := m.stopAfter(stop, u); err != nil {
				t.Fatalf("stopping after %d steps: %v", stop, err)
			}
			for _, pass := range []string{"recovery", "recovery run again"} {
				if err := recoverJournals(a.dir, u); err != nil {
					t.Fatalf("%s after %d steps: %v", pass, stop, err)
				}
				if missing := a.adopted(u, "alpha"); len(missing) > 0 {
					t.Errorf("after %s from step %d: %s", pass, stop, strings.Join(missing, ", "))
				}
			}
		})
	}
}

// TestRecoveryMovesTheDirectoryAsItIs stops an adoption before its move
// and changes the client's directory. One edited since the journal captured
// it is moved all the same, edit and all, since the move only takes the
// user's own directory where the journal says, and the conversion is
// finished. One replaced by a symlink is not the directory the journal
// captured: recovery refuses, naming it, and the link and the journal are
// kept as they are.
func TestRecoveryMovesTheDirectoryAsItIs(t *testing.T) {
	t.Parallel()
	for _, replaced := range []bool{false, true} {
		t.Run(fmt.Sprintf("replaced by a symlink %v", replaced), func(t *testing.T) {
			t.Parallel()
			a, u := newAdoption(t, "alpha")
			m := a.adoptionOf(t, "alpha")
			if err := m.stopAfter(1, u); err != nil { // the branch
				t.Fatal(err)
			}
			from := filepath.Join(a.place, "alpha")
			if !replaced {
				if err := os.WriteFile(filepath.Join(from, "notes.md"), []byte("mine\n"), 0o644); err != nil {
					t.Fatal(err)
				}
				if err := recoverJournals(a.dir, u); err != nil {
					t.Fatalf("recovery = %v, want the edited directory moved", err)
				}
				if missing := a.adopted(u, "alpha"); len(missing) > 0 {
					t.Errorf("after recovery: %s", strings.Join(missing, ", "))
				}
				if b, err := os.ReadFile(filepath.Join(a.library, "alpha", "notes.md")); err != nil || string(b) != "mine\n" {
					t.Errorf("the moved directory holds %q, %v, want the edit", b, err)
				}
				return
			}
			if err := os.Rename(from, from+"-mine"); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(from+"-mine", from); err != nil {
				t.Fatal(err)
			}
			err := recoverJournals(a.dir, u)
			if !errors.Is(err, ErrRecovery) || !strings.Contains(err.Error(), from) {
				t.Fatalf("recovery = %v, want it refused naming %s", err, from)
			}
			if target, err := os.Readlink(from); err != nil || target != from+"-mine" {
				t.Errorf("the link reads %q, %v, want it as it was", target, err)
			}
			if left, _ := Journals(a.dir); len(left) != 1 {
				t.Errorf("%d journals left, want the refused one kept", len(left))
			}
		})
	}
}

// TestMovingADirectoryOnwardSettlesTheFirstMove is a journal that moves one
// directory twice, out to a second place and on to a third or back where it
// was. Once the directory has arrived, the first move is done, and recovery
// must not move it out again from wherever it now is.
func TestMovingADirectoryOnwardSettlesTheFirstMove(t *testing.T) {
	t.Parallel()
	for _, back := range []bool{false, true} {
		for stop := 0; stop <= 2; stop++ {
			t.Run(fmt.Sprintf("back %v after %d steps", back, stop), func(t *testing.T) {
				t.Parallel()
				a, u := newAdoption(t, "alpha")
				first, second := filepath.Join(a.place, "alpha"), filepath.Join(a.library, ".agentx-held")
				last := filepath.Join(a.library, "elsewhere")
				if back {
					last = first
				}
				fp, err := Fingerprint(first)
				if err != nil {
					t.Fatal(err)
				}
				m := NewMutation(a.dir)
				m.Move(first, second, fp)
				m.Move(second, last, fp)
				if err := m.stopAfter(stop, u); err != nil {
					t.Fatalf("stopping after %d steps: %v", stop, err)
				}
				if err := recoverJournals(a.dir, u); err != nil {
					t.Fatalf("recovery: %v", err)
				}
				if got, _ := Fingerprint(last); got != fp || exists(second) {
					t.Errorf("after recovery the directory is not at %s alone", last)
				}
			})
		}
	}
}

func exists(path string) bool {
	_, err := os.Lstat(path)
	return err == nil
}
