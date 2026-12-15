package checker

import (
	"context"
	"errors"
	"net"
	"testing"
	"time"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

func TestParseGRPCTLSMode(t *testing.T) {
	cases := map[string]GRPCTLSMode{
		"plaintext":    GRPCTLSModePlaintext,
		"tls_insecure": GRPCTLSModeTLSInsecure,
		"tls":          GRPCTLSModeTLS,
		"":             GRPCTLSModeTLS,
		"nonsense":     GRPCTLSModeTLS,
	}

	for input, want := range cases {
		if got := ParseGRPCTLSMode(input); got != want {
			t.Errorf("ParseGRPCTLSMode(%q) = %q, want %q", input, got, want)
		}
	}
}

func TestGRPCTransportMessageNeverEchoesTheRawError(t *testing.T) {
	cases := []struct {
		name string
		code codes.Code
		err  error
		want string
	}{
		{
			name: "certificate",
			code: codes.Unavailable,
			err:  status.Error(codes.Unavailable, `x509: certificate signed by unknown authority (subject CN=internal-billing)`),
			want: "certificate verification failed",
		},
		{
			name: "tls record",
			code: codes.Unavailable,
			err:  status.Error(codes.Unavailable, `tls: first record does not look like a TLS handshake`),
			want: "certificate verification failed",
		},
		{
			name: "refused",
			code: codes.Unavailable,
			err:  status.Error(codes.Unavailable, "connection error: connection refused"),
			want: "connection refused",
		},
		{
			name: "resolve",
			code: codes.Unavailable,
			err:  status.Error(codes.Unavailable, `lookup nope.invalid: no such host`),
			want: "resolve error",
		},
		{
			name: "deadline",
			code: codes.DeadlineExceeded,
			err:  status.Error(codes.DeadlineExceeded, "context deadline exceeded"),
			want: "timeout after 1500 ms",
		},
		{
			name: "other",
			code: codes.Internal,
			err:  errors.New("boom"),
			want: "grpc check failed with code Internal",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := grpcTransportMessage(tc.code, tc.err, 1500)
			if got != tc.want {
				t.Fatalf("got %q, want %q", got, tc.want)
			}
			if got == tc.err.Error() {
				t.Fatal("the raw error must never be returned verbatim")
			}
		})
	}
}

func TestGRPCUnknownServiceMessage(t *testing.T) {
	if got := grpcUnknownServiceMessage(""); got != "server does not know the requested service" {
		t.Fatalf("unexpected message %q", got)
	}
	if got := grpcUnknownServiceMessage("pkg.Svc"); got != `server does not know service "pkg.Svc"` {
		t.Fatalf("unexpected message %q", got)
	}
}

func TestGRPCTimerIsSafeForConcurrentPhases(t *testing.T) {
	timer := &grpcTimer{}

	done := make(chan struct{})
	go func() {
		timer.set(func(t *GRPCResponseTiming) {
			t.DnsStart = 1
			t.DnsDone = 2
		})
		close(done)
	}()
	timer.set(func(t *GRPCResponseTiming) {
		t.ConnectStart = 3
		t.ConnectDone = 4
	})
	<-done

	snapshot := timer.snapshot()
	if snapshot.DnsStart != 1 || snapshot.DnsDone != 2 || snapshot.ConnectStart != 3 || snapshot.ConnectDone != 4 {
		t.Fatalf("unexpected snapshot %+v", snapshot)
	}
}

func TestGRPCTimerSnapshotClearsIncompletePhases(t *testing.T) {
	timer := &grpcTimer{}
	timer.set(func(t *GRPCResponseTiming) {
		t.DnsStart = 100
		t.DnsDone = 105
		t.ConnectStart = 105
		t.TransferStart = 200
	})

	snapshot := timer.snapshot()
	if snapshot.DnsStart != 100 || snapshot.DnsDone != 105 {
		t.Fatalf("complete DNS phase must survive snapshot, got %+v", snapshot)
	}
	if snapshot.ConnectStart != 0 || snapshot.ConnectDone != 0 {
		t.Fatalf("incomplete Connect phase must be cleared, got %+v", snapshot)
	}
	if snapshot.TransferStart != 0 || snapshot.TransferDone != 0 {
		t.Fatalf("incomplete Transfer phase must be cleared, got %+v", snapshot)
	}
}

func TestGRPCTimerSnapshotClearsInvertedPhases(t *testing.T) {
	timer := &grpcTimer{}
	timer.set(func(t *GRPCResponseTiming) {
		t.DnsStart = 200
		t.DnsDone = 150
		t.ConnectStart = 200
		t.ConnectDone = 210
	})

	snapshot := timer.snapshot()
	if snapshot.DnsStart != 0 || snapshot.DnsDone != 0 {
		t.Fatalf("inverted DNS phase must be cleared, got %+v", snapshot)
	}
	if snapshot.ConnectStart != 200 || snapshot.ConnectDone != 210 {
		t.Fatalf("valid Connect phase must survive snapshot, got %+v", snapshot)
	}
}

func TestGRPCDialer_ResetsTimingAcrossAttempts(t *testing.T) {
	prevDial := grpcTCPDial
	grpcTCPDial = func(context.Context, string) (net.Conn, error) {
		return nil, errors.New("dial failed")
	}
	t.Cleanup(func() { grpcTCPDial = prevDial })

	timer := &grpcTimer{}
	timer.set(func(t *GRPCResponseTiming) {
		t.DnsStart = 10
		t.DnsDone = 20
		t.ConnectStart = 20
		t.ConnectDone = 30
		t.TlsHandshakeStart = 30
		t.TlsHandshakeDone = 40
	})

	before := time.Now().UTC().UnixMilli()
	dial := grpcDialer(context.Background(), timer)
	_, err := dial(context.Background(), "127.0.0.1:443")
	if err == nil {
		t.Fatal("expected dial error")
	}

	snapshot := timer.snapshot()
	if snapshot.DnsStart < before || snapshot.DnsDone < snapshot.DnsStart {
		t.Fatalf("expected fresh DNS timing >= %d, got %+v", before, snapshot)
	}
	if snapshot.ConnectStart != 0 || snapshot.ConnectDone != 0 {
		t.Fatalf("stale/incomplete Connect timing must be cleared, got %+v", snapshot)
	}
	if snapshot.TlsHandshakeStart != 0 || snapshot.TlsHandshakeDone != 0 {
		t.Fatalf("stale TLS timing must be cleared, got %+v", snapshot)
	}
}

func TestDialWithFallback_BlackholedFirstIPFallsBack(t *testing.T) {
	t.Run("falls back to second IP when first is blackholed", func(t *testing.T) {
		ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
		defer cancel()

		ips := []net.IPAddr{
			{IP: net.ParseIP("::1")},
			{IP: net.ParseIP("127.0.0.1")},
		}

		calls := 0
		conn, err := dialWithFallback(ctx, ips, "443", func(attemptCtx context.Context, addr string) (net.Conn, error) {
			calls++
			if calls == 1 {
				<-attemptCtx.Done()
				return nil, attemptCtx.Err()
			}
			c1, c2 := net.Pipe()
			t.Cleanup(func() {
				_ = c1.Close()
				_ = c2.Close()
			})
			return c1, nil
		})
		if err != nil {
			t.Fatalf("expected fallback to second IP to succeed, got %v", err)
		}
		if conn == nil {
			t.Fatal("expected non-nil net.Conn")
		}
		if calls != 2 {
			t.Fatalf("expected 2 dial attempts, got %d", calls)
		}
		if ctx.Err() != nil {
			t.Fatalf("expected parent ctx to remain active, got %v", ctx.Err())
		}
	})

	t.Run("stops immediately on ErrPrivateTarget", func(t *testing.T) {
		ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
		defer cancel()

		ips := []net.IPAddr{
			{IP: net.ParseIP("127.0.0.1")},
			{IP: net.ParseIP("93.184.216.34")},
		}

		calls := 0
		_, err := dialWithFallback(ctx, ips, "443", func(context.Context, string) (net.Conn, error) {
			calls++
			return nil, ErrPrivateTarget
		})
		if !errors.Is(err, ErrPrivateTarget) {
			t.Fatalf("expected ErrPrivateTarget, got %v", err)
		}
		if calls != 1 {
			t.Fatalf("expected 1 dial attempt on ErrPrivateTarget, got %d", calls)
		}
	})
}
