package checker

import (
	"context"
	"net"
	"testing"
)

// BlockPrivateTargetsForTest turns the private-target guard on for one test.
func BlockPrivateTargetsForTest(t *testing.T) {
	t.Helper()

	BlockPrivateTargets(true)
	t.Cleanup(func() { BlockPrivateTargets(false) })
}

// SetResolverForTest swaps the package resolver so tests can point lookups at a
// stub, and restores it when the test ends.
func SetResolverForTest(t *testing.T, r *net.Resolver) {
	t.Helper()

	previous := resolver
	resolver = r
	t.Cleanup(func() { resolver = previous })
}

// SetGRPCTCPDialForTest swaps the TCP dial function used by CheckGRPC so tests
// can simulate a blackholed address without relying on external routing.
func SetGRPCTCPDialForTest(t *testing.T, fn func(context.Context, string) (net.Conn, error)) {
	t.Helper()

	previous := grpcTCPDial
	grpcTCPDial = fn
	t.Cleanup(func() { grpcTCPDial = previous })
}
