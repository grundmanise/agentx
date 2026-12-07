package lineage

import (
	"errors"
	"strings"
	"testing"
)

const (
	commitID  = "0123456789abcdef0123456789abcdef01234567"
	hashID    = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
	otherHash = "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210"
)

// message is an import commit message with the three trailers, each
// replaceable, so that one case changes one thing.
func message(source, path, hash string) string {
	return "import x content z\n\n" +
		TrailerSource + ": " + source + "\n" +
		TrailerPath + ": " + path + "\n" +
		TrailerHash + ": " + hash + "\n"
}

func TestParseReadsTheThreeTrailers(t *testing.T) {
	t.Parallel()
	imported, err := Parse(message("https://github.com/example/skills", "skills/pdf", hashID))
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	for _, c := range []struct{ what, got, want string }{
		{"source", imported.Source, "https://github.com/example/skills"},
		{"path", imported.Path, "skills/pdf"},
		{"hash", imported.Hash, hashID},
	} {
		if c.got != c.want {
			t.Errorf("%s = %q, want %q", c.what, c.got, c.want)
		}
	}
	// A skill at the repository root has "." as its path trailer, which
	// reads back as the empty subpath: a trailer with no value would be one
	// a reader cannot tell from a missing one.
	root, err := Parse(message("https://github.com/example/skills", ".", hashID))
	if err != nil || root.Path != "" {
		t.Errorf("the root path trailer read back as %q: %v", root.Path, err)
	}
}

func TestParseRefusesAnythingElse(t *testing.T) {
	t.Parallel()
	for _, c := range []struct{ name, message string }{
		{"a plugin coordinate as the source", message("docx@anthropics", "skills/pdf", hashID)},
		{"a plugin coordinate with a marketplace path", message("anthropics/docx@marketplace", "skills/pdf", hashID)},
		{"a source URL that is not canonical", message("https://GitHub.com/example/skills.git", "skills/pdf", hashID)},
		{"a source URL carrying a subpath", message("https://github.com/example/skills/tree/main/pdf", "skills/pdf", hashID)},
		{"no source", strings.ReplaceAll(message("https://github.com/example/skills", "skills/pdf", hashID), TrailerSource+": https://github.com/example/skills\n", "")},
		{"no path", strings.ReplaceAll(message("https://github.com/example/skills", "skills/pdf", hashID), TrailerPath+": skills/pdf\n", "")},
		{"a path that leaves the repository", message("https://github.com/example/skills", "../elsewhere", hashID)},
		{"an absolute path", message("https://github.com/example/skills", "/etc", hashID)},
		{"an unclean path", message("https://github.com/example/skills", "skills//pdf", hashID)},
		{"a hash of the wrong length", message("https://github.com/example/skills", "skills/pdf", hashID[:40])},
		{"a commit id as the hash", message("https://github.com/example/skills", "skills/pdf", commitID)},
		{"a trailer given twice", message("https://github.com/example/skills", "skills/pdf", hashID) + TrailerHash + ": " + hashID + "\n"},
		{"a message with no trailers at all", "import something\n"},
		{"the machine trailer instead of a source", "import x\n\nAgentx-Machine: 0123456789abcdef0123456789abcdef\n"},
	} {
		t.Run(c.name, func(t *testing.T) {
			if _, err := Parse(c.message); !errors.Is(err, ErrTrailer) {
				t.Errorf("parse accepted %s: %v", c.name, err)
			}
		})
	}
}

// TestMessageRoundTrips checks that what Write puts in a commit is what
// Parse reads out of it, the root subpath included.
func TestMessageRoundTrips(t *testing.T) {
	t.Parallel()
	for _, subpath := range []string{"", "skills/pdf", "a/b/c"} {
		want := Import{Source: "https://github.com/example/skills", Path: subpath, Hash: hashID}
		got, err := Parse(want.Message())
		if err != nil {
			t.Fatalf("parse %q: %v", subpath, err)
		}
		if got != want {
			t.Errorf("round trip of %q = %#v, want %#v", subpath, got, want)
		}
	}
	// The subject names the three things the commit depends on and nothing
	// else: no library name, which the frontmatter decides, no machine and
	// no commit of the source.
	subject, _, _ := strings.Cut(Import{Source: "https://github.com/example/skills", Path: "skills/pdf", Hash: hashID}.Message(), "\n")
	want := "import https://github.com/example/skills/skills/pdf content " + hashID[:12]
	if subject != want {
		t.Errorf("subject = %q, want %q", subject, want)
	}
}

// TestUpstreamTimeIsTheInstantInUTC holds UpstreamTime to the time an event
// reports: a committer time git printed, with or without the offset the
// commit was written with, as the instant in UTC, and "" for anything else,
// ImportDate included.
func TestUpstreamTimeIsTheInstantInUTC(t *testing.T) {
	t.Parallel()
	for _, c := range []struct{ when, want string }{
		{"1710000000", "2024-03-09T16:00:00Z"},
		{"1710000000 +0545", "2024-03-09T16:00:00Z"},
		{"1710000000 -0800\n", "2024-03-09T16:00:00Z"},
		{ImportDate, ""},
		{"946684801 +0000", "2000-01-01T00:00:01Z"},
		{"0", "1970-01-01T00:00:00Z"},
		{"", ""},
		{"  ", ""},
		{"2024-03-09T16:00:00Z", ""},
		{"-1", ""},
		{"9223372036854775808", ""},
	} {
		if got := UpstreamTime(c.when); got != c.want {
			t.Errorf("UpstreamTime(%q) = %q, want %q", c.when, got, c.want)
		}
	}
}

// TestParseReadsTheTrailerBlockAlone keeps Parse to the last paragraph of a
// message, which is where git keeps trailers. A fork's tip is read for
// lineage on every listing while its message is whatever the user wrote, so
// a body that quotes the three trailers must not be read as lineage: it
// would credit the fork with a version it does not hold.
func TestParseReadsTheTrailerBlockAlone(t *testing.T) {
	t.Parallel()
	trailers := "Agentx-Source: https://github.com/example/skills\n" +
		TrailerPath + ": skills/pdf\n" +
		TrailerHash + ": " + hashID + "\n"
	for _, c := range []struct{ name, message string }{
		{"the three trailers quoted in the body", "merge upstream\n\n" + trailers + "\nand then I changed the prompt by hand\n"},
		{"one trailer quoted in the body", "merge upstream\n\nAgentx-Source: https://github.com/example/skills\n\nnotes about the merge\n"},
		{"the trailers as the only paragraph", trailers},
	} {
		t.Run(c.name, func(t *testing.T) {
			if _, err := Parse(c.message); !errors.Is(err, ErrTrailer) {
				t.Errorf("parse read %s as lineage: %v", c.name, err)
			}
		})
	}
	// The message an import commit actually carries still reads back.
	if _, err := Parse("import x content z\n\n" + trailers); err != nil {
		t.Errorf("parse refused an import commit's own message: %v", err)
	}
}

// TestParseRefusesAFourthTrailer is the deliberate reading of "there are
// three trailers and no more": an extra Agentx- trailer is refused rather
// than ignored, since a message carrying one was not written as an import
// commit and reading it as one would credit a version to a commit that does
// not hold it. A trailer that is not agentx's at all is another matter and
// is ignored, as git's own readers ignore what is not theirs.
func TestParseRefusesAFourthTrailer(t *testing.T) {
	t.Parallel()
	three := message("https://github.com/example/skills", "skills/pdf", hashID)
	for _, extra := range []string{
		"Agentx-Upstream-Commit: not-a-commit",
		"Agentx-Machine: 0123456789abcdef0123456789abcdef",
		"Agentx-Fork: mine",
		"Agentx-Account: someone",
	} {
		if _, err := Parse(three + extra + "\n"); !errors.Is(err, ErrTrailer) {
			t.Errorf("parse accepted the extra trailer %q: %v", extra, err)
		}
	}
	// A trailer of somebody else's in the same block is not agentx's to
	// refuse: the three are all there and they decide the commit.
	if _, err := Parse(three + "Signed-off-by: Someone <someone@example.com>\n"); err != nil {
		t.Errorf("parse refused a message carrying a trailer that is not agentx's: %v", err)
	}
}

// TestParseReadsAnImportCommitOfTheFormerFormat: an import commit written
// with the upstream commit as a fourth trailer still reads as the version
// it holds, so a fork whose base is one keeps its upstream.
func TestParseReadsAnImportCommitOfTheFormerFormat(t *testing.T) {
	t.Parallel()
	three := message("https://github.com/example/skills", "skills/pdf", hashID)
	got, err := Parse(three + "Agentx-Upstream-Commit: " + commitID + "\n")
	if err != nil {
		t.Fatalf("parse refused an import commit of the former format: %v", err)
	}
	want := Import{Source: "https://github.com/example/skills", Path: "skills/pdf", Hash: hashID}
	if got != want {
		t.Errorf("parse = %+v, want %+v", got, want)
	}
}

// TestValidPath is what may be a subpath of a source, which is both the
// path an import commit records and the path another tool's lock file
// names. A path that is not a directory of the repository, or that could
// not be written on one line of a commit message or read back from one line
// of git's batch input, is none.
func TestValidPath(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		path string
		want bool
	}{
		{"", true},
		{"skills/alpha", true},
		{"a", true},
		{".", false},
		{"..", false},
		{"../etc", false},
		{"/etc", false},
		{"./skills", false},
		{"skills/", false},
		{"skills//alpha", false},
		{"skills/../../etc", false},
		{"skills/al\npha", false},
		{"skills/al\tpha", false},
		{"skills/al\x00pha", false},
		// A directory a source may perfectly well hold, and a value no
		// trailer can carry back: the reader trims the whitespace around a
		// trailer's value, so the line these were written on would be read
		// as another directory of the same source.
		{" skills", false},
		{"skills ", false},
		{"skills/alpha\u00a0", false},
		{"skills/al pha", true},
	} {
		if got := ValidPath(c.path); got != c.want {
			t.Errorf("ValidPath(%q) = %v, want %v", c.path, got, c.want)
		}
	}
}

// TestUnrecordableIsParseItself holds the write side of an import commit to
// the read side: what agentx would record has to be what a reader reads
// back, coordinate for coordinate. A version whose lineage fails this
// installs with no lineage at all, or with lineage naming another
// directory, and says nothing about it either way.
func TestUnrecordableIsParseItself(t *testing.T) {
	t.Parallel()
	const url = "https://github.com/example/skills"
	for _, c := range []struct {
		name string
		imp  Import
		want bool // the lineage is recordable
	}{
		{"a version of a subdirectory", Import{Source: url, Path: "skills/pdf", Hash: hashID}, true},
		{"a version of the repository root", Import{Source: url, Path: "", Hash: hashID}, true},
		{"a directory carrying an escape", Import{Source: url, Path: "na\x1b[31msty", Hash: hashID}, false},
		{"a directory carrying a newline", Import{Source: url, Path: "tools/od\nd", Hash: hashID}, false},
		{"a directory opening with a space", Import{Source: url, Path: " pdf", Hash: hashID}, false},
		{"a directory closing with a space", Import{Source: url, Path: "pdf ", Hash: hashID}, false},
		{"a directory spelled as the root is", Import{Source: url, Path: ".", Hash: hashID}, false},
		{"a source that is not canonical", Import{Source: url + ".git", Path: "pdf", Hash: hashID}, false},
		{"a source carrying a subpath", Import{Source: url + "/tree/main/pdf", Path: "pdf", Hash: hashID}, false},
		{"a content hash that is not one", Import{Source: url, Path: "pdf", Hash: "not a hash"}, false},
		{"no content hash at all", Import{Source: url, Path: "pdf"}, false},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			why := Unrecordable(c.imp)
			if (why == "") != c.want {
				t.Fatalf("Unrecordable(%#v) = %q, want recordable %v", c.imp, why, c.want)
			}
			if !c.want {
				// The reason is the reader's own, so it names the trailer
				// at fault and never repeats an escape a terminal obeys.
				if !strings.Contains(why, "Agentx-") {
					t.Errorf("the reason %q names no trailer", why)
				}
				if strings.ContainsAny(why, "\x1b\n\t") {
					t.Errorf("the reason %q carries a control character", why)
				}
				return
			}
			got, err := Parse(c.imp.Message())
			if err != nil || got != c.imp {
				t.Errorf("recordable lineage read back as %#v: %v", got, err)
			}
		})
	}
}
