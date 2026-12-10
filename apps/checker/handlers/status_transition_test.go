package handlers

import (
	"context"
	"encoding/json"
	"net"
	"net/http"
	"testing"

	"github.com/openstatushq/openstatus/apps/checker/checker"
	"github.com/openstatushq/openstatus/apps/checker/request"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type noopTinybird struct{}

func (noopTinybird) SendEvent(context.Context, any, string) error { return nil }

type sliceTinybird struct {
	sent *[][]byte
}

func (s sliceTinybird) SendEvent(_ context.Context, event any, _ string) error {
	b, err := json.Marshal(event)
	if err != nil {
		return err
	}
	*s.sent = append(*s.sent, b)
	return nil
}

func recordStatusUpdates(t *testing.T) *[]checker.UpdateData {
	t.Helper()
	var calls []checker.UpdateData
	prev := updateStatus
	updateStatus = func(_ context.Context, data checker.UpdateData) error {
		calls = append(calls, data)
		return nil
	}
	t.Cleanup(func() { updateStatus = prev })
	return &calls
}

func TestEvaluateStatusTransition(t *testing.T) {
	statuses := []string{"", "active", "degraded", "error"}

	for _, current := range statuses {
		t.Run("unhealthy/"+current, func(t *testing.T) {
			newStatus, reqStatus, changed := evaluateStatusTransition(current, false, 10, 5)
			assert.Equal(t, "error", newStatus)
			assert.Equal(t, "error", reqStatus)
			assert.Equal(t, current != "error", changed)
		})

		t.Run("healthy/no_threshold/"+current, func(t *testing.T) {
			newStatus, reqStatus, changed := evaluateStatusTransition(current, true, 50, 0)
			assert.Equal(t, "active", newStatus)
			assert.Equal(t, "success", reqStatus)
			assert.Equal(t, current != "active", changed)
		})

		t.Run("healthy/below_threshold/"+current, func(t *testing.T) {
			newStatus, reqStatus, changed := evaluateStatusTransition(current, true, 99, 100)
			assert.Equal(t, "active", newStatus)
			assert.Equal(t, "success", reqStatus)
			assert.Equal(t, current != "active", changed)
		})

		t.Run("healthy/equal_threshold_is_active/"+current, func(t *testing.T) {
			newStatus, reqStatus, changed := evaluateStatusTransition(current, true, 100, 100)
			assert.Equal(t, "active", newStatus)
			assert.Equal(t, "success", reqStatus)
			assert.Equal(t, current != "active", changed)
		})

		t.Run("healthy/above_threshold/"+current, func(t *testing.T) {
			newStatus, reqStatus, changed := evaluateStatusTransition(current, true, 101, 100)
			assert.Equal(t, "degraded", newStatus)
			assert.Equal(t, "degraded", reqStatus)
			assert.Equal(t, current != "degraded", changed)
		})
	}
}

func TestRunCheck_GuardsDuplicateErrorUpdateStatus(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	closedAddr := ln.Addr().String()
	require.NoError(t, ln.Close())

	t.Run("tcp skips update when already error and sends when active", func(t *testing.T) {
		calls := recordStatusUpdates(t)
		h := Handler{TbClient: noopTinybird{}, Region: "local"}

		_, err := h.RunTCPCheck(context.Background(), request.TCPCheckerRequest{
			URI: closedAddr, WorkspaceID: "1", MonitorID: "1", Status: "error", Timeout: 50, Retry: 1,
		})
		require.NoError(t, err)
		assert.Empty(t, *calls)

		_, err = h.RunTCPCheck(context.Background(), request.TCPCheckerRequest{
			URI: closedAddr, WorkspaceID: "1", MonitorID: "1", Status: "active", Timeout: 50, Retry: 1,
		})
		require.NoError(t, err)
		require.Len(t, *calls, 1)
		assert.Equal(t, "error", (*calls)[0].Status)
	})

	t.Run("icmp skips update when already error and sends when active", func(t *testing.T) {
		calls := recordStatusUpdates(t)
		h := Handler{TbClient: noopTinybird{}, Region: "local"}

		_, err := h.RunICMPCheck(context.Background(), request.ICMPCheckerRequest{
			URI: "nonexistent-host-openstatus-test.invalid", WorkspaceID: "1", MonitorID: "1", Status: "error", Timeout: 200, Retry: 1,
		})
		require.NoError(t, err)
		assert.Empty(t, *calls)

		_, err = h.RunICMPCheck(context.Background(), request.ICMPCheckerRequest{
			URI: "nonexistent-host-openstatus-test.invalid", WorkspaceID: "1", MonitorID: "1", Status: "active", Timeout: 200, Retry: 1,
		})
		require.NoError(t, err)
		require.Len(t, *calls, 1)
		assert.Equal(t, "error", (*calls)[0].Status)
	})

	t.Run("grpc skips update when already error and sends when active", func(t *testing.T) {
		calls := recordStatusUpdates(t)
		h := Handler{TbClient: noopTinybird{}, Region: "local"}

		_, err := h.RunGRPCCheck(context.Background(), request.GRPCCheckerRequest{
			URI: closedAddr, TLS: "plaintext", WorkspaceID: "1", MonitorID: "1", Status: "error", Timeout: 200, Retry: 1,
		})
		require.NoError(t, err)
		assert.Empty(t, *calls)

		_, err = h.RunGRPCCheck(context.Background(), request.GRPCCheckerRequest{
			URI: closedAddr, TLS: "plaintext", WorkspaceID: "1", MonitorID: "1", Status: "active", Timeout: 200, Retry: 1,
		})
		require.NoError(t, err)
		require.Len(t, *calls, 1)
		assert.Equal(t, "error", (*calls)[0].Status)
	})
}

func TestRunCheck_DegradedEqualityTransitionsToActive(t *testing.T) {
	t.Run("http transitions from degraded to active when latency equals degradedAfter", func(t *testing.T) {
		prevHTTP := httpCheck
		httpCheck = func(_ context.Context, _ *http.Client, _ request.HttpCheckerRequest) (checker.Response, error) {
			return checker.Response{Status: http.StatusOK, Latency: 100}, nil
		}
		t.Cleanup(func() { httpCheck = prevHTTP })

		calls := recordStatusUpdates(t)
		h := Handler{TbClient: noopTinybird{}, Region: "local"}

		res, err := h.RunHTTPCheck(context.Background(), request.HttpCheckerRequest{
			URL: "https://openstat.us", Method: http.MethodGet, WorkspaceID: "1", MonitorID: "1", Status: "degraded", DegradedAfter: 100, Timeout: 2000, Retry: 1,
		})
		require.NoError(t, err)
		assert.Equal(t, int64(100), res.Latency)
		require.Len(t, *calls, 1)
		assert.Equal(t, "active", (*calls)[0].Status)
	})

	t.Run("http negative degradedAfter does not persist response body", func(t *testing.T) {
		prevHTTP := httpCheck
		httpCheck = func(_ context.Context, _ *http.Client, _ request.HttpCheckerRequest) (checker.Response, error) {
			return checker.Response{Status: http.StatusOK, Latency: 100, Body: "response-body"}, nil
		}
		t.Cleanup(func() { httpCheck = prevHTTP })

		var sent [][]byte
		calls := recordStatusUpdates(t)
		h := Handler{TbClient: sliceTinybird{sent: &sent}, Region: "local"}

		_, err := h.RunHTTPCheck(context.Background(), request.HttpCheckerRequest{
			URL: "https://openstat.us", Method: http.MethodGet, WorkspaceID: "1", MonitorID: "1", Status: "degraded", DegradedAfter: -1, Timeout: 2000, Retry: 1,
		})
		require.NoError(t, err)
		require.Len(t, *calls, 1)
		assert.Equal(t, "active", (*calls)[0].Status)
		require.Len(t, sent, 1)

		var row struct {
			Body          string `json:"body"`
			RequestStatus string `json:"requestStatus"`
		}
		require.NoError(t, json.Unmarshal(sent[0], &row))
		assert.Empty(t, row.Body)
		assert.Equal(t, "success", row.RequestStatus)
	})

	t.Run("tcp transitions from degraded to active when latency equals degradedAfter", func(t *testing.T) {
		prevTCP := pingTCP
		pingTCP = func(_ context.Context, _ int64, _ string) (checker.TCPResponseTiming, error) {
			return checker.TCPResponseTiming{TCPStart: 1000, TCPDone: 1100}, nil
		}
		t.Cleanup(func() { pingTCP = prevTCP })

		calls := recordStatusUpdates(t)
		h := Handler{TbClient: noopTinybird{}, Region: "local"}

		res, err := h.RunTCPCheck(context.Background(), request.TCPCheckerRequest{
			URI: "example.com:443", WorkspaceID: "1", MonitorID: "1", Status: "degraded", DegradedAfter: 100, Timeout: 2000, Retry: 1,
		})
		require.NoError(t, err)
		assert.Equal(t, int64(100), res.Latency)
		require.Len(t, *calls, 1)
		assert.Equal(t, "active", (*calls)[0].Status)
	})
}

func TestRunDNSCheck_PreCancelledContextIsNotReportedHealthy(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	var sent [][]byte
	calls := recordStatusUpdates(t)
	h := Handler{TbClient: sliceTinybird{sent: &sent}, Region: "local"}

	_, err := h.RunDNSCheck(ctx, request.DNSCheckerRequest{
		URI: "openstatus.dev", WorkspaceID: "1", MonitorID: "1", Status: "active", Timeout: 1000, Retry: 1,
	})
	require.ErrorIs(t, err, context.Canceled)
	assert.Empty(t, sent)
	assert.Empty(t, *calls)
}

func TestRunHTTPCheck_CancelledContextSkipsRecording(t *testing.T) {
	t.Run("pre-cancelled context skips tinybird and status updates", func(t *testing.T) {
		ctx, cancel := context.WithCancel(context.Background())
		cancel()

		var sent [][]byte
		calls := recordStatusUpdates(t)
		h := Handler{TbClient: sliceTinybird{sent: &sent}, Region: "local"}

		_, err := h.RunHTTPCheck(ctx, request.HttpCheckerRequest{
			URL: "https://openstat.us", Method: http.MethodGet, WorkspaceID: "1", MonitorID: "1", Status: "active", Timeout: 1000, Retry: 1,
		})
		require.ErrorIs(t, err, context.Canceled)
		assert.Empty(t, sent)
		assert.Empty(t, *calls)
	})

	t.Run("mid-attempt cancellation returning nil error skips recording", func(t *testing.T) {
		ctx, cancel := context.WithCancel(context.Background())
		prevHTTP := httpCheck
		httpCheck = func(_ context.Context, _ *http.Client, _ request.HttpCheckerRequest) (checker.Response, error) {
			cancel()
			return checker.Response{Error: "context canceled"}, nil
		}
		t.Cleanup(func() { httpCheck = prevHTTP })

		var sent [][]byte
		calls := recordStatusUpdates(t)
		h := Handler{TbClient: sliceTinybird{sent: &sent}, Region: "local"}

		_, err := h.RunHTTPCheck(ctx, request.HttpCheckerRequest{
			URL: "https://openstat.us", Method: http.MethodGet, WorkspaceID: "1", MonitorID: "1", Status: "active", Timeout: 1000, Retry: 1,
		})
		require.ErrorIs(t, err, context.Canceled)
		assert.Empty(t, sent)
		assert.Empty(t, *calls)
	})
}

func TestRunTCPCheck_CancelledContextSkipsRecording(t *testing.T) {
	t.Run("pre-cancelled context skips tinybird and status updates", func(t *testing.T) {
		ctx, cancel := context.WithCancel(context.Background())
		cancel()

		var sent [][]byte
		calls := recordStatusUpdates(t)
		h := Handler{TbClient: sliceTinybird{sent: &sent}, Region: "local"}

		_, err := h.RunTCPCheck(ctx, request.TCPCheckerRequest{
			URI: "example.com:443", WorkspaceID: "1", MonitorID: "1", Status: "active", Timeout: 1000, Retry: 1,
		})
		require.ErrorIs(t, err, context.Canceled)
		assert.Empty(t, sent)
		assert.Empty(t, *calls)
	})

	t.Run("mid-attempt cancellation skips tinybird and status updates", func(t *testing.T) {
		ctx, cancel := context.WithCancel(context.Background())
		prevTCP := pingTCP
		pingTCP = func(c context.Context, _ int64, _ string) (checker.TCPResponseTiming, error) {
			cancel()
			return checker.TCPResponseTiming{}, c.Err()
		}
		t.Cleanup(func() { pingTCP = prevTCP })

		var sent [][]byte
		calls := recordStatusUpdates(t)
		h := Handler{TbClient: sliceTinybird{sent: &sent}, Region: "local"}

		_, err := h.RunTCPCheck(ctx, request.TCPCheckerRequest{
			URI: "example.com:443", WorkspaceID: "1", MonitorID: "1", Status: "active", Timeout: 1000, Retry: 1,
		})
		require.ErrorIs(t, err, context.Canceled)
		assert.Empty(t, sent)
		assert.Empty(t, *calls)
	})
}
