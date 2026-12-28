package agentconfig

import (
	"errors"
	"regexp"
	"slices"
	"strings"
	"unicode"
)

// Hidden stands for a value that holds a credential wherever the file's
// values are shown. Written back in its place it keeps the file's value.
const Hidden = "(hidden)"

// credentialWords make a name that holds one of them a credential's, and
// keyWords do before "key".
var (
	credentialWords = []string{"token", "tokens", "secret", "secrets", "password", "passwd", "passphrase", "credential", "credentials", "authorization", "cookie", "cookies", "bearer", "apikey", "apikeys", "auth"}
	keyWords        = []string{"api", "access", "private", "secret", "signing", "encryption", "license", "client", "ssh", "session", "master", "service", "subscription", "account"}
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
	regexp.MustCompile(`(?:^|[\s"'(?&;])-{0,2}([A-Za-z_][\w.-]*)=["']?[^\s"'&${]`),
	regexp.MustCompile(`(?:^|[\s"'(])--?([A-Za-z][\w-]*)\s+["']?[^\s"'${-]`),
	regexp.MustCompile(`(?:-H|--header)[\s=]*["']?([A-Za-z][\w-]*):\s*[^\s"'${]`),
}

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
		if slices.Contains(credentialWords, word) {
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
	if credentialText.MatchString(s) {
		return true
	}
	for _, named := range namedValues {
		for _, m := range named.FindAllStringSubmatch(s, -1) {
			if credentialName(m[1]) {
				return true
			}
		}
	}
	return false
}

func credentialMap(path []string) bool {
	name := path[len(path)-1]
	w := words(name)
	return len(w) > 0 && slices.Contains(mapEnds, w[len(w)-1]) ||
		name == "set" && len(path) > 1 && path[len(path)-2] == "shell_environment_policy"
}

// hide is v, the value at path, with every credential in it replaced by
// Hidden, and whether it held one. A switch or a number under a
// credential's name is none, but every value of an environment or of
// headers may be.
func hide(path []string, v *Value) (*Value, bool) {
	name := path[len(path)-1]
	secret := v.jsonType() != "boolean" && v.jsonType() != "null" && credentialMap(path)
	switch v.Kind {
	case Object:
		out, hidden := &Value{Kind: Object}, false
		for i, key := range v.Keys {
			item, held := v.Items[i], false
			if secret || credentialName(name) {
				item, held = hideAll(item)
			} else {
				item, held = hide(below(path, key), item)
			}
			out.Keys, out.Items = append(out.Keys, key), append(out.Items, item)
			hidden = hidden || held
		}
		return out, hidden
	case List:
		if secret || credentialName(name) {
			return hideAll(v)
		}
		out, hidden, next := &Value{Kind: List}, false, false
		for _, item := range v.Items {
			s, isText := item.str()
			held := false
			flag := credentialFlag.FindStringSubmatch(s)
			switch {
			case isText && next && flag == nil:
				item, held, next = Text(Hidden), true, false
			case flag != nil && (credentialName(flag[1]) || flag[1] == "H" || flag[1] == "header"):
				if next = flag[2] == ""; !next {
					item, held = Text(Hidden), true
				}
			default:
				next = false
				item, held = hide(below(path, ""), item)
			}
			out.Items = append(out.Items, item)
			hidden = hidden || held
		}
		return out, hidden
	}
	if s, ok := v.str(); ok && s != "" && (secret || credentialName(name) || credentialIn(s)) {
		return Text(Hidden), true
	}
	return v, false
}

// hideAll hides every text and number of v.
func hideAll(v *Value) (*Value, bool) {
	if v.Kind == Scalar {
		if t := v.jsonType(); t == "boolean" || t == "null" || v.Raw == `""` {
			return v, false
		}
		return Text(Hidden), true
	}
	out, hidden := &Value{Kind: v.Kind, Keys: v.Keys}, false
	for _, item := range v.Items {
		shown, held := hideAll(item)
		out.Items = append(out.Items, shown)
		hidden = hidden || held
	}
	return out, hidden
}

// errHidden is a hidden value written where the file has none to keep.
var errHidden = errors.New(`"` + Hidden + `" stands for a value the file has, and it has none there`)

// restore is v with each Hidden in it replaced by the value the file has in
// its place: old is what the file holds, and shown the same with its
// credentials hidden, both nil for nothing.
func restore(v, shown, old *Value) (*Value, error) {
	if s, ok := v.str(); ok && s == Hidden {
		if shown == nil || !Equal(shown, v) {
			return nil, errHidden
		}
		return old, nil
	}
	if v.Kind == Scalar {
		return v, nil
	}
	out := &Value{Kind: v.Kind, Keys: v.Keys}
	for i, item := range v.Items {
		var err error
		at := -1
		if shown != nil && shown.Kind == v.Kind {
			if at = i; v.Kind == Object {
				at = shown.index(v.Keys[i])
			} else if strings.Contains(item.String(), Hidden) {
				at = counterpart(shown.Items, v.Items, i)
			}
		}
		if at >= 0 && at < len(shown.Items) {
			item, err = restore(item, shown.Items[at], old.Items[at])
		} else {
			item, err = restore(item, nil, nil)
		}
		if err != nil {
			return nil, err
		}
		out.Items = append(out.Items, item)
	}
	return out, nil
}

// counterpart is which item of shown the item i of items was: the one that
// reads the same, the one in its place when several do or when only their
// text changed, and -1 when it cannot be told.
func counterpart(shown, items []*Value, i int) int {
	var same []int
	for j, item := range shown {
		if Equal(item, items[i]) {
			same = append(same, j)
		}
	}
	switch {
	case len(same) == 1:
		return same[0]
	case slices.Contains(same, i), len(same) == 0 && len(shown) == len(items):
		return i
	}
	return -1
}
