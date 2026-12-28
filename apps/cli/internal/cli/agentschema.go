package cli

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"time"

	"github.com/grundmanise/agentx/apps/cli/internal/agentconfig"
	"github.com/grundmanise/agentx/apps/cli/internal/agenthistory"
	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
	"github.com/grundmanise/agentx/apps/cli/internal/proc"
)

const (
	// schemasWait is how long the schemas of all agents may take to arrive.
	schemasWait = time.Minute
	// versionWait is how long an agent may take to print its version.
	versionWait = 10 * time.Second

	maxSchemaBytes = 8 << 20
)

// schemaSite is where a test serves the schemas, each at the path its maker
// has it at; empty for the makers' own sites.
var schemaSite = ""

// schemasJob is the serve child's fetch of the schemas of the detected
// agents, run once at start. An agent whose schema cannot be fetched keeps
// the copy there is.
func (inv *invocation) schemasJob(ctx context.Context) func() {
	_ = inv.fetchSchemas(ctx, inv.knownAgents())
	return nil
}

// fetchSchemas brings the machine's copies of the agents' schemas up to
// date with the versions installed here. It goes on past one that fails,
// and returns the first failure.
func (inv *invocation) fetchSchemas(ctx context.Context, agents []agentconfig.Agent) error {
	fetching, stop := context.WithTimeout(ctx, schemasWait)
	defer stop()
	var failed error
	fetched := map[string]agentconfig.Schema{}
	for _, a := range agents {
		s, err := inv.fetchSchema(fetching, a)
		if err != nil && failed == nil {
			failed = err
		}
		if len(s.Doc) > 0 {
			fetched[a.ID] = s
		}
	}
	if len(fetched) == 0 {
		return failed
	}
	// The histories first take in what changed by the options known so far,
	// and then the same files as the new ones read them, which is no change.
	if err := inv.followAgents(ctx); err != nil {
		return mutationFailure(err)
	}
	err := home.Mutate(ctx, inv.dirs.Home, inv.refs(ctx), func() error {
		for _, a := range agents {
			if s, ok := fetched[a.ID]; ok {
				if err := a.SaveSchema(s); err != nil {
					return err
				}
			}
		}
		return inv.recordChanges(inv.knownAgents(), agenthistory.Outside)
	})
	if err != nil {
		return mutationFailure(err)
	}
	return failed
}

// fetchSchema is the schema of the agent's installed version, the zero
// Schema when the machine has it already or the maker publishes none.
func (inv *invocation) fetchSchema(ctx context.Context, a agentconfig.Agent) (agentconfig.Schema, error) {
	version := inv.programVersion(ctx, a.SchemaProgram())
	from, held := a.SchemaURL(version), a.Schema()
	if from == "" || version != "" && held.URL == from {
		return agentconfig.Schema{}, nil
	}
	at := from
	if schemaSite != "" {
		u, err := url.Parse(from)
		if err != nil {
			return agentconfig.Schema{}, err
		}
		at = schemaSite + u.Path
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, at, nil)
	if err != nil {
		return agentconfig.Schema{}, err
	}
	req.Header.Set("User-Agent", "agentx/"+cliVersion)
	if held.URL == from && held.ETag != "" {
		req.Header.Set("If-None-Match", held.ETag)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return agentconfig.Schema{}, fail(exitSource, fmt.Sprintf("cannot fetch the options of %s: %v", a.ID, err), "")
	}
	if resp.StatusCode != http.StatusOK {
		resp.Body.Close()
		if resp.StatusCode == http.StatusNotModified {
			return agentconfig.Schema{}, nil
		}
		return agentconfig.Schema{}, fail(exitSource, fmt.Sprintf("cannot fetch the options of %s: %s answered %s", a.ID, from, resp.Status), "")
	}
	b, err := readAll(resp, maxSchemaBytes)
	if err != nil {
		return agentconfig.Schema{}, err
	}
	return agentconfig.Schema{URL: from, ETag: resp.Header.Get("ETag"), Doc: b}, nil
}

var versionNumber = regexp.MustCompile(`\b\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?`)

// programVersion is the version the program on the user's PATH prints, ""
// when there is none or it says none.
func (inv *invocation) programVersion(ctx context.Context, name string) string {
	path := ""
	if name != "" {
		path = gitx.FindProgram(inv.env, name)
	}
	if path == "" {
		return ""
	}
	env := make([]string, 0, len(inv.env))
	for k, v := range inv.env {
		env = append(env, k+"="+v)
	}
	version := ""
	_, _ = proc.Run(ctx, proc.Command{Path: path, Args: []string{"--version"}, Env: env, Deadline: versionWait}, func(stream string, text []byte) {
		if stream == proc.Stdout && version == "" {
			version = versionNumber.FindString(string(text))
		}
	})
	return version
}
