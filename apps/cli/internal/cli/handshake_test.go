package cli

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"
)

// webServer is a streamable-http MCP endpoint: it refuses a request without
// the declared header value, assigns a session id that must be echoed, and
// answers tools/list as an event stream that opens with a comment, an event
// without data and a notification before the response.
func webServer(t *testing.T) *httptest.Server {
	t.Helper()
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Key") != "secret-hand-header-value" && r.Header.Get("Authorization") != "Bearer secret-hand-bearer-value" {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		if r.Method == http.MethodDelete {
			return
		}
		var m struct {
			ID     json.RawMessage `json:"id"`
			Method string          `json:"method"`
		}
		if err := json.NewDecoder(r.Body).Decode(&m); err != nil {
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		if m.Method != "initialize" && (r.Header.Get("Mcp-Session-Id") != "session-1" || r.Header.Get("MCP-Protocol-Version") != "2025-11-25") {
			http.Error(w, "no session", http.StatusBadRequest)
			return
		}
		switch m.Method {
		case "initialize":
			w.Header().Set("Mcp-Session-Id", "session-1")
			w.Header().Set("Content-Type", "application/json")
			fmt.Fprintf(w, `{"jsonrpc":"2.0","id":%s,"result":{"protocolVersion":"2025-11-25","capabilities":{"tools":{}},"serverInfo":{"name":"web","version":"0"}}}`, m.ID)
		case "notifications/initialized":
			w.WriteHeader(http.StatusAccepted)
		case "tools/list":
			w.Header().Set("Content-Type", "text/event-stream")
			fmt.Fprintf(w, ": keep-alive\n\nid: 1\ndata:\n\nid: 2\ndata: {\"jsonrpc\":\"2.0\",\"method\":\"notifications/message\",\"params\":{\"level\":\"info\",\"data\":\"listing\"}}\n\nevent: message\r\nid: 3\r\ndata: {\"jsonrpc\":\"2.0\",\"id\":%s,\r\ndata: \"result\":{\"tools\":[{\"name\":\"search\",\"description\":\"Search the web\",\"inputSchema\":{\"type\":\"object\"}}]}}\r\n\r\n", m.ID)
		default:
			w.Header().Set("Content-Type", "application/json")
			fmt.Fprintf(w, `{"jsonrpc":"2.0","id":%s,"error":{"code":-32601,"message":"method not found"}}`, m.ID)
		}
	}))
	t.Cleanup(ts.Close)
	return ts
}

// handshakeFixture declares the fixture server twice with the same command
// line and different environments, a server for each failure of a local
// server, the web endpoint, and the web endpoint without its header. Two
// servers take the whole budget: hang never answers, and linger leaves a
// child holding stdout open past the deadline. How each remote transport
// succeeds and fails, the mcp package's TestHandshakeOverHTTP drives.
func handshakeFixture(web string) fixture {
	return fixture{
		dirs: []string{".claude", ".cursor"},
		files: map[string]string{
			".claude.json": fmt.Sprintf(`{"mcpServers": {
  "fix": {"command": %[1]q, "args": [], "env": {"SECRET_TOKEN": "secret-hand-env-value"}},
  "hang": {"command": %[1]q, "args": ["--hang"]},
  "exit": {"command": %[1]q, "args": ["--exit"]},
  "linger": {"command": %[1]q, "args": ["--linger"]},
  "missing": {"command": "$HOME/nowhere/mcpserver"}}}`, mcpServer),
			".cursor/mcp.json": fmt.Sprintf(`{"mcpServers": {
  "fix": {"command": %q, "args": [], "env": {"MCPSERVER_VARIANT": "b", "SECRET_TOKEN": "secret-hand-env-value"}},
  "web": {"url": %q, "headers": {"X-Key": "secret-hand-header-value"}},
  "locked": {"url": %q}}}`, mcpServer, web, web+"/locked"),
		},
	}
}

// serverNodes groups the server nodes of an inventory by name.
func serverNodes(inventory jsonEvent) map[string][]map[string]any {
	nodes := map[string][]map[string]any{}
	for _, s := range inventory["mcp_servers"].([]any) {
		node := s.(map[string]any)
		nodes[node["name"].(string)] = append(nodes[node["name"].(string)], node)
	}
	return nodes
}

// declaration is one occurrence of a server node, by the name it is
// declared under.
type declaration struct {
	node, occurrence map[string]any
}

// serverDeclarations lists every server occurrence of an inventory by its name.
func serverDeclarations(inventory jsonEvent) map[string][]declaration {
	out := map[string][]declaration{}
	for _, s := range inventory["mcp_servers"].([]any) {
		node := s.(map[string]any)
		for _, o := range node["occurrences"].([]any) {
			occ := o.(map[string]any)
			out[occ["name"].(string)] = append(out[occ["name"].(string)], declaration{node, occ})
		}
	}
	return out
}

// versions are the versions of a server node.
func versions(node map[string]any) []map[string]any {
	var out []map[string]any
	list, _ := node["versions"].([]any)
	for _, v := range list {
		out = append(out, v.(map[string]any))
	}
	return out
}

// version is the version a declaration answered with, empty when none.
func (d declaration) version() map[string]any {
	for _, v := range versions(d.node) {
		if v["signature"] == d.occurrence["signature"] {
			return v
		}
	}
	return map[string]any{}
}

// tools lists "kind name" for a version's tools, and their ids by name.
func tools(node map[string]any) (rows []string, ids map[string]string) {
	ids = map[string]string{}
	list, _ := node["tools"].([]any)
	for _, item := range list {
		tool := item.(map[string]any)
		rows = append(rows, tool["kind"].(string)+" "+tool["name"].(string))
		ids[tool["name"].(string)] = tool["id"].(string)
	}
	return rows, ids
}

// toolNamed is the tool of a version with that name.
func toolNamed(node map[string]any, name string) map[string]any {
	list, _ := node["tools"].([]any)
	for _, item := range list {
		if tool := item.(map[string]any); tool["name"] == name {
			return tool
		}
	}
	return nil
}

func TestScanHandshake(t *testing.T) {
	t.Parallel()
	if mcpServerErr != nil {
		t.Skip(mcpServerErr)
	}
	h := newHarness(t)
	f := handshakeFixture(webServer(t).URL)
	h.build(t, f)
	// The budget the servers that never answer run out, with room for the
	// others under a loaded machine.
	h.env["AGENTX_HANDSHAKE_TIMEOUT"] = "1s"
	if err := os.WriteFile(filepath.Join(h.agentx, "handshakes.json"), []byte("{"), 0o644); err != nil {
		t.Fatal(err)
	}
	// Neither output mode prints a value from the declarations, and the
	// fixture server echoes its whole environment to stderr.
	equal(t, "secrets in fixture", len(secrets(f)), 3)
	noSecret := func(args []string, out outcome) {
		t.Helper()
		for _, secret := range secrets(f) {
			if strings.Contains(out.stdout, secret) || strings.Contains(out.stderr, secret) {
				t.Errorf("%v printed %q", args, secret)
			}
		}
	}

	start := time.Now()
	args := []string{"--json", "scan", "--handshake"}
	out := h.run(args...)
	if elapsed := time.Since(start); elapsed > 8*time.Second {
		t.Errorf("scan took %s, want the hanging server cut off after 1s", elapsed)
	}
	equal(t, "exit", out.exit, 0)
	noSecret(args, out)
	events := h.events(out.stdout)
	if got, want := h.types(events), []string{"inventory", "result"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("event types = %v, want %v", got, want)
	}
	inventory := events[0]
	nodes := serverNodes(inventory)
	hex64 := regexp.MustCompile(`^[0-9a-f]{64}$`)

	// The same command line with different environments: one server, one
	// node, whose two declarations each name the version they answered with.
	fix := nodes["fix"]
	equal(t, "fix nodes", len(fix), 1)
	fixVersions := versions(fix[0])
	equal(t, "fix versions", len(fixVersions), 2)
	if fixVersions[0]["signature"] == fixVersions[1]["signature"] {
		t.Errorf("the two variants share a signature: %v", fixVersions)
	}
	var variantA, variantB map[string]any
	var occurrenceA, occurrenceB string
	for _, d := range serverDeclarations(inventory)["fix"] {
		equal(t, "fix handshake", d.occurrence["handshake"], true)
		v := d.version()
		if !hex64.MatchString(fmt.Sprint(v["signature"])) {
			t.Errorf("fix signature = %v, want 64 hex characters", v["signature"])
		}
		if _, err := time.Parse(time.RFC3339, fmt.Sprint(v["signature_at"])); err != nil {
			t.Errorf("fix signature_at = %v: %v", v["signature_at"], err)
		}
		rows, _ := tools(v)
		if want := []string{"prompt summarize", "resource notes", "tool add", "tool echo"}; !reflect.DeepEqual(rows, want) {
			t.Errorf("fix tools = %v, want %v", rows, want)
		}
		if d.occurrence["configuration"] == "cursor" {
			variantB, occurrenceB = v, d.occurrence["id"].(string)
		} else {
			variantA, occurrenceA = v, d.occurrence["id"].(string)
		}
	}
	if variantA == nil || variantB == nil || variantA["signature"] == variantB["signature"] {
		t.Fatalf("want one declaration per variant, each with its own version: %v", fix[0])
	}
	// A tool is one identity across its versions: the echo tool's
	// description differs between the variants, so its hash does, while its
	// id and its schemas' hash do not.
	_, idsA := tools(variantA)
	_, idsB := tools(variantB)
	equal(t, "add tool id", idsA["add"], idsB["add"])
	equal(t, "echo tool id", idsA["echo"], idsB["echo"])
	echoA, echoB := toolNamed(variantA, "echo"), toolNamed(variantB, "echo")
	if echoA["hash"] == echoB["hash"] {
		t.Errorf("the echo tool has one hash in both variants: %v", echoA["hash"])
	}
	equal(t, "echo schema_hash", echoA["schema_hash"], echoB["schema_hash"])
	for _, field := range []string{"hash", "schema_hash"} {
		if !hex64.MatchString(fmt.Sprint(echoA[field])) {
			t.Errorf("echo %s = %v, want 64 hex characters", field, echoA[field])
		}
	}
	equal(t, "echo output_schema", fmt.Sprint(echoA["output_schema"]), "map[properties:map[text:map[type:string]] type:object]")
	add := toolNamed(variantA, "add")
	if _, ok := add["output_schema"]; ok {
		t.Errorf("add carries an output_schema it never declared: %v", add)
	}
	equal(t, "add required", fmt.Sprint(add["input_schema"].(map[string]any)["required"]), "[a b]")
	equal(t, "resource uri", toolNamed(variantA, "notes")["uri"], "file:///notes.md")
	if _, ok := toolNamed(variantA, "summarize")["uri"]; ok {
		t.Errorf("a prompt carries a uri: %v", toolNamed(variantA, "summarize"))
	}

	web := nodes["web"][0]
	webVersion := serverDeclarations(inventory)["web"][0].version()
	if rows, _ := tools(webVersion); !reflect.DeepEqual(rows, []string{"tool search"}) {
		t.Errorf("web tools = %v", rows)
	}
	equal(t, "web handshake", web["occurrences"].([]any)[0].(map[string]any)["handshake"], true)

	for _, name := range []string{"hang", "linger", "exit", "missing"} {
		node := nodes[name][0]
		equal(t, name+" signature", node["occurrences"].([]any)[0].(map[string]any)["signature"], "none")
		equal(t, name+" handshake", node["occurrences"].([]any)[0].(map[string]any)["handshake"], false)
		equal(t, name+" versions", len(versions(node)), 0)
	}
	// Why each one failed, with a hint, for a consumer of the inventory.
	for name, reason := range map[string]string{"hang": "timeout", "linger": "timeout", "exit": "failed", "missing": "not_found", "locked": "unauthorized"} {
		node := nodes[name][0]
		equal(t, name+" signature", node["occurrences"].([]any)[0].(map[string]any)["signature"], "none")
		failure, _ := node["occurrences"].([]any)[0].(map[string]any)["handshake_error"].(map[string]any)
		equal(t, name+" reason", failure["reason"], reason)
		for _, field := range []string{"message", "hint"} {
			if text, _ := failure[field].(string); text == "" {
				t.Errorf("%s handshake_error has no %s: %v", name, field, failure)
			}
		}
	}
	equal(t, "locked message", nodes["locked"][0]["occurrences"].([]any)[0].(map[string]any)["handshake_error"].(map[string]any)["message"], "initialize: HTTP 401 Unauthorized")
	if _, ok := web["occurrences"].([]any)[0].(map[string]any)["handshake_error"]; ok {
		t.Errorf("web carries a handshake_error: %v", web)
	}
	warnings := fmt.Sprint(inventory["warnings"])
	for _, want := range []string{
		"~/.claude.json: server hang: timed out after 1s",
		"~/.claude.json: server linger: timed out after 1s",
		"~/.claude.json: server exit: ",
		"the server exited",
		"~/.claude.json: server missing: fork/exec ~/nowhere/mcpserver: no such file or directory",
		"~/.cursor/mcp.json: server locked: initialize: HTTP 401 Unauthorized",
		"handshakes.json: not a handshakes file, ignored",
	} {
		contains(t, "warnings", h.portable(warnings), want)
	}
	equal(t, "warnings", len(inventory["warnings"].([]any)), 6)

	// The handshakes file, corrupt before, now keeps the last signature per
	// declaration that answered and why the handshake of each other one
	// failed; it is derived state, so no version bump.
	stored := map[string]map[string]any{}
	b, err := os.ReadFile(filepath.Join(h.agentx, "handshakes.json"))
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(b, &stored); err != nil {
		t.Fatal(err)
	}
	equal(t, "stored declarations", len(stored), 8)
	locked := nodes["locked"][0]["occurrences"].([]any)[0].(map[string]any)
	equal(t, "locked stored", fmt.Sprint(stored[locked["id"].(string)]), "map[error:map[message:initialize: HTTP 401 Unauthorized reason:unauthorized] tools:[]]")
	equal(t, "stored signature a", stored[occurrenceA]["signature"], variantA["signature"])
	entry := stored[occurrenceB]
	equal(t, "stored signature b", entry["signature"], variantB["signature"])
	equal(t, "stored tools", len(entry["tools"].([]any)), 4)
	if _, err := time.Parse(time.RFC3339, entry["at"].(string)); err != nil {
		t.Errorf("stored at = %v: %v", entry["at"], err)
	}
	equal(t, "web stored", stored[web["occurrences"].([]any)[0].(map[string]any)["id"].(string)]["signature"], webVersion["signature"])
	if _, err := os.Stat(filepath.Join(h.agentx, "version")); !os.IsNotExist(err) {
		t.Errorf("the handshake bumped the version file: %v", err)
	}

	// A plain scan reuses what is stored: each declaration keeps the
	// version it answered with or why its handshake failed, the node keeps
	// its id, and no occurrence claims a handshake.
	after := h.inventory(t)
	equal(t, "warnings after", len(after["warnings"].([]any)), 0)
	plain := serverNodes(after)
	equal(t, "locked handshake_error after", fmt.Sprint(plain["locked"][0]["occurrences"].([]any)[0].(map[string]any)["handshake_error"]), fmt.Sprint(locked["handshake_error"]))
	equal(t, "fix nodes after", len(plain["fix"]), 1)
	equal(t, "fix physical_id after", plain["fix"][0]["physical_id"], fix[0]["physical_id"])
	plainFix := versions(plain["fix"][0])
	equal(t, "fix versions after", len(plainFix), 2)
	equal(t, "fix occurrences after", len(plain["fix"][0]["occurrences"].([]any)), 2)
	for _, d := range serverDeclarations(after)["fix"] {
		equal(t, "fix handshake after", d.occurrence["handshake"], false)
		want := variantA
		if d.occurrence["configuration"] == "cursor" {
			want = variantB
		}
		v := d.version()
		equal(t, "fix signature after", v["signature"], want["signature"])
		equal(t, "fix signature_at after", v["signature_at"], want["signature_at"])
		if rows, _ := tools(v); len(rows) != 4 {
			t.Errorf("fix tools after = %v", rows)
		}
	}
	equal(t, "web signature after", versions(plain["web"][0])[0]["signature"], webVersion["signature"])
	equal(t, "hang versions after", len(versions(plain["hang"][0])), 0)

	// A snapshot keeps what compares a server's tools across machines: the
	// server's logical id and each tool's id and hashes, as the inventory
	// has them.
	equal(t, "export exit", h.run("--json", "snapshot", "save").exit, 0)
	var snapFix map[string]any
	for _, s := range h.readExportFile(h.snapshotPath(defaultSnapshot))["mcp_servers"].([]any) {
		if srv := s.(map[string]any); srv["name"] == "fix" {
			snapFix = srv
		}
	}
	equal(t, "snapshot logical_id", snapFix["logical_id"], plain["fix"][0]["logical_id"])
	snapVersions := versions(snapFix)
	equal(t, "snapshot versions", len(snapVersions), 2)
	var snapB map[string]any
	for _, v := range snapVersions {
		if v["signature"] == variantB["signature"] {
			snapB = v
		}
	}
	if snapB == nil {
		t.Fatalf("the snapshot has no version %v: %v", variantB["signature"], snapVersions)
	}
	signatures := map[any]bool{}
	for _, o := range snapFix["occurrences"].([]any) {
		signatures[o.(map[string]any)["signature"]] = true
	}
	equal(t, "snapshot occurrence signatures", len(signatures), 2)
	echo := toolNamed(snapB, "echo")
	equal(t, "snapshot echo id", echo["id"], idsB["echo"])
	equal(t, "snapshot echo hash", echo["hash"], echoB["hash"])
	equal(t, "snapshot echo schema_hash", echo["schema_hash"], echoA["schema_hash"])

	// A file an earlier agentx wrote keeps one entry per logical server:
	// every declaration of it with no entry of its own takes that one.
	legacy, err := json.Marshal(map[string]any{fix[0]["logical_id"].(string): entry})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(h.agentx, "handshakes.json"), legacy, 0o644); err != nil {
		t.Fatal(err)
	}
	for _, d := range serverDeclarations(h.inventory(t))["fix"] {
		equal(t, "fix signature from an earlier file", d.occurrence["signature"], variantB["signature"])
	}

	// A handshake that fails keeps the version the declaration last answered
	// with and says why it failed, in every scan until it answers again.
	h.env["AGENTX_HANDSHAKE_TIMEOUT"] = "1ns"
	equal(t, "exit of a handshake out of time", h.run("--json", "scan", "--handshake").exit, 0)
	for _, d := range serverDeclarations(h.inventory(t))["fix"] {
		equal(t, "fix signature after a handshake that failed", d.occurrence["signature"], variantB["signature"])
		failure, _ := d.occurrence["handshake_error"].(map[string]any)
		equal(t, "fix reason after a handshake that failed", failure["reason"], "timeout")
	}
	h.env["AGENTX_HANDSHAKE_TIMEOUT"] = "1s"

	// The text output of a handshake, which prints no secret either.
	args = []string{"scan", "--handshake"}
	out = h.run(args...)
	equal(t, "exit", out.exit, 0)
	noSecret(args, out)
	contains(t, "stdout", out.stdout, "4 tools")
	contains(t, "stdout", out.stdout, "1 tool\n")
	contains(t, "stderr", h.portable(out.stderr), "warning: ~/.claude.json: server hang: timed out after 1s")
	contains(t, "stdout", out.stdout, "needs sign-in\n")
	contains(t, "stdout", out.stdout, "timed out\n")
	contains(t, "stderr", out.stderr, "hint: needs sign-in: the server wants a sign-in")
	equal(t, "timeout hints", strings.Count(out.stderr, "hint: timed out: "), 1)
	for _, d := range serverDeclarations(h.inventory(t))["fix"] {
		equal(t, "fix handshake_error once it answered again", d.occurrence["handshake_error"], nil)
	}

	// A plain scan says why the last handshake failed on the server's row,
	// and prints no hint for it.
	out = h.run("scan")
	contains(t, "stdout of a plain scan", out.stdout, "needs sign-in\n")
	equal(t, "hints of a plain scan", strings.Count(out.stderr, "hint: "), 0)

	h.env["AGENTX_HANDSHAKE_TIMEOUT"] = "soon"
	out = h.run("--json", "scan", "--handshake")
	equal(t, "exit", out.exit, 1)
	equal(t, "error.code", h.events(out.stdout)[0]["code"], "usage")
}

// A declaration is handshaken as its client would run it: in its working
// directory, with the bearer token Codex takes from the environment and the
// one the Grok Build CLI reads from a file, with
// its placeholders expanded in the client's syntax, and not at all when the
// client has it turned off.
func TestScanHandshakeDeclarations(t *testing.T) {
	t.Parallel()
	if mcpServerErr != nil {
		t.Skip(mcpServerErr)
	}
	h := newHarness(t)
	web := webServer(t).URL
	h.build(t, fixture{
		dirs: []string{".claude", ".codex", ".cursor", ".gemini", ".config/devin", ".copilot", ".config/opencode", ".grok"},
		files: map[string]string{
			// Claude Code: a variable, a default, a credential variable a
			// remote header never receives, and a local command.
			".claude.json": fmt.Sprintf(`{"mcpServers": {
  "claude-key": {"type": "http", "url": "${AGENTX_TEST_WEB}", "headers": {"X-Key": "${AGENTX_TEST_KEY}"}},
  "claude-default": {"type": "http", "url": %[1]q, "headers": {"X-Key": "${AGENTX_TEST_NONE:-secret-hand-header-value}"}},
  "claude-credential": {"type": "http", "url": %[2]q, "headers": {"X-Key": "${ANTHROPIC_API_KEY}"}},
  "claude-local": {"command": "${AGENTX_TEST_BIN}", "args": ["--variant", "${AGENTX_TEST_NONE:-b}"]}}}`, web+"/default", web+"/credential"),
			".cursor/mcp.json": fmt.Sprintf(`{"mcpServers": {
  "cursor-key": {"url": %q, "headers": {"X-Key": "${env:AGENTX_TEST_KEY}"}},
  "cursor-local": {"command": "${userHome}${/}bin${/}mcpserver"}}}`, web+"/cursor"),
			// Gemini CLI: $VAR, and servers turned off by settings or by
			// `gemini mcp disable`, which records the lowercased name.
			".gemini/settings.json": fmt.Sprintf(`{"mcp": {"excluded": ["gemini-excluded"]}, "mcpServers": {
  "gemini-key": {"httpUrl": %q, "headers": {"X-Key": "$AGENTX_TEST_KEY"}},
  "gemini-excluded": {"command": %[2]q, "args": ["--exit"]},
  "Gemini-Toggled": {"command": %[2]q, "args": ["--linger"]}}}`, web+"/gemini", mcpServer),
			".gemini/mcp-server-enablement.json": `{"gemini-toggled": {"enabled": false}}`,
			// Devin: ${env:NAME}, ${file:/path} and disabled.
			".config/devin/mcp_config.json": fmt.Sprintf(`{"mcpServers": {
  "devin-env": {"url": %q, "headers": {"X-Key": "${env:AGENTX_TEST_KEY}"}},
  "devin-off": {"command": %q, "args": ["--hang", "--exit"], "disabled": true}}}`, web+"/devin-env", mcpServer),
			// Windsurf's file, which Devin still reads.
			".codeium/windsurf/mcp_config.json": fmt.Sprintf(`{"mcpServers": {
  "devin-file": {"serverUrl": %q, "headers": {"X-Key": "${file:$HOME/key.txt}"}}}}`, web+"/devin-file"),
			"key.txt": "secret-hand-header-value\n",
			// Copilot CLI: ${VAR}, ~ in cwd, and /mcp disable.
			".copilot/mcp-config.json": fmt.Sprintf(`{"mcpServers": {
  "copilot-key": {"type": "http", "url": %q, "headers": {"X-Key": "${AGENTX_TEST_KEY}"}},
  "copilot-home": {"command": "./mcpserver", "args": ["--variant", "b"], "cwd": "~/bin"},
  "copilot-off": {"command": %q, "args": ["--hang", "--exit"]}}}`, web+"/copilot", mcpServer),
			".copilot/settings.json": `{"disabledMcpServers": ["copilot-off"]}`,
			// OpenCode: {env:NAME}, {file:path} relative to its configuration,
			// ~ in cwd, and disabled.
			".config/opencode/opencode.json": fmt.Sprintf(`{"mcp": {"servers": {
  "opencode-env": {"type": "remote", "url": %q, "headers": {"X-Key": "{env:AGENTX_TEST_KEY}"}},
  "opencode-file": {"type": "remote", "url": %q, "headers": {"X-Key": "{file:key.txt}"}},
  "opencode-home": {"type": "local", "command": ["./mcpserver", "--variant", "b"], "cwd": "~/bin"},
  "opencode-off": {"type": "local", "command": [%q, "--hang", "--exit"], "disabled": true}}}}`, web+"/opencode-env", web+"/opencode-file", mcpServer),
			".config/opencode/key.txt": "secret-hand-header-value\n",
			// Grok Build CLI: $VAR, ${VAR:-default}, a bearer token file under
			// ~/, and servers turned off by enabled = false or
			// disabled_mcp_servers.
			".grok/config.toml": fmt.Sprintf(`disabled_mcp_servers = ["grok-listed"]

[mcp_servers.grok-key]
url = %[1]q
headers = { "X-Key" = "$AGENTX_TEST_KEY" }

[mcp_servers.grok-file]
url = %[2]q
bearer_token_file = "~/grok-token"

[mcp_servers.grok-local]
command = "${AGENTX_TEST_BIN}"
args = ["--variant", "${AGENTX_TEST_NONE:-b}"]

[mcp_servers.grok-off]
command = %[3]q
args = ["--hang", "--exit"]
enabled = false

[mcp_servers.grok-listed]
command = %[3]q
args = ["--hang", "--exit"]
`, web+"/grok-key", web+"/grok-file", mcpServer),
			"grok-token": "secret-hand-bearer-value\n",
			".codex/config.toml": fmt.Sprintf(`[mcp_servers.bearer]
url = %[1]q
bearer_token_env_var = "AGENTX_TEST_BEARER"

[mcp_servers.unset]
url = %[1]q
bearer_token_env_var = "AGENTX_TEST_UNSET"

[mcp_servers.there]
command = "./mcpserver"
cwd = "$HOME/bin"

[mcp_servers.off]
command = %[2]q
args = ["--variant", "b"]
enabled = false

[plugins."quiet@team"]
enabled = false
`, web, mcpServer),
			".codex/plugins/cache/team/quiet/1.0.0/.mcp.json": fmt.Sprintf(`{"mcpServers": {"quiet": {"command": %q, "args": ["--hang"]}}}`, mcpServer),
			// A relative cwd resolves against the plugin; an Agent Plugins
			// server without one runs in the plugin.
			".codex/plugins/cache/team/tools/1.0.0/.mcp.json":   `{"mcpServers": {"here": {"command": "./mcpserver", "args": ["--variant", "a"], "cwd": "bin"}}}`,
			".codex/plugins/cache/team/agent/1.0.0/plugin.json": `{"$schema": "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json", "name": "agent", "version": "1.0.0"}`,
			".codex/plugins/cache/team/agent/1.0.0/mcp.json":    `{"mcpServers": {"inside": {"command": "./bin/mcpserver"}}}`,
		},
	})
	for _, dir := range []string{"bin", ".codex/plugins/cache/team/tools/1.0.0/bin", ".codex/plugins/cache/team/agent/1.0.0/bin"} {
		if err := os.MkdirAll(filepath.Join(h.home, dir), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.Symlink(mcpServer, filepath.Join(h.home, dir, "mcpserver")); err != nil {
			t.Fatal(err)
		}
	}
	h.env["AGENTX_TEST_BEARER"] = "secret-hand-bearer-value"
	h.env["AGENTX_TEST_WEB"] = web
	h.env["AGENTX_TEST_KEY"] = "secret-hand-header-value"
	h.env["ANTHROPIC_API_KEY"] = "secret-hand-header-value"
	h.env["AGENTX_TEST_BIN"] = mcpServer

	inventory := h.inventory(t, "--handshake")
	decls := serverDeclarations(inventory)
	// The Grok Build CLI reads ~/.cursor/mcp.json too, without Cursor's
	// placeholders.
	for _, name := range []string{"cursor-key", "cursor-local"} {
		var byClient []string
		for _, d := range decls[name] {
			byClient = append(byClient, d.occurrence["configuration"].(string))
		}
		slices.Sort(byClient)
		equal(t, name+" configurations", fmt.Sprint(byClient), "[cursor grok]")
		decls[name] = slices.DeleteFunc(decls[name], func(d declaration) bool { return d.occurrence["configuration"] == "grok" })
	}
	occurrence := func(name string) map[string]any {
		t.Helper()
		equal(t, name+" declarations", len(decls[name]), 1)
		return decls[name][0].occurrence
	}
	for name, want := range map[string]string{
		"bearer": "tool search", "there": "tool add", "here": "tool add", "inside": "tool add",
		"claude-key": "tool search", "claude-default": "tool search", "claude-local": "tool add",
		"cursor-key": "tool search", "cursor-local": "tool add",
		"gemini-key": "tool search", "devin-env": "tool search", "devin-file": "tool search",
		"copilot-key": "tool search", "copilot-home": "tool add",
		"opencode-env": "tool search", "opencode-file": "tool search", "opencode-home": "tool add",
		"grok-key": "tool search", "grok-file": "tool search", "grok-local": "tool add",
	} {
		equal(t, name+" handshake", occurrence(name)["handshake"], true)
		if rows, _ := tools(decls[name][0].version()); len(rows) == 0 || !slices.Contains(rows, want) {
			t.Errorf("%s tools = %v, want %s among them", name, rows, want)
		}
	}
	equal(t, "bearer header keys", fmt.Sprint(occurrence("bearer")["header_keys"]), "[Authorization]")
	equal(t, "grok-file header keys", fmt.Sprint(occurrence("grok-file")["header_keys"]), "[Authorization]")
	// The inventory records the declaration as written, never an expansion.
	equal(t, "claude-key url", occurrence("claude-key")["url"], "${AGENTX_TEST_WEB}")
	equal(t, "claude-local command", occurrence("claude-local")["command"], "${AGENTX_TEST_BIN}")
	credential, _ := occurrence("claude-credential")["handshake_error"].(map[string]any)
	equal(t, "claude-credential reason", credential["reason"], "unauthorized")

	failure, _ := occurrence("unset")["handshake_error"].(map[string]any)
	equal(t, "unset reason", failure["reason"], "unauthorized")
	contains(t, "unset hint", fmt.Sprint(failure["hint"]), "set AGENTX_TEST_UNSET in the environment agentx runs in")

	// Turned off, by its own declaration or with its plugin: never started,
	// no warning, no failure.
	for _, name := range []string{"off", "quiet", "gemini-excluded", "Gemini-Toggled", "copilot-off", "devin-off", "opencode-off", "grok-off", "grok-listed"} {
		occ := occurrence(name)
		equal(t, name+" enabled", occ["enabled"], false)
		equal(t, name+" handshake", occ["handshake"], false)
		if _, ok := occ["handshake_error"]; ok {
			t.Errorf("%s carries a handshake_error: %v", name, occ)
		}
	}
	warnings := fmt.Sprint(inventory["warnings"])
	equal(t, "warnings", len(inventory["warnings"].([]any)), 4)
	contains(t, "warnings", warnings, "server unset: initialize: HTTP 401 Unauthorized")
	contains(t, "warnings", warnings, "server claude-credential: initialize: HTTP 401 Unauthorized")
	contains(t, "warnings", warnings, "server cursor-key: initialize: HTTP 401 Unauthorized")
	contains(t, "warnings", warnings, "server cursor-local: fork/exec ${userHome}${/}bin${/}mcpserver")

	// --verbose names what was withheld, never its value.
	out := h.run("--verbose", "scan", "--handshake")
	contains(t, "stderr", h.portable(out.stderr), "debug: ~/.claude.json: server claude-credential: ANTHROPIC_API_KEY left empty in the URL and headers")
	for _, secret := range []string{"secret-hand-header-value", "secret-hand-bearer-value"} {
		if strings.Contains(out.stdout+out.stderr, secret) {
			t.Errorf("--verbose printed %q", secret)
		}
	}
}
