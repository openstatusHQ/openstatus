package checker

import (
	"net/http"
	"net/netip"
	"testing"
)

func TestIsPublicAddr(t *testing.T) {
	tests := []struct {
		addr string
		want bool
	}{
		{"1.1.1.1", true},
		{"2606:4700:4700::1111", true},
		{"172.32.0.1", true},
		{"100.128.0.1", true},
		{"::ffff:1.1.1.1", true},
		// NAT64 and 6to4 are judged by the IPv4 address they stand for.
		{"64:ff9b::101:101", true},
		{"2002:101:101::1", true},

		{"127.0.0.1", false},
		{"::1", false},
		{"0.0.0.0", false},
		{"::", false},
		{"10.1.2.3", false},
		{"172.16.0.1", false},
		{"192.168.1.1", false},
		{"100.64.0.1", false},
		{"169.254.169.254", false},
		{"fe80::1", false},
		{"fe80::1%eth0", false},
		{"fdaa:0:1::3", false},
		{"::ffff:127.0.0.1", false},
		{"::ffff:10.0.0.1", false},
		{"64:ff9b::a00:1", false},
		{"64:ff9b::7f00:1", false},
		{"64:ff9b:1::1", false},
		{"2002:a00:1::1", false},
		{"2002:a9fe:a9fe::1", false},
		{"0.1.2.3", false},
		{"192.0.0.1", false},
		{"198.18.0.1", false},
		{"198.19.255.255", false},
		{"240.0.0.1", false},
		{"192.0.2.1", false},
		{"198.51.100.1", false},
		{"203.0.113.1", false},
		{"2001:db8::1", false},
		{"224.0.0.1", false},
		{"255.255.255.255", false},
	}
	for _, tt := range tests {
		t.Run(tt.addr, func(t *testing.T) {
			if got := isPublicAddr(netip.MustParseAddr(tt.addr)); got != tt.want {
				t.Errorf("isPublicAddr(%s) = %v, want %v", tt.addr, got, tt.want)
			}
		})
	}
}

// http.ProxyFromEnvironment reads the environment once per process, so the
// proxy it would pick cannot be set up here; what matters is that a guarded
// probe never asks it.
func TestGuardProxyConnectsDirectlyWhenGuardIsOn(t *testing.T) {
	transport := NewHTTPClient(0, true).Transport.(*http.Transport)
	req, err := http.NewRequest(http.MethodGet, "http://example.com", nil)
	if err != nil {
		t.Fatal(err)
	}

	BlockPrivateTargetsForTest(t)

	proxy, err := transport.Proxy(req)
	if err != nil || proxy != nil {
		t.Errorf("Proxy() = %v, %v, want no proxy while the guard is on", proxy, err)
	}
}

func TestGuardControlIsOffByDefault(t *testing.T) {
	if err := guardControl("tcp4", "127.0.0.1:80", nil); err != nil {
		t.Errorf("guardControl() = %v, want nil while the guard is off", err)
	}
}

func TestGuardControlRejectsUnparseableAddress(t *testing.T) {
	BlockPrivateTargetsForTest(t)

	if err := guardControl("tcp", "not-an-address", nil); err != ErrPrivateTarget {
		t.Errorf("guardControl() = %v, want ErrPrivateTarget", err)
	}
}
