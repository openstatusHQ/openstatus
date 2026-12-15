package handlers_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/openstatushq/openstatus/apps/checker/checker"
	"github.com/openstatushq/openstatus/apps/checker/handlers"

	"github.com/openstatushq/openstatus/apps/checker/pkg/tinybird"
	"github.com/openstatushq/openstatus/apps/checker/request"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestHandler_HTTPCheckerHandler(t *testing.T) {
	hclient := &http.Client{Transport: RoundTripFunc(func(req *http.Request) *http.Response {
		return &http.Response{
			StatusCode: http.StatusAccepted,
			Body:       io.NopCloser(strings.NewReader(`Status Accepted`)),
		}
	})}
	client := tinybird.NewClient(hclient, "apiKey")

	t.Run("it should return 401 if there's no auth", func(t *testing.T) {

		region := "local"
		h := handlers.Handler{
			TbClient:      client,
			Secret:        "",
			CloudProvider: "fly",
			Region:        region,
		}
		router := gin.New()
		router.POST("/checker/:region", h.HTTPCheckerHandler)

		w := httptest.NewRecorder()

		data := request.HttpCheckerRequest{
			URL: "https://www.openstatus.dev",
		}
		dataJson, _ := json.Marshal(data)
		req, _ := http.NewRequest(http.MethodPost, "/checker/"+region, strings.NewReader(string(dataJson)))
		router.ServeHTTP(w, req)

		assert.Equal(t, 401, w.Code)
	})

	t.Run("it should return 400 if the payload is not ok", func(t *testing.T) {
		region := "local"

		h := handlers.Handler{
			TbClient:      client,
			Secret:        "test",
			CloudProvider: "fly",
			Region:        region,
		}
		router := gin.New()
		router.POST("/checker/:region", h.HTTPCheckerHandler)

		w := httptest.NewRecorder()

		data := request.PingRequest{
			URL: "https://www.openstatus.dev",
		}
		dataJson, _ := json.Marshal(data)
		req, _ := http.NewRequest(http.MethodPost, "/checker/"+region, strings.NewReader(string(dataJson)))
		req.Header.Set("Authorization", "Basic test")
		router.ServeHTTP(w, req)

		assert.Equal(t, 400, w.Code)
		assert.Contains(t, w.Body.String(), "{\"error\":\"invalid request\"}")
	})

	t.Run("it should return 200 if the payload is not ok", func(t *testing.T) {
		region := "local"

		httptest.NewRequest(http.MethodGet, "http://www.openstatus.dev", nil)
		httptest.NewRecorder()

		h := handlers.Handler{
			TbClient:      client,
			Secret:        "test",
			CloudProvider: "fly",
			Region:        region,
		}
		router := gin.New()
		router.POST("/checker/:region", h.HTTPCheckerHandler)

		w := httptest.NewRecorder()

		data := request.HttpCheckerRequest{
			URL:    "https://www.openstatus.dev",
			Method: "GET",
			Body:   "",
		}
		dataJson, _ := json.Marshal(data)
		req, _ := http.NewRequest(http.MethodPost, "/checker/"+region, strings.NewReader(string(dataJson)))
		req.Header.Set("Authorization", "Basic test")
		router.ServeHTTP(w, req)

		assert.Equal(t, 200, w.Code)
		fmt.Println(w.Body.String())
	})
}

func TestEvaluateAssertions_raw(t *testing.T) {
	// Helper to marshal assertion
	marshal := func(a any) json.RawMessage {
		b, _ := json.Marshal(a)
		return b
	}

	// Success if no assertions and status code is 200
	t.Run("no assertions, status code 200", func(t *testing.T) {
		raw := []json.RawMessage{}
		data := handlers.PingData{}
		res := checker.Response{Status: 200}
		ok, err := handlers.EvaluateHTTPAssertions(raw, data, res)
		assert.True(t, ok)
		assert.NoError(t, err)
	})

	// Header assertion success
	t.Run("header assertion success", func(t *testing.T) {
		assertion := request.Assertion{AssertionType: request.AssertionHeader}
		target := struct {
			request.Assertion
			Comparator request.StringComparator `json:"compare"`
			Key        string                   `json:"key"`
			Target     string                   `json:"target"`
		}{
			assertion,
			request.StringContains,
			"X-Test",
			"ok",
		}
		rawMsg := marshal(target)
		raw := []json.RawMessage{rawMsg}
		data := handlers.PingData{Headers: `{"X-Test":"ok-value"}`}
		res := checker.Response{Status: 200}

		ok, err := handlers.EvaluateHTTPAssertions(raw, data, res)
		assert.True(t, ok)
		assert.NoError(t, err)
	})

	t.Run("header assertion failed", func(t *testing.T) {
		assertion := request.Assertion{AssertionType: request.AssertionHeader}
		target := struct {
			request.Assertion
			Comparator request.StringComparator `json:"compare"`
			Key        string                   `json:"key"`
			Target     string                   `json:"target"`
		}{
			assertion,
			request.StringContains,
			"X-Test",
			"not-ok",
		}
		rawMsg := marshal(target)
		raw := []json.RawMessage{rawMsg}
		data := handlers.PingData{Headers: `{"X-Test":"ok-value"}`}
		res := checker.Response{Status: 200}

		ok, err := handlers.EvaluateHTTPAssertions(raw, data, res)
		assert.False(t, ok)
		assert.NoError(t, err)
	})

	// Text body assertion failure
	t.Run("text body assertion failure", func(t *testing.T) {
		assertion := request.Assertion{AssertionType: request.AssertionTextBody}
		target := struct {
			request.Assertion
			Comparator request.StringComparator `json:"compare"`
			Target     string                   `json:"target"`
		}{
			assertion,
			request.StringEquals,
			"fail",
		}
		rawMsg := marshal(target)
		raw := []json.RawMessage{rawMsg}
		data := handlers.PingData{Body: "ok"}
		res := checker.Response{Status: 200}

		ok, err := handlers.EvaluateHTTPAssertions(raw, data, res)
		assert.False(t, ok)
		assert.NoError(t, err)
	})

	// Text body assertion failure
	t.Run("text body assertion success", func(t *testing.T) {
		assertion := request.Assertion{AssertionType: request.AssertionTextBody}
		target := struct {
			request.Assertion
			Comparator request.StringComparator `json:"compare"`
			Target     string                   `json:"target"`
		}{
			assertion,
			request.StringEquals,
			"success",
		}
		rawMsg := marshal(target)
		raw := []json.RawMessage{rawMsg}
		data := handlers.PingData{Body: "success"}
		res := checker.Response{Status: 200}

		ok, err := handlers.EvaluateHTTPAssertions(raw, data, res)
		assert.True(t, ok)
		assert.NoError(t, err)
	})
	// Status assertion success
	t.Run("status assertion success", func(t *testing.T) {
		assertion := request.Assertion{AssertionType: request.AssertionStatus}
		target := struct {
			request.Assertion
			Comparator request.NumberComparator `json:"compare"`
			Target     int64                    `json:"target"`
		}{
			assertion,
			request.NumberEquals,
			200,
		}
		rawMsg := marshal(target)
		raw := []json.RawMessage{rawMsg}
		data := handlers.PingData{}
		res := checker.Response{Status: 200}

		ok, err := handlers.EvaluateHTTPAssertions(raw, data, res)
		assert.True(t, ok)
		assert.NoError(t, err)
	})

	// Malformed assertion
	t.Run("malformed assertion", func(t *testing.T) {
		raw := []json.RawMessage{[]byte(`{not valid json}`)}
		data := handlers.PingData{}
		res := checker.Response{Status: 200}
		ok, err := handlers.EvaluateHTTPAssertions(raw, data, res)
		assert.False(t, ok)
		assert.Error(t, err)
	})

	// Unknown assertion type
	t.Run("unknown assertion type", func(t *testing.T) {
		assertion := request.Assertion{AssertionType: "unknown"}
		rawMsg := marshal(assertion)
		raw := []json.RawMessage{rawMsg}
		data := handlers.PingData{}
		res := checker.Response{Status: 200}
		ok, err := handlers.EvaluateHTTPAssertions(raw, data, res)
		assert.True(t, ok) // Should not fail, just skip
		assert.NoError(t, err)
	})
}

func TestRunHTTPCheck_BodyCapAndRetryError(t *testing.T) {
	const fiveMiB = 5 << 20

	t.Run("failing check caps stored body at 5 MiB", func(t *testing.T) {
		payload := bytes.Repeat([]byte("a"), 6<<20)
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusInternalServerError)
			_, _ = w.Write(payload)
		}))
		defer srv.Close()

		var sent [][]byte
		h := handlers.Handler{TbClient: capturingTinybird(t, &sent), Region: "local"}

		_, err := h.RunHTTPCheck(context.Background(), request.HttpCheckerRequest{
			URL:         srv.URL,
			Method:      http.MethodGet,
			WorkspaceID: "1",
			MonitorID:   "1",
			Status:      "error",
			Timeout:     5000,
			Retry:       1,
		})
		require.NoError(t, err)
		require.Len(t, sent, 1)

		var row struct {
			Body string `json:"body"`
		}
		require.NoError(t, json.Unmarshal(sent[0], &row))
		assert.Len(t, row.Body, fiveMiB)
	})

	t.Run("failing check under 5 MiB stores full body", func(t *testing.T) {
		payload := bytes.Repeat([]byte("b"), 4<<20)
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusInternalServerError)
			_, _ = w.Write(payload)
		}))
		defer srv.Close()

		var sent [][]byte
		h := handlers.Handler{TbClient: capturingTinybird(t, &sent), Region: "local"}

		_, err := h.RunHTTPCheck(context.Background(), request.HttpCheckerRequest{
			URL:         srv.URL,
			Method:      http.MethodGet,
			WorkspaceID: "1",
			MonitorID:   "1",
			Status:      "error",
			Timeout:     5000,
			Retry:       1,
		})
		require.NoError(t, err)
		require.Len(t, sent, 1)

		var row struct {
			Body string `json:"body"`
		}
		require.NoError(t, json.Unmarshal(sent[0], &row))
		assert.Len(t, row.Body, 4<<20)
	})

	t.Run("body assertion still evaluates beyond 5 MiB", func(t *testing.T) {
		marker := "TAIL_MARKER_PAST_5MIB"
		payload := append(bytes.Repeat([]byte("c"), fiveMiB+1024), []byte(marker)...)
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write(payload)
		}))
		defer srv.Close()

		var sent [][]byte
		h := handlers.Handler{TbClient: capturingTinybird(t, &sent), Region: "local"}

		_, err := h.RunHTTPCheck(context.Background(), request.HttpCheckerRequest{
			URL:           srv.URL,
			Method:        http.MethodGet,
			WorkspaceID:   "1",
			MonitorID:     "1",
			Status:        "active",
			Timeout:       5000,
			Retry:         1,
			RawAssertions: []json.RawMessage{json.RawMessage(`{"type":"textBody","compare":"contains","target":"` + marker + `"}`)},
		})
		require.NoError(t, err)
		require.Len(t, sent, 1)

		var row struct {
			Error uint8 `json:"error"`
		}
		require.NoError(t, json.Unmarshal(sent[0], &row))
		assert.Equal(t, uint8(0), row.Error)
	})

	t.Run("retry error on budget expiry does not embed response body", func(t *testing.T) {
		const secretMarker = "SECRET_LARGE_BODY_MARKER"
		handlers.SetRetryBudgetForTest(t, 50*time.Millisecond)
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusServiceUnavailable)
			_, _ = w.Write([]byte(secretMarker))
		}))
		defer srv.Close()

		var sent [][]byte
		h := handlers.Handler{TbClient: capturingTinybird(t, &sent), Region: "local"}

		_, err := h.RunHTTPCheck(context.Background(), request.HttpCheckerRequest{
			URL:         srv.URL,
			Method:      http.MethodGet,
			WorkspaceID: "1",
			MonitorID:   "1",
			Status:      "error",
			Timeout:     5000,
			Retry:       3,
		})
		require.NoError(t, err)
		require.Len(t, sent, 1)

		var row struct {
			Message string `json:"message"`
		}
		require.NoError(t, json.Unmarshal(sent[0], &row))
		assert.Contains(t, row.Message, "status 503")
		assert.NotContains(t, row.Message, secretMarker)
	})

	t.Run("degraded check caps stored body at 5 MiB", func(t *testing.T) {
		payload := bytes.Repeat([]byte("d"), 6<<20)
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			time.Sleep(15 * time.Millisecond)
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write(payload)
		}))
		defer srv.Close()

		var sent [][]byte
		h := handlers.Handler{TbClient: capturingTinybird(t, &sent), Region: "local"}

		_, err := h.RunHTTPCheck(context.Background(), request.HttpCheckerRequest{
			URL:           srv.URL,
			Method:        http.MethodGet,
			WorkspaceID:   "1",
			MonitorID:     "1",
			Status:        "degraded",
			DegradedAfter: 1,
			Timeout:       5000,
			Retry:         1,
		})
		require.NoError(t, err)
		require.Len(t, sent, 1)

		var row struct {
			Body string `json:"body"`
		}
		require.NoError(t, json.Unmarshal(sent[0], &row))
		assert.Len(t, row.Body, fiveMiB)
	})
}

func TestRunHTTPCheck_BodyReadErrorAndRetryFallbackOTel(t *testing.T) {
	newCapturingOTLP := func(t *testing.T) (*httptest.Server, func() []byte) {
		t.Helper()
		var mu sync.Mutex
		var buf bytes.Buffer
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			b, _ := io.ReadAll(r.Body)
			mu.Lock()
			buf.Write(b)
			mu.Unlock()
			w.WriteHeader(http.StatusOK)
		}))
		t.Cleanup(srv.Close)
		return srv, func() []byte {
			mu.Lock()
			defer mu.Unlock()
			return append([]byte(nil), buf.Bytes()...)
		}
	}

	t.Run("truncated body records tinybird failure and otel error metric", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			hj, ok := w.(http.Hijacker)
			require.True(t, ok)
			conn, bufrw, err := hj.Hijack()
			require.NoError(t, err)
			_, _ = bufrw.WriteString("HTTP/1.1 200 OK\r\nContent-Length: 1000\r\n\r\npartial")
			_ = bufrw.Flush()
			_ = conn.Close()
		}))
		defer srv.Close()

		otlp, otlpBody := newCapturingOTLP(t)
		var sent [][]byte
		h := handlers.Handler{TbClient: capturingTinybird(t, &sent), Region: "local"}

		req := request.HttpCheckerRequest{
			URL:         srv.URL,
			Method:      http.MethodGet,
			WorkspaceID: "1",
			MonitorID:   "1",
			Status:      "error",
			Timeout:     5000,
			Retry:       1,
		}
		req.OtelConfig.Endpoint = otlp.URL

		_, err := h.RunHTTPCheck(context.Background(), req)
		require.NoError(t, err)
		require.Len(t, sent, 1)

		var row struct {
			Error      uint8  `json:"error"`
			StatusCode int    `json:"statusCode"`
			Timing     string `json:"timing"`
			Message    string `json:"message"`
		}
		require.NoError(t, json.Unmarshal(sent[0], &row))
		assert.Equal(t, uint8(1), row.Error)
		assert.Equal(t, http.StatusOK, row.StatusCode)
		assert.NotEmpty(t, row.Timing)
		assert.Contains(t, row.Message, "Cannot read response body")

		require.Eventually(t, func() bool {
			return bytes.Contains(otlpBody(), []byte("openstatus.error"))
		}, 3*time.Second, 20*time.Millisecond)
		assert.False(t, bytes.Contains(otlpBody(), []byte("openstatus.status")))
	})

	t.Run("retry fallback populates result and exports otel error", func(t *testing.T) {
		otlp, otlpBody := newCapturingOTLP(t)
		var sent [][]byte
		h := handlers.Handler{TbClient: capturingTinybird(t, &sent), Region: "local"}

		req := request.HttpCheckerRequest{
			URL:         "://bad",
			Method:      http.MethodGet,
			WorkspaceID: "1",
			MonitorID:   "1",
			Status:      "error",
			Timeout:     1000,
			Retry:       1,
		}
		req.OtelConfig.Endpoint = otlp.URL

		res, err := h.RunHTTPCheck(context.Background(), req)
		require.NoError(t, err)
		assert.NotEmpty(t, res.Error)
		assert.Equal(t, "http", res.JobType)
		assert.Equal(t, "local", res.Region)
		assert.NotZero(t, res.Timestamp)
		require.Len(t, sent, 1)

		var row struct {
			Error     uint8  `json:"error"`
			Timestamp int64  `json:"timestamp"`
			Message   string `json:"message"`
		}
		require.NoError(t, json.Unmarshal(sent[0], &row))
		assert.Equal(t, uint8(1), row.Error)
		assert.Greater(t, row.Timestamp, int64(0))
		assert.NotEmpty(t, row.Message)

		require.Eventually(t, func() bool {
			return bytes.Contains(otlpBody(), []byte("openstatus.error"))
		}, 3*time.Second, 20*time.Millisecond)
		assert.False(t, bytes.Contains(otlpBody(), []byte("openstatus.status")))
	})
}
