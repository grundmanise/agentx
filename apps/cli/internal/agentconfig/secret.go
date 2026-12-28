package agentconfig

import (
	"net/url"
	"regexp"
	"slices"
	"strings"
	"unicode"
)

// credentialWords make a name that holds one of them a credential's, and
// keyWords do before "key".
var (
	credentialWords = []string{"token", "tokens", "secret", "secrets", "password", "passwd", "passphrase", "credential", "credentials", "authorization", "cookie", "cookies", "bearer", "apikey", "apikeys", "auth"}
	keyWords        = []string{"api", "access", "private", "secret", "signing", "encryption", "license", "client", "ssh", "session", "master", "service", "subscription", "account"}
	// joinedEnds do so at the end of a word too, as in GITHUBTOKEN.
	joinedEnds = []string{"token", "secret", "password", "apikey"}
	// plainEnds end a name that is about a credential and does not hold one.
	plainEnds = []string{"helper", "path", "file", "dir", "command", "var", "url", "uri", "endpoint", "provider", "type", "mode", "method", "name", "refresh", "location", "locations", "store", "scope", "scopes", "strategy", "enabled"}
	// mapEnds end the name of an object whose every value may be one.
	mapEnds = []string{"env", "environment", "header", "headers", "byok"}
)

// credentialText is a text that holds a credential whatever its name: one
// with a well-known prefix, a bearer header, a URL with a password, or a
// webhook whose URL is the credential.
var credentialText = regexp.MustCompile(`(?i)\bbearer\s+[\w.~+/=-]{8,}|\b(sk|pk|rk|tvly)[-_][\w-]{16,}|\bgh[pousr]_\w{20,}|\bgithub_pat_\w{20,}|\bxox[abeprs]-[\w-]{10,}|\bAKIA[0-9A-Z]{16}\b|\bAIza[\w-]{30,}|\beyJ[\w-]{10,}\.[\w-]{10,}|://[^/\s:@]*:[^/\s@]+@|\bhooks\.slack\.com/\w+/\w|\bdiscord(app)?\.com/api/webhooks/\d|\bhooks\.zapier\.com/hooks/\w|\bmcp\.zapier\.com/api/mcp/s/\w`)

// namedValues find a value a text gives a name: in a URL's query or as a
// variable of a command, after a flag, and in a header a command sends. A
// value that starts with $ or { is a reference, and holds nothing itself.
var namedValues = []*regexp.Regexp{
	regexp.MustCompile(`(?:^|[\s"'(?&;])-{0,2}([A-Za-z_][\w.%-]*)=["']?[^\s"'&${]`),
	regexp.MustCompile(`(?:^|[\s"'(])--?([A-Za-z][\w-]*)\s+["']?[^\s"'${-]`),
	regexp.MustCompile(`(?:-H|--header)[\s=]*["']?([A-Za-z][\w-]*):\s*[^\s"'${]`),
}

// userPassword is a user name with a password after the flag curl takes them
// under. The numbers docker takes there, and a URL, are none.
var userPassword = regexp.MustCompile(`(?:^|[\s"'(])(?:-u\s*|--user(?:\s+|=))["']?[^\s"':${]*[^\s"':${\d][^\s"':${]*:[^\s"'${/]`)

// credentialFlag is a command line argument that names a credential or a
// header, and after = holds it.
var credentialFlag = regexp.MustCompile(`^--?([A-Za-z][\w-]*)(=)?`)

// words splits a name written in any case into its lowercase words.
func words(name string) []string {
	var out []string
	var word []rune
	flush := func() {
		if len(word) > 0 {
			out = append(out, strings.ToLower(string(word)))
			word = nil
		}
	}
	runes := []rune(name)
	for i, r := range runes {
		switch {
		case !unicode.IsLetter(r):
			flush()
			continue
		case unicode.IsUpper(r) && i > 0 && (unicode.IsLower(runes[i-1]) || i+1 < len(runes) && unicode.IsLower(runes[i+1])):
			flush()
		}
		word = append(word, r)
	}
	flush()
	return out
}

// credentialName reports whether a value of the name is a credential.
func credentialName(name string) bool {
	w := words(name)
	if len(w) == 0 || slices.Contains(plainEnds, w[len(w)-1]) {
		return false
	}
	for i, word := range w {
		if slices.Contains(credentialWords, word) || slices.ContainsFunc(joinedEnds, func(end string) bool { return strings.HasSuffix(word, end) }) {
			return true
		}
		if (word == "key" || word == "keys") && (len(w) == 1 || i > 0 && slices.Contains(keyWords, w[i-1])) {
			return true
		}
	}
	return false
}

// credentialIn reports whether the text s holds a credential.
func credentialIn(s string) bool {
	if credentialText.MatchString(s) || userPassword.MatchString(s) || serviceKeyIn(s) {
		return true
	}
	for _, named := range namedValues {
		for _, m := range named.FindAllStringSubmatch(s, -1) {
			name, err := url.QueryUnescape(m[1])
			if err != nil {
				name = m[1]
			}
			if credentialName(name) {
				return true
			}
		}
	}
	return false
}

// ServerCredential reports whether the command line or the URL of an MCP
// server holds a credential.
func ServerCredential(command string, args []string, url string) bool {
	line := &Value{Kind: List, Items: []*Value{Text(command), Text(url)}}
	for _, arg := range args {
		line.Items = append(line.Items, Text(arg))
	}
	return holdsCredential([]string{"args"}, line)
}

// secret reports whether v, the value of the option at path, is a credential
// or holds one. In a group whose name is a credential's, such as an
// environment or headers, a name the schema does not list may be anyone's.
func secret(path []string, v *Value, listed bool) bool {
	for i := range path[1:] {
		if group := path[:i+1]; !listed && (credentialMap(group) || credentialName(path[i])) {
			return holdsText(v)
		}
	}
	return holdsCredential(path, v)
}

func credentialMap(path []string) bool {
	name := path[len(path)-1]
	w := words(name)
	return len(w) > 0 && slices.Contains(mapEnds, w[len(w)-1]) ||
		name == "set" && len(path) > 1 && path[len(path)-2] == "shell_environment_policy"
}

// holdsCredential reports whether v, the value at path, is a credential or
// has one in it. A switch or a number under a credential's name is none, but
// every value of an environment or of headers may be.
func holdsCredential(path []string, v *Value) bool {
	name := path[len(path)-1]
	if v.Kind == Scalar {
		s, ok := v.str()
		return ok && s != "" && (credentialName(name) || credentialMap(path) || credentialIn(s))
	}
	if (credentialMap(path) || credentialName(name)) && holdsText(v) {
		return true
	}
	if v.Kind == Object {
		for i, key := range v.Keys {
			if holdsCredential(below(path, key), v.Items[i]) {
				return true
			}
		}
		return false
	}
	named, before := false, ""
	for _, item := range v.Items {
		s, isText := item.str()
		flag := credentialFlag.FindStringSubmatch(s)
		names := flag != nil && (credentialName(flag[1]) || flag[1] == "H" || flag[1] == "header")
		if named && flag == nil && holdsText(item) || names && flag[2] != "" ||
			isText && userPassword.MatchString(before+" "+s) || holdsCredential(below(path, ""), item) {
			return true
		}
		named, before = names, s
	}
	return false
}

// holdsText reports whether v is or holds a text or a number.
func holdsText(v *Value) bool {
	if v.Kind == Scalar {
		t := v.jsonType()
		return t != "boolean" && t != "null" && v.Raw != `""`
	}
	return slices.ContainsFunc(v.Items, holdsText)
}
