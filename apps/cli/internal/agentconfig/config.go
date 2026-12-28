package agentconfig

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
)

// Config is the configuration file of an agent client.
type Config struct {
	Path    string        `json:"path"`
	Format  string        `json:"format"`
	Exists  bool          `json:"exists"`
	Error   string        `json:"error,omitempty"` // why the file cannot be read or edited, such as where it does not parse
	Options []OptionValue `json:"options"`         // every option of the client and every one the file sets, sorted by name in each group
}

// OptionValue is an option and the value the file gives it. A group has no
// value: the options in it follow it.
type OptionValue struct {
	Option
	Listed  bool            `json:"listed"`            // whether the maker's schema has the option by its name; one it does not have comes from the file
	Group   bool            `json:"group,omitempty"`   // it holds options
	Set     bool            `json:"set"`               // the file has it
	Value   json.RawMessage `json:"value,omitempty"`   // absent when the file does not set it, and for a group
	Secret  bool            `json:"secret,omitempty"`  // the value is a credential or holds one
	Warning string          `json:"warning,omitempty"` // how what the file has goes against the schema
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
	c := &Config{Path: path, Format: a.format}
	var values *Value
	d, f, err := a.document(path)
	if c.Exists = f.exists; err != nil {
		c.Error = err.Error()
	} else {
		values = d.values
	}
	s := a.schema()
	c.Options = append([]OptionValue{}, s.values(nil, s.doc, values)...)
	return c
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

// Set gives the option at path the value v, or takes it out for nil. What the
// schema says of it is no reason to refuse. Call it under the lock of agentx
// home.
func (a Agent) Set(path []string, v *Value) error {
	file := a.ConfigPath()
	if file == "" {
		return refused("agentx does not know a configuration file of %s", a.ID)
	}
	d, f, err := a.document(file)
	if err != nil {
		return refused("%s cannot be edited: %s", a.tilde(file), err)
	}
	var next *document
	switch {
	case v != nil:
		next, err = d.set(path, v)
	case d.values.lookup(path) == nil:
		return nil
	default:
		next, err = d.unset(path)
	}
	if err != nil {
		return refused("%s cannot be edited: %s", a.tilde(file), err)
	}
	if string(next.text) == string(f.text) {
		return nil
	}
	return a.write(f, next.text, 0o600)
}
