package agentconfig

import (
	_ "embed"
	"math"
	"regexp"
	"slices"
	"strings"
	"sync"

	"github.com/BurntSushi/toml"
)

// gitleaksRules is config/gitleaks.toml of
// https://github.com/gitleaks/gitleaks, as it is there: how the keys of some
// 200 services look.
//
//go:embed gitleaks/gitleaks.toml
var gitleaksRules string

// keyRule is how the keys of one service look. A text without any of its
// keywords has none, and a match less random than entropy is none.
type keyRule struct {
	ID          string
	Regex       string
	Path        string
	SecretGroup int
	Entropy     float64
	Keywords    []string

	match func() *regexp.Regexp
}

var keyRules = sync.OnceValue(func() []keyRule {
	var list struct{ Rules []keyRule }
	if _, err := toml.Decode(gitleaksRules, &list); err != nil {
		panic(err)
	}
	// Those for one kind of file say nothing of a value, and credentialName,
	// namedValues and userPassword do what the other three do.
	rules := slices.DeleteFunc(list.Rules, func(r keyRule) bool {
		return r.Path != "" || slices.Contains([]string{"generic-api-key", "curl-auth-header", "curl-auth-user"}, r.ID)
	})
	for i, r := range rules {
		rules[i].match = sync.OnceValue(func() *regexp.Regexp { return regexp.MustCompile(r.Regex) })
	}
	return rules
})

// serviceKeyIn reports whether the text s holds a key of a service gitleaks
// knows.
func serviceKeyIn(s string) bool {
	lower := strings.ToLower(s)
	return slices.ContainsFunc(keyRules(), func(r keyRule) bool {
		return slices.ContainsFunc(r.Keywords, func(word string) bool { return strings.Contains(lower, strings.ToLower(word)) }) &&
			slices.ContainsFunc(r.match().FindAllStringSubmatch(s, -1), func(m []string) bool { return entropy(r.secret(m)) > r.Entropy })
	})
}

// secret is the part of a match that is the key: the group the rule names,
// or else the first that matched.
func (r keyRule) secret(m []string) string {
	if r.SecretGroup > 0 {
		return m[r.SecretGroup]
	}
	for _, group := range m[1:] {
		if group != "" {
			return group
		}
	}
	return m[0]
}

// entropy is how random a text is, in bits a character.
func entropy(s string) float64 {
	count := map[rune]float64{}
	n := 0.0
	for _, r := range s {
		count[r]++
		n++
	}
	bits := 0.0
	for _, c := range count {
		bits -= c / n * math.Log2(c/n)
	}
	return bits
}
