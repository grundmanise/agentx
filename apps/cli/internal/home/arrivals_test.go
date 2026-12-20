package home

import (
	"os"
	"reflect"
	"slices"
	"testing"
	"time"
)

// TestMergeArrivals stamps a skill that appeared and has no entry, keeps
// the time of one that has, follows a kept skill to the folder and name
// its source holds it under now, drops one its source no longer holds,
// and leaves the entries of every other source as they are.
func TestMergeArrivals(t *testing.T) {
	t.Parallel()
	const src, other, when = "https://example.com/skills", "https://example.com/other", "2026-12-18T10:00:00Z"
	pdf := Arrival{Source: src, Dir: "pdf", Subpath: "skills/pdf", Name: "pdf", Time: "2026-12-01T10:00:00Z"}
	elsewhere := Arrival{Source: other, Dir: "pdf", Subpath: "pdf", Name: "pdf", Time: "2026-12-01T10:00:00Z"}
	docx := Arrival{Source: src, Dir: "docx", Subpath: "skills/docx", Name: "docx"}
	for _, tc := range []struct {
		name    string
		stored  []Arrival
		fetched FetchedSource
		want    []Arrival
	}{
		{
			name:    "a skill that appeared is stamped",
			fetched: FetchedSource{Source: src, Skills: []Arrival{docx}, Appeared: []string{"docx"}},
			want:    []Arrival{{Source: src, Dir: "docx", Subpath: "skills/docx", Name: "docx", Time: when}},
		},
		{
			name:    "the first time stays",
			stored:  []Arrival{pdf},
			fetched: FetchedSource{Source: src, Skills: []Arrival{{Source: src, Dir: "pdf", Subpath: "skills/pdf", Name: "pdf"}}, Appeared: []string{"pdf"}},
			want:    []Arrival{pdf},
		},
		{
			name:    "a moved and renamed skill keeps its entry",
			stored:  []Arrival{pdf},
			fetched: FetchedSource{Source: src, Skills: []Arrival{{Source: src, Dir: "pdf", Subpath: "office/pdf", Name: "pdf-tools"}}},
			want:    []Arrival{{Source: src, Dir: "pdf", Subpath: "office/pdf", Name: "pdf-tools", Time: pdf.Time}},
		},
		{
			name:    "a skill the source no longer holds goes, another source's stays",
			stored:  []Arrival{pdf, elsewhere},
			fetched: FetchedSource{Source: src, Skills: []Arrival{docx}},
			want:    []Arrival{elsewhere},
		},
		{
			name:    "an appeared directory the source does not hold is passed over",
			fetched: FetchedSource{Source: src, Appeared: []string{"gone"}},
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			got := mergeArrivals(tc.stored, when, []FetchedSource{tc.fetched})
			if !slices.Equal(got, tc.want) {
				t.Errorf("mergeArrivals =\n %+v\nwant\n %+v", got, tc.want)
			}
		})
	}
}

// TestRecordAndDropArrivals writes the file sorted, replacing one that
// cannot be parsed, and a removal of a source drops its entries alone.
func TestRecordAndDropArrivals(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	if err := os.WriteFile(arrivalsPath(dir), []byte("not json"), 0o644); err != nil {
		t.Fatal(err)
	}
	at := time.Date(2026, 12, 18, 11, 0, 0, 0, time.FixedZone("CET", 3600))
	fetched := []FetchedSource{
		{Source: "https://example.com/b", Skills: []Arrival{{Dir: "x", Subpath: "x", Name: "x"}}, Appeared: []string{"x"}},
		{Source: "https://example.com/a", Skills: []Arrival{{Dir: "y", Subpath: "y", Name: "y"}}, Appeared: []string{"y"}},
	}
	if err := RecordArrivals(dir, at, fetched); err != nil {
		t.Fatal(err)
	}
	if err := DropArrivals(dir, "https://example.com/b"); err != nil {
		t.Fatal(err)
	}
	got, err := LoadArrivals(dir)
	if err != nil {
		t.Fatal(err)
	}
	want := []Arrival{{Source: "https://example.com/a", Dir: "y", Subpath: "y", Name: "y", Time: "2026-12-18T10:00:00Z"}}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("LoadArrivals =\n %+v\nwant\n %+v", got, want)
	}
}
