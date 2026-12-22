package server_test

import (
	"context"
	"testing"

	"connectrpc.com/connect"
	"github.com/jmoiron/sqlx"
	"github.com/openstatushq/openstatus/apps/private-location/internal/server"
	private_locationv1 "github.com/openstatushq/openstatus/apps/private-location/proto/private_location/v1"
	"github.com/stretchr/testify/require"
)

func fetchMonitors(t *testing.T, db *sqlx.DB) (*connect.Response[private_locationv1.MonitorsResponse], error) {
	t.Helper()
	h := server.NewPrivateLocationServer(db, getTBClient(context.Background()))
	req := connect.NewRequest(&private_locationv1.MonitorsRequest{})
	req.Header().Set("openstatus-token", "my-secret-key")
	return h.Monitors(context.Background(), req)
}

func headerValue(headers []*private_locationv1.Headers, key string) string {
	for _, h := range headers {
		if h.Key == key {
			return h.Value
		}
	}
	return ""
}

func TestMonitors_ResolvesVariables(t *testing.T) {
	db := testDB()
	db.MustExec(`UPDATE monitor SET
		url = 'https://{{HOST}}/health?q={{ TOKEN }}',
		headers = '[{"key":"Authorization","value":"Bearer {{TOKEN}}"},{"key":"{{TOKEN}}","value":"{{MISSING}}"},{"key":"X-Bad","value":"{{MULTILINE}}"}]',
		body = '{"token":"{{TOKEN}}","price":"{{PRICE}}"}',
		otel_endpoint = 'https://{{HOST}}:4318',
		otel_headers = '[{"key":"Authorization","value":"Basic {{TOKEN}}"}]',
		assertions = '[{"version":"v1","type":"textBody","compare":"contains","target":"{{TOKEN}}"}]'
		WHERE id = 5`)
	db.MustExec(`UPDATE monitor SET url = 'tcp://{{HOST}}:5432' WHERE id = 6`)
	db.MustExec(`INSERT INTO environment_variable (workspace_id, "key", value) VALUES
		(3, 'HOST', 'api.example.com'),
		(3, 'TOKEN', 'abc123'),
		(3, 'PRICE', '$1 $$'),
		(3, 'MULTILINE', 'a
X-Injected: 1'),
		(1, 'MISSING', 'other-workspace')`)

	resp, err := fetchMonitors(t, db)
	require.NoError(t, err)
	require.Len(t, resp.Msg.HttpMonitors, 1)
	require.Len(t, resp.Msg.TcpMonitors, 1)

	m := resp.Msg.HttpMonitors[0]
	// A placeholder with spaces inside the braces is not one: it stays as written.
	require.Equal(t, "https://api.example.com/health?q={{ TOKEN }}", m.Url)
	require.Equal(t, `{"token":"abc123","price":"$1 $$"}`, m.Body)
	require.Equal(t, "Bearer abc123", headerValue(m.Headers, "Authorization"))
	// Header names are not resolved; an unknown key, or one from another workspace, stays as written.
	require.Equal(t, "{{MISSING}}", headerValue(m.Headers, "{{TOKEN}}"))
	// A value with a line break is not inserted into a header.
	require.Equal(t, "{{MULTILINE}}", headerValue(m.Headers, "X-Bad"))

	require.NotNil(t, m.OtelConfig)
	require.Equal(t, "https://{{HOST}}:4318", m.OtelConfig.Endpoint)
	require.Equal(t, "Basic abc123", headerValue(m.OtelConfig.Headers, "Authorization"))

	require.Len(t, m.BodyAssertions, 1)
	require.Equal(t, "{{TOKEN}}", m.BodyAssertions[0].Target)

	require.Equal(t, "tcp://api.example.com:5432", resp.Msg.TcpMonitors[0].Uri)
}

func TestMonitors_VariablesOfAnotherWorkspaceAreNotUsed(t *testing.T) {
	db := testDB()
	db.MustExec(`UPDATE monitor SET url = 'https://{{HOST}}/' WHERE id = 5`)
	db.MustExec(`INSERT INTO environment_variable (workspace_id, "key", value) VALUES (1, 'HOST', 'other.example.com')`)

	resp, err := fetchMonitors(t, db)
	require.NoError(t, err)
	require.Equal(t, "https://{{HOST}}/", resp.Msg.HttpMonitors[0].Url)
}

func TestMonitors_ResolvesGRPCMetadata(t *testing.T) {
	db := testDB()
	db.MustExec(`INSERT INTO monitor (id, job_type, periodicity, active, url, workspace_id, headers, grpc_service, timeout, retry)
		VALUES (8, 'grpc', '5m', 1, '{{HOST}}:443', 3, '[{"key":"authorization","value":"Bearer {{TOKEN}}"}]', '{{TOKEN}}', 30000, 2)`)
	db.MustExec(`INSERT INTO private_location_to_monitor (private_location_id, monitor_id) VALUES (1, 8)`)
	db.MustExec(`INSERT INTO environment_variable (workspace_id, "key", value) VALUES (3, 'HOST', 'grpc.example.com'), (3, 'TOKEN', 'abc')`)

	resp, err := fetchMonitors(t, db)
	require.NoError(t, err)
	require.Len(t, resp.Msg.GrpcMonitors, 1)

	m := resp.Msg.GrpcMonitors[0]
	require.Equal(t, "grpc.example.com:443", m.Uri)
	require.Equal(t, "Bearer abc", headerValue(m.Metadata, "authorization"))
	require.Equal(t, "{{TOKEN}}", m.Service)
}

// Without the table, any variables query fails: a fetch that succeeds proves
// none was issued.
func TestMonitors_NoPlaceholderIssuesNoVariablesQuery(t *testing.T) {
	db := testDB()
	// A placeholder in a header name or an assertion does not count.
	db.MustExec(`UPDATE monitor SET
		headers = '[{"key":"{{TOKEN}}","value":"plain"}]',
		assertions = '[{"version":"v1","type":"textBody","compare":"contains","target":"{{TOKEN}}"}]'
		WHERE id = 5`)
	db.MustExec(`DROP TABLE environment_variable`)

	resp, err := fetchMonitors(t, db)
	require.NoError(t, err)
	require.Len(t, resp.Msg.HttpMonitors, 1)

	m := resp.Msg.HttpMonitors[0]
	require.Equal(t, "https://openstat.us", m.Url)
	require.Equal(t, "plain", headerValue(m.Headers, "{{TOKEN}}"))
	require.Equal(t, "Bearer token", headerValue(m.OtelConfig.Headers, "Authorization"))
}

// Handing the agent a literal {{TOKEN}} to send would fail the check and
// alert; a failed refresh keeps the agent on its previous config.
func TestMonitors_VariablesQueryErrorFailsTheFetch(t *testing.T) {
	db := testDB()
	db.MustExec(`UPDATE monitor SET url = 'https://{{HOST}}/' WHERE id = 5`)
	db.MustExec(`DROP TABLE environment_variable`)

	resp, err := fetchMonitors(t, db)
	require.Error(t, err)
	require.Nil(t, resp)
	require.Equal(t, connect.CodeInternal, connect.CodeOf(err))
}
