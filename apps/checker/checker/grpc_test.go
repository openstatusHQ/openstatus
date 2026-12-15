package checker_test

import (
	"context"
	"errors"
	"net"
	"strings"
	"testing"
	"time"

	"github.com/openstatushq/openstatus/apps/checker/checker"
	"golang.org/x/net/dns/dnsmessage"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/health/grpc_health_v1"
)

func TestCheckGRPCServing(t *testing.T) {
	target := newHealthServer(t, healthServerOptions{
		statuses: map[string]grpc_health_v1.HealthCheckResponse_ServingStatus{
			"": grpc_health_v1.HealthCheckResponse_SERVING,
		},
	})

	res, err := checker.CheckGRPC(context.Background(), 5000, target, "", checker.GRPCTLSModePlaintext, nil)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !res.Completed || !res.Healthy {
		t.Fatalf("expected a healthy completed check, got %+v", res)
	}
	if res.ServingStatus != checker.ServingStatusServing {
		t.Fatalf("expected SERVING, got %q", res.ServingStatus)
	}
	if res.GRPCCode != int64(codes.OK) {
		t.Fatalf("expected code OK, got %d", res.GRPCCode)
	}
	if res.Timing.FirstByteStart == 0 || res.Timing.FirstByteDone == 0 {
		t.Fatalf("expected the call phase to be timed, got %+v", res.Timing)
	}
	if res.Timing.TlsHandshakeStart != 0 || res.Timing.TlsHandshakeDone != 0 {
		t.Fatalf("plaintext must not record a TLS phase, got %+v", res.Timing)
	}
}

func TestCheckGRPCNamedService(t *testing.T) {
	target := newHealthServer(t, healthServerOptions{
		statuses: map[string]grpc_health_v1.HealthCheckResponse_ServingStatus{
			"checkout.v1.CheckoutService": grpc_health_v1.HealthCheckResponse_SERVING,
		},
	})

	res, err := checker.CheckGRPC(context.Background(), 5000, target, "checkout.v1.CheckoutService", checker.GRPCTLSModePlaintext, nil)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !res.Healthy {
		t.Fatalf("expected the named service to be healthy, got %+v", res)
	}
}

func TestCheckGRPCNotServing(t *testing.T) {
	// A loopback call rounds to 0 ms, which cannot be told apart from a latency
	// that was discarded. The delay makes the assertion mean something.
	target := newHealthServer(t, healthServerOptions{
		statuses: map[string]grpc_health_v1.HealthCheckResponse_ServingStatus{
			"": grpc_health_v1.HealthCheckResponse_NOT_SERVING,
		},
		delay: 30 * time.Millisecond,
	})

	res, err := checker.CheckGRPC(context.Background(), 5000, target, "", checker.GRPCTLSModePlaintext, nil)
	if err != nil {
		t.Fatalf("NOT_SERVING is an answer, not a transport failure: %v", err)
	}
	if !res.Completed {
		t.Fatal("expected Completed to be true")
	}
	if res.Healthy {
		t.Fatal("expected Healthy to be false")
	}
	if res.ServingStatus != checker.ServingStatusNotServing {
		t.Fatalf("expected NOT_SERVING, got %q", res.ServingStatus)
	}
	if res.Latency < 20 {
		t.Fatalf("a completed call must keep its measured latency, got %d", res.Latency)
	}
	if res.Timing.FirstByteDone == 0 {
		t.Fatalf("a completed call must keep its timing, got %+v", res.Timing)
	}
	if res.Message != "service reports NOT_SERVING" {
		t.Fatalf("unexpected message %q", res.Message)
	}
}

func TestCheckGRPCServiceUnknown(t *testing.T) {
	target := newHealthServer(t, healthServerOptions{
		statuses: map[string]grpc_health_v1.HealthCheckResponse_ServingStatus{
			"": grpc_health_v1.HealthCheckResponse_SERVING,
		},
	})

	res, err := checker.CheckGRPC(context.Background(), 5000, target, "missing.Service", checker.GRPCTLSModePlaintext, nil)
	if err != nil {
		t.Fatalf("an unknown service is an answer, not a transport failure: %v", err)
	}
	if !res.Completed || res.Healthy {
		t.Fatalf("expected a completed unhealthy check, got %+v", res)
	}
	if res.ServingStatus != checker.ServingStatusServiceUnknown {
		t.Fatalf("expected SERVICE_UNKNOWN, got %q", res.ServingStatus)
	}
	if !strings.Contains(res.Message, "missing.Service") {
		t.Fatalf("expected the message to name the service, got %q", res.Message)
	}
}

func TestCheckGRPCUnimplemented(t *testing.T) {
	target := newHealthServer(t, healthServerOptions{omitHealthService: true})

	res, err := checker.CheckGRPC(context.Background(), 5000, target, "", checker.GRPCTLSModePlaintext, nil)
	if err != nil {
		t.Fatalf("a reachable server without the health service still completed: %v", err)
	}
	if !res.Completed || res.Healthy {
		t.Fatalf("expected a completed unhealthy check, got %+v", res)
	}
	if res.GRPCCode != int64(codes.Unimplemented) {
		t.Fatalf("expected UNIMPLEMENTED, got code %d", res.GRPCCode)
	}
	if res.Message != "server does not implement grpc.health.v1.Health" {
		t.Fatalf("unexpected message %q", res.Message)
	}
	// Deliberately not empty. The metrics pipes read a NULL servingStatus as
	// "never reached the server" and drop the row from every latency
	// aggregate — but this check did reach the server and timed a real round
	// trip, so it has to carry a status to stay in them.
	if res.ServingStatus != checker.ServingStatusUnimplemented {
		t.Fatalf(
			"expected %q to keep the row in latency metrics, got %q",
			checker.ServingStatusUnimplemented, res.ServingStatus,
		)
	}
}

func TestCheckGRPCConnectionRefused(t *testing.T) {
	res, err := checker.CheckGRPC(context.Background(), 5000, closedPort(t), "", checker.GRPCTLSModePlaintext, nil)
	if err == nil {
		t.Fatal("expected a transport failure")
	}
	if res.Completed {
		t.Fatal("expected Completed to be false")
	}
	if res.Latency != 0 {
		t.Fatalf("a call that never completed has no latency, got %d", res.Latency)
	}
	if err.Error() != "connection refused" {
		t.Fatalf("unexpected message %q", err.Error())
	}
	if res.GRPCCode != int64(codes.Unavailable) {
		t.Fatalf("expected Unavailable, got %d", res.GRPCCode)
	}
}

func TestCheckGRPCTimeout(t *testing.T) {
	target := newHealthServer(t, healthServerOptions{
		statuses: map[string]grpc_health_v1.HealthCheckResponse_ServingStatus{
			"": grpc_health_v1.HealthCheckResponse_SERVING,
		},
		delay: 2 * time.Second,
	})

	res, err := checker.CheckGRPC(context.Background(), 200, target, "", checker.GRPCTLSModePlaintext, nil)
	if err == nil {
		t.Fatal("expected a deadline failure")
	}
	if res.Completed {
		t.Fatal("expected Completed to be false")
	}
	if !strings.HasPrefix(err.Error(), "timeout after") {
		t.Fatalf("unexpected message %q", err.Error())
	}
}

func TestCheckGRPCInvalidTarget(t *testing.T) {
	res, err := checker.CheckGRPC(context.Background(), 5000, "api.example.com", "", checker.GRPCTLSModeTLS, nil)
	if err == nil {
		t.Fatal("expected a portless target to be rejected")
	}
	// GRPCCode's zero value is codes.OK and callers persist it verbatim, so an
	// unset code records a check that never ran as a successful one.
	if res.GRPCCode != int64(codes.Unavailable) {
		t.Fatalf("expected Unavailable, got %d", res.GRPCCode)
	}
}

// A target that clears net.SplitHostPort but that grpc-go cannot parse is the
// only route into the grpc.NewClient error branch: a merely unreachable target
// constructs fine and fails later, on the call.
func TestCheckGRPCUnparseableTarget(t *testing.T) {
	res, err := checker.CheckGRPC(context.Background(), 5000, "ho%zzst:443", "", checker.GRPCTLSModePlaintext, nil)
	if !errors.Is(err, checker.ErrInvalidTarget) {
		t.Fatalf("expected ErrInvalidTarget for unparseable target, got %v", err)
	}
	if res.Completed {
		t.Fatal("expected Completed to be false")
	}
	if res.GRPCCode != int64(codes.Unavailable) {
		t.Fatalf("expected Unavailable, got %d", res.GRPCCode)
	}
}

func TestCheckGRPCTLSInsecureAcceptsSelfSigned(t *testing.T) {
	cert := newSelfSignedCert(t)
	target := newHealthServer(t, healthServerOptions{
		statuses: map[string]grpc_health_v1.HealthCheckResponse_ServingStatus{
			"": grpc_health_v1.HealthCheckResponse_SERVING,
		},
		cert: &cert,
	})

	res, err := checker.CheckGRPC(context.Background(), 5000, target, "", checker.GRPCTLSModeTLSInsecure, nil)
	if err != nil {
		t.Fatalf("tls_insecure must accept a self-signed certificate: %v", err)
	}
	if !res.Healthy {
		t.Fatalf("expected SERVING, got %+v", res)
	}
	if res.Timing.TlsHandshakeStart == 0 || res.Timing.TlsHandshakeDone == 0 {
		t.Fatalf("expected the TLS phase to be timed, got %+v", res.Timing)
	}
}

func TestCheckGRPCTLSRejectsSelfSigned(t *testing.T) {
	cert := newSelfSignedCert(t)
	target := newHealthServer(t, healthServerOptions{
		statuses: map[string]grpc_health_v1.HealthCheckResponse_ServingStatus{
			"": grpc_health_v1.HealthCheckResponse_SERVING,
		},
		cert: &cert,
	})

	res, err := checker.CheckGRPC(context.Background(), 5000, target, "", checker.GRPCTLSModeTLS, nil)
	if err == nil {
		t.Fatal("tls mode must reject a self-signed certificate")
	}
	if res.Completed {
		t.Fatal("expected Completed to be false")
	}
	if err.Error() != "certificate verification failed" {
		t.Fatalf("unexpected message %q", err.Error())
	}
	if strings.Contains(err.Error(), "openstatus-test") || strings.Contains(err.Error(), "x509") {
		t.Fatalf("the certificate subject must never reach the caller: %q", err.Error())
	}
}

func TestCheckGRPCTLSAgainstPlaintextServer(t *testing.T) {
	target := newHealthServer(t, healthServerOptions{
		statuses: map[string]grpc_health_v1.HealthCheckResponse_ServingStatus{
			"": grpc_health_v1.HealthCheckResponse_SERVING,
		},
	})

	if _, err := checker.CheckGRPC(context.Background(), 2000, target, "", checker.GRPCTLSModeTLS, nil); err == nil {
		t.Fatal("expected TLS against a plaintext server to fail")
	}
}

func TestCheckGRPCMetadataReachesTheServer(t *testing.T) {
	target := newHealthServer(t, healthServerOptions{
		statuses: map[string]grpc_health_v1.HealthCheckResponse_ServingStatus{
			"": grpc_health_v1.HealthCheckResponse_SERVING,
		},
	})

	res, err := checker.CheckGRPC(context.Background(), 5000, target, "", checker.GRPCTLSModePlaintext,
		map[string]string{"authorization": "Bearer token"})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !res.Healthy {
		t.Fatalf("expected SERVING, got %+v", res)
	}
}

func useGRPCStubDNS(t *testing.T, delay time.Duration, host string, aaaa [][16]byte, a [][4]byte) {
	t.Helper()

	conn, err := net.ListenUDP("udp", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatalf("listen udp: %v", err)
	}
	t.Cleanup(func() { conn.Close() })

	go func() {
		buf := make([]byte, 512)
		for {
			n, peer, err := conn.ReadFromUDP(buf)
			if err != nil {
				return
			}
			var p dnsmessage.Parser
			hdr, err := p.Start(buf[:n])
			if err != nil {
				continue
			}
			q, err := p.Question()
			if err != nil {
				continue
			}
			if delay > 0 {
				time.Sleep(delay)
			}
			qname := strings.TrimSuffix(strings.ToLower(q.Name.String()), ".")
			rcode := dnsmessage.RCodeNameError
			if qname == host {
				rcode = dnsmessage.RCodeSuccess
			}
			b := dnsmessage.NewBuilder(nil, dnsmessage.Header{
				ID: hdr.ID, Response: true, Authoritative: true, RecursionAvailable: true, RCode: rcode,
			})
			_ = b.StartQuestions()
			_ = b.Question(q)
			_ = b.StartAnswers()
			if rcode == dnsmessage.RCodeSuccess {
				rh := dnsmessage.ResourceHeader{Name: q.Name, Class: dnsmessage.ClassINET, TTL: 60}
				switch q.Type {
				case dnsmessage.TypeA:
					for _, ip := range a {
						_ = b.AResource(rh, dnsmessage.AResource{A: ip})
					}
				case dnsmessage.TypeAAAA:
					for _, ip := range aaaa {
						_ = b.AAAAResource(rh, dnsmessage.AAAAResource{AAAA: ip})
					}
				}
			}
			if reply, err := b.Finish(); err == nil {
				_, _ = conn.WriteToUDP(reply, peer)
			}
		}
	}()

	serverAddr := conn.LocalAddr().String()
	checker.SetResolverForTest(t, &net.Resolver{
		PreferGo: true,
		Dial: func(ctx context.Context, _, _ string) (net.Conn, error) {
			var d net.Dialer
			return d.DialContext(ctx, "udp", serverAddr)
		},
	})
}

func TestCheckGRPC_DNSTimingRunsThroughDialer(t *testing.T) {
	target := newHealthServer(t, healthServerOptions{
		statuses: map[string]grpc_health_v1.HealthCheckResponse_ServingStatus{
			"": grpc_health_v1.HealthCheckResponse_SERVING,
		},
	})
	_, port, err := net.SplitHostPort(target)
	if err != nil {
		t.Fatalf("split host port: %v", err)
	}

	useGRPCStubDNS(t, 25*time.Millisecond, "grpc-dns.example", nil, [][4]byte{{127, 0, 0, 1}})

	res, err := checker.CheckGRPC(context.Background(), 5000, net.JoinHostPort("grpc-dns.example", port), "", checker.GRPCTLSModePlaintext, nil)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !res.Healthy {
		t.Fatalf("expected healthy check, got %+v", res)
	}
	if dnsMs := res.Timing.DnsDone - res.Timing.DnsStart; dnsMs < 20 {
		t.Fatalf("expected DNS timing to capture resolver delay (>=20ms), got %dms (%+v)", dnsMs, res.Timing)
	}
}

func TestCheckGRPC_FallsBackAcrossResolvedIPs(t *testing.T) {
	target := newHealthServer(t, healthServerOptions{
		statuses: map[string]grpc_health_v1.HealthCheckResponse_ServingStatus{
			"": grpc_health_v1.HealthCheckResponse_SERVING,
		},
	})
	_, port, err := net.SplitHostPort(target)
	if err != nil {
		t.Fatalf("split host port: %v", err)
	}

	// ::1 is not listening on port (health server binds 127.0.0.1), so dialing
	// must fall back to 127.0.0.1 and succeed.
	useGRPCStubDNS(t, 0, "grpc-dualstack.example",
		[][16]byte{{0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1}},
		[][4]byte{{127, 0, 0, 1}},
	)

	res, err := checker.CheckGRPC(context.Background(), 5000, net.JoinHostPort("grpc-dualstack.example", port), "", checker.GRPCTLSModePlaintext, nil)
	if err != nil {
		t.Fatalf("expected fallback to IPv4 loopback to succeed, got %v", err)
	}
	if !res.Healthy {
		t.Fatalf("expected healthy check after IP fallback, got %+v", res)
	}
}

func TestCheckGRPC_UnimplementedClearsIncompleteTransferPhase(t *testing.T) {
	target := newHealthServer(t, healthServerOptions{omitHealthService: true})

	res, err := checker.CheckGRPC(context.Background(), 5000, target, "", checker.GRPCTLSModePlaintext, nil)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if res.Timing.TransferStart != 0 || res.Timing.TransferDone != 0 {
		t.Fatalf("expected incomplete transfer phase to be cleared on UNIMPLEMENTED, got %+v", res.Timing)
	}
}

func TestCheckGRPC_BlackholedFirstIPFallsBackWithinTimeout(t *testing.T) {
	target := newHealthServer(t, healthServerOptions{
		statuses: map[string]grpc_health_v1.HealthCheckResponse_ServingStatus{
			"": grpc_health_v1.HealthCheckResponse_SERVING,
		},
	})
	_, port, err := net.SplitHostPort(target)
	if err != nil {
		t.Fatalf("split host port: %v", err)
	}

	useGRPCStubDNS(t, 0, "grpc-blackhole.example", nil, [][4]byte{{192, 0, 2, 1}, {127, 0, 0, 1}})
	checker.SetGRPCTCPDialForTest(t, func(attemptCtx context.Context, addr string) (net.Conn, error) {
		host, _, err := net.SplitHostPort(addr)
		if err == nil && host == "192.0.2.1" {
			<-attemptCtx.Done()
			return nil, attemptCtx.Err()
		}
		var d net.Dialer
		return d.DialContext(attemptCtx, "tcp", addr)
	})

	res, err := checker.CheckGRPC(context.Background(), 400, net.JoinHostPort("grpc-blackhole.example", port), "", checker.GRPCTLSModePlaintext, nil)
	if err != nil {
		t.Fatalf("expected fallback within 400ms probe budget to succeed, got %v", err)
	}
	if !res.Completed || !res.Healthy {
		t.Fatalf("expected healthy completed check after fallback, got %+v", res)
	}
}

func TestCheckGRPC_CancelsInFlightOnContextCancel(t *testing.T) {
	target := newHealthServer(t, healthServerOptions{
		statuses: map[string]grpc_health_v1.HealthCheckResponse_ServingStatus{
			"": grpc_health_v1.HealthCheckResponse_SERVING,
		},
		delay: 2 * time.Second,
	})

	ctx, cancel := context.WithCancel(context.Background())
	time.AfterFunc(50*time.Millisecond, cancel)

	start := time.Now()
	res, err := checker.CheckGRPC(ctx, 5000, target, "", checker.GRPCTLSModePlaintext, nil)
	elapsed := time.Since(start)

	if !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled, got %v", err)
	}
	if res.Completed {
		t.Fatalf("expected incomplete result on cancellation, got %+v", res)
	}
	if elapsed >= 500*time.Millisecond {
		t.Fatalf("CheckGRPC() took %v after context cancellation, expected <500ms", elapsed)
	}
}
