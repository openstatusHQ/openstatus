package checker

import (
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
		{"2002:a00:1::1", false},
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
