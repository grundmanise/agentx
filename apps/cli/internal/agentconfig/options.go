package agentconfig

import (
	"embed"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"sync"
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

// Option is one option of an agent client, as its maker's schema has it.
type Option struct {
	Key         string          `json:"key"`                   // the names on the way to it, joined by dots
	Type        string          `json:"type"`                  // one of the types above
	Accepts     []string        `json:"accepts,omitempty"`     // the JSON types it takes besides the one Type says
	Choices     []string        `json:"choices,omitempty"`     // the values of an enum; for a string, values the maker names without ruling out others
	Default     json.RawMessage `json:"default,omitempty"`     // what the agent client does with none set, when its maker says it
	Description string          `json:"description,omitempty"` // one sentence
}

//go:embed options/*.json
var optionFiles embed.FS

// optionList is the options of one agent client, for looking keys up.
type optionList struct {
	options []Option
	byKey   map[string]*Option
	groups  map[string]bool // the objects options are in
}

// optionsOf reads the list of the client, empty for one whose maker
// publishes none.
var optionsOf = func() func(id string) *optionList {
	var lists sync.Map
	return func(id string) *optionList {
		if l, ok := lists.Load(id); ok {
			return l.(*optionList)
		}
		l := &optionList{byKey: map[string]*Option{}, groups: map[string]bool{}}
		if b, err := optionFiles.ReadFile("options/" + id + ".json"); err == nil {
			if err := json.Unmarshal(b, &l.options); err != nil {
				panic(fmt.Sprintf("agentconfig: options/%s.json: %v", id, err))
			}
		}
		for i := range l.options {
			o := &l.options[i]
			l.byKey[o.Key] = o
			for at := strings.LastIndexByte(o.Key, '.'); at > 0; at = strings.LastIndexByte(o.Key[:at], '.') {
				l.groups[o.Key[:at]] = true
			}
		}
		lists.Store(id, l)
		return l
	}
}()

// setting is an option a file gives a value.
type setting struct {
	path  []string
	value *Value
}

// settings is every option values sets, by key. An object the list has
// options in is not one itself: what it holds is. Anything else the list
// does not name is an option too, whole.
func (l *optionList) settings(values *Value) map[string]setting {
	out := map[string]setting{}
	var walk func(path []string, v *Value)
	walk = func(path []string, v *Value) {
		for i, name := range v.Keys {
			if i != v.index(name) || len(path) == 0 && name == "$schema" {
				continue
			}
			at := below(path, name)
			key := strings.Join(at, ".")
			if l.groups[key] && l.byKey[key] == nil && v.Items[i].Kind == Object {
				walk(at, v.Items[i])
				continue
			}
			out[key] = setting{path: at, value: v.Items[i]}
		}
	}
	walk(nil, values)
	return out
}

// path is where an option the file does not set goes: a listed one where its
// key says, and any other, as a name with a dot in it may be, below the
// groups its key begins with.
func (l *optionList) path(key string) []string {
	if l.byKey[key] != nil {
		return strings.Split(key, ".")
	}
	for at := strings.LastIndexByte(key, '.'); at > 0; at = strings.LastIndexByte(key[:at], '.') {
		if l.groups[key[:at]] {
			return append(strings.Split(key[:at], "."), key[at+1:])
		}
	}
	return []string{key}
}

// check says what is wrong with v as the option's value, "" for nothing.
func (o *Option) check(v *Value) string {
	have := v.jsonType()
	if slices.Contains(o.Accepts, have) || have == "integer" && slices.Contains(o.Accepts, TypeNumber) {
		return ""
	}
	ok, want := false, ""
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
		ok, want = have == "object", "a JSON object"
	case TypeList:
		ok, want = have == "array", "a list of texts"
		for _, item := range v.Items {
			ok = ok && item.jsonType() == "string"
		}
	case TypeEnum:
		s, isText := v.str()
		ok, want = isText && slices.Contains(o.Choices, s), "one of "+strings.Join(o.Choices, ", ")
	default:
		ok, want = have != "null", "a value"
	}
	if ok {
		return ""
	}
	return want
}
