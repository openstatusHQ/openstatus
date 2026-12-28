package checker

import (
	"context"
	"errors"
	"net"
	"strings"
	"sync"
	"testing"
	"time"

	"golang.org/x/net/dns/dnsmessage"
	"golang.org/x/net/icmp"
	"golang.org/x/net/ipv4"
	"golang.org/x/net/ipv6"
)

func TestNextEchoID_DistinguishesConcurrentProbes(t *testing.T) {
	// A raw socket tells probes apart by echo id alone, so two probes running
	// at once must never share one — a per-process id (the pid) did.
	const n = 512

	var wg sync.WaitGroup
	ids := make([]int, n)
	for i := range n {
		wg.Add(1)
		go func() {
			defer wg.Done()
			ids[i] = nextEchoID()
		}()
	}
	wg.Wait()

	seen := make(map[int]struct{}, n)
	for _, id := range ids {
		if _, dup := seen[id]; dup {
			t.Fatalf("nextEchoID() handed out %d twice across %d concurrent probes", id, n)
		}
		seen[id] = struct{}{}
		if id < 0 || id > 0xffff {
			t.Errorf("nextEchoID() = %d, outside the 16-bit echo id field", id)
		}
	}
}

func TestAddrIP(t *testing.T) {
	ip := net.ParseIP("192.0.2.7")

	for _, tc := range []struct {
		name string
		addr net.Addr
		want net.IP
	}{
		{name: "raw socket", addr: &net.IPAddr{IP: ip}, want: ip},
		{name: "datagram socket", addr: &net.UDPAddr{IP: ip}, want: ip},
		{name: "unknown shape", addr: &net.TCPAddr{IP: ip}, want: nil},
		{name: "nil", addr: nil, want: nil},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got := addrIP(tc.addr)
			if !got.Equal(tc.want) {
				t.Errorf("addrIP() = %v, want %v", got, tc.want)
			}
			// An unrecognised address must never be mistaken for the target.
			if tc.want == nil && got.Equal(ip) {
				t.Error("addrIP() matched the target for an address it cannot read")
			}
		})
	}
}

// quotedError builds the payload an ICMP error carries: the original IP header
// followed by the datagram that provoked it.
func quotedError(t *testing.T, v4 bool, id, seq int) []byte {
	t.Helper()

	echoType := icmp.Type(ipv4.ICMPTypeEcho)
	if !v4 {
		echoType = ipv6.ICMPTypeEchoRequest
	}
	echo, err := (&icmp.Message{
		Type: echoType,
		Body: &icmp.Echo{ID: id, Seq: seq, Data: []byte("openstatus")},
	}).Marshal(nil)
	if err != nil {
		t.Fatalf("marshal echo: %v", err)
	}

	if v4 {
		// Minimal 20-byte IPv4 header; only the length nibble is read back.
		header := make([]byte, 20)
		header[0] = 0x45
		return append(header, echo...)
	}
	return append(make([]byte, ipv6.HeaderLen), echo...)
}

func TestProvokedByProbe(t *testing.T) {
	const (
		v4proto = 1 // ipv4.ICMPTypeEcho.Protocol()
		id      = 4242
		seq     = 1
	)

	t.Run("accepts the error quoting our own probe", func(t *testing.T) {
		data := quotedError(t, true, id, seq)
		if !provokedByProbe(data, v4proto, id, seq, true) {
			t.Error("provokedByProbe() rejected an error quoting this probe")
		}
	})

	t.Run("rejects another probe's error on the raw path", func(t *testing.T) {
		// The cross-talk case: same sequence (0/1/2 are always reused), a
		// different probe's id. A raw socket sees this packet too.
		data := quotedError(t, true, id+1, seq)
		if provokedByProbe(data, v4proto, id, seq, true) {
			t.Error("provokedByProbe() accepted an error belonging to another probe")
		}
	})

	t.Run("rejects a different sequence", func(t *testing.T) {
		data := quotedError(t, true, id, seq+1)
		if provokedByProbe(data, v4proto, id, seq, true) {
			t.Error("provokedByProbe() accepted an error for a different packet")
		}
	})

	t.Run("ignores the id on the datagram path", func(t *testing.T) {
		// The kernel rewrites the id on datagram sockets, so the quoted value
		// is not ours — but that socket is demultiplexed, so seq is enough.
		data := quotedError(t, true, id+1, seq)
		if !provokedByProbe(data, v4proto, id, seq, false) {
			t.Error("provokedByProbe() matched on an id the kernel owns")
		}
	})

	t.Run("rejects a truncated or unparsable quote", func(t *testing.T) {
		for _, data := range [][]byte{nil, {}, {0x45}, make([]byte, 20)} {
			if provokedByProbe(data, v4proto, id, seq, true) {
				t.Errorf("provokedByProbe() accepted an unusable quote %v", data)
			}
		}
	})

	t.Run("handles ipv6", func(t *testing.T) {
		const v6proto = 58 // ipv6.ICMPTypeEchoRequest.Protocol()
		if !provokedByProbe(quotedError(t, false, id, seq), v6proto, id, seq, true) {
			t.Error("provokedByProbe() rejected a v6 error quoting this probe")
		}
		if provokedByProbe(quotedError(t, false, id+1, seq), v6proto, id, seq, true) {
			t.Error("provokedByProbe() accepted another v6 probe's error")
		}
	})
}

func TestMatchEchoReply(t *testing.T) {
	const (
		v4proto = 1
		v6proto = 58
		id      = 4242
		seq     = 1
	)

	v4Dst := net.ParseIP("192.0.2.1")
	v4Peer := &net.IPAddr{IP: v4Dst}
	v4OtherPeer := &net.IPAddr{IP: net.ParseIP("192.0.2.2")}

	v6Dst := net.ParseIP("2001:db8::1")
	v6Peer := &net.IPAddr{IP: v6Dst}
	v6OtherPeer := &net.IPAddr{IP: net.ParseIP("2001:db8::2")}

	t.Run("ipv4 accepts matching echo reply", func(t *testing.T) {
		rm := &icmp.Message{Type: ipv4.ICMPTypeEchoReply, Body: &icmp.Echo{ID: id, Seq: seq}}
		if !matchEchoReply(rm, v4proto, v4Peer, v4Dst, id, seq, true) {
			t.Error("matchEchoReply() rejected a valid IPv4 echo reply")
		}
	})

	t.Run("ipv4 rejects echo request even with matching peer id and seq", func(t *testing.T) {
		rm := &icmp.Message{Type: ipv4.ICMPTypeEcho, Body: &icmp.Echo{ID: id, Seq: seq}}
		if matchEchoReply(rm, v4proto, v4Peer, v4Dst, id, seq, true) {
			t.Error("matchEchoReply() accepted an IPv4 echo request as a reply")
		}
	})

	t.Run("ipv4 rejects mismatched peer id or seq", func(t *testing.T) {
		rm := &icmp.Message{Type: ipv4.ICMPTypeEchoReply, Body: &icmp.Echo{ID: id, Seq: seq}}
		if matchEchoReply(rm, v4proto, v4OtherPeer, v4Dst, id, seq, true) {
			t.Error("matchEchoReply() accepted a reply from another peer")
		}
		rmWrongID := &icmp.Message{Type: ipv4.ICMPTypeEchoReply, Body: &icmp.Echo{ID: id + 1, Seq: seq}}
		if matchEchoReply(rmWrongID, v4proto, v4Peer, v4Dst, id, seq, true) {
			t.Error("matchEchoReply() accepted a reply with a different id on raw socket")
		}
		rmWrongSeq := &icmp.Message{Type: ipv4.ICMPTypeEchoReply, Body: &icmp.Echo{ID: id, Seq: seq + 1}}
		if matchEchoReply(rmWrongSeq, v4proto, v4Peer, v4Dst, id, seq, true) {
			t.Error("matchEchoReply() accepted a reply with a different seq")
		}
	})

	t.Run("ipv6 accepts matching echo reply and rejects echo request", func(t *testing.T) {
		reply := &icmp.Message{Type: ipv6.ICMPTypeEchoReply, Body: &icmp.Echo{ID: id, Seq: seq}}
		if !matchEchoReply(reply, v6proto, v6Peer, v6Dst, id, seq, true) {
			t.Error("matchEchoReply() rejected a valid IPv6 echo reply")
		}
		req := &icmp.Message{Type: ipv6.ICMPTypeEchoRequest, Body: &icmp.Echo{ID: id, Seq: seq}}
		if matchEchoReply(req, v6proto, v6Peer, v6Dst, id, seq, true) {
			t.Error("matchEchoReply() accepted an IPv6 echo request as a reply")
		}
		if matchEchoReply(reply, v6proto, v6OtherPeer, v6Dst, id, seq, true) {
			t.Error("matchEchoReply() accepted an IPv6 reply from another peer")
		}
	})
}

func TestResolveICMPTarget_PrefersIPv4OverIPv6(t *testing.T) {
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
			qname := strings.TrimSuffix(strings.ToLower(q.Name.String()), ".")
			b := dnsmessage.NewBuilder(nil, dnsmessage.Header{
				ID: hdr.ID, Response: true, Authoritative: true, RecursionAvailable: true, RCode: dnsmessage.RCodeSuccess,
			})
			_ = b.StartQuestions()
			_ = b.Question(q)
			_ = b.StartAnswers()
			rh := dnsmessage.ResourceHeader{Name: q.Name, Class: dnsmessage.ClassINET, TTL: 60}
			switch {
			case qname == "dualstack.example" && q.Type == dnsmessage.TypeA:
				_ = b.AResource(rh, dnsmessage.AResource{A: [4]byte{192, 0, 2, 1}})
			case (qname == "dualstack.example" || qname == "v6only.example") && q.Type == dnsmessage.TypeAAAA:
				_ = b.AAAAResource(rh, dnsmessage.AAAAResource{AAAA: [16]byte{0x20, 0x01, 0x0d, 0xb8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1}})
			}
			if reply, err := b.Finish(); err == nil {
				_, _ = conn.WriteToUDP(reply, peer)
			}
		}
	}()

	serverAddr := conn.LocalAddr().String()
	SetResolverForTest(t, &net.Resolver{
		PreferGo: true,
		Dial: func(ctx context.Context, _, _ string) (net.Conn, error) {
			var d net.Dialer
			return d.DialContext(ctx, "udp", serverAddr)
		},
	})

	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()

	dual, err := resolveICMPTarget(ctx, "dualstack.example")
	if err != nil {
		t.Fatalf("resolveICMPTarget(dualstack) error = %v", err)
	}
	if !dual.IP.Equal(net.ParseIP("192.0.2.1")) {
		t.Fatalf("resolveICMPTarget(dualstack) = %s, want 192.0.2.1", dual.IP)
	}

	v6Only, err := resolveICMPTarget(ctx, "v6only.example")
	if err != nil {
		t.Fatalf("resolveICMPTarget(v6only) error = %v", err)
	}
	if !v6Only.IP.Equal(net.ParseIP("2001:db8::1")) {
		t.Fatalf("resolveICMPTarget(v6only) = %s, want 2001:db8::1", v6Only.IP)
	}
}

type silentPacketConn struct {
	net.PacketConn
}

func (c silentPacketConn) WriteTo(b []byte, _ net.Addr) (int, error) {
	return len(b), nil
}

func TestPingICMP_TimeoutAndCancelWithPacketConn(t *testing.T) {
	prevListen := listenICMPFn
	listenICMPFn = func(string, string) (net.PacketConn, bool, error) {
		pc, err := net.ListenPacket("udp4", "127.0.0.1:0")
		if err != nil {
			return nil, false, err
		}
		return silentPacketConn{PacketConn: pc}, false, nil
	}
	t.Cleanup(func() { listenICMPFn = prevListen })

	t.Run("probe timeout returns timeout instead of context deadline exceeded", func(t *testing.T) {
		_, err := PingICMP(context.Background(), 120, "127.0.0.1")
		if err == nil {
			t.Fatal("PingICMP() expected timeout error, got nil")
		}
		if err.Error() != "timeout" {
			t.Fatalf("PingICMP() error = %q, want %q", err.Error(), "timeout")
		}
		if errors.Is(err, context.DeadlineExceeded) {
			t.Fatalf("PingICMP() probe timeout must not leak context.DeadlineExceeded: %v", err)
		}
	})

	t.Run("parent cancellation unblocks read and returns context.Canceled", func(t *testing.T) {
		ctx, cancel := context.WithCancel(context.Background())
		time.AfterFunc(30*time.Millisecond, cancel)

		start := time.Now()
		_, err := PingICMP(ctx, 5000, "127.0.0.1")
		elapsed := time.Since(start)

		if !errors.Is(err, context.Canceled) {
			t.Fatalf("expected context.Canceled, got %v", err)
		}
		if elapsed >= 500*time.Millisecond {
			t.Fatalf("PingICMP() took %v after context cancellation, expected <500ms", elapsed)
		}
	})
}
