package job_test

import (
	"context"
	"errors"
	"testing"

	"github.com/openstatushq/openstatus/apps/checker/pkg/job"
	v1 "github.com/openstatushq/openstatus/apps/checker/proto/private_location/v1"
)

func TestTCPJob_Success(t *testing.T) {

	monitor := &v1.TCPMonitor{
		Uri:     "openstatus.dev:80",
		Timeout: 10_000,
		Retry:   1,
	}
	data, err := job.NewJobRunner().TCPJob(context.Background(), monitor, "test-region")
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

func TestTCPJob_Failure(t *testing.T) {

	monitor := &v1.TCPMonitor{
		Uri:     "localhost:1234",
		Timeout: 1,
		Retry:   1,
	}

	data, err := job.NewJobRunner().TCPJob(context.Background(), monitor, "test-region")
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
	}
	if data.RequestStatus != "error" {
		t.Errorf("expected RequestStatus 'error', got '%s'", data.RequestStatus)
	}
	if data.Error != 1 {
		t.Errorf("expected Error 1, got %d", data.Error)
	}
}

func TestTCPJob_CancelledContextReturnsErrorWithSingleRetry(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	data, err := job.NewJobRunner().TCPJob(ctx, &v1.TCPMonitor{
		Uri:     "127.0.0.1:1",
		Timeout: 5000,
		Retry:   1,
	}, "test-region")
	if data != nil {
		t.Fatalf("expected nil data on cancelled context, got %+v", data)
	}
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled, got %v", err)
	}
}
