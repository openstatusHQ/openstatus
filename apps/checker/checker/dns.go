package checker

import (
	"context"
	"errors"
	"fmt"
	"net"

	"github.com/rs/zerolog/log"
	"golang.org/x/sync/errgroup"
)

type DnsResponse struct {
	A     []string `json:"a,omitempty"`
	AAAA  []string `json:"aaaa,omitempty"`
	CNAME string   `json:"cname,omitempty"`
	MX    []string `json:"mx,omitempty"`
	NS    []string `json:"ns,omitempty"`
	TXT   []string `json:"txt,omitempty"`
}

// resolver is net.DefaultResolver reached through its context-aware methods:
// the package-level net.Lookup* helpers take no context, so a stalled resolver
// would block a probe past its timeout and hold up the monitor's next run.
var resolver = net.DefaultResolver

func Dns(ctx context.Context, host string) (*DnsResponse, error) {
	logger := log.Ctx(ctx).With().Str("monitor", host).Logger()

	// Run all record-type lookups concurrently so total probe latency reflects
	// the slowest lookup rather than the sum of 5 sequential round trips.
	// A host can legitimately carry no address, CNAME, or NS (e.g. a TXT-only
	// record), so a not-found answer is an empty set, not a failed check.
	var (
		ips        []net.IP
		cname      string
		mxRecords  []string
		nsRecords  []string
		txtRecords []string
	)

	g, gctx := errgroup.WithContext(ctx)

	g.Go(func() error {
		resolved, err := resolver.LookupIP(gctx, "ip", host)
		if err != nil && !isNotFound(err) {
			logger.Warn().Err(err).Msg("DNS IP lookup failed")
			return fmt.Errorf("failed to lookup IPs: %w", err)
		}
		ips = resolved
		return nil
	})

	g.Go(func() error {
		c, err := lookupCNAME(gctx, host)
		if err != nil && !isNotFound(err) {
			logger.Warn().Err(err).Msg("DNS CNAME record lookup failed")
			return fmt.Errorf("failed to lookup CNAME record: %w", err)
		}
		cname = c
		return nil
	})

	g.Go(func() error {
		mxRecords = lookupMX(gctx, host)
		return nil
	})

	g.Go(func() error {
		ns, err := lookupNS(gctx, host)
		if err != nil && !isNotFound(err) {
			logger.Warn().Err(err).Msg("DNS NS record lookup failed")
			return fmt.Errorf("failed to lookup NS record: %w", err)
		}
		nsRecords = ns
		return nil
	})

	g.Go(func() error {
		txtRecords = lookupTXT(gctx, host)
		return nil
	})

	if err := g.Wait(); err != nil {
		return nil, err
	}

	A := []string{}
	AAAA := []string{}
	for _, ip := range ips {
		if ip.To4() != nil {
			A = append(A, ip.String())
		} else {
			AAAA = append(AAAA, ip.String())
		}
	}
	if mxRecords == nil {
		mxRecords = []string{}
	}
	if nsRecords == nil {
		nsRecords = []string{}
	}
	if txtRecords == nil {
		txtRecords = []string{}
	}

	// MX and TXT tolerate lookup errors, but an expired deadline means those
	// records are unknown rather than absent — don't report that as a success.
	if err := ctx.Err(); err != nil {
		logger.Warn().Err(err).Msg("DNS lookup did not complete before the deadline")
		return nil, fmt.Errorf("DNS lookup for %s did not complete: %w", host, err)
	}

	if len(A) == 0 && len(AAAA) == 0 && cname == "" && len(mxRecords) == 0 && len(nsRecords) == 0 && len(txtRecords) == 0 {
		logger.Warn().Msg("DNS lookup returned no records")
		return nil, fmt.Errorf("no DNS records found for %s", host)
	}

	response := &DnsResponse{
		A:     A,
		AAAA:  AAAA,
		CNAME: cname,
		MX:    mxRecords,
		NS:    nsRecords,
		TXT:   txtRecords,
	}

	return response, nil
}

// FormatDNSRecords flattens a lookup into the per-record-type map shape that
// both the public handler and the private-location probe report.
func FormatDNSRecords(result *DnsResponse) map[string][]string {
	cnames := []string{}
	if result.CNAME != "" {
		cnames = []string{result.CNAME}
	}
	return map[string][]string{
		"A":     append([]string{}, result.A...),
		"AAAA":  append([]string{}, result.AAAA...),
		"CNAME": cnames,
		"MX":    append([]string{}, result.MX...),
		"NS":    append([]string{}, result.NS...),
		"TXT":   append([]string{}, result.TXT...),
	}
}

func lookupCNAME(ctx context.Context, domain string) (string, error) {
	cname, err := resolver.LookupCNAME(ctx, domain)
	if err != nil {
		return "", err
	}

	return cname, nil
}

func lookupMX(ctx context.Context, domain string) []string {
	mx := []string{}
	mxRecords, _ := resolver.LookupMX(ctx, domain)

	for _, r := range mxRecords {
		mx = append(mx, fmt.Sprintf("%s:%d", r.Host, r.Pref))
	}
	return mx
}

func lookupNS(ctx context.Context, domain string) ([]string, error) {
	hosts := []string{}
	nsRecords, err := resolver.LookupNS(ctx, domain)
	if err != nil {
		return nil, err
	}

	for _, ns := range nsRecords {
		hosts = append(hosts, ns.Host)
	}
	return hosts, nil
}

func lookupTXT(ctx context.Context, domain string) []string {
	records := []string{}
	txtRecords, err := resolver.LookupTXT(ctx, domain)
	if err != nil {
		return nil
	}

	for _, txt := range txtRecords {
		records = append(records, txt)
	}
	return records
}

// isNotFound reports whether a lookup failed because the name has no records of
// the requested type, as opposed to a resolver or network failure.
func isNotFound(err error) bool {
	var dnsErr *net.DNSError
	return errors.As(err, &dnsErr) && dnsErr.IsNotFound
}
