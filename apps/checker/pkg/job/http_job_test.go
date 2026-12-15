package job_test

import (
	"bytes"
	"context"
	"net"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/openstatushq/openstatus/apps/checker/pkg/job"
	v1 "github.com/openstatushq/openstatus/apps/checker/proto/private_location/v1"
	"github.com/openstatushq/openstatus/apps/checker/request"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Save original checker.Http for restoration

func TestHTTPJob_Success(t *testing.T) {

	// Mock checker.Http to simulate success

	monitor := &v1.HTTPMonitor{
		Url:     "https://openstat.us",
		Method:  "GET",
		Timeout: 10000,
		Retry:   2,
	}

	data, err := job.NewJobRunner().HTTPJob(context.Background(), monitor, "test-region")
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
	}
	if data.RequestStatus != "success" {
		t.Errorf("expected RequestStatus 'success', got '%s'", data.RequestStatus)
	}
	if data.Error != 0 {
		t.Errorf("expected Error 0, got %d", data.Error)
	}
}

func TestHTTPJob_Failure(t *testing.T) {

	monitor := &v1.HTTPMonitor{
		Url:     "https://localhost:1234",
		Method:  "GET",
		Timeout: 1000,
		Retry:   1,
	}

	data, err := job.NewJobRunner().HTTPJob(context.Background(), monitor, "test-region")
	if err != nil {
		t.Fatalf("expected no Go error, got %v", err)
	}
	if data == nil {
		t.Fatalf("expected data to be populated, got nil")
	}
	if data.Message == "" {
		t.Errorf("expected error message to be populated for transport failure")
	}
}

func TestProtoStringAssertionToComparator(t *testing.T) {
	tests := []struct {
		name      string
		input     v1.StringComparator
		want      request.StringComparator
		expectErr bool
	}{
		{
			name:      "Contains",
			input:     v1.StringComparator_STRING_COMPARATOR_CONTAINS,
			want:      request.StringContains,
			expectErr: false,
		},
		{
			name:      "NotContains",
			input:     v1.StringComparator_STRING_COMPARATOR_NOT_CONTAINS,
			want:      request.StringNotContains,
			expectErr: false,
		},
		{
			name:      "Equals",
			input:     v1.StringComparator_STRING_COMPARATOR_EQUAL,
			want:      request.StringEquals,
			expectErr: false,
		},
		{
			name:      "NotEquals",
			input:     v1.StringComparator_STRING_COMPARATOR_NOT_EQUAL,
			want:      request.StringNotEquals,
			expectErr: false,
		},
		{
			name:      "Empty",
			input:     v1.StringComparator_STRING_COMPARATOR_EMPTY,
			want:      request.StringEmpty,
			expectErr: false,
		},
		{
			name:      "NotEmpty",
			input:     v1.StringComparator_STRING_COMPARATOR_NOT_EMPTY,
			want:      request.StringNotEmpty,
			expectErr: false,
		},
		{
			name:      "Unknown",
			input:     v1.StringComparator(999),
			want:      "",
			expectErr: true,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := job.ProtoStringAssertionToComparator(tt.input)
			if tt.expectErr {
				assert.Error(t, err)
			} else {
				assert.NoError(t, err)
				assert.Equal(t, tt.want, got)
			}
		})
	}
}

func TestProtoNumberAssertionToComparator(t *testing.T) {
	tests := []struct {
		name      string
		input     v1.NumberComparator
		want      request.NumberComparator
		expectErr bool
	}{
		{"Equal", v1.NumberComparator_NUMBER_COMPARATOR_EQUAL, request.NumberEquals, false},
		{"NotEqual", v1.NumberComparator_NUMBER_COMPARATOR_NOT_EQUAL, request.NumberNotEquals, false},
		{"GreaterThan", v1.NumberComparator_NUMBER_COMPARATOR_GREATER_THAN, request.NumberGreaterThan, false},
		{"GreaterThanOrEqual", v1.NumberComparator_NUMBER_COMPARATOR_GREATER_THAN_OR_EQUAL, request.NumberGreaterThanEqual, false},
		{"LessThan", v1.NumberComparator_NUMBER_COMPARATOR_LESS_THAN, request.NumberLowerThan, false},
		{"LessThanOrEqual", v1.NumberComparator_NUMBER_COMPARATOR_LESS_THAN_OR_EQUAL, request.NumberLowerThanEqual, false},
		{"Unknown", v1.NumberComparator(999), "", true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := job.ProtoNumberAssertionToComparator(tt.input)
			if tt.expectErr {
				assert.Error(t, err)
			} else {
				assert.NoError(t, err)
				assert.Equal(t, tt.want, got)
			}
		})
	}
}

// TestHTTPJob_HeaderAssertions ensures that header assertions influence the
// request status for the private location scheduler, matching the behaviour of
// the public checker. Regression test for a bug where the result of
// HeaderEvaluate was discarded, so a failing header assertion was still
// reported as a success.
func TestHTTPJob_HeaderAssertions(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Custom", "actual")
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()

	newMonitor := func(target string) *v1.HTTPMonitor {
		return &v1.HTTPMonitor{
			Url:     srv.URL,
			Method:  "GET",
			Timeout: 10000,
			Retry:   1,
			HeaderAssertions: []*v1.HeaderAssertion{
				{
					Key:        "x-custom",
					Comparator: v1.StringComparator_STRING_COMPARATOR_EQUAL,
					Target:     target,
				},
			},
		}
	}

	t.Run("failing header assertion marks request as error", func(t *testing.T) {
		monitor := newMonitor("expected")

		data, err := job.NewJobRunner().HTTPJob(context.Background(), monitor, "test-region")
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}
		assert.Equal(t, "error", data.RequestStatus)
		assert.Equal(t, uint8(1), data.Error)
	})

	t.Run("passing header assertion keeps request successful", func(t *testing.T) {
		monitor := newMonitor("actual")

		data, err := job.NewJobRunner().HTTPJob(context.Background(), monitor, "test-region")
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}
		assert.Equal(t, "success", data.RequestStatus)
		assert.Equal(t, uint8(0), data.Error)
	})
}

// A failed check has to carry a message: it ends up as the alert body, which
// was empty for every private location HTTP monitor.
func TestHTTPJob_FailureMessage(t *testing.T) {
	t.Run("reports the status code", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusInternalServerError)
		}))
		defer srv.Close()

		monitor := &v1.HTTPMonitor{Url: srv.URL, Method: "GET", Timeout: 10000, Retry: 1}

		data, err := job.NewJobRunner().HTTPJob(context.Background(), monitor, "test-region")
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}
		assert.Equal(t, uint8(1), data.Error)
		assert.Equal(t, "Request failed with status code 500", data.Message)
	})

	t.Run("reports a failed assertion on a 2xx", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusOK)
		}))
		defer srv.Close()

		monitor := &v1.HTTPMonitor{
			Url: srv.URL, Method: "GET", Timeout: 10000, Retry: 1,
			HeaderAssertions: []*v1.HeaderAssertion{
				{Key: "X-Missing", Comparator: v1.StringComparator_STRING_COMPARATOR_EQUAL, Target: "expected"},
			},
		}

		data, err := job.NewJobRunner().HTTPJob(context.Background(), monitor, "test-region")
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}
		assert.Equal(t, uint8(1), data.Error)
		assert.Equal(t, "Assertions failed", data.Message)
	})

	t.Run("keeps a successful check message empty", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusOK)
		}))
		defer srv.Close()

		monitor := &v1.HTTPMonitor{Url: srv.URL, Method: "GET", Timeout: 10000, Retry: 1}

		data, err := job.NewJobRunner().HTTPJob(context.Background(), monitor, "test-region")
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}
		assert.Equal(t, uint8(0), data.Error)
		assert.Empty(t, data.Message)
	})
}

func TestHTTPJob_BodyCapAndRetryError(t *testing.T) {
	t.Run("degraded check caps stored body at 5 MiB", func(t *testing.T) {
		const fiveMiB = 5 << 20
		payload := bytes.Repeat([]byte("x"), 6<<20)
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			time.Sleep(15 * time.Millisecond)
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write(payload)
		}))
		defer srv.Close()

		degradedAt := int64(1)
		monitor := &v1.HTTPMonitor{
			Url:        srv.URL,
			Method:     "GET",
			Timeout:    5000,
			Retry:      1,
			DegradedAt: &degradedAt,
		}

		data, err := job.NewJobRunner().HTTPJob(context.Background(), monitor, "test-region")
		require.NoError(t, err)
		assert.Equal(t, "degraded", data.RequestStatus)
		assert.Len(t, data.Body, fiveMiB)
	})

	t.Run("retry error on budget expiry does not embed response body", func(t *testing.T) {
		const secretMarker = "PRIVATE_JOB_SECRET_BODY"
		job.SetHTTPJobRetryBudgetForTest(t, 50*time.Millisecond)
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusInternalServerError)
			_, _ = w.Write([]byte(secretMarker))
		}))
		defer srv.Close()

		monitor := &v1.HTTPMonitor{
			Url:     srv.URL,
			Method:  "GET",
			Timeout: 5000,
			Retry:   3,
		}

		_, err := job.NewJobRunner().HTTPJob(context.Background(), monitor, "test-region")
		require.Error(t, err)
		assert.Contains(t, err.Error(), "Request failed with status code 500")
		assert.NotContains(t, err.Error(), secretMarker)
	})

	t.Run("negative DegradedAt does not persist response body", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("response-body"))
		}))
		defer srv.Close()

		degradedAt := int64(-1)
		monitor := &v1.HTTPMonitor{
			Url:        srv.URL,
			Method:     "GET",
			Timeout:    5000,
			Retry:      1,
			DegradedAt: &degradedAt,
		}

		data, err := job.NewJobRunner().HTTPJob(context.Background(), monitor, "test-region")
		require.NoError(t, err)
		assert.Equal(t, "success", data.RequestStatus)
		assert.Empty(t, data.Body)
	})
}

func TestHTTPJob_TransportErrorFailsDespiteAssertions(t *testing.T) {
	t.Run("connection refused fails despite matching assertions", func(t *testing.T) {
		ln, err := net.Listen("tcp", "127.0.0.1:0")
		require.NoError(t, err)
		addr := ln.Addr().String()
		require.NoError(t, ln.Close())

		monitor := &v1.HTTPMonitor{
			Url:     "http://" + addr,
			Method:  "GET",
			Timeout: 1000,
			Retry:   1,
			StatusCodeAssertions: []*v1.StatusCodeAssertion{
				{Comparator: v1.NumberComparator_NUMBER_COMPARATOR_NOT_EQUAL, Target: 500},
			},
			BodyAssertions: []*v1.BodyAssertion{
				{Comparator: v1.StringComparator_STRING_COMPARATOR_NOT_CONTAINS, Target: "error"},
			},
		}

		data, err := job.NewJobRunner().HTTPJob(context.Background(), monitor, "test-region")
		require.NoError(t, err)
		require.NotNil(t, data)
		assert.Equal(t, "error", data.RequestStatus)
		assert.Equal(t, uint8(1), data.Error)
		assert.NotEmpty(t, data.Message)
	})

	t.Run("truncated 200 OK body read error fails despite status and body assertions", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			hj, ok := w.(http.Hijacker)
			require.True(t, ok)
			conn, bufrw, err := hj.Hijack()
			require.NoError(t, err)
			_, _ = bufrw.WriteString("HTTP/1.1 200 OK\r\nContent-Length: 1000\r\n\r\npartial")
			_ = bufrw.Flush()
			_ = conn.Close()
		}))
		defer srv.Close()

		monitor := &v1.HTTPMonitor{
			Url:     srv.URL,
			Method:  "GET",
			Timeout: 1000,
			Retry:   1,
			StatusCodeAssertions: []*v1.StatusCodeAssertion{
				{Comparator: v1.NumberComparator_NUMBER_COMPARATOR_EQUAL, Target: 200},
			},
			BodyAssertions: []*v1.BodyAssertion{
				{Comparator: v1.StringComparator_STRING_COMPARATOR_NOT_CONTAINS, Target: "error"},
			},
		}

		data, err := job.NewJobRunner().HTTPJob(context.Background(), monitor, "test-region")
		require.NoError(t, err)
		require.NotNil(t, data)
		assert.Equal(t, "error", data.RequestStatus)
		assert.Equal(t, uint8(1), data.Error)
		assert.Contains(t, data.Message, "Cannot read response body")
	})
}

func TestHTTPJob_CancelledContextReturnsErrorWithSingleRetry(t *testing.T) {
	t.Run("pre-cancelled context skips OTLP export", func(t *testing.T) {
		var otlpCalls atomic.Int64
		otlp := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			otlpCalls.Add(1)
			w.WriteHeader(http.StatusOK)
		}))
		defer otlp.Close()

		ctx, cancel := context.WithCancel(context.Background())
		cancel()

		data, err := job.NewJobRunner().HTTPJob(ctx, &v1.HTTPMonitor{
			Url:        "http://127.0.0.1:1",
			Method:     "GET",
			Timeout:    1000,
			Retry:      1,
			OtelConfig: &v1.OtelConfig{Endpoint: otlp.URL},
		}, "test-region")
		require.ErrorIs(t, err, context.Canceled)
		assert.Nil(t, data)
		assert.Zero(t, otlpCalls.Load())
	})

	t.Run("mid-request cancellation skips OTLP export", func(t *testing.T) {
		var otlpCalls atomic.Int64
		otlp := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			otlpCalls.Add(1)
			w.WriteHeader(http.StatusOK)
		}))
		defer otlp.Close()

		ctx, cancel := context.WithCancel(context.Background())
		defer cancel()

		target := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
			cancel()
			<-r.Context().Done()
		}))
		defer target.Close()

		data, err := job.NewJobRunner().HTTPJob(ctx, &v1.HTTPMonitor{
			Url:        target.URL,
			Method:     "GET",
			Timeout:    5000,
			Retry:      1,
			OtelConfig: &v1.OtelConfig{Endpoint: otlp.URL},
		}, "test-region")
		require.ErrorIs(t, err, context.Canceled)
		assert.Nil(t, data)
		assert.Zero(t, otlpCalls.Load())
	})
}
