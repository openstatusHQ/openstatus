// Package dnsstub gives tests a resolver that answers on loopback, so a test
// about what a probe does with a failed lookup does not wait on the runner's
// own DNS.
package dnsstub

import (
	"context"
	"net"
	"testing"

	"golang.org/x/net/dns/dnsmessage"
)

// UseNXDomain points net.DefaultResolver, which the checker resolves through,
// at a local server that answers every query with NXDOMAIN, and restores it
// when the test ends.
//
// The runner's resolver is not guaranteed to refuse a reserved name quickly: on
// CI it has taken a whole 5 s retry budget to give up on a ".invalid" host,
// which left no time for the second attempt the test was counting.
//
// It swaps process-wide state, so a test using it must not run in parallel.
func UseNXDomain(t testing.TB) {
	t.Helper()

	conn, err := net.ListenUDP("udp", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatalf("failed to open stub resolver: %v", err)
	}

	go func() {
		buf := make([]byte, 512)
		for {
			n, addr, err := conn.ReadFromUDP(buf)
			if err != nil {
				return
			}
			if reply, err := nxdomain(buf[:n]); err == nil {
				_, _ = conn.WriteToUDP(reply, addr)
			}
		}
	}()

	serverAddr := conn.LocalAddr().String()
	// Set the fields rather than replace the resolver: the checker holds the
	// pointer, and a Resolver must not be copied.
	preferGo, dial := net.DefaultResolver.PreferGo, net.DefaultResolver.Dial
	net.DefaultResolver.PreferGo = true
	net.DefaultResolver.Dial = func(ctx context.Context, _, _ string) (net.Conn, error) {
		var d net.Dialer
		return d.DialContext(ctx, "udp", serverAddr)
	}
	t.Cleanup(func() {
		net.DefaultResolver.PreferGo, net.DefaultResolver.Dial = preferGo, dial
		_ = conn.Close()
	})
}

func nxdomain(query []byte) ([]byte, error) {
	var p dnsmessage.Parser
	header, err := p.Start(query)
	if err != nil {
		return nil, err
	}
	question, err := p.Question()
	if err != nil {
		return nil, err
	}

	b := dnsmessage.NewBuilder(nil, dnsmessage.Header{
		ID:                 header.ID,
		Response:           true,
		Authoritative:      true,
		RecursionAvailable: true,
		RCode:              dnsmessage.RCodeNameError,
	})
	if err := b.StartQuestions(); err != nil {
		return nil, err
	}
	if err := b.Question(question); err != nil {
		return nil, err
	}
	return b.Finish()
}
