package handlers

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/openstatushq/openstatus/apps/checker/checker"
	"github.com/openstatushq/openstatus/apps/checker/request"
)

// SetRetryBudgetForTest overrides the retry budget for one test.
func SetRetryBudgetForTest(t *testing.T, d time.Duration) {
	t.Helper()

	prev := retryBudget
	retryBudget = d
	t.Cleanup(func() { retryBudget = prev })
}

// SetPingTCPForTest overrides the TCP prober for one test.
func SetPingTCPForTest(t *testing.T, fn func(context.Context, int64, string) (checker.TCPResponseTiming, error)) {
	t.Helper()

	prev := pingTCP
	pingTCP = fn
	t.Cleanup(func() { pingTCP = prev })
}

// SetDNSCheckForTest overrides the DNS prober for one test.
func SetDNSCheckForTest(t *testing.T, fn func(context.Context, string) (*checker.DnsResponse, error)) {
	t.Helper()

	prev := dnsCheck
	dnsCheck = fn
	t.Cleanup(func() { dnsCheck = prev })
}

// SetHTTPCheckForTest overrides the HTTP prober for one test.
func SetHTTPCheckForTest(t *testing.T, fn func(context.Context, *http.Client, request.HttpCheckerRequest) (checker.Response, error)) {
	t.Helper()

	prev := httpCheck
	httpCheck = fn
	t.Cleanup(func() { httpCheck = prev })
}
