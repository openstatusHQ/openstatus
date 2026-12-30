// Package variables fills a workspace's environment variables into monitor
// fields. It mirrors packages/utils/src/variables.ts; both run the cases in
// packages/utils/variables-parity-cases.json.
package variables

import "regexp"

// Context says where a value lands: header values refuse control characters.
type Context int

const (
	Plain Context = iota
	Header
)

var placeholder = regexp.MustCompile(`\{\{([A-Za-z_][A-Za-z0-9_]{0,63})\}\}`)

// IsHeaderSafe reports whether a value has no control character (< 0x20, 0x7f).
func IsHeaderSafe(value string) bool {
	for i := 0; i < len(value); i++ {
		if value[i] < 0x20 || value[i] == 0x7f {
			return false
		}
	}
	return true
}

// Has reports whether the text contains a well-formed placeholder, known or not.
func Has(text string) bool {
	return placeholder.MatchString(text)
}

// Resolve replaces each {{KEY}} by its value in one pass. A key without a
// value (unknown, or empty) stays as written, as does one whose value a header
// cannot carry.
func Resolve(text string, vars map[string]string, ctx Context) string {
	if len(vars) == 0 {
		return text
	}
	return placeholder.ReplaceAllStringFunc(text, func(match string) string {
		value := vars[placeholder.FindStringSubmatch(match)[1]]
		if value == "" {
			return match
		}
		if ctx == Header && !IsHeaderSafe(value) {
			return match
		}
		return value
	})
}
