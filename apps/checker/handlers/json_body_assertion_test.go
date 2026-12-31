package handlers_test

import (
	"encoding/json"
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/openstatushq/openstatus/apps/checker/checker"
	"github.com/openstatushq/openstatus/apps/checker/handlers"
)

func jsonBodyAssertion(path, compare, target string) json.RawMessage {
	b, _ := json.Marshal(map[string]string{
		"type":    "jsonBody",
		"path":    path,
		"compare": compare,
		"target":  target,
	})
	return b
}

func TestEvaluateHTTPAssertions_JsonBody(t *testing.T) {
	const body = `{"status":"down","code":503,"nested":{"ok":true},"items":[{"id":"a1"},{"id":"b2"}],"nothing":null}`

	tests := []struct {
		name   string
		body   string
		status int
		raw    []json.RawMessage
		want   bool
	}{
		{
			name:   "mismatched value on 200",
			body:   body,
			status: 200,
			raw:    []json.RawMessage{jsonBodyAssertion("$.status", "eq", "ok")},
			want:   false,
		},
		{
			name:   "mismatched value on 500",
			body:   body,
			status: 500,
			raw:    []json.RawMessage{jsonBodyAssertion("$.status", "eq", "ok")},
			want:   false,
		},
		{
			name:   "matched value",
			body:   `{"status":"ok"}`,
			status: 200,
			raw:    []json.RawMessage{jsonBodyAssertion("$.status", "eq", "ok")},
			want:   true,
		},
		{
			name:   "nested path",
			body:   body,
			status: 200,
			raw:    []json.RawMessage{jsonBodyAssertion("$.nested.ok", "eq", "true")},
			want:   true,
		},
		{
			name:   "array index",
			body:   body,
			status: 200,
			raw:    []json.RawMessage{jsonBodyAssertion("$.items[1].id", "eq", "b2")},
			want:   true,
		},
		{
			name:   "number compared as string",
			body:   body,
			status: 200,
			raw:    []json.RawMessage{jsonBodyAssertion("$.code", "eq", "503")},
			want:   true,
		},
		{
			name:   "contains",
			body:   body,
			status: 200,
			raw:    []json.RawMessage{jsonBodyAssertion("$.status", "contains", "ow")},
			want:   true,
		},
		{
			name:   "not_eq matches a different value",
			body:   body,
			status: 200,
			raw:    []json.RawMessage{jsonBodyAssertion("$.status", "not_eq", "ok")},
			want:   true,
		},
		{
			name:   "null compared as the string null",
			body:   body,
			status: 200,
			raw:    []json.RawMessage{jsonBodyAssertion("$.nothing", "eq", "null")},
			want:   true,
		},
		{
			name:   "missing path is empty",
			body:   body,
			status: 200,
			raw:    []json.RawMessage{jsonBodyAssertion("$.missing", "empty", "")},
			want:   true,
		},
		{
			name:   "missing path is not equal to a value",
			body:   body,
			status: 200,
			raw:    []json.RawMessage{jsonBodyAssertion("$.missing", "eq", "ok")},
			want:   false,
		},
		{
			name:   "body is not JSON",
			body:   "not json",
			status: 200,
			raw:    []json.RawMessage{jsonBodyAssertion("$.status", "not_eq", "ok")},
			want:   false,
		},
		{
			name:   "empty body",
			body:   "",
			status: 200,
			raw:    []json.RawMessage{jsonBodyAssertion("$.status", "empty", "")},
			want:   false,
		},
		{
			name:   "invalid path",
			body:   body,
			status: 200,
			raw:    []json.RawMessage{jsonBodyAssertion("$[", "not_empty", "")},
			want:   false,
		},
		{
			name:   "combined with a failing status assertion",
			body:   `{"status":"ok"}`,
			status: 500,
			raw: []json.RawMessage{
				jsonBodyAssertion("$.status", "eq", "ok"),
				json.RawMessage(`{"type":"status","compare":"eq","target":200}`),
			},
			want: false,
		},
		{
			name:   "combined with a passing status assertion",
			body:   `{"status":"ok"}`,
			status: 200,
			raw: []json.RawMessage{
				jsonBodyAssertion("$.status", "eq", "ok"),
				json.RawMessage(`{"type":"status","compare":"eq","target":200}`),
			},
			want: true,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			data := handlers.PingData{Body: tt.body}
			res := checker.Response{Status: tt.status}
			ok, err := handlers.EvaluateHTTPAssertions(tt.raw, data, res)
			assert.NoError(t, err)
			assert.Equal(t, tt.want, ok)
		})
	}
}
