// Command generate writes the option lists of the agent clients whose makers
// publish a JSON schema of their configuration file. Run it from apps/cli to
// take in what the makers changed:
//
//	go run ./internal/agentconfig/generate
//
// The lists of the other clients in options/ are kept by hand, from their
// documentation: names, types and defaults, with descriptions of our own.
package main

import (
	"cmp"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/agentconfig"
)

const dir = "internal/agentconfig/options"

// published is one schema and how much of it is a list of options.
type published struct {
	id    string
	url   string
	depth int             // how many objects deep the options go; what lies deeper is an object's value
	whole map[string]bool // objects that are one option for all that
	drop  map[string]bool // what a file of the user's does not take
}

var schemas = []published{
	{
		id: "claude-code", url: "https://json.schemastore.org/claude-code-settings.json", depth: 1,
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
	{id: "codex", url: "https://raw.githubusercontent.com/openai/codex/main/codex-rs/core/config.schema.json", depth: 1},
	{id: "gemini-cli", url: "https://raw.githubusercontent.com/google-gemini/gemini-cli/main/schemas/settings.schema.json", depth: 3},
	{id: "opencode", url: "https://opencode.ai/config.json", depth: 1},
}

func set(keys ...string) map[string]bool {
	out := map[string]bool{}
	for _, key := range keys {
		out[key] = true
	}
	return out
}

func main() {
	for _, p := range schemas {
		doc, err := fetch(p.url)
		if err == nil {
			err = write(p, doc)
		}
		if err != nil {
			fmt.Fprintf(os.Stderr, "%s: %v\n", p.id, err)
			os.Exit(1)
		}
	}
}

func fetch(url string) (map[string]any, error) {
	res, err := http.Get(url)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("GET %s: %s", url, res.Status)
	}
	b, err := io.ReadAll(res.Body)
	if err != nil {
		return nil, err
	}
	var doc map[string]any
	return doc, json.Unmarshal(b, &doc)
}

func write(p published, doc map[string]any) error {
	s := schema{published: p, doc: doc}
	s.walk(object(s.resolve(doc)["properties"]), "", 0)
	if len(s.options) == 0 {
		return fmt.Errorf("the schema at %s names no option", p.url)
	}
	slices.SortFunc(s.options, func(a, b agentconfig.Option) int { return cmp.Compare(a.Key, b.Key) })
	var b strings.Builder
	b.WriteString("[\n")
	for i, o := range s.options {
		var line strings.Builder
		enc := json.NewEncoder(&line)
		enc.SetEscapeHTML(false)
		if err := enc.Encode(o); err != nil {
			return err
		}
		b.WriteString("  " + strings.TrimSpace(line.String()))
		if i < len(s.options)-1 {
			b.WriteByte(',')
		}
		b.WriteByte('\n')
	}
	b.WriteString("]\n")
	fmt.Printf("%s: %d options\n", p.id, len(s.options))
	return os.WriteFile(filepath.Join(dir, p.id+".json"), []byte(b.String()), 0o644)
}

type schema struct {
	published
	doc     map[string]any
	options []agentconfig.Option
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
		if inner := object(p["properties"]); o.Type == agentconfig.TypeObject && len(inner) > 0 && depth < s.depth && !s.whole[key] {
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
	agentconfig.TypeBoolean: "boolean", agentconfig.TypeEnum: "string", agentconfig.TypeInteger: "integer",
	agentconfig.TypeNumber: "number", agentconfig.TypeString: "string", agentconfig.TypeList: "array",
	agentconfig.TypeObject: "object",
}

// option is the type and choices of a property. Of alternatives, choices and
// then the first one say the type, and the option accepts the rest too.
func (s *schema) option(p map[string]any) agentconfig.Option {
	for _, word := range []string{"anyOf", "oneOf"} {
		alternatives, _ := p[word].([]any)
		var out agentconfig.Option
		var others []string
		for _, a := range alternatives {
			o := s.option(s.resolve(object(a)))
			switch {
			case text(s.resolve(object(a))["type"]) == "null":
			case o.Type == agentconfig.TypeAny:
				return o
			case out.Type == "":
				out = o
			case o.Type == agentconfig.TypeEnum && out.Type == agentconfig.TypeEnum:
				out.Choices = append(out.Choices, o.Choices...)
			case o.Type == agentconfig.TypeEnum && out.Type == agentconfig.TypeString,
				o.Type == agentconfig.TypeString && out.Type == agentconfig.TypeEnum:
				out.Type, out.Choices = agentconfig.TypeString, append(out.Choices, o.Choices...)
			case o.Type == agentconfig.TypeEnum:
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
		o := agentconfig.Option{Type: agentconfig.TypeEnum}
		for _, v := range values {
			switch v := v.(type) {
			case string:
				o.Choices = append(o.Choices, v)
			case bool:
				return agentconfig.Option{Type: agentconfig.TypeBoolean}
			case nil:
			default:
				return agentconfig.Option{Type: agentconfig.TypeNumber}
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
		return agentconfig.Option{Type: agentconfig.TypeAny}
	}
	o := agentconfig.Option{Type: types[0], Accepts: types[1:]}
	if types[0] == "array" {
		o.Type = agentconfig.TypeList
		items := s.resolve(object(p["items"]))
		if item := s.option(items); len(item.Accepts) > 0 || item.Type != agentconfig.TypeString && item.Type != agentconfig.TypeEnum {
			o.Type, o.Accepts = agentconfig.TypeAny, nil
		}
	}
	return o
}

var (
	link      = regexp.MustCompile(`\[([^\]]*)\]\([^)]*\)`)
	space     = regexp.MustCompile(`\s+`)
	firstStop = regexp.MustCompile(`^(.{18,}?[^.](?:e\.g|i\.e)?)[.!](\s|$)`)
)

// sentence is the first sentence of a description, without its Markdown.
func sentence(s string) string {
	s = link.ReplaceAllString(s, "$1")
	s = strings.NewReplacer("`", "", "**", "").Replace(s)
	s = strings.TrimSpace(space.ReplaceAllString(s, " "))
	if m := firstStop.FindStringSubmatch(s); m != nil {
		s = m[1]
	}
	const most = 200
	if len(s) > most {
		s = strings.TrimRight(s[:strings.LastIndexByte(s[:most], ' ')], " ,;:(") + "…"
	}
	return strings.TrimRight(s, ". ")
}
