package agentconfig

import (
	"bytes"
	"strings"
)

// container is an object or a list written in brackets, whose items commas
// part, in the text it is in. JSON writes both so, and TOML its arrays and
// inline tables.
type container struct {
	text   []byte
	format string
	*Value
	oneLine bool // no line break may be written: a TOML inline table
}

// replace is the text with the value of item i replaced.
func (c *container) replace(i int, v *Value) []byte {
	at := c.Items[i].at
	return splice(c.text, at, c.encode(v, at.start))
}

// encode is v as it is written at offset: over several lines when the
// container is.
func (c *container) encode(v *Value, offset int) string {
	w := writer{format: c.format, compact: c.oneLine || !c.spread(), newline: newline(c.text), unit: indentUnit(c.text)}
	return w.write(v, indentOf(c.text, offset))
}

// spread reports whether the items are on lines of their own.
func (c *container) spread() bool {
	if len(c.Items) == 0 {
		return !c.oneLine
	}
	first := c.itemSpan(0).start
	return blank(c.text[lineStart(c.text, first):first])
}

// itemSpan is item i with its key.
func (c *container) itemSpan(i int) span {
	at := c.Items[i].at
	if c.Kind == Object {
		at.start = c.keys[i].start
	}
	return at
}

// remove is the text without item i. A comment beside the item stays, and
// the comma that parted it goes.
func (c *container) remove(i int) []byte {
	at, text := c.itemSpan(i), c.text
	switch comma := c.commas[i]; {
	case comma >= 0:
		end := comma + 1
		for end < len(text) && strings.IndexByte(" \t", text[end]) >= 0 {
			end++
		}
		if strings.IndexByte("\r\n#/", text[end]) >= 0 {
			end = comma + 1
		}
		text = splice(text, span{comma, end}, "")
	case i > 0:
		comma := c.commas[i-1]
		text = splice(text, span{comma, comma + 1}, "")
		at.start, at.end = at.start-1, at.end-1
		if !blank(text[lineStart(text, at.start):at.start]) {
			for at.start > 0 && strings.IndexByte(" \t", text[at.start-1]) >= 0 {
				at.start--
			}
		}
	}
	text = splice(text, at, "")
	return tidied(text, at.start)
}

// insert is the text with a new item before item i, or after the last one,
// which key names in an object.
func (c *container) insert(i int, key string, v *Value) []byte {
	name := ""
	if c.Kind == Object {
		name = writtenKey(c.format, key)
	}
	nl := newline(c.text)
	if len(c.Items) == 0 {
		return c.first(name, v, nl)
	}
	if !c.spread() {
		item := name + c.encode(v, c.at.start)
		if i < len(c.Items) {
			at := c.itemSpan(i).start
			return splice(c.text, span{at, at}, item+", ")
		}
		last := len(c.Items) - 1
		if comma := c.commas[last]; comma >= 0 {
			return splice(c.text, span{comma + 1, comma + 1}, " "+item+",")
		}
		end := c.Items[last].at.end
		return splice(c.text, span{end, end}, ", "+item)
	}
	indent := indentOf(c.text, c.itemSpan(0).start)
	item := name + c.encodeAt(v, indent)
	if i < len(c.Items) {
		next := c.itemSpan(i).start
		if i > 0 {
			if at := c.lineAfter(c.commas[i-1] + 1); at < next {
				return splice(c.text, span{at, at}, nl+indent+item+",")
			}
		}
		return splice(c.text, span{next, next}, item+","+nl+indent)
	}
	last := len(c.Items) - 1
	at := c.contentEnd()
	if c.commas[last] >= 0 {
		return splice(c.text, span{at, at}, nl+indent+item+",")
	}
	text := splice(c.text, span{at, at}, nl+indent+item)
	end := c.Items[last].at.end
	return splice(text, span{end, end}, ",")
}

// first is the text with the only item of an empty container.
func (c *container) first(name string, v *Value, nl string) []byte {
	if c.oneLine {
		return splice(c.text, span{c.at.start + 1, c.at.end - 1}, " "+name+c.encode(v, c.at.start)+" ")
	}
	outer := indentOf(c.text, c.at.start)
	indent := outer + indentUnit(c.text)
	at := c.contentEnd()
	return splice(c.text, span{at, c.at.end - 1}, nl+indent+name+c.encodeAt(v, indent)+nl+outer)
}

func (c *container) encodeAt(v *Value, indent string) string {
	w := writer{format: c.format, compact: c.oneLine, newline: newline(c.text), unit: indentUnit(c.text)}
	return w.write(v, indent)
}

// contentEnd is the end of what stands before the closing bracket, a comment
// included.
func (c *container) contentEnd() int {
	inner := c.text[:c.at.end-1]
	return len(bytes.TrimRight(inner, " \t\r\n"))
}

// lineAfter is where the line of offset ends, past the comments on it: a
// comment that begins there and spans lines ends first.
func (c *container) lineAfter(offset int) int {
	for i := offset; i < len(c.text); i++ {
		switch rest := c.text[i:]; {
		case c.format == JSON && bytes.HasPrefix(rest, []byte("/*")):
			i += 2 + bytes.Index(rest[2:], []byte("*/")) + 1
		case c.format == JSON && bytes.HasPrefix(rest, []byte("//")), c.format == TOML && rest[0] == '#', rest[0] == '\n':
			return lineEnd(c.text, i)
		}
	}
	return len(c.text)
}

// indentUnit is what the text indents one level with: the white space its
// first indented line begins with, two spaces when it has none.
func indentUnit(text []byte) string {
	for line := range bytes.Lines(text) {
		trimmed := bytes.TrimLeft(line, " \t")
		if n := len(line) - len(trimmed); n > 0 && len(bytes.TrimSpace(trimmed)) > 0 && trimmed[0] != '*' {
			return string(line[:n])
		}
	}
	return "  "
}

// writer writes a value in one format.
type writer struct {
	format  string
	compact bool
	newline string
	unit    string
}

func (w writer) write(v *Value, indent string) string {
	if v.Kind == Scalar {
		return scalar(w.format, v)
	}
	open, shut := "[", "]"
	if v.Kind == Object {
		open, shut = "{", "}"
	}
	if len(v.Items) == 0 {
		return open + shut
	}
	compact := w.compact || w.format == TOML && v.Kind == Object
	inner := w
	inner.compact = compact
	parts := make([]string, len(v.Items))
	for i, item := range v.Items {
		if v.Kind == Object {
			parts[i] = writtenKey(w.format, v.Keys[i])
		}
		parts[i] += inner.write(item, indent+w.unit)
	}
	switch {
	case !compact:
		sep := w.newline + indent + w.unit
		return open + sep + strings.Join(parts, ","+sep) + w.newline + indent + shut
	case v.Kind == Object:
		return "{ " + strings.Join(parts, ", ") + " }"
	}
	return "[" + strings.Join(parts, ", ") + "]"
}

// writtenKey is a member's key with what parts it from its value.
func writtenKey(format, key string) string {
	if format == TOML {
		return tomlKey(key) + " = "
	}
	return Text(key).Raw + ": "
}

func scalar(format string, v *Value) string {
	if format == TOML {
		return tomlScalar(v)
	}
	return v.Raw
}
