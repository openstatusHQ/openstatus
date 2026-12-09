package checker

import (
	"errors"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"sync/atomic"
	"syscall"
)

// ErrPrivateTarget is returned when a probe would connect to an address that
// only the checker's own network can reach.
var ErrPrivateTarget = errors.New("target resolves to a private or internal address")

// blockPrivateTargets is off by default: a private location, a self-hosted
// checker and the tests all probe private addresses on purpose. The hosted
// fleet turns it on at startup.
var blockPrivateTargets atomic.Bool

// BlockPrivateTargets makes every probe refuse to connect to loopback, private,
// link-local and other non-public addresses. The check runs on the address
// actually dialled, after DNS and on every redirect hop, so a public name that
// resolves to a private address is refused too.
func BlockPrivateTargets(block bool) {
	blockPrivateTargets.Store(block)
}

// Ranges the net/netip predicates in isPublicAddr do not cover.
var nonPublicPrefixes = []netip.Prefix{
	netip.MustParsePrefix("0.0.0.0/8"),     // "this network"
	netip.MustParsePrefix("100.64.0.0/10"), // carrier-grade NAT
	netip.MustParsePrefix("192.0.0.0/24"),  // IETF protocol assignments
	netip.MustParsePrefix("198.18.0.0/15"), // benchmarking
	netip.MustParsePrefix("240.0.0.0/4"),   // reserved, incl. broadcast
	netip.MustParsePrefix("64:ff9b::/96"),  // NAT64: an IPv4 address in disguise
	netip.MustParsePrefix("64:ff9b:1::/48"),
	netip.MustParsePrefix("2002::/16"), // 6to4, likewise
	// Documentation ranges: never routed publicly, so anything answering on
	// one is an internal network that borrowed it.
	netip.MustParsePrefix("192.0.2.0/24"),
	netip.MustParsePrefix("198.51.100.0/24"),
	netip.MustParsePrefix("203.0.113.0/24"),
	netip.MustParsePrefix("2001:db8::/32"),
}

func isPublicAddr(addr netip.Addr) bool {
	// An IPv4-mapped IPv6 address (::ffff:10.0.0.1) connects to the IPv4 one.
	addr = addr.Unmap().WithZone("")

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

// guardAddr returns ErrPrivateTarget for a non-public address while the guard
// is on.
func guardAddr(addr netip.Addr) error {
	if blockPrivateTargets.Load() && !isPublicAddr(addr) {
		return ErrPrivateTarget
	}
	return nil
}

// guardProxy is http.ProxyFromEnvironment while the guard is off. With it on,
// probes connect directly: through a proxy the dialer only ever sees the
// proxy's address, and the proxy would resolve and reach the target unchecked.
func guardProxy(req *http.Request) (*url.URL, error) {
	if blockPrivateTargets.Load() {
		return nil, nil
	}
	return http.ProxyFromEnvironment(req)
}

// guardIP is guardAddr for the net.IP the ICMP path resolves to.
func guardIP(ip net.IP) error {
	addr, _ := netip.AddrFromSlice(ip)
	return guardAddr(addr)
}

// guardControl is a net.Dialer.Control hook. It sees the literal address of
// each connection attempt, so nothing resolved or redirected slips past it.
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
