package agentconfig

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"slices"
	"strconv"
	"strings"
)

// Kind is what a Value is.
type Kind int

const (
	Scalar Kind = iota
	List
	Object
)

// Value is one JSON value with the order of its members kept, which is how
// both formats are read and what a caller gives to be written. A value read
// from a file also carries where it and its parts are in the text.
type Value struct {
	Kind  Kind
	Raw   string   // a scalar as JSON text
	Keys  []string // the members of an object, beside Items
	Items []*Value

	at     span
	keys   []span
	commas []int // where the comma after each item is, -1 for none
}

// span is a range of bytes of a file.
type span struct{ start, end int }

// Text is a string value.
func Text(s string) *Value {
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(s)
	return &Value{Raw: strings.TrimSuffix(b.String(), "\n")}
}

// ParseValue reads one JSON value. The error says where the text is not
// JSON and never quotes it.
func ParseValue(text []byte) (*Value, error) {
	dec := json.NewDecoder(bytes.NewReader(text))
	dec.UseNumber()
	v, err := decodeValue(dec)
	if err == nil {
		if _, err = dec.Token(); errors.Is(err, io.EOF) {
			return v, nil
		}
	}
	return nil, errors.New("the value is not JSON")
}

func decodeValue(dec *json.Decoder) (*Value, error) {
	tok, err := dec.Token()
	if err != nil {
		return nil, err
	}
	return valueOf(dec, tok)
}

func valueOf(dec *json.Decoder, tok json.Token) (*Value, error) {
	switch tok := tok.(type) {
	case json.Delim:
		v := &Value{Kind: List}
		if tok == '{' {
			v.Kind = Object
		}
		for dec.More() {
			if v.Kind == Object {
				key, err := dec.Token()
				if err != nil {
					return nil, err
				}
				v.Keys = append(v.Keys, key.(string))
			}
			item, err := decodeValue(dec)
			if err != nil {
				return nil, err
			}
			v.Items = append(v.Items, item)
		}
		_, err := dec.Token()
		return v, err
	case string:
		return Text(tok), nil
	case json.Number:
		return &Value{Raw: tok.String()}, nil
	case bool:
		return &Value{Raw: strconv.FormatBool(tok)}, nil
	}
	return &Value{Raw: "null"}, nil
}

// MarshalJSON is the value as compact JSON, its members in their order.
func (v *Value) MarshalJSON() ([]byte, error) { return []byte(v.String()), nil }

func (v *Value) String() string {
	if v.Kind == Scalar {
		return v.Raw
	}
	var b strings.Builder
	open, shut := "[", "]"
	if v.Kind == Object {
		open, shut = "{", "}"
	}
	b.WriteString(open)
	for i, item := range v.Items {
		if i > 0 {
			b.WriteByte(',')
		}
		if v.Kind == Object {
			b.WriteString(Text(v.Keys[i]).Raw)
			b.WriteByte(':')
		}
		b.WriteString(item.String())
	}
	b.WriteString(shut)
	return b.String()
}

// str is the text of a string value; ok is false for any other.
func (v *Value) str() (s string, ok bool) {
	if v.Kind != Scalar || !strings.HasPrefix(v.Raw, `"`) {
		return "", false
	}
	return s, json.Unmarshal([]byte(v.Raw), &s) == nil
}

// jsonType is the JSON type of the value, an integer apart from other
// numbers.
func (v *Value) jsonType() string {
	switch {
	case v.Kind == List:
		return "array"
	case v.Kind == Object:
		return "object"
	case v.Raw == "null":
		return "null"
	case v.Raw == "true", v.Raw == "false":
		return "boolean"
	case strings.HasPrefix(v.Raw, `"`):
		return "string"
	case strings.ContainsAny(v.Raw, ".eE"):
		return "number"
	}
	return "integer"
}

// index is the position of an object's member, -1 for none. Of members that
// repeat a key the last one counts, as it does for every JSON reader.
func (v *Value) index(key string) int {
	if v.Kind != Object {
		return -1
	}
	for i := len(v.Keys) - 1; i >= 0; i-- {
		if v.Keys[i] == key {
			return i
		}
	}
	return -1
}

// lookup is the value at path, nil for none.
func (v *Value) lookup(path []string) *Value {
	for _, key := range path {
		i := v.index(key)
		if i < 0 {
			return nil
		}
		v = v.Items[i]
	}
	return v
}

// with is the object with the member at path set to to, or removed when to
// is nil. The value itself is left as it is.
func (v *Value) with(path []string, to *Value) *Value {
	if len(path) == 0 {
		return to
	}
	out := &Value{Kind: Object}
	done := false
	if v != nil && v.Kind == Object {
		for i, key := range v.Keys {
			item := v.Items[i]
			if key == path[0] {
				if done || i != v.index(key) {
					continue
				}
				done = true
				if item = item.with(path[1:], to); item == nil {
					continue
				}
			}
			out.Keys, out.Items = append(out.Keys, key), append(out.Items, item)
		}
	}
	if !done && to != nil {
		out.Keys = append(out.Keys, path[0])
		out.Items = append(out.Items, (*Value)(nil).with(path[1:], to))
	}
	return out
}

// Equal reports whether two values say the same: the order of members and
// the way a number is written do not count.
func Equal(a, b *Value) bool {
	if a == nil || b == nil {
		return a == b
	}
	return a.canonical() == b.canonical()
}

func (v *Value) canonical() string {
	switch v.Kind {
	case List:
		parts := make([]string, len(v.Items))
		for i, item := range v.Items {
			parts[i] = item.canonical()
		}
		return "[" + strings.Join(parts, ",") + "]"
	case Object:
		var parts []string
		for i, key := range v.Keys {
			if i == v.index(key) {
				parts = append(parts, Text(key).Raw+":"+v.Items[i].canonical())
			}
		}
		slices.Sort(parts)
		return "{" + strings.Join(parts, ",") + "}"
	}
	if s, ok := v.str(); ok {
		return Text(s).Raw
	}
	if t := v.jsonType(); t == "number" {
		if f, err := strconv.ParseFloat(v.Raw, 64); err == nil {
			return strconv.FormatFloat(f, 'f', -1, 64)
		}
	}
	return v.Raw
}

// ErrFormat is a configuration file whose text does not parse. It says where
// and never quotes the file, which may hold a credential there.
type ErrFormat struct {
	Format       string
	Line, Column int
}

func (e *ErrFormat) Error() string {
	return fmt.Sprintf("line %d, column %d is not valid %s", e.Line, e.Column, strings.ToUpper(e.Format))
}

// formatError is ErrFormat for the byte at offset of text.
func formatError(format string, text []byte, offset int) *ErrFormat {
	offset = max(0, min(offset, len(text)))
	before := text[:offset]
	line := bytes.Count(before, []byte("\n")) + 1
	return &ErrFormat{Format: format, Line: line, Column: offset - bytes.LastIndexByte(before, '\n')}
}
