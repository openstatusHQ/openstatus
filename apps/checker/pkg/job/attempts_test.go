package job_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"google.golang.org/grpc/health/grpc_health_v1"

	"github.com/openstatushq/openstatus/apps/checker/checker"
	"github.com/openstatushq/openstatus/apps/checker/internal/dnsstub"
	"github.com/openstatushq/openstatus/apps/checker/pkg/job"
	v1 "github.com/openstatushq/openstatus/apps/checker/proto/private_location/v1"
)

func TestHTTPJob_RecordsAttempts(t *testing.T) {
	tests := []struct {
		name     string
		statuses []int
		retry    int64
		want     int
	}{
		{name: "first try passes", statuses: []int{http.StatusOK}, retry: 2, want: 1},
		{name: "fails then passes", statuses: []int{http.StatusServiceUnavailable, http.StatusOK}, retry: 2, want: 2},
		{name: "every attempt fails", statuses: []int{http.StatusInternalServerError, http.StatusInternalServerError}, retry: 2, want: 2},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			calls := 0
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(tt.statuses[calls])
				calls++
			}))
			t.Cleanup(server.Close)

			data, err := job.NewJobRunner().HTTPJob(context.Background(), &v1.HTTPMonitor{
				Url:     server.URL,
				Method:  http.MethodGet,
				Timeout: 1000,
				Retry:   tt.retry,
			}, "test-region")
			require.NoError(t, err)

			assert.Equal(t, tt.want, data.Attempts)
		})
	}
}

func TestTCPJob_RecordsAttemptsWhenEveryAttemptFails(t *testing.T) {
	data, err := job.NewJobRunner().TCPJob(context.Background(), &v1.TCPMonitor{
		Uri:     closedGRPCPort(t),
		Timeout: 50,
		Retry:   2,
	}, "test-region")
	require.NoError(t, err)

	assert.Equal(t, 2, data.Attempts)
}

func TestDNSJob_RecordsAttemptsWhenEveryAttemptFails(t *testing.T) {
	// Both attempts must fit in one retry budget, so lookups have to fail fast.
	dnsstub.UseNXDomain(t)

	data, err := job.NewJobRunner().DNSJob(context.Background(), &v1.DNSMonitor{
		Uri:     "openstatus-does-not-resolve.invalid",
		Timeout: 5000,
		Retry:   2,
	}, "test-region")
	require.NoError(t, err)

	assert.Equal(t, 2, data.Attempts)
}

func TestGRPCJob_RecordsAttempts(t *testing.T) {
	t.Run("first try passes", func(t *testing.T) {
		target, _ := grpcJobServer(t, grpc_health_v1.HealthCheckResponse_SERVING, 0)

		data, err := job.NewJobRunner().GRPCJob(context.Background(), &v1.GRPCMonitor{
			Uri:     target,
			TlsMode: "plaintext",
			Timeout: 1000,
			Retry:   2,
		}, "test-region")
		require.NoError(t, err)

		assert.Equal(t, 1, data.Attempts)
	})

	t.Run("every attempt fails", func(t *testing.T) {
		data, err := job.NewJobRunner().GRPCJob(context.Background(), &v1.GRPCMonitor{
			Uri:     closedGRPCPort(t),
			TlsMode: "plaintext",
			Timeout: 200,
			Retry:   2,
		}, "test-region")
		require.NoError(t, err)

		assert.Equal(t, 2, data.Attempts)
	})
}

func TestICMPJob_RecordsAttemptsWhenEveryAttemptFails(t *testing.T) {
	data, err := job.NewJobRunner().ICMPJob(context.Background(), &v1.ICMPMonitor{
		Uri:     "nonexistent-host-openstatus-test.invalid",
		Timeout: 1000,
		Retry:   2,
	}, "test-region")
	require.NoError(t, err)

	assert.Equal(t, 2, data.Attempts)
}

func TestGRPCJob_InvalidTargetDoesNotRetry(t *testing.T) {
	for _, target := range []string{"no-port.example.com", "ho%zzst:443"} {
		t.Run(target, func(t *testing.T) {
			data, err := job.NewJobRunner().GRPCJob(context.Background(), &v1.GRPCMonitor{
				Uri:     target,
				TlsMode: "plaintext",
				Timeout: 500,
				Retry:   3,
			}, "test-region")
			require.NoError(t, err)
			assert.Equal(t, 1, data.Attempts)
		})
	}
}

func TestJobs_PrivateTargetDoesNotRetry(t *testing.T) {
	block := func(t *testing.T) {
		t.Helper()
		checker.BlockPrivateTargets(true)
		t.Cleanup(func() { checker.BlockPrivateTargets(false) })
	}

	t.Run("http", func(t *testing.T) {
		block(t)
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusOK)
		}))
		t.Cleanup(srv.Close)

		data, err := job.NewJobRunner().HTTPJob(context.Background(), &v1.HTTPMonitor{
			Url:     srv.URL,
			Method:  http.MethodGet,
			Timeout: 500,
			Retry:   3,
		}, "test-region")
		require.NoError(t, err)
		assert.Equal(t, 1, data.Attempts)
		assert.Equal(t, "error", data.RequestStatus)
		assert.Equal(t, uint8(1), data.Error)
	})

	t.Run("tcp", func(t *testing.T) {
		block(t)
		data, err := job.NewJobRunner().TCPJob(context.Background(), &v1.TCPMonitor{
			Uri:     closedGRPCPort(t),
			Timeout: 500,
			Retry:   3,
		}, "test-region")
		require.NoError(t, err)
		assert.Equal(t, 1, data.Attempts)
		assert.Equal(t, "error", data.RequestStatus)
		assert.Equal(t, 1, data.Error)
	})

	t.Run("icmp", func(t *testing.T) {
		block(t)
		data, err := job.NewJobRunner().ICMPJob(context.Background(), &v1.ICMPMonitor{
			Uri:     "127.0.0.1",
			Timeout: 500,
			Retry:   3,
		}, "test-region")
		require.NoError(t, err)
		assert.Equal(t, 1, data.Attempts)
		assert.Equal(t, "error", data.RequestStatus)
		assert.Equal(t, 1, data.Error)
	})

	t.Run("grpc", func(t *testing.T) {
		block(t)
		data, err := job.NewJobRunner().GRPCJob(context.Background(), &v1.GRPCMonitor{
			Uri:     closedGRPCPort(t),
			TlsMode: "plaintext",
			Timeout: 500,
			Retry:   3,
		}, "test-region")
		require.NoError(t, err)
		assert.Equal(t, 1, data.Attempts)
		assert.Equal(t, "error", data.RequestStatus)
		assert.Equal(t, 1, data.Error)
	})
}

func TestJobs_NegativeRetryFallsBackToDefaultThree(t *testing.T) {
	t.Run("http", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusInternalServerError)
		}))
		t.Cleanup(srv.Close)

		data, err := job.NewJobRunner().HTTPJob(context.Background(), &v1.HTTPMonitor{
			Url:     srv.URL,
			Method:  http.MethodGet,
			Timeout: 500,
			Retry:   -1,
		}, "test-region")
		require.NoError(t, err)
		assert.Equal(t, 3, data.Attempts)
	})

	t.Run("tcp", func(t *testing.T) {
		data, err := job.NewJobRunner().TCPJob(context.Background(), &v1.TCPMonitor{
			Uri:     closedGRPCPort(t),
			Timeout: 50,
			Retry:   -1,
		}, "test-region")
		require.NoError(t, err)
		assert.Equal(t, 3, data.Attempts)
	})

	t.Run("icmp", func(t *testing.T) {
		data, err := job.NewJobRunner().ICMPJob(context.Background(), &v1.ICMPMonitor{
			Uri:     "nonexistent-host-openstatus-test.invalid",
			Timeout: 200,
			Retry:   -1,
		}, "test-region")
		require.NoError(t, err)
		assert.Equal(t, 3, data.Attempts)
	})

	t.Run("dns", func(t *testing.T) {
		dnsstub.UseNXDomain(t)
		data, err := job.NewJobRunner().DNSJob(context.Background(), &v1.DNSMonitor{
			Uri:     "openstatus-does-not-resolve.invalid",
			Timeout: 5000,
			Retry:   -1,
		}, "test-region")
		require.NoError(t, err)
		assert.Equal(t, 3, data.Attempts)
	})

	t.Run("grpc", func(t *testing.T) {
		data, err := job.NewJobRunner().GRPCJob(context.Background(), &v1.GRPCMonitor{
			Uri:     closedGRPCPort(t),
			TlsMode: "plaintext",
			Timeout: 200,
			Retry:   -1,
		}, "test-region")
		require.NoError(t, err)
		assert.Equal(t, 3, data.Attempts)
	})
}
