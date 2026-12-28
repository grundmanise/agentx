package agentconfig

import (
	"bytes"
	"errors"
	"fmt"
	"slices"
	"strings"
)

// The formats of a configuration file. JSON takes comments and trailing
// commas, which most agent clients read too.
const (
	JSON = "json"
	TOML = "toml"
)

// document is the text of a configuration file and what it says. Every edit
// changes the bytes of the one value it is about and leaves the rest as it
// is: comments, order, spacing, line endings.
type document struct {
	format string
	text   []byte
	values *Value // what the file says, an object
	layout layout
}

// layout is where the values of a document are, by format.
type layout interface {
	// set gives path a value it does not have, or replaces the scalar or the
	// value of another kind it has.
	set(path []string, v *Value) ([]byte, error)
	// remove takes the value at path out.
	remove(path []string) ([]byte, error)
	// list is the array at path as it is written, nil when it is not one
	// written in brackets.
	list(path []string) (*container, error)
}

// parse reads text. A file with nothing in it is an empty object.
func parse(format string, text []byte) (*document, error) {
	if format == TOML {
		return parseTOML(text)
	}
	return parseJSON(text)
}

// errSpread is a value that no edit of one place can change.
var errSpread = errors.New("the value is written as [[...]] tables, which agentx does not change")

// errNotObject is an option below one that the file gives another value, which
// writing the option would lose.
func errNotObject(path []string) error {
	return fmt.Errorf("%s is not an object in the file", strings.Join(path, "."))
}

// set is the document with the value at path set to v. Of an object or a
// list only the parts that differ are written, so a comment inside one stays.
func (d *document) set(path []string, v *Value) (*document, error) {
	next, err := d.write(path, v)
	if err != nil {
		return nil, err
	}
	return next, next.verify(d.values.with(path, v))
}

// unset is the document without the value at path.
func (d *document) unset(path []string) (*document, error) {
	next, err := d.edited(d.layout.remove(path))
	if err != nil {
		return nil, err
	}
	return next, next.verify(d.values.with(path, nil))
}

// verify holds an edit to what it was asked for: the new text parses, and
// says what the old one did but for the one value.
func (d *document) verify(want *Value) error {
	if !Equal(d.values.pruned(), want.pruned()) {
		return errors.New("the edit would change more than the option")
	}
	return nil
}

// pruned is the value without empty objects, which a TOML table that lost
// its last value and a missing one differ in alone.
func (v *Value) pruned() *Value {
	if v.Kind != Object {
		return v
	}
	out := &Value{Kind: Object}
	for i, key := range v.Keys {
		item := v.Items[i].pruned()
		if i != v.index(key) || item.Kind == Object && len(item.Keys) == 0 {
			continue
		}
		out.Keys, out.Items = append(out.Keys, key), append(out.Items, item)
	}
	return out
}

func (d *document) edited(text []byte, err error) (*document, error) {
	if err != nil {
		return nil, err
	}
	next, err := parse(d.format, text)
	if err != nil {
		return nil, fmt.Errorf("the edit would leave a file that does not parse: %w", err)
	}
	return next, nil
}

func (d *document) write(path []string, v *Value) (*document, error) {
	old := d.values.lookup(path)
	switch {
	case old == nil || old.Kind != v.Kind || old.Kind == Scalar:
		if Equal(old, v) {
			return d, nil
		}
		return d.edited(d.layout.set(path, v))
	case v.Kind == Object:
		return d.writeObject(path, old, v)
	}
	return d.writeList(path, old, v)
}

func (d *document) writeObject(path []string, old, v *Value) (*document, error) {
	var err error
	for i, key := range v.Keys {
		if i != v.index(key) || Equal(old.lookup([]string{key}), v.Items[i]) {
			continue
		}
		if d, err = d.write(below(path, key), v.Items[i]); err != nil {
			return nil, err
		}
	}
	for i, key := range old.Keys {
		if i == old.index(key) && v.index(key) < 0 {
			if d, err = d.edited(d.layout.remove(below(path, key))); err != nil {
				return nil, err
			}
		}
	}
	return d, nil
}

// writeList changes the items that differ, from the last to the first so
// that the places of those still to change hold.
func (d *document) writeList(path []string, old, v *Value) (*document, error) {
	for _, op := range slices.Backward(listOps(old.Items, v.Items)) {
		c, err := d.layout.list(path)
		if err != nil {
			return nil, err
		}
		var text []byte
		switch {
		case op.to == nil:
			text = c.remove(op.at)
		case op.insert:
			text = c.insert(op.at, "", op.to)
		default:
			text = c.replace(op.at, op.to)
		}
		if d, err = d.edited(text, nil); err != nil {
			return nil, err
		}
	}
	return d, nil
}

// listOp is one change of a list: the item at gets the value to, a new item
// with it goes before at, or, without a value, the item is removed.
type listOp struct {
	at     int
	insert bool
	to     *Value
}

// listOps is what turns old into new, keeping the longest run of items both
// hold in one order. Between two kept items as many as both sides have are
// replaced, and the rest inserted or removed.
func listOps(old, new []*Value) []listOp {
	oldKeys, newKeys := canonicals(old), canonicals(new)
	if slices.Equal(oldKeys, newKeys) {
		return nil
	}
	n, m := len(old), len(new)
	common := make([][]int, n+1)
	for i := range common {
		common[i] = make([]int, m+1)
	}
	for i := n - 1; i >= 0; i-- {
		for j := m - 1; j >= 0; j-- {
			if oldKeys[i] == newKeys[j] {
				common[i][j] = common[i+1][j+1] + 1
			} else {
				common[i][j] = max(common[i+1][j], common[i][j+1])
			}
		}
	}
	same := func(i, j int) bool { return i < n && j < m && oldKeys[i] == newKeys[j] }
	var ops []listOp
	for i, j := 0, 0; i < n || j < m; {
		if same(i, j) {
			i, j = i+1, j+1
			continue
		}
		iEnd, jEnd := i, j
		for (iEnd < n || jEnd < m) && !same(iEnd, jEnd) {
			if jEnd >= m || iEnd < n && common[iEnd+1][jEnd] >= common[iEnd][jEnd+1] {
				iEnd++
			} else {
				jEnd++
			}
		}
		for ; i < iEnd && j < jEnd; i, j = i+1, j+1 {
			ops = append(ops, listOp{at: i, to: new[j]})
		}
		for ; i < iEnd; i++ {
			ops = append(ops, listOp{at: i})
		}
		for ; j < jEnd; j++ {
			ops = append(ops, listOp{at: i, insert: true, to: new[j]})
		}
	}
	return ops
}

func canonicals(items []*Value) []string {
	out := make([]string, len(items))
	for i, item := range items {
		out[i] = item.canonical()
	}
	return out
}

// below is path with key added, sharing no memory with it.
func below(path []string, key string) []string {
	return append(slices.Clone(path), key)
}

// newline is the line ending the text uses.
func newline(text []byte) string {
	if i := bytes.IndexByte(text, '\n'); i > 0 && text[i-1] == '\r' {
		return "\r\n"
	}
	return "\n"
}

// splice is text with the bytes of at replaced by with.
func splice(text []byte, at span, with string) []byte {
	return slices.Concat(text[:at.start], []byte(with), text[at.end:])
}

// lineStart is where the line of offset begins.
func lineStart(text []byte, offset int) int {
	return bytes.LastIndexByte(text[:offset], '\n') + 1
}

// lineEnd is where the line of offset ends, its line ending left out.
func lineEnd(text []byte, offset int) int {
	end := len(text)
	if i := bytes.IndexByte(text[offset:], '\n'); i >= 0 {
		end = offset + i
		if end > 0 && text[end-1] == '\r' {
			end--
		}
	}
	return end
}

// indentOf is the white space the line of offset begins with.
func indentOf(text []byte, offset int) string {
	line := text[lineStart(text, offset):offset]
	return string(line[:len(line)-len(bytes.TrimLeft(line, " \t"))])
}

// blank reports whether text holds only spaces and tabs.
func blank(text []byte) bool { return len(bytes.Trim(text, " \t\r")) == 0 }

// dropLine removes the line of offset when nothing is left on it.
func dropLine(text []byte, offset int) []byte {
	start, end := lineStart(text, offset), lineEnd(text, offset)
	if !blank(text[start:end]) {
		return text
	}
	if i := bytes.IndexByte(text[end:], '\n'); i >= 0 {
		return splice(text, span{start, end + i + 1}, "")
	}
	return text
}

// tidied is the text after a cut at offset: a line with nothing left goes,
// and so does the white space the cut leaves at the end of a line or before
// a comment that is now alone on it.
func tidied(text []byte, offset int) []byte {
	start, end := lineStart(text, offset), lineEnd(text, offset)
	if blank(text[start:end]) {
		return dropLine(text, offset)
	}
	cut := span{offset, offset}
	switch {
	case offset == end:
		cut.start = start + len(bytes.TrimRight(text[start:end], " \t"))
	case blank(text[start:offset]):
		cut.end = end - len(bytes.TrimLeft(text[offset:end], " \t"))
	}
	return splice(text, cut, "")
}
