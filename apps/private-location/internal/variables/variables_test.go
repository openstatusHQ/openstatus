package variables

import (
	"encoding/json"
	"os"
	"testing"
)

// The TypeScript resolver runs the same file in packages/utils. It is outside
// this module, so the test cache does not see it change: run with -count=1.
const parityCases = "../../../../packages/utils/variables-parity-cases.json"

type parityCase struct {
	Name      string            `json:"name"`
	Text      string            `json:"text"`
	Variables map[string]string `json:"variables"`
	Context   string            `json:"context"`
	Expected  string            `json:"expected"`
}

func TestParity(t *testing.T) {
	raw, err := os.ReadFile(parityCases)
	if err != nil {
		t.Fatalf("reading %s: %v", parityCases, err)
	}
	var file struct {
		Cases []parityCase `json:"cases"`
	}
	if err := json.Unmarshal(raw, &file); err != nil {
		t.Fatalf("parsing %s: %v", parityCases, err)
	}
	if len(file.Cases) == 0 {
		t.Fatal("no parity cases")
	}

	for _, c := range file.Cases {
		t.Run(c.Name, func(t *testing.T) {
			var ctx Context
			switch c.Context {
			case "plain":
				ctx = Plain
			case "header":
				ctx = Header
			default:
				t.Fatalf("unknown context %q", c.Context)
			}
			if got := Resolve(c.Text, c.Variables, ctx); got != c.Expected {
				t.Errorf("Resolve(%q) = %q, want %q", c.Text, got, c.Expected)
			}
		})
	}
}

func TestHas(t *testing.T) {
	cases := map[string]bool{
		"":                 false,
		"https://x.dev":    false,
		"{{ }}":            false,
		"${A}":             false,
		"{{A}}":            true,
		"x {{base_url}}":   true,
		"x {{ base_url }}": false,
		"{{ A}}":           false,
		"{{A }}":           false,
		"{{\tA}}":          false,
		"{{1A}}":           false,
	}
	for text, want := range cases {
		if got := Has(text); got != want {
			t.Errorf("Has(%q) = %v, want %v", text, got, want)
		}
	}
}
