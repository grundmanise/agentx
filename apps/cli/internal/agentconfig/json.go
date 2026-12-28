package agentconfig

import (
	"bytes"
	"errors"
	"fmt"

	"github.com/tailscale/hujson"
)

// jsonLayout is a JSON file, one object.
type jsonLayout struct {
	text []byte
	root *Value
}

func parseJSON(text []byte) (*document, error) {
	if len(bytes.TrimSpace(text)) == 0 {
		text = []byte("{}" + newline(text))
	}
	// A line comment that ends the file needs no line ending of its own.
	tree, err := hujson.Parse(append(bytes.Clone(text), '\n'))
	if err != nil {
		e := &ErrFormat{Format: JSON, Line: 1, Column: 1}
		_, _ = fmt.Sscanf(err.Error(), "hujson: line %d, column %d", &e.Line, &e.Column)
		return nil, e
	}
	root := jsonValue(&tree)
	if root.Kind != Object {
		return nil, formatError(JSON, text, root.at.start)
	}
	return &document{format: JSON, text: text, values: root, layout: &jsonLayout{text: text, root: root}}, nil
}

func jsonValue(n *hujson.Value) *Value {
	v := &Value{at: span{n.StartOffset, n.EndOffset}}
	add := func(item *hujson.Value, last bool) {
		v.Items = append(v.Items, jsonValue(item))
		comma := -1
		if !last || item.AfterExtra != nil {
			comma = item.EndOffset + len(item.AfterExtra)
		}
		v.commas = append(v.commas, comma)
	}
	switch t := n.Value.(type) {
	case *hujson.Object:
		v.Kind = Object
		for i := range t.Members {
			m := &t.Members[i]
			v.Keys = append(v.Keys, m.Name.Value.(hujson.Literal).String())
			v.keys = append(v.keys, span{m.Name.StartOffset, m.Name.EndOffset})
			add(&m.Value, i == len(t.Members)-1)
		}
	case *hujson.Array:
		v.Kind = List
		for i := range t.Elements {
			add(&t.Elements[i], i == len(t.Elements)-1)
		}
	case hujson.Literal:
		v.Raw = string(t)
	}
	return v
}

func (l *jsonLayout) container(v *Value) *container {
	return &container{text: l.text, format: JSON, Value: v}
}

func (l *jsonLayout) set(path []string, v *Value) ([]byte, error) {
	parent := l.root
	for i, key := range path {
		at := parent.index(key)
		if at >= 0 && i < len(path)-1 && parent.Items[at].Kind != Object {
			return nil, errNotObject(path[:i+1])
		}
		if at < 0 || i == len(path)-1 {
			for _, k := range reversed(path[i+1:]) {
				v = &Value{Kind: Object, Keys: []string{k}, Items: []*Value{v}}
			}
			c := l.container(parent)
			if at < 0 {
				return c.insert(len(parent.Items), key, v), nil
			}
			return c.replace(at, v), nil
		}
		parent = parent.Items[at]
	}
	return nil, errors.New("no option named")
}

// remove takes out every member of the key: of two with one name the first
// would come back to life.
func (l *jsonLayout) remove(path []string) ([]byte, error) {
	text := l.text
	for {
		doc, err := parseJSON(text)
		if err != nil {
			return nil, err
		}
		at := doc.layout.(*jsonLayout)
		parent := at.root.lookup(path[:len(path)-1])
		if parent == nil || parent.index(path[len(path)-1]) < 0 {
			return text, nil
		}
		text = at.container(parent).remove(parent.index(path[len(path)-1]))
	}
}

func (l *jsonLayout) list(path []string) (*container, error) {
	return l.container(l.root.lookup(path)), nil
}

func reversed(keys []string) []string {
	out := make([]string, 0, len(keys))
	for i := len(keys) - 1; i >= 0; i-- {
		out = append(out, keys[i])
	}
	return out
}
