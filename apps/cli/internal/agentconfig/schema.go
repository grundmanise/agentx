package agentconfig

import (
	"cmp"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/home"
)

// schemaSource is where the maker of an agent client publishes the JSON
// schema of its configuration file.
type schemaSource struct {
	latest string
	// release is where the schema of one release is, with * for its version,
	// which program --version prints. Both are empty for a maker that
	// publishes the latest alone.
	release, program string

	drop map[string]bool // what a file of the user's does not take
}

var schemaSources = map[string]schemaSource{
	"claude-code": {
		latest: "https://json.schemastore.org/claude-code-settings.json",
		// Per https://code.claude.com/docs/en/settings-reference.md the first
		// takes effect in managed settings alone, which not every description
		// says, and the others are read from ~/.claude.json.
		drop: set(
			"policyHelper",
			"autoConnectIde", "autoInstallIdeExtension", "diffTool", "externalEditorContext",
			"permissionExplainerEnabled", "teammateDefaultModel",
		),
	},
	"codex": {
		latest:  "https://raw.githubusercontent.com/openai/codex/main/codex-rs/core/config.schema.json",
		release: "https://raw.githubusercontent.com/openai/codex/rust-v*/codex-rs/core/config.schema.json",
		program: "codex",
	},
	"gemini-cli": {
		latest:  "https://raw.githubusercontent.com/google-gemini/gemini-cli/main/schemas/settings.schema.json",
		release: "https://raw.githubusercontent.com/google-gemini/gemini-cli/v*/schemas/settings.schema.json",
		program: "gemini",
	},
	"opencode": {latest: "https://opencode.ai/config.json"},
}

func set(keys ...string) map[string]bool {
	out := map[string]bool{}
	for _, key := range keys {
		out[key] = true
	}
	return out
}

// Schema is a maker's schema as this machine last fetched it.
type Schema struct {
	URL  string          `json:"url"`
	ETag string          `json:"etag,omitempty"`
	Doc  json.RawMessage `json:"schema"`
}

// Schema is the copy the machine has of the client's schema, the zero Schema
// when it has none.
func (a Agent) Schema() Schema {
	var s Schema
	if b, err := os.ReadFile(a.schemaPath()); err != nil || json.Unmarshal(b, &s) != nil {
		return Schema{}
	}
	return s
}

func (a Agent) schemaPath() string {
	return filepath.Join(a.dirs.Home, "cache", "schemas", a.ID+".json")
}

// SchemaProgram is the program whose --version says which release's schema
// the client has, "" when its maker publishes one for all.
func (a Agent) SchemaProgram() string { return schemaSources[a.ID].program }

// SchemaURL is where the schema of the version is, or of the latest one for
// "". It is "" for a client whose maker publishes none.
func (a Agent) SchemaURL(version string) string {
	source := schemaSources[a.ID]
	if source.release == "" || version == "" {
		return source.latest
	}
	return strings.Replace(source.release, "*", version, 1)
}

// SaveSchema keeps s as the machine's copy, unless it names no option. Call
// it under the lock of agentx home.
func (a Agent) SaveSchema(s Schema) error {
	if read := parseSchema(s.Doc, nil); len(read.properties(read.doc)) == 0 {
		return errors.New("the schema at " + s.URL + " names no option")
	}
	b, err := json.Marshal(s)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(a.schemaPath()), 0o755); err != nil {
		return err
	}
	return home.WriteFile(a.schemaPath(), b, 0o644)
}

// schema is a maker's schema, read. A part of it that says nothing, as every
// part of the zero schema does, takes any name and any value.
type schema struct {
	doc  map[string]any
	drop map[string]bool
	hash string // of its text
}

func parseSchema(text []byte, drop map[string]bool) *schema {
	s := &schema{drop: drop}
	if json.Unmarshal(text, &s.doc) != nil {
		return &schema{}
	}
	s.hash = Hash(text)
	return s
}

func object(v any) map[string]any { m, _ := v.(map[string]any); return m }

func text(v any) string { s, _ := v.(string); return s }

// resolve follows the references of a schema, its own words winning over
// those of what it refers to.
func (s *schema) resolve(p map[string]any) map[string]any {
	for range 8 {
		var from map[string]any
		without := ""
		if ref := text(p["$ref"]); ref != "" {
			from, without = s.doc, "$ref"
			for _, name := range strings.Split(strings.TrimPrefix(ref, "#/"), "/") {
				from = object(from[strings.NewReplacer("~1", "/", "~0", "~").Replace(name)])
			}
		} else if all, _ := p["allOf"].([]any); len(all) == 1 {
			from, without = object(all[0]), "allOf"
		} else {
			break
		}
		merged := map[string]any{}
		for k, v := range from {
			merged[k] = v
		}
		for k, v := range p {
			if k != without {
				merged[k] = v
			}
		}
		p = merged
	}
	return p
}

var (
	managed  = regexp.MustCompile(`(?i)^\s*\((windows |admin/)?managed settings?[ ,)/]`)
	outdated = regexp.MustCompile(`(?i)\bdeprecated\b|\blegacy\b.*\buse\b`)
)

// hides reports whether an option is left out while the file does not set it:
// one the maker has given up, or that no file of the user's takes.
func (s *schema) hides(name string, p map[string]any, top bool) bool {
	about := describe(p)
	return top && s.drop[name] || p["deprecated"] == true || managed.MatchString(about) || outdated.MatchString(sentence(about))
}

func describe(p map[string]any) string {
	return cmp.Or(text(p["description"]), text(p["markdownDescription"]), text(p["title"]))
}

// shapes are the forms a property can have: its alternatives, or itself.
func (s *schema) shapes(p map[string]any) []map[string]any {
	p = s.resolve(p)
	var out []map[string]any
	for _, word := range []string{"anyOf", "oneOf"} {
		alternatives, _ := p[word].([]any)
		for _, a := range alternatives {
			out = append(out, s.shapes(object(a))...)
		}
	}
	if len(out) == 0 || p["properties"] != nil {
		out = append(out, p)
	}
	return out
}

// properties are the options of a group by name. One that several of the
// group's forms have takes what any of them says, in the words of the first.
func (s *schema) properties(p map[string]any) map[string]any {
	out := map[string]any{}
	forms := map[string][]any{}
	for _, shape := range s.shapes(p) {
		for name, about := range object(shape["properties"]) {
			forms[name] = append(forms[name], about)
		}
	}
	for name, abouts := range forms {
		out[name] = abouts[0]
		if len(abouts) > 1 {
			first := s.resolve(object(abouts[0]))
			either := map[string]any{"anyOf": abouts}
			for _, word := range []string{"description", "markdownDescription", "title", "deprecated", "default"} {
				if first[word] != nil {
					either[word] = first[word]
				}
			}
			out[name] = either
		}
	}
	return out
}

// below is what the schema says of the option name in the group p. listed is
// whether it has it by its name, and fits whether the group takes it: one that
// names its options takes no other unless it says what those are.
func (s *schema) below(p map[string]any, name string) (about map[string]any, listed, fits bool) {
	if about, ok := s.properties(p)[name]; ok {
		return s.resolve(object(about)), true, true
	}
	for _, shape := range s.shapes(p) {
		if more, ok := shape["additionalProperties"].(map[string]any); ok {
			return s.resolve(more), false, true
		}
		if shape["properties"] == nil && shape["additionalProperties"] != false && slices.Contains([]string{TypeAny, TypeObject}, s.typed(shape).Type) {
			fits = true
		}
	}
	return nil, false, fits
}

// jsonTypes is what a value of each option type is in JSON.
var jsonTypes = map[string]string{
	TypeBoolean: "boolean", TypeEnum: "string", TypeInteger: "integer",
	TypeNumber: "number", TypeString: "string", TypeList: "array",
	TypeObject: "object",
}

// option is what a property says of an option.
func (s *schema) option(p map[string]any) Option {
	o := s.typed(p)
	o.Description = sentence(describe(p))
	switch d := p["default"].(type) {
	case nil, []any, map[string]any:
	default:
		if d != "" {
			o.Default, _ = json.Marshal(d)
		}
	}
	return o
}

// typed is the type and choices of a property. Of alternatives, choices and
// then the first one say the type, and the option accepts the rest too.
func (s *schema) typed(p map[string]any) Option {
	for _, word := range []string{"anyOf", "oneOf"} {
		alternatives, _ := p[word].([]any)
		var out Option
		var others []string
		for _, a := range alternatives {
			o := s.typed(s.resolve(object(a)))
			switch {
			case text(s.resolve(object(a))["type"]) == "null":
			case o.Type == TypeAny:
				return o
			case out.Type == "":
				out = o
			case o.Type == TypeEnum && out.Type == TypeEnum:
				for _, choice := range o.Choices {
					if !slices.Contains(out.Choices, choice) {
						out.Choices = append(out.Choices, choice)
					}
				}
			case o.Type == TypeEnum && out.Type == TypeString,
				o.Type == TypeString && out.Type == TypeEnum:
				out.Type, out.Choices = TypeString, append(out.Choices, o.Choices...)
			case o.Type == TypeEnum:
				others = append(others, jsonTypes[out.Type])
				out = o
			default:
				others = append(others, append(o.Accepts, jsonTypes[o.Type])...)
			}
		}
		if out.Type != "" {
			for _, t := range others {
				if t != jsonTypes[out.Type] && !slices.Contains(out.Accepts, t) {
					out.Accepts = append(out.Accepts, t)
				}
			}
			return out
		}
	}
	values, _ := p["enum"].([]any)
	if c, ok := p["const"]; ok {
		values = []any{c}
	}
	if len(values) > 0 {
		o := Option{Type: TypeEnum}
		for _, v := range values {
			switch v := v.(type) {
			case string:
				o.Choices = append(o.Choices, v)
			case bool:
				return Option{Type: TypeBoolean}
			case nil:
			default:
				return Option{Type: TypeNumber}
			}
		}
		return o
	}
	var types []string
	switch t := p["type"].(type) {
	case string:
		types = []string{t}
	case []any:
		for _, one := range t {
			if text(one) != "null" {
				types = append(types, text(one))
			}
		}
	}
	if len(types) == 0 && p["properties"] != nil {
		types = []string{"object"}
	}
	if len(types) == 0 {
		return Option{Type: TypeAny}
	}
	o := Option{Type: types[0], Accepts: types[1:]}
	if types[0] == "array" {
		o.Type = TypeList
		items := s.resolve(object(p["items"]))
		if item := s.typed(items); len(item.Accepts) > 0 || item.Type != TypeString && item.Type != TypeEnum {
			o.Type, o.Accepts = TypeAny, nil
		}
	}
	return o
}

var (
	link      = regexp.MustCompile(`\[([^\]]*)\]\([^)]*\)`)
	space     = regexp.MustCompile(`\s+`)
	firstStop = regexp.MustCompile(`^(.{18,}?[^.])[.!](\s|$)`)
	// joined keeps the stop of an abbreviation from ending a sentence.
	joined, apart = strings.NewReplacer("e.g. ", "e.g.\u00a0", "i.e. ", "i.e.\u00a0"), strings.NewReplacer("\u00a0", " ")
)

// sentence is the first sentence of a description, without its Markdown.
func sentence(s string) string {
	s = link.ReplaceAllString(s, "$1")
	s = strings.NewReplacer("`", "", "**", "").Replace(s)
	s = joined.Replace(strings.TrimSpace(space.ReplaceAllString(s, " ")))
	if m := firstStop.FindStringSubmatch(s); m != nil {
		s = m[1]
	}
	s = apart.Replace(s)
	const most = 200
	if len(s) > most {
		s = strings.TrimRight(s[:strings.LastIndexByte(s[:most], ' ')], " ,;:(") + "…"
	}
	return strings.TrimRight(s, ". ")
}
