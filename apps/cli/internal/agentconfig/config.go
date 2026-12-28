package agentconfig

import (
	"encoding/json"
	"errors"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

// Config is the configuration file of an agent client.
type Config struct {
	Path    string        `json:"path"`
	Format  string        `json:"format"`
	Exists  bool          `json:"exists"`
	Error   string        `json:"error,omitempty"` // why the file cannot be read or edited, such as where it does not parse
	Options []OptionValue `json:"options"`         // every option of the client and every one the file sets, by key
}

// OptionValue is an option and the value the file gives it.
type OptionValue struct {
	Option
	Listed bool            `json:"listed"`           // whether the client's maker lists the option; one it does not list comes from the file
	Value  json.RawMessage `json:"value,omitempty"`  // absent when the file does not set it
	Hidden bool            `json:"hidden,omitempty"` // the value holds a credential, written "(hidden)"
}

// ConfigPath is the configuration file: the one there is, or the one that
// would be made, "" for a client without one.
func (a Agent) ConfigPath() string {
	path := ""
	for _, name := range a.config {
		path = filepath.Join(a.dir, name)
		if _, err := os.Lstat(path); err == nil {
			return path
		}
	}
	return path
}

// Config reads the configuration file, nil for a client without one.
func (a Agent) Config() *Config {
	path := a.ConfigPath()
	if path == "" {
		return nil
	}
	list := optionsOf(a.ID)
	c := &Config{Path: path, Format: a.format, Options: []OptionValue{}}
	set := map[string]setting{}
	d, f, err := a.document(path)
	if c.Exists = f.exists; err != nil {
		c.Error = err.Error()
	} else {
		set = list.settings(d.values)
	}
	for _, o := range list.options {
		v := OptionValue{Option: o, Listed: true}
		if s, ok := set[o.Key]; ok {
			v.show(list, s)
			delete(set, o.Key)
		}
		c.Options = append(c.Options, v)
	}
	for _, key := range slices.Sorted(maps.Keys(set)) {
		v := OptionValue{Option: Option{Key: key, Type: typeOf(set[key].value)}}
		v.show(list, set[key])
		c.Options = append(c.Options, v)
	}
	slices.SortStableFunc(c.Options, func(a, b OptionValue) int { return strings.Compare(a.Key, b.Key) })
	return c
}

func (v *OptionValue) show(list *optionList, s setting) {
	shown, hidden := list.shown(s)
	v.Value, v.Hidden = json.RawMessage(shown.String()), hidden
}

// shown is the value of a setting with its credentials hidden. In an
// environment or among headers, a name no list knows may be anyone's.
func (l *optionList) shown(s setting) (*Value, bool) {
	if len(s.path) > 1 && l.byKey[strings.Join(s.path, ".")] == nil && credentialMap(s.path[:len(s.path)-1]) {
		return hideAll(s.value)
	}
	return hide(s.path, s.value)
}

// typeOf is the type of an option known by its value alone.
func typeOf(v *Value) string {
	switch v.jsonType() {
	case "array":
		for _, item := range v.Items {
			if item.jsonType() != "string" {
				return TypeAny
			}
		}
		return TypeList
	case "null":
		return TypeAny
	}
	return v.jsonType()
}

// document reads and parses the configuration file.
func (a Agent) document(path string) (*document, file, error) {
	f, err := a.read(path)
	if err != nil {
		return nil, f, err
	}
	d, err := parse(a.format, f.text)
	if err != nil {
		var format *ErrFormat
		if errors.As(err, &format) {
			err = refused("%s", format)
		}
		return nil, f, err
	}
	return d, f, nil
}

// Edit is one change of an option: Value is what it gets, nil to unset it.
type Edit struct {
	Key      string
	Value    *Value
	Unlisted bool // the key may be one no list names
}

// Set makes the edit in the configuration file. Call it under the lock of
// agentx home.
func (a Agent) Set(e Edit) error {
	path := a.ConfigPath()
	if path == "" {
		return refused("agentx does not know a configuration file of %s", a.ID)
	}
	d, f, err := a.document(path)
	if err != nil {
		return refused("%s cannot be edited: %s", a.tilde(path), err)
	}
	list := optionsOf(a.ID)
	s, isSet := list.settings(d.values)[e.Key]
	option := list.byKey[e.Key]
	if !isSet {
		if option == nil && !e.Unlisted {
			return invalid("%s has no option %q", a.ID, e.Key)
		}
		s.path = list.path(e.Key)
	}
	next := d
	if e.Value == nil {
		if !isSet {
			return nil
		}
		next, err = d.unset(s.path)
	} else {
		value := e.Value
		var shown *Value
		if isSet {
			shown, _ = list.shown(s)
		}
		if value, err = restore(value, shown, s.value); err != nil {
			return invalid("%s", err)
		}
		if option != nil {
			if want := option.check(value); want != "" {
				return invalid("%s takes %s", e.Key, want)
			}
		}
		next, err = d.set(s.path, value)
	}
	if err != nil {
		return refused("%s cannot be edited: %s", a.tilde(path), err)
	}
	if string(next.text) == string(f.text) {
		return nil
	}
	return a.write(f, next.text, 0o600)
}

// TextOption reports whether the option takes a text and not v, nil for what
// is no JSON, so that one given without quotes is one.
func (a Agent) TextOption(key string, v *Value) bool {
	o := optionsOf(a.ID).byKey[key]
	return o != nil && (o.Type == TypeString || o.Type == TypeEnum) &&
		(v == nil || v.jsonType() != "string" && o.check(v) != "")
}
