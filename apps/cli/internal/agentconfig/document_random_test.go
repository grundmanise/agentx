package agentconfig

import (
	"fmt"
	"math/rand/v2"
	"regexp"
	"slices"
	"strings"
	"testing"
)

// noise writes random files with a comment wherever the format takes one.
type noise struct {
	*rand.Rand
	comments int
}

// comment is a comment, or nothing: over the rest of the line, or, in JSON
// alone, inside it.
func (n *noise) comment(format string, inline bool) string {
	if n.IntN(3) > 0 || inline && format == TOML {
		return ""
	}
	n.comments++
	switch {
	case format == TOML:
		return fmt.Sprintf(" # [c%d], \"http://x\"", n.comments)
	case inline || n.IntN(2) == 0:
		return fmt.Sprintf(" /* [c%d], \"} */", n.comments)
	}
	return fmt.Sprintf(" // [c%d], \"}", n.comments)
}

func (n *noise) value(depth int) *Value {
	switch k := n.IntN(6); {
	case k == 0 && depth > 0:
		v := &Value{Kind: List}
		for range n.IntN(4) {
			v.Items = append(v.Items, n.value(0))
		}
		return v
	case k < 3 && depth > 0:
		return n.object(depth - 1)
	case k == 3:
		return &Value{Raw: fmt.Sprint(n.IntN(100))}
	case k == 4:
		return &Value{Raw: "true"}
	}
	return Text([]string{"", "a b", "x\"y\\", "# no // comment", "ē\n[t]"}[n.IntN(5)])
}

func (n *noise) object(depth int) *Value {
	v := &Value{Kind: Object}
	for _, key := range []string{"a", "b.c", "d e", "f"} {
		if n.IntN(3) > 0 {
			v.Keys, v.Items = append(v.Keys, key), append(v.Items, n.value(depth))
		}
	}
	return v
}

// items writes the items of a container with commas, comments and line
// breaks between them.
func (n *noise) items(format, open, shut string, parts []string, indent string) string {
	if n.IntN(3) == 0 {
		return open + strings.Join(parts, ", ") + shut
	}
	var b strings.Builder
	b.WriteString(open + n.comment(format, false) + "\n")
	for i, part := range parts {
		if c := n.comment(format, false); c != "" {
			b.WriteString(indent + "  " + strings.TrimSpace(c) + "\n")
		}
		b.WriteString(indent + "  " + part + n.comment(format, true))
		if i < len(parts)-1 || n.IntN(2) == 0 {
			b.WriteString(",")
		}
		b.WriteString(n.comment(format, false) + "\n")
	}
	return b.String() + indent + shut
}

func (n *noise) json(v *Value, indent string) string {
	if v.Kind == Scalar {
		return v.Raw
	}
	open, shut := "[", "]"
	var parts []string
	for i, item := range v.Items {
		part := n.json(item, indent+"  ")
		if v.Kind == Object {
			part = Text(v.Keys[i]).Raw + ": " + part
		}
		parts = append(parts, part)
	}
	if v.Kind == Object {
		open, shut = "{", "}"
	}
	return n.items(JSON, open, shut, parts, indent)
}

func (n *noise) toml(v *Value, path []string) string {
	var here, below strings.Builder
	for i, key := range v.Keys {
		item := v.Items[i]
		if item.Kind == Object && n.IntN(4) > 0 {
			below.WriteString("\n" + n.toml(item, append(slices.Clone(path), key)))
			continue
		}
		if c := n.comment(TOML, false); c != "" {
			here.WriteString(c[1:] + "\n")
		}
		text := writer{format: TOML, compact: true}.write(item, "")
		if item.Kind == List {
			var parts []string
			for _, x := range item.Items {
				parts = append(parts, tomlScalar(x))
			}
			text = n.items(TOML, "[", "]", parts, "")
		}
		here.WriteString(tomlKey(key) + " = " + text + n.comment(TOML, false) + "\n")
	}
	head := ""
	if len(path) > 0 {
		head = "[" + tomlPath(path) + "]" + n.comment(TOML, false) + "\n"
	}
	return head + here.String() + below.String()
}

var commentMark = regexp.MustCompile(`\[c\d+\]`)

// Random edits of random files write what they were asked to, and lose no
// comment but one inside a value they take out.
func TestRandomEditsKeepComments(t *testing.T) {
	t.Parallel()
	for seed := range uint64(1000) {
		n := &noise{Rand: rand.New(rand.NewPCG(seed, 1))}
		want := n.object(2)
		format := JSON
		text := n.json(want, "")
		if seed%2 == 1 {
			format, text = TOML, n.toml(want, nil)
		}
		if n.IntN(4) == 0 {
			text = strings.ReplaceAll(text, "\n", "\r\n")
		}
		d, err := parse(format, []byte(text))
		if err != nil {
			t.Fatalf("seed %d: %v\n%s", seed, err, text)
		}
		for range 6 {
			path := []string{[]string{"a", "b.c", "d e", "f", "new"}[n.IntN(5)]}
			for d.values.lookup(path) != nil && d.values.lookup(path).Kind == Object && n.IntN(3) > 0 {
				path = append(path, []string{"a", "b.c", "d e", "f", "new"}[n.IntN(5)])
			}
			before := d
			old := d.values.lookup(path)
			to := n.value(2)
			if n.IntN(4) == 0 {
				d, err = d.unset(path)
			} else {
				d, err = d.set(path, to)
			}
			if err != nil {
				t.Fatalf("seed %d: %v = %s: %v\n%s", seed, path, to, err, before.text)
			}
			if old != nil && (old.Kind != Scalar) {
				continue
			}
			for _, c := range commentMark.FindAllString(string(before.text), -1) {
				if !strings.Contains(string(d.text), c) {
					t.Fatalf("seed %d: %v lost %s\n%s\nbecame\n%s", seed, path, c, before.text, d.text)
				}
			}
			if strings.Contains(string(before.text), "\r\n") && strings.Contains(strings.ReplaceAll(string(d.text), "\r\n", ""), "\n") {
				t.Fatalf("seed %d: mixed line endings:\n%q", seed, d.text)
			}
		}
	}
}
