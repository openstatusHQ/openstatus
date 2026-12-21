package assertions

import (
	"encoding/json"
	"fmt"
	"os"
	"testing"

	"github.com/openstatushq/openstatus/apps/checker/request"
)

// The TypeScript evaluator runs the same file in packages/assertions. It is
// outside this module, so the test cache does not see it change: after editing
// the cases, run with -count=1.
const parityCases = "../../../../packages/assertions/parity-cases.json"

type parityCase struct {
	Type    request.AssertionType `json:"type"`
	Compare string                `json:"compare"`
	Target  json.RawMessage       `json:"target"`
	Key     string                `json:"key"`
	Path    string                `json:"path"`
	Input   struct {
		Status  int64             `json:"status"`
		Body    string            `json:"body"`
		Headers map[string]string `json:"headers"`
		Records []string          `json:"records"`
	} `json:"input"`
	Want bool `json:"want"`
}

func (c parityCase) evaluate(t *testing.T) bool {
	t.Helper()

	switch c.Type {
	case request.AssertionStatus:
		var target int64
		if err := json.Unmarshal(c.Target, &target); err != nil {
			t.Fatalf("status target: %v", err)
		}
		return StatusTarget{Comparator: request.NumberComparator(c.Compare), Target: target}.StatusEvaluate(c.Input.Status)
	case request.AssertionTextBody:
		return StringTargetType{Comparator: request.StringComparator(c.Compare), Target: c.stringTarget(t)}.StringEvaluate(c.Input.Body)
	case request.AssertionHeader:
		headers, err := json.Marshal(c.Input.Headers)
		if err != nil {
			t.Fatalf("headers: %v", err)
		}
		return HeaderTarget{Comparator: request.StringComparator(c.Compare), Target: c.stringTarget(t), Key: c.Key}.HeaderEvaluate(string(headers))
	case request.AssertionJsonBody:
		return JsonBodyTarget{
			StringTargetType: StringTargetType{Comparator: request.StringComparator(c.Compare), Target: c.stringTarget(t)},
			Path:             c.Path,
		}.JsonBodyEvaluate(c.Input.Body)
	case request.AssertionDnsRecord:
		return RecordTarget{Comparator: request.RecordComparator(c.Compare), Target: c.stringTarget(t), Key: request.Record(c.Key)}.RecordEvaluate(c.Input.Records)
	}

	t.Fatalf("no parity cases for %q", c.Type)
	return false
}

func (c parityCase) stringTarget(t *testing.T) string {
	t.Helper()

	var target string
	if err := json.Unmarshal(c.Target, &target); err != nil {
		t.Fatalf("string target: %v", err)
	}
	return target
}

func TestParityWithTypeScript(t *testing.T) {
	raw, err := os.ReadFile(parityCases)
	if err != nil {
		t.Fatalf("read %s: %v", parityCases, err)
	}

	var file struct {
		Cases []parityCase `json:"cases"`
	}
	if err := json.Unmarshal(raw, &file); err != nil {
		t.Fatalf("parse %s: %v", parityCases, err)
	}
	if len(file.Cases) == 0 {
		t.Fatal("no parity cases")
	}

	for i, c := range file.Cases {
		name := fmt.Sprintf("%d %s %s %s", i, c.Type, c.Compare, string(c.Target))
		t.Run(name, func(t *testing.T) {
			if got := c.evaluate(t); got != c.Want {
				t.Errorf("got %v, want %v for input %+v", got, c.Want, c.Input)
			}
		})
	}
}
