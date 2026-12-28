package agentconfig

import (
	"encoding/json"
	"maps"
	"os"
	"slices"
	"strings"
	"sync"
	"time"
)

// The types of an option.
const (
	TypeBoolean = "boolean"
	TypeEnum    = "enum" // one of Choices
	TypeInteger = "integer"
	TypeNumber  = "number"
	TypeString  = "string"
	TypeList    = "list" // of strings
	TypeObject  = "object"
	TypeAny     = "any" // any JSON value
)

// Option is one option of an agent client, or a group of them, as its maker's
// schema has it.
type Option struct {
	Path        []string        `json:"path"`                  // the names on the way to it, its own last, each as it is in the file
	Type        string          `json:"type"`                  // one of the types above
	Accepts     []string        `json:"accepts,omitempty"`     // the JSON types it takes besides the one Type says
	Choices     []string        `json:"choices,omitempty"`     // the values of an enum; for a string, values the maker names without ruling out others
	Default     json.RawMessage `json:"default,omitempty"`     // what the agent client does with none set, when its maker says it
	Description string          `json:"description,omitempty"` // one sentence
}

// deepest is how many groups deep the options a file does not set are listed:
// a schema can lead back to itself.
const deepest = 5

// globalConfig is in what Claude Code's schema says of an option that a
// settings file cannot set: a link to the part of its docs on ~/.claude.json.
const globalConfig = "settings#global-config-settings"

// readSchemas are the schemas read so far, by path.
var readSchemas sync.Map

// readSchema is a schema made of a file as it was at a time.
type readSchema struct {
	written time.Time
	size    int64
	schema  *schema
}

// schema is what the maker of the client says of its options, by the copy of
// the schema this machine has. Without one it says nothing of any.
func (a Agent) schema() *schema {
	path := a.schemaPath()
	info, err := os.Stat(path)
	if err != nil {
		return &schema{}
	}
	if held, ok := readSchemas.Load(path); ok {
		if r := held.(readSchema); r.written.Equal(info.ModTime()) && r.size == info.Size() {
			return r.schema
		}
	}
	s := parseSchema(a.Schema().Doc)
	readSchemas.Store(path, readSchema{info.ModTime(), info.Size(), s})
	return s
}

// values is every option in the group at path that the schema p has or that v,
// what the file has there, sets, and those of each group in it after the group.
func (s *schema) values(path []string, p map[string]any, v *Value) []OptionValue {
	names := map[string]bool{}
	if len(path) < deepest {
		for name := range s.properties(p) {
			names[name] = true
		}
	}
	if v != nil && v.Kind == Object {
		for _, name := range v.Keys {
			names[name] = true
		}
	}
	var out []OptionValue
	for _, name := range slices.Sorted(maps.Keys(names)) {
		if len(path) == 0 && name == "$schema" {
			continue
		}
		about, listed, fits := s.below(p, name)
		o := OptionValue{Option: s.option(about), Listed: listed}
		o.Path = below(path, name)
		var set *Value
		if v != nil {
			set = v.lookup([]string{name})
		}
		if set == nil {
			o.Group = o.Type == TypeObject
		} else {
			o.show(set, listed, fits)
			if o.Warning == "" && len(path) == 0 && strings.Contains(describe(about), globalConfig) {
				o.Warning = "has no effect here: Claude Code reads it from ~/.claude.json"
			}
		}
		out = append(out, o)
		if o.Group {
			if o.Warning != "" {
				about = nil
			}
			out = append(out, s.values(o.Path, about, set)...)
		}
	}
	return out
}

// show puts the value the file gives the option in it.
func (o *OptionValue) show(v *Value, listed, fits bool) {
	o.Set, o.Group = true, v.Kind == Object
	if !fits {
		o.Warning = "is not in the schema"
	} else if want := o.check(v); want != "" {
		o.Warning = "takes " + want
	}
	if !listed && o.Type == TypeAny {
		o.Type = typeOf(v)
	}
	if !o.Group {
		o.Value, o.Secret = json.RawMessage(v.String()), secret(o.Path, v, listed)
	}
}

// check says what the option takes when that is not v, and else "".
func (o *Option) check(v *Value) string {
	have := v.jsonType()
	if have == "null" || slices.Contains(o.Accepts, have) || have == "integer" && slices.Contains(o.Accepts, TypeNumber) {
		return ""
	}
	ok, want := true, ""
	switch o.Type {
	case TypeBoolean:
		ok, want = have == "boolean", "true or false"
	case TypeInteger:
		ok, want = have == "integer", "a whole number"
	case TypeNumber:
		ok, want = have == "integer" || have == "number", "a number"
	case TypeString:
		ok, want = have == "string", "a text"
	case TypeObject:
		ok, want = have == "object", "a group of options"
	case TypeList:
		ok, want = have == "array", "a list of texts"
		for _, item := range v.Items {
			ok = ok && item.jsonType() == "string"
		}
	case TypeEnum:
		s, isText := v.str()
		ok, want = isText && slices.Contains(o.Choices, s), "one of "+strings.Join(o.Choices, ", ")
	}
	if ok {
		return ""
	}
	return want
}

// NameOf is an option in words, by the names on the way to it.
func NameOf(path []string) string { return strings.Join(path, " \u203a ") }
