package checker

import (
	"errors"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"sync/atomic"
	"syscall"
	"time"
)

// ErrPrivateTarget means a probe would have connected to a non-public address.
var ErrPrivateTarget = errors.New("target resolves to a private or internal address")

// Off unless a binary opts in: tests and the private location probe private
// addresses on purpose. cmd/server turns it on unless ALLOW_PRIVATE_TARGETS is set.
var blockPrivateTargets atomic.Bool

// BlockPrivateTargets makes every probe refuse non-public addresses. The check
// runs on the address actually dialled, after DNS and on every redirect hop.
func BlockPrivateTargets(block bool) {
	blockPrivateTargets.Store(block)
}

// Ranges the net/netip predicates in isPublicAddr do not cover.
var nonPublicPrefixes = []netip.Prefix{
	netip.MustParsePrefix("0.0.0.0/8"),      // "this network"
	netip.MustParsePrefix("100.64.0.0/10"),  // carrier-grade NAT
	netip.MustParsePrefix("192.0.0.0/24"),   // IETF protocol assignments
	netip.MustParsePrefix("198.18.0.0/15"),  // benchmarking
	netip.MustParsePrefix("240.0.0.0/4"),    // reserved, incl. broadcast
	netip.MustParsePrefix("64:ff9b:1::/48"), // local-use NAT64
	// Documentation ranges are never routed publicly, so anything answering
	// on one is an internal network that borrowed it.
	netip.MustParsePrefix("192.0.2.0/24"),
	netip.MustParsePrefix("198.51.100.0/24"),
	netip.MustParsePrefix("203.0.113.0/24"),
	netip.MustParsePrefix("2001:db8::/32"),
}

var (
	nat64Prefix = netip.MustParsePrefix("64:ff9b::/96")
	sixToFour   = netip.MustParsePrefix("2002::/16")
)

// embeddedIPv4 returns the IPv4 address a NAT64 or 6to4 address stands for:
// the connection ends up there, so that is the address to judge.
func embeddedIPv4(addr netip.Addr) (netip.Addr, bool) {
	b := addr.As16()
	switch {
	case nat64Prefix.Contains(addr):
		return netip.AddrFrom4([4]byte(b[12:16])), true
	case sixToFour.Contains(addr):
		return netip.AddrFrom4([4]byte(b[2:6])), true
	}
	return netip.Addr{}, false
}

func isPublicAddr(addr netip.Addr) bool {
	// An IPv4-mapped IPv6 address (::ffff:10.0.0.1) connects to the IPv4 one.
	addr = addr.Unmap().WithZone("")
	if v4, ok := embeddedIPv4(addr); ok {
		addr = v4
	}

	if !addr.IsValid() ||
		addr.IsUnspecified() ||
		addr.IsLoopback() ||
		addr.IsPrivate() || // RFC 1918 and fc00::/7, which holds fly's 6PN (fdaa::/16)
		addr.IsLinkLocalUnicast() || // 169.254.0.0/16 (cloud metadata) and fe80::/10
		addr.IsMulticast() {
		return false
	}

	for _, prefix := range nonPublicPrefixes {
		if prefix.Contains(addr) {
			return false
		}
	}

	return true
}

func guardAddr(addr netip.Addr) error {
	if blockPrivateTargets.Load() && !isPublicAddr(addr) {
		return ErrPrivateTarget
	}
	return nil
}

// NewExportClient returns the client for customer-supplied export endpoints,
// so the guard covers them as it covers probe targets.
func NewExportClient(timeout time.Duration) *http.Client {
	return &http.Client{
		Timeout: timeout,
		Transport: &http.Transport{
			Proxy:             guardProxy,
			DialContext:       (&net.Dialer{Timeout: timeout, Control: guardControl}).DialContext,
			ForceAttemptHTTP2: true,
			DisableKeepAlives: true,
		},
	}
}

// guardProxy skips the proxy while the guard is on: through one, the dialer
// only sees the proxy's address and the proxy reaches the target unchecked.
func guardProxy(req *http.Request) (*url.URL, error) {
	if blockPrivateTargets.Load() {
		return nil, nil
	}
	return http.ProxyFromEnvironment(req)
}

func guardIP(ip net.IP) error {
	addr, _ := netip.AddrFromSlice(ip)
	return guardAddr(addr)
}

// guardControl is a net.Dialer.Control hook: it sees the literal address of
// each connection attempt, whatever name or redirect led there.
func guardControl(_, address string, _ syscall.RawConn) error {
	if !blockPrivateTargets.Load() {
		return nil
	}

	addrPort, err := netip.ParseAddrPort(address)
	if err != nil {
		return ErrPrivateTarget
	}
	return guardAddr(addrPort.Addr())
}
