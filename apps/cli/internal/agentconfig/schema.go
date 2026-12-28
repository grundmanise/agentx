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
// schema of its configuration file, and how much of it is a list of options.
type schemaSource struct {
	latest string
	// release is where the schema of one release is, with * for its version,
	// which program --version prints. Both are empty for a maker that
	// publishes the latest alone.
	release, program string

	depth int             // how many objects deep the options go; what lies deeper is an object's value
	whole map[string]bool // objects that are one option for all that
	drop  map[string]bool // what a file of the user's does not take
}

var schemaSources = map[string]schemaSource{
	"claude-code": {
		latest: "https://json.schemastore.org/claude-code-settings.json", depth: 1,
		whole: set("hooks"),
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
		program: "codex", depth: 1,
	},
	"gemini-cli": {
		latest:  "https://raw.githubusercontent.com/google-gemini/gemini-cli/main/schemas/settings.schema.json",
		release: "https://raw.githubusercontent.com/google-gemini/gemini-cli/v*/schemas/settings.schema.json",
		program: "gemini", depth: 3,
	},
	"opencode": {latest: "https://opencode.ai/config.json", depth: 1},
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
	if len(schemaSources[a.ID].options(s.Doc)) == 0 {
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

// options is every option the schema doc names, by key.
func (source schemaSource) options(doc []byte) []Option {
	s := schema{schemaSource: source}
	if json.Unmarshal(doc, &s.doc) != nil {
		return nil
	}
	s.walk(object(s.resolve(s.doc)["properties"]), "", 0)
	slices.SortFunc(s.options, func(a, b Option) int { return cmp.Compare(a.Key, b.Key) })
	return s.options
}

// schema reads the options out of a maker's schema.
type schema struct {
	schemaSource
	doc     map[string]any
	options []Option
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

func (s *schema) walk(properties map[string]any, prefix string, depth int) {
	for name, v := range properties {
		p := s.resolve(object(v))
		key := prefix + name
		about := cmp.Or(text(p["description"]), text(p["markdownDescription"]), text(p["title"]))
		if name == "$schema" || strings.Contains(name, ".") || s.drop[key] || p["deprecated"] == true ||
			managed.MatchString(about) || outdated.MatchString(sentence(about)) {
			continue
		}
		o := s.option(p)
		o.Key = key
		if inner := object(p["properties"]); o.Type == TypeObject && len(inner) > 0 && depth < s.depth && !s.whole[key] {
			s.walk(inner, key+".", depth+1)
			continue
		}
		o.Description = sentence(about)
		if d, ok := p["default"]; ok && d != nil {
			switch d := d.(type) {
			case []any, map[string]any:
			case string:
				if d != "" {
					o.Default, _ = json.Marshal(d)
				}
			default:
				o.Default, _ = json.Marshal(d)
			}
		}
		s.options = append(s.options, o)
	}
}

// jsonTypes is what a value of each option type is in JSON.
var jsonTypes = map[string]string{
	TypeBoolean: "boolean", TypeEnum: "string", TypeInteger: "integer",
	TypeNumber: "number", TypeString: "string", TypeList: "array",
	TypeObject: "object",
}

// option is the type and choices of a property. Of alternatives, choices and
// then the first one say the type, and the option accepts the rest too.
func (s *schema) option(p map[string]any) Option {
	for _, word := range []string{"anyOf", "oneOf"} {
		alternatives, _ := p[word].([]any)
		var out Option
		var others []string
		for _, a := range alternatives {
			o := s.option(s.resolve(object(a)))
			switch {
			case text(s.resolve(object(a))["type"]) == "null":
			case o.Type == TypeAny:
				return o
			case out.Type == "":
				out = o
			case o.Type == TypeEnum && out.Type == TypeEnum:
				out.Choices = append(out.Choices, o.Choices...)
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
		if item := s.option(items); len(item.Accepts) > 0 || item.Type != TypeString && item.Type != TypeEnum {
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
