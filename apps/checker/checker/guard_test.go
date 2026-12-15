package checker_test

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"google.golang.org/grpc/health/grpc_health_v1"

	"github.com/openstatushq/openstatus/apps/checker/checker"
	"github.com/openstatushq/openstatus/apps/checker/request"
)

const privateTargetMessage = "Target resolves to a private or internal address"

func TestGuardBlocksHTTPToLoopback(t *testing.T) {
	var hits int
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits++
	}))
	defer srv.Close()

	checker.BlockPrivateTargetsForTest(t)

	client := checker.NewHTTPClient(5*time.Second, true)
	// An edge-owned header a caller would forge to pose as another client: it
	// only matters if the request reaches a service behind the edge.
	got, err := checker.Http(context.Background(), client, request.HttpCheckerRequest{
		URL:    srv.URL,
		Method: http.MethodGet,
		Headers: []struct {
			Key   string `json:"key"`
			Value string `json:"value"`
		}{{Key: "fly-client-ip", Value: "203.0.113.1"}},
	})
	if err != nil {
		t.Fatalf("Http() error = %v", err)
	}
	if got.Error != privateTargetMessage {
		t.Errorf("Http() Error = %q, want %q", got.Error, privateTargetMessage)
	}
	if hits != 0 {
		t.Errorf("server received %d requests, want 0", hits)
	}
}

// A hostname is checked on the address it resolves to, not on how it is spelled.
func TestGuardBlocksHTTPToNameResolvingToLoopback(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	defer srv.Close()

	checker.BlockPrivateTargetsForTest(t)

	_, port, _ := net.SplitHostPort(strings.TrimPrefix(srv.URL, "http://"))
	client := checker.NewHTTPClient(5*time.Second, true)
	got, err := checker.Http(context.Background(), client, request.HttpCheckerRequest{URL: "http://localhost:" + port, Method: http.MethodGet})
	if err != nil {
		t.Fatalf("Http() error = %v", err)
	}
	if got.Error != privateTargetMessage {
		t.Errorf("Http() Error = %q, want %q", got.Error, privateTargetMessage)
	}
}

func TestGuardBlocksTCPToLoopback(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	defer ln.Close()

	if _, err := checker.PingTCP(context.Background(), 5000, ln.Addr().String()); err != nil {
		t.Fatalf("PingTCP() with the guard off: %v", err)
	}

	checker.BlockPrivateTargetsForTest(t)

	if _, err := checker.PingTCP(context.Background(), 5000, ln.Addr().String()); !errors.Is(err, checker.ErrPrivateTarget) {
		t.Errorf("PingTCP() error = %v, want ErrPrivateTarget", err)
	}
}

func TestGuardBlocksGRPCToLoopback(t *testing.T) {
	addr := newHealthServer(t, healthServerOptions{
		statuses: map[string]grpc_health_v1.HealthCheckResponse_ServingStatus{"": grpc_health_v1.HealthCheckResponse_SERVING},
	})

	checker.BlockPrivateTargetsForTest(t)

	got, err := checker.CheckGRPC(context.Background(), 5000, addr, "", checker.GRPCTLSModePlaintext, nil)
	if err == nil {
		t.Fatalf("CheckGRPC() = %+v, want an error", got)
	}
	if !strings.Contains(err.Error(), checker.ErrPrivateTarget.Error()) {
		t.Errorf("CheckGRPC() error = %v, want it to mention the private target", err)
	}
}

func TestGuardBlocksICMPToLoopback(t *testing.T) {
	checker.BlockPrivateTargetsForTest(t)

	if _, err := checker.PingICMP(context.Background(), 1000, "127.0.0.1"); !errors.Is(err, checker.ErrPrivateTarget) {
		t.Errorf("PingICMP() error = %v, want ErrPrivateTarget", err)
	}
}
