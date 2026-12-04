// Package mcp reads the MCP servers declared in agent client configuration
// files and handshakes them. Environment and header values never leave the
// package: a Server exports key names only and hands the values to the
// server process or request alone.
package mcp

import (
	"cmp"
	"encoding/json"
	"errors"
	"maps"
	"slices"
	"sort"
	"strings"

	"github.com/BurntSushi/toml"
	"github.com/tailscale/hujson"
)

// The transports of a server: a local command, or a URL that speaks the
// legacy HTTP+SSE transport or the streamable HTTP one.
const (
	TransportStdio          = "stdio"
	TransportSSE            = "sse"
	TransportStreamableHTTP = "streamable-http"
)

// Server is one declaration in a configuration file.
type Server struct {
	Name       string
	Command    string
	Args       []string
	EnvKeys    []string // sorted environment variable names
	URL        string
	HeaderKeys []string // sorted header names
	Transport  string   // stdio, sse or streamable-http
	Disabled   bool     // the declaration turns the server off

	env        map[string]string // the declared environment, for the handshake only
	headers    map[string]string // the declared headers, for the handshake only
	envHeaders map[string]string // header name to the environment variable holding its value (Codex env_http_headers)
	bearerVar  string            // the variable holding a bearer token (Codex and Grok bearer_token_env_var)
	bearerFile string            // the file holding a bearer token (Grok bearer_token_file)
	cwd        string            // the working directory of a stdio server, as declared
	root       string            // what a relative cwd resolves against, see SetRoot
	inRoot     bool              // a server without cwd runs in root
	format     Format            // whose placeholder syntax the values use, see expanded
}

// Format is the shape of a configuration file and the conventions of the
// client that reads it.
type Format int

const (
	// JSON is `{"mcpServers": {<name>: {...}}}`: command, args, env and cwd
	// for a local server; url or serverUrl and headers for a remote one; type
	// or transport "sse" marks an SSE endpoint, any other URL is streamable
	// HTTP. Values use Claude Code's placeholders.
	JSON Format = iota
	// CursorJSON is JSON with Cursor's placeholders.
	CursorJSON
	// DevinJSON is JSON with Devin's placeholders, where disabled: true
	// turns a server off.
	DevinJSON
	// CopilotJSON is JSON with Copilot CLI's placeholders.
	CopilotJSON
	// GeminiJSON is JSON where url is an SSE endpoint and httpUrl a
	// streamable HTTP one.
	GeminiJSON
	// CodexTOML is `[mcp_servers.<name>]` tables: command, args, env and cwd
	// for a local server; url, http_headers, env_http_headers and
	// bearer_token_env_var for a remote one; enabled = false turns one off.
	CodexTOML
	// CodexJSON is a Codex plugin's server file: the CodexTOML fields as JSON,
	// under `mcpServers` or as a bare map of name to declaration.
	CodexJSON
	// OpenCodeJSON is OpenCode's JSON or JSONC: servers under `mcp.servers`,
	// or directly under `mcp` in the V1 shape OpenCode still reads, the
	// former winning a name both declare. command is the executable and its
	// arguments in one array, environment the variables, url and headers a
	// streamable HTTP endpoint; disabled: true or enabled: false turns a
	// server off.
	OpenCodeJSON
	// AntigravityJSON is JSON where serverUrl, or url, is always a streamable
	// HTTP endpoint, and disabled: true turns a server off.
	AntigravityJSON
	// GrokJSON is JSON with the Grok Build CLI's placeholders.
	GrokJSON
	// GrokTOML is the Grok Build CLI's `[mcp_servers.<name>]` tables:
	// command, args, env and cwd for a local server, whose url is ignored;
	// url, or url_template, headers, and bearer_token_env_var or
	// bearer_token_file for a remote one, which is an SSE endpoint when type
	// is "sse" or the URL ends in /sse; enabled = false turns one off.
	GrokTOML
)

// Parse reads every server in data. Unknown keys are ignored; an entry that
// is not an object or declares neither a command nor a URL is skipped. The
// result is sorted by name. The error for a malformed file is fixed text:
// a decoder's message can quote the file, and the file can hold secrets.
func Parse(f Format, data []byte) ([]Server, error) {
	var entries map[string]any
	switch f {
	case CodexTOML, GrokTOML:
		var doc struct {
			Servers map[string]any `toml:"mcp_servers"`
		}
		if toml.Unmarshal(data, &doc) != nil {
			return nil, errors.New("invalid TOML")
		}
		entries = doc.Servers
	case CodexJSON:
		if json.Unmarshal(data, &entries) != nil {
			return nil, errors.New("invalid JSON")
		}
		if wrapped, ok := entries["mcpServers"].(map[string]any); ok {
			entries = wrapped
		}
	case OpenCodeJSON:
		var doc struct {
			MCP map[string]any `json:"mcp"`
		}
		standard, err := hujson.Standardize(data)
		if err != nil || json.Unmarshal(standard, &doc) != nil {
			return nil, errors.New("invalid JSON")
		}
		entries = map[string]any{}
		for name, e := range doc.MCP {
			if name != "servers" {
				entries[name] = e
			}
		}
		if servers, ok := doc.MCP["servers"].(map[string]any); ok {
			maps.Copy(entries, servers)
		}
	default:
		var doc struct {
			Servers map[string]any `json:"mcpServers"`
		}
		if json.Unmarshal(data, &doc) != nil {
			return nil, errors.New("invalid JSON")
		}
		entries = doc.Servers
	}
	var servers []Server
	for _, name := range slices.Sorted(maps.Keys(entries)) {
		entry, ok := entries[name].(map[string]any)
		if !ok {
			continue
		}
		if s := server(f, name, entry); s.Command != "" || s.URL != "" {
			servers = append(servers, s)
		}
	}
	return servers, nil
}

func server(f Format, name string, e map[string]any) Server {
	s := Server{
		format:  f,
		Name:    name,
		Command: str(e["command"]),
		Args:    strs(e["args"]),
		EnvKeys: keys(e["env"]),
		env:     values(e["env"]),
	}
	kind := str(e["type"])
	if kind == "" {
		kind = str(e["transport"])
	}
	sse := strings.EqualFold(kind, "sse")
	s.cwd = str(e["cwd"])
	switch f {
	case CodexTOML, CodexJSON:
		s.URL = str(e["url"])
		s.HeaderKeys = append(keys(e["http_headers"]), keys(e["env_http_headers"])...)
		s.headers = values(e["http_headers"])
		s.envHeaders = values(e["env_http_headers"])
		if s.bearerVar = str(e["bearer_token_env_var"]); s.bearerVar != "" && !slices.Contains(s.HeaderKeys, "Authorization") {
			s.HeaderKeys = append(s.HeaderKeys, "Authorization")
		}
		sort.Strings(s.HeaderKeys)
		enabled, set := e["enabled"].(bool)
		s.Disabled = set && !enabled
	case OpenCodeJSON:
		command := strs(e["command"])
		if len(command) > 0 {
			s.Command, s.Args = command[0], command[1:]
		}
		s.EnvKeys, s.env = keys(e["environment"]), values(e["environment"])
		s.URL = str(e["url"])
		s.HeaderKeys, s.headers = keys(e["headers"]), values(e["headers"])
		disabled, _ := e["disabled"].(bool)
		enabled, set := e["enabled"].(bool)
		s.Disabled = disabled || set && !enabled
	case GrokTOML:
		if s.Command == "" {
			s.URL = cmp.Or(str(e["url"]), str(e["url_template"]), str(e["urlTemplate"]))
		}
		s.HeaderKeys, s.headers = keys(e["headers"]), values(e["headers"])
		s.bearerVar, s.bearerFile = str(e["bearer_token_env_var"]), str(e["bearer_token_file"])
		if (s.bearerVar != "" || s.bearerFile != "") && !slices.Contains(s.HeaderKeys, "Authorization") {
			s.HeaderKeys = append(s.HeaderKeys, "Authorization")
			sort.Strings(s.HeaderKeys)
		}
		enabled, set := e["enabled"].(bool)
		s.Disabled = set && !enabled
		sse = strings.EqualFold(str(e["type"]), "sse") || strings.HasSuffix(s.URL, "/sse")
	case AntigravityJSON:
		s.URL = cmp.Or(str(e["serverUrl"]), str(e["url"]))
		s.HeaderKeys, s.headers = keys(e["headers"]), values(e["headers"])
		s.Disabled, _ = e["disabled"].(bool)
		sse = false
	default:
		s.URL = str(e["httpUrl"])
		if s.URL == "" {
			s.URL = str(e["url"])
			sse = sse || f == GeminiJSON && s.URL != "" && kind == ""
		}
		if s.URL == "" {
			s.URL = str(e["serverUrl"])
		}
		s.HeaderKeys = keys(e["headers"])
		s.headers = values(e["headers"])
		if f == DevinJSON {
			s.Disabled, _ = e["disabled"].(bool)
		}
	}
	switch {
	case s.Command != "":
		s.Transport = TransportStdio
	case sse:
		s.Transport = TransportSSE
	default:
		s.Transport = TransportStreamableHTTP
	}
	return s
}

// SetRoot sets what a relative working directory resolves against once its
// placeholders are expanded, the plugin's directory for a plugin's server;
// without a root it resolves against the directory agentx runs in, as a
// client resolves it against its own. With inRoot, a server that declares
// no working directory runs in root.
func (s *Server) SetRoot(root string, inRoot bool) {
	s.root, s.inRoot = root, inRoot && root != ""
}

// Expand replaces `${<name>}` for every name in vars in the command, the
// arguments, the environment values and the working directory, for a
// declaration that refers to where its plugin lives.
func (s *Server) Expand(vars map[string]string) {
	var pairs []string
	for k, v := range vars {
		pairs = append(pairs, "${"+k+"}", v)
	}
	r := strings.NewReplacer(pairs...)
	s.Command = r.Replace(s.Command)
	for i, a := range s.Args {
		s.Args[i] = r.Replace(a)
	}
	for k, v := range s.env {
		s.env[k] = r.Replace(v)
	}
	s.cwd = r.Replace(s.cwd)
}

func str(v any) string {
	s, _ := v.(string)
	return s
}

func strs(v any) []string {
	out := []string{}
	if list, ok := v.([]any); ok {
		for _, item := range list {
			if s, ok := item.(string); ok {
				out = append(out, s)
			}
		}
	}
	return out
}

// keys lists the keys of an object, sorted; never nil, so JSON shows [].
func keys(v any) []string {
	m, _ := v.(map[string]any)
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}

// values is the string values of an object by key; a value of another type
// is dropped.
func values(v any) map[string]string {
	m, _ := v.(map[string]any)
	out := map[string]string{}
	for k, val := range m {
		if s, ok := val.(string); ok {
			out[k] = s
		}
	}
	return out
}
