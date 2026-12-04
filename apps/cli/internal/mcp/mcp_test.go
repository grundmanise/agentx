package mcp

import (
	"fmt"
	"testing"
)

func TestParseGrokTOML(t *testing.T) {
	t.Parallel()
	servers, err := Parse(GrokTOML, []byte(`[mcp_servers.local]
command = "npx"
args = ["-y", "server"]
url = "https://ignored.example.com/mcp"

[mcp_servers.http]
url = "https://mcp.example.com/mcp"
headers = { "X-Key" = "k" }
bearer_token_file = "~/token"

[mcp_servers.suffix]
url = "https://mcp.example.com/sse"

[mcp_servers.typed]
type = "SSE"
url = "https://mcp.example.com/events"

[mcp_servers.template]
url_template = "https://mcp.example.com/{{session_id}}"
enabled = false

[mcp_servers.camel]
urlTemplate = "https://mcp.example.com/camel"
http_headers = { "X-Codex" = "ignored" }

[mcp_servers.none]
enabled = true
`))
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, s := range servers {
		got = append(got, fmt.Sprintf("%s %s %s%s %v %v", s.Name, s.Transport, s.Command, s.URL, s.HeaderKeys, s.Disabled))
	}
	want := []string{
		"camel streamable-http https://mcp.example.com/camel [] false",
		"http streamable-http https://mcp.example.com/mcp [Authorization X-Key] false",
		"local stdio npx [] false",
		"suffix sse https://mcp.example.com/sse [] false",
		"template streamable-http https://mcp.example.com/{{session_id}} [] true",
		"typed sse https://mcp.example.com/events [] false",
	}
	if fmt.Sprint(got) != fmt.Sprint(want) {
		t.Errorf("servers =\n%v\nwant\n%v", got, want)
	}
}
