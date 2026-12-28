package agentconfig

import (
	"bytes"
	"cmp"
	"errors"
	"fmt"
	"io"
	"math"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/BurntSushi/toml"
	"github.com/creachadair/tomledit/scanner"
)

// tomlLayout is a TOML file as its tables, each with the statements under
// it. The first one is the top of the file, before any heading.
type tomlLayout struct {
	text   []byte
	tables []*tomlTable
}

// tomlTable is a [heading] and the statements up to the next one.
type tomlTable struct {
	path       []string
	repeated   bool // a [[heading]], or a table below one
	at         span // the heading, empty for the top of the file
	statements []tomlStatement
}

// tomlStatement is one key = value.
type tomlStatement struct {
	path  []string // the whole path, the table's included
	key   span
	value *Value // where the value and its parts are; what it says is in the document's values
}

func parseTOML(text []byte) (*document, error) {
	var decoded map[string]any
	if _, err := toml.Decode(string(text), &decoded); err != nil {
		var parse toml.ParseError
		if errors.As(err, &parse) {
			return nil, formatError(TOML, text, parse.Position.Start)
		}
		return nil, formatError(TOML, text, 0)
	}
	l := &tomlLayout{text: text, tables: []*tomlTable{{}}}
	r, err := newTOMLReader(text)
	if err != nil {
		return nil, err
	}
	if err := r.read(l); err != nil {
		return nil, err
	}
	return &document{format: TOML, text: text, values: tomlValue(decoded), layout: l}, nil
}

// tomlValue is a decoded value. JSON has no date and no infinite number, so
// each is its text.
func tomlValue(v any) *Value {
	switch v := v.(type) {
	case map[string]any:
		out := &Value{Kind: Object}
		for key := range v {
			out.Keys = append(out.Keys, key)
		}
		slices.Sort(out.Keys)
		for _, key := range out.Keys {
			out.Items = append(out.Items, tomlValue(v[key]))
		}
		return out
	case []map[string]any:
		out := &Value{Kind: List}
		for _, item := range v {
			out.Items = append(out.Items, tomlValue(item))
		}
		return out
	case []any:
		out := &Value{Kind: List}
		for _, item := range v {
			out.Items = append(out.Items, tomlValue(item))
		}
		return out
	case string:
		return Text(v)
	case bool:
		return &Value{Raw: strconv.FormatBool(v)}
	case int64:
		return &Value{Raw: strconv.FormatInt(v, 10)}
	case float64:
		if math.IsInf(v, 0) || math.IsNaN(v) {
			return Text(strings.ToLower(strconv.FormatFloat(v, 'g', -1, 64)))
		}
		raw := strconv.FormatFloat(v, 'f', -1, 64)
		if !strings.Contains(raw, ".") {
			raw += ".0"
		}
		return &Value{Raw: raw}
	case time.Time:
		return Text(v.Format(time.RFC3339Nano))
	}
	return Text(fmt.Sprint(v))
}

// tomlToken is one lexical token with its place.
type tomlToken struct {
	kind scanner.Token
	at   span
}

// tomlReader finds the statements of a text that is known to be TOML.
type tomlReader struct {
	text   []byte
	tokens []tomlToken
}

func newTOMLReader(text []byte) (*tomlReader, error) {
	r := &tomlReader{text: text}
	sc := scanner.New(bytes.NewReader(text))
	for {
		err := sc.Next()
		if errors.Is(err, io.EOF) {
			return r, nil
		}
		if err != nil {
			return nil, formatError(TOML, text, sc.Span().Pos)
		}
		r.tokens = append(r.tokens, tomlToken{sc.Token(), span{sc.Span().Pos, sc.Span().End}})
	}
}

// peek is the kind of the next token.
func (r *tomlReader) peek() scanner.Token {
	if len(r.tokens) == 0 {
		return scanner.Invalid
	}
	return r.tokens[0].kind
}

func (r *tomlReader) next() tomlToken {
	if len(r.tokens) == 0 {
		return tomlToken{at: span{len(r.text), len(r.text)}}
	}
	t := r.tokens[0]
	r.tokens = r.tokens[1:]
	return t
}

func (r *tomlReader) expect(kind scanner.Token) (tomlToken, error) {
	t := r.next()
	if t.kind != kind {
		return t, formatError(TOML, r.text, t.at.start)
	}
	return t, nil
}

// skip passes comments and line endings.
func (r *tomlReader) skip() {
	for r.peek() == scanner.Newline || r.peek() == scanner.Comment {
		r.next()
	}
}

func (r *tomlReader) read(l *tomlLayout) error {
	var repeated [][]string
	for r.skip(); len(r.tokens) > 0; r.skip() {
		table := l.tables[len(l.tables)-1]
		if r.peek() != scanner.LBracket {
			st, err := r.statement()
			if err != nil {
				return err
			}
			st.path = slices.Concat(table.path, st.path)
			table.statements = append(table.statements, st)
			continue
		}
		open := r.next()
		array := r.peek() == scanner.LBracket
		if array {
			r.next()
		}
		path, _, err := r.key()
		if err != nil {
			return err
		}
		shut, err := r.expect(scanner.RBracket)
		if err == nil && array {
			shut, err = r.expect(scanner.RBracket)
		}
		if err != nil {
			return err
		}
		if array {
			repeated = append(repeated, path)
		}
		l.tables = append(l.tables, &tomlTable{
			path: path, at: span{open.at.start, shut.at.end},
			repeated: slices.ContainsFunc(repeated, func(p []string) bool { return within(path, p) }),
		})
	}
	return nil
}

func (r *tomlReader) statement() (tomlStatement, error) {
	path, at, err := r.key()
	if err != nil {
		return tomlStatement{}, err
	}
	if _, err := r.expect(scanner.Equal); err != nil {
		return tomlStatement{}, err
	}
	v, err := r.value()
	return tomlStatement{path: path, key: at, value: v}, err
}

func (r *tomlReader) key() ([]string, span, error) {
	var path []string
	at := span{start: -1}
	for {
		t := r.next()
		text := string(r.text[t.at.start:t.at.end])
		switch t.kind {
		case scanner.Word, scanner.Integer, scanner.LocalDate:
			path = append(path, text)
		case scanner.Float:
			path = append(path, strings.Split(text, ".")...)
		case scanner.String:
			raw, err := scanner.Unescape([]byte(text[1 : len(text)-1]))
			if err != nil {
				return nil, at, formatError(TOML, r.text, t.at.start)
			}
			path = append(path, string(raw))
		case scanner.LString:
			path = append(path, text[1:len(text)-1])
		default:
			return nil, at, formatError(TOML, r.text, t.at.start)
		}
		if at.start < 0 {
			at.start = t.at.start
		}
		at.end = t.at.end
		if r.peek() != scanner.Dot {
			return path, at, nil
		}
		r.next()
	}
}

func (r *tomlReader) value() (*Value, error) {
	open := r.next()
	v := &Value{at: open.at}
	var shut scanner.Token
	switch {
	case open.kind == scanner.LBracket:
		v.Kind, shut = List, scanner.RBracket
	case open.kind == scanner.LInline:
		v.Kind, shut = Object, scanner.RInline
	case open.kind.IsValue(), open.kind == scanner.Word:
		return v, nil
	default:
		return nil, formatError(TOML, r.text, open.at.start)
	}
	for {
		r.skip()
		if r.peek() == shut {
			v.at.end = r.next().at.end
			return v, nil
		}
		var item *Value
		var err error
		if v.Kind == Object {
			var st tomlStatement
			if st, err = r.statement(); err == nil {
				// A dotted key is one member here, as it is one statement.
				v.Keys, v.keys = append(v.Keys, strings.Join(st.path, "\x00")), append(v.keys, st.key)
				item = st.value
			}
		} else {
			item, err = r.value()
		}
		if err != nil {
			return nil, err
		}
		v.Items = append(v.Items, item)
		r.skip()
		comma := -1
		if r.peek() == scanner.Comma {
			comma = r.next().at.start
		}
		v.commas = append(v.commas, comma)
	}
}

// within reports whether path is dir or below it.
func within(path, dir []string) bool {
	return len(path) >= len(dir) && slices.Equal(path[:len(dir)], dir)
}

// place is where path is written: item i of the inline table c, or, with c
// nil, statement i of the table t.
type place struct {
	t *tomlTable
	c *container
	i int
}

// find is the place of the value written for path itself. ok is false for a
// path that has none: one the file does not set, or one that is a table.
func (l *tomlLayout) find(path []string) (p place, ok bool, err error) {
	for _, t := range l.tables {
		if t.repeated && within(path, t.path) {
			return place{}, false, errSpread
		}
		for i, st := range t.statements {
			if t.repeated || !within(path, st.path) {
				continue
			}
			p, v := place{t: t, i: i}, st.value
			rest := path[len(st.path):]
			for len(rest) > 0 {
				at := slices.IndexFunc(v.Keys, func(key string) bool { return within(rest, strings.Split(key, "\x00")) })
				if v.Kind != Object {
					return place{}, false, errNotObject(path[:len(path)-len(rest)])
				}
				if at < 0 {
					return place{}, false, nil
				}
				p = place{c: l.container(v), i: at}
				rest = rest[len(strings.Split(v.Keys[at], "\x00")):]
				v = v.Items[at]
			}
			return p, true, nil
		}
	}
	return place{}, false, nil
}

func (l *tomlLayout) container(v *Value) *container {
	return &container{text: l.text, format: TOML, Value: v, oneLine: v.Kind == Object}
}

func (p place) value() *Value {
	if p.c != nil {
		return p.c.Items[p.i]
	}
	return p.t.statements[p.i].value
}

func (l *tomlLayout) list(path []string) (*container, error) {
	p, ok, err := l.find(path)
	if err != nil {
		return nil, err
	}
	if !ok {
		return nil, errSpread
	}
	c := l.container(p.value())
	c.oneLine = p.c != nil
	return c, nil
}

func (l *tomlLayout) set(path []string, v *Value) ([]byte, error) {
	if hasNull(v) {
		return nil, errors.New("TOML has no null")
	}
	p, ok, err := l.find(path)
	if err != nil {
		return nil, err
	}
	switch {
	case ok && p.c != nil:
		return p.c.replace(p.i, v), nil
	case ok:
		at := p.value().at
		if s, isText := v.str(); isText && strings.Contains(s, "\n") && overLines(l.text[at.start:]) {
			return splice(l.text, at, tomlLines(s, newline(l.text))), nil
		}
		return splice(l.text, at, l.encode(v, indentOf(l.text, at.start))), nil
	case l.holds(path):
		// A table becomes a value of another kind: the table goes first.
		text, err := l.remove(path)
		if err != nil {
			return nil, err
		}
		doc, err := parseTOML(text)
		if err != nil {
			return nil, err
		}
		return doc.layout.set(path, v)
	}
	return l.add(path, v)
}

func (l *tomlLayout) encode(v *Value, indent string) string {
	w := writer{format: TOML, compact: len(v.Items) < 4, newline: newline(l.text), unit: indentUnit(l.text)}
	return w.write(v, indent)
}

// holds reports whether path is a table of the file, by a heading or by the
// statements below it.
func (l *tomlLayout) holds(path []string) bool {
	return slices.ContainsFunc(l.tables, func(t *tomlTable) bool {
		return t.at.end > 0 && within(t.path, path) ||
			slices.ContainsFunc(t.statements, func(st tomlStatement) bool { return within(st.path, path) })
	})
}

// add writes a value the file does not have: into the inline table that
// holds its table, beside the dotted keys that make it, under its heading,
// or under a new one at the end of the file.
func (l *tomlLayout) add(path []string, v *Value) ([]byte, error) {
	parent, name := path[:len(path)-1], path[len(path)-1]
	for up := len(parent); up > 0; up-- {
		p, ok, err := l.find(path[:up])
		if err != nil {
			return nil, err
		}
		if !ok {
			continue
		}
		if p.value().Kind != Object {
			return nil, errNotObject(path[:up])
		}
		for _, key := range reversed(path[up+1:]) {
			v = &Value{Kind: Object, Keys: []string{key}, Items: []*Value{v}}
		}
		c := l.container(p.value())
		return c.insert(len(c.Items), path[up], v), nil
	}
	if v.Kind == Object && len(v.Items) > 0 {
		return l.addTable(path, v)
	}
	i := slices.IndexFunc(l.tables, func(t *tomlTable) bool { return slices.Equal(t.path, parent) && !t.repeated })
	if i >= 0 && (i > 0 || len(l.tables[0].statements) > 0 || len(l.tables) == 1) {
		t := l.tables[i]
		return l.addStatement(t, len(t.statements)-1, []string{name}, v), nil
	}
	if i == 0 {
		return l.addFirst(name, v), nil
	}
	for _, t := range l.tables {
		for i, st := range slices.Backward(t.statements) {
			if !t.repeated && within(st.path, parent) && len(t.path) < len(parent) {
				return l.addStatement(t, i, path[len(t.path):], v), nil
			}
		}
	}
	nl := newline(l.text)
	text := l.text
	if len(text) > 0 {
		text = append(bytes.TrimRight(text, " \t\r\n"), nl+nl...)
	}
	return append(slices.Clip(text), "["+tomlPath(parent)+"]"+nl+tomlKey(name)+" = "+l.encode(v, "")+nl...), nil
}

// addTable writes the members of an object one by one, so that each table in
// it gets a heading of its own.
func (l *tomlLayout) addTable(path []string, v *Value) ([]byte, error) {
	doc := &document{format: TOML, text: l.text, layout: l}
	order := make([]int, len(v.Items))
	for i := range order {
		order[i] = i
	}
	slices.SortStableFunc(order, func(a, b int) int { return cmp.Compare(isTable(v.Items[a]), isTable(v.Items[b])) })
	for _, i := range order {
		text, err := doc.layout.set(below(path, v.Keys[i]), v.Items[i])
		if err != nil {
			return nil, err
		}
		if doc, err = parseTOML(text); err != nil {
			return nil, err
		}
	}
	return doc.text, nil
}

func isTable(v *Value) int {
	if v.Kind == Object && len(v.Items) > 0 {
		return 1
	}
	return 0
}

// addStatement writes key = value on a line below statement i of t, or below
// its heading for -1.
func (l *tomlLayout) addStatement(t *tomlTable, i int, key []string, v *Value) []byte {
	nl := newline(l.text)
	if i < 0 && t.at.end == 0 { // a file with nothing but comments
		text := l.text
		if len(text) > 0 && text[len(text)-1] != '\n' {
			text = append(slices.Clip(text), nl...)
		}
		return append(slices.Clip(text), tomlPath(key)+" = "+l.encode(v, "")+nl...)
	}
	from, indent := t.at.end, ""
	if i >= 0 {
		from = t.statements[i].value.at.end
		indent = indentOf(l.text, t.statements[i].key.start)
	}
	at := lineEnd(l.text, from)
	line := nl + indent + tomlPath(key) + " = " + l.encode(v, indent)
	if at == len(l.text) {
		line += nl
	}
	return splice(l.text, span{at, at}, line)
}

// addFirst writes the first statement before any table: above the first
// heading and the comment that belongs to it.
func (l *tomlLayout) addFirst(name string, v *Value) []byte {
	nl := newline(l.text)
	at := lineStart(l.text, l.tables[1].at.start)
	for at > 0 {
		above := lineStart(l.text, at-1)
		if !bytes.HasPrefix(bytes.TrimLeft(l.text[above:at], " \t"), []byte("#")) {
			break
		}
		at = above
	}
	return splice(l.text, span{at, at}, tomlKey(name)+" = "+l.encode(v, "")+nl+nl)
}

func (l *tomlLayout) remove(path []string) ([]byte, error) {
	p, ok, err := l.find(path)
	switch {
	case err == nil && ok && p.c != nil:
		return p.c.remove(p.i), nil
	case err == nil && ok:
		return l.cut(p.t.statements[p.i]), nil
	case err != nil && !slices.ContainsFunc(l.tables, func(t *tomlTable) bool { return t.repeated && slices.Equal(t.path, path) }):
		return nil, err
	}
	// From the last to the first, so that the places still to cut hold.
	text := l.text
	for _, t := range slices.Backward(l.tables) {
		if t.at.end > 0 && within(t.path, path) {
			text = (&tomlLayout{text: text}).cutTable(t)
			continue
		}
		for _, st := range slices.Backward(t.statements) {
			if !t.repeated && within(st.path, path) {
				text = (&tomlLayout{text: text}).cut(st)
			}
		}
	}
	return text, nil
}

// cut takes a statement out. A comment beside it stays on its line.
func (l *tomlLayout) cut(st tomlStatement) []byte {
	return tidied(splice(l.text, span{st.key.start, st.value.at.end}, ""), st.key.start)
}

// cutTable takes a heading and its statements out, with the comments between
// them and one of the blank lines around it.
func (l *tomlLayout) cutTable(t *tomlTable) []byte {
	end := t.at.end
	if n := len(t.statements); n > 0 {
		end = t.statements[n-1].value.at.end
	}
	end = lineEnd(l.text, end)
	text := dropLine(splice(l.text, span{lineStart(l.text, t.at.start), end}, ""), lineStart(l.text, t.at.start))
	at := lineStart(l.text, t.at.start)
	if at == len(text) {
		return append(bytes.TrimRight(text, " \t\r\n"), newline(l.text)...)
	}
	if blank(text[at:lineEnd(text, at)]) {
		return dropLine(text, at)
	}
	return text
}

func hasNull(v *Value) bool {
	return v.Raw == "null" && v.Kind == Scalar || slices.ContainsFunc(v.Items, hasNull)
}

// bareKey is what a key without quotes is made of.
const bareKey = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-"

func tomlKey(key string) string {
	if key != "" && strings.Trim(key, bareKey) == "" {
		return key
	}
	return tomlString(key)
}

func tomlPath(path []string) string {
	keys := make([]string, len(path))
	for i, key := range path {
		keys[i] = tomlKey(key)
	}
	return strings.Join(keys, ".")
}

func tomlString(s string) string { return `"` + string(scanner.Escape(s)) + `"` }

// overLines reports whether text starts with a text over several lines.
func overLines(text []byte) bool {
	return bytes.HasPrefix(text, []byte(`"""`)) || bytes.HasPrefix(text, []byte("'''"))
}

// tomlLines is s as a text over several lines.
func tomlLines(s, nl string) string {
	parts := strings.Split(strings.ReplaceAll(s, "\r\n", "\n"), "\t")
	for i, part := range parts {
		parts[i] = string(scanner.EscapeMultiline(part))
	}
	text := strings.Join(parts, "\t")
	if !strings.Contains(s, `"""`) && !strings.HasSuffix(s, `"`) {
		text = strings.ReplaceAll(text, `\"`, `"`)
	}
	return `"""` + nl + strings.ReplaceAll(text, "\n", nl) + `"""`
}

func tomlScalar(v *Value) string {
	if s, ok := v.str(); ok {
		return tomlString(s)
	}
	return v.Raw
}
