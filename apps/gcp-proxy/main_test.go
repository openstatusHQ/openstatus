package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func init() {
	gin.SetMode(gin.TestMode)
}

func newTestProxyServer(t *testing.T, resolver targetResolver) *httptest.Server {
	return newTestProxyServerWithLimit(t, resolver, defaultMaxBodyBytes)
}

func newTestProxyServerWithLimit(t *testing.T, resolver targetResolver, maxBodyBytes int64) *httptest.Server {
	t.Helper()
	transport := &retryTransport{
		base:         newTransport(),
		resolver:     resolver,
		maxRetries:   2,
		backoff:      10 * time.Millisecond,
		maxBodyBytes: maxBodyBytes,
	}
	router := buildRouter(resolver, transport, "gcp", "europe-west4", maxBodyBytes)
	srv := httptest.NewServer(router)
	t.Cleanup(srv.Close)
	return srv
}

func TestHealthz(t *testing.T) {
	resolver, err := newStaticResolver(`{}`)
	require.NoError(t, err)
	proxySrv := newTestProxyServer(t, resolver)

	resp, err := http.Get(proxySrv.URL + "/healthz")
	require.NoError(t, err)
	defer resp.Body.Close()

	assert.Equal(t, http.StatusOK, resp.StatusCode)
	var body map[string]string
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&body))
	assert.Equal(t, map[string]string{
		"message":  "pong",
		"region":   "europe-west4",
		"provider": "gcp",
	}, body)
}

func TestStaticProxyRouting(t *testing.T) {
	var gotMethod, gotPath, gotAuth, gotBody string
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotMethod = r.Method
		gotPath = r.URL.Path
		gotAuth = r.Header.Get("Authorization")
		b, err := io.ReadAll(r.Body)
		require.NoError(t, err)
		gotBody = string(b)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"state":"success","status":200}`))
	}))
	defer upstream.Close()

	targetsJSON := fmt.Sprintf(`{"me-central1": %q}`, upstream.URL)
	resolver, err := newStaticResolver(targetsJSON)
	require.NoError(t, err)
	proxySrv := newTestProxyServer(t, resolver)

	t.Run("forwards method, path, body, Authorization header and strips gcp_ prefix", func(t *testing.T) {
		req, err := http.NewRequest(
			http.MethodPost,
			proxySrv.URL+"/ping/gcp_me-central1",
			strings.NewReader(`{"url":"https://example.com"}`),
		)
		require.NoError(t, err)
		req.Header.Set("Authorization", "Basic super-secret")
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("gcp-region", "gcp_me-central1")

		resp, err := http.DefaultClient.Do(req)
		require.NoError(t, err)
		defer resp.Body.Close()

		assert.Equal(t, http.StatusOK, resp.StatusCode)
		assert.Equal(t, http.MethodPost, gotMethod)
		assert.Equal(t, "/ping/gcp_me-central1", gotPath)
		assert.Equal(t, "Basic super-secret", gotAuth)
		assert.Equal(t, `{"url":"https://example.com"}`, gotBody)
	})

	t.Run("missing or unknown gcp-region returns 502", func(t *testing.T) {
		for _, hdr := range []string{"", "unknown-region"} {
			req, err := http.NewRequest(http.MethodPost, proxySrv.URL+"/ping/test", nil)
			require.NoError(t, err)
			if hdr != "" {
				req.Header.Set("gcp-region", hdr)
			}

			resp, err := http.DefaultClient.Do(req)
			require.NoError(t, err)
			var errBody map[string]string
			require.NoError(t, json.NewDecoder(resp.Body).Decode(&errBody))
			resp.Body.Close()

			assert.Equal(t, http.StatusBadGateway, resp.StatusCode)
			assert.Equal(t, "unknown region", errBody["error"])
		}
	})
}

func TestRequestBodyLimit(t *testing.T) {
	var upstreamHits atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		upstreamHits.Add(1)
		w.WriteHeader(http.StatusOK)
	}))
	defer upstream.Close()

	resolver, err := newStaticResolver(fmt.Sprintf(`{"me-central1": %q}`, upstream.URL))
	require.NoError(t, err)
	proxySrv := newTestProxyServerWithLimit(t, resolver, 64)

	t.Run("rejects request exceeding maxBodyBytes with Content-Length without dialing upstream", func(t *testing.T) {
		req, err := http.NewRequest(
			http.MethodPost,
			proxySrv.URL+"/ping/gcp_me-central1",
			strings.NewReader(strings.Repeat("a", 65)),
		)
		require.NoError(t, err)
		req.Header.Set("gcp-region", "me-central1")

		resp, err := http.DefaultClient.Do(req)
		require.NoError(t, err)
		defer resp.Body.Close()

		assert.Equal(t, http.StatusRequestEntityTooLarge, resp.StatusCode)
		assert.Equal(t, int32(0), upstreamHits.Load())
	})

	t.Run("rejects chunked request exceeding maxBodyBytes via MaxBytesReader without dialing upstream", func(t *testing.T) {
		pr, pw := io.Pipe()
		go func() {
			_, _ = pw.Write(bytes.Repeat([]byte("b"), 65))
			_ = pw.Close()
		}()
		req, err := http.NewRequest(
			http.MethodPost,
			proxySrv.URL+"/ping/gcp_me-central1",
			pr,
		)
		require.NoError(t, err)
		req.ContentLength = -1
		req.Header.Set("gcp-region", "me-central1")

		resp, err := http.DefaultClient.Do(req)
		require.NoError(t, err)
		defer resp.Body.Close()

		assert.Equal(t, http.StatusRequestEntityTooLarge, resp.StatusCode)
		assert.Equal(t, int32(0), upstreamHits.Load())
	})

	t.Run("rejects oversized body directly inside retryTransport", func(t *testing.T) {
		rt := &retryTransport{
			base: roundTripFunc(func(*http.Request) (*http.Response, error) {
				upstreamHits.Add(1)
				return nil, fmt.Errorf("should not reach base transport")
			}),
			resolver:     resolver,
			maxRetries:   1,
			maxBodyBytes: 64,
		}
		req, err := http.NewRequest(http.MethodPost, upstream.URL+"/ping", strings.NewReader(strings.Repeat("c", 65)))
		require.NoError(t, err)
		req.Header.Set("gcp-region", "me-central1")

		_, err = rt.RoundTrip(req)
		var maxBytesErr *http.MaxBytesError
		require.ErrorAs(t, err, &maxBytesErr)
		assert.Equal(t, int64(64), maxBytesErr.Limit)
		assert.Equal(t, int32(0), upstreamHits.Load())
	})
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) {
	return f(r)
}

// Helper namespace for testing retryTransport directly without a real network call.
var _ http.RoundTripper = roundTripFunc(nil)

func TestGCEDiscoveryCachingAndLabels(t *testing.T) {
	liveUpstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"ok":true,"path":"` + r.URL.Path + `"}`))
	}))
	defer liveUpstream.Close()

	liveURL, err := url.Parse(liveUpstream.URL)
	require.NoError(t, err)
	liveHost, livePort, err := net.SplitHostPort(liveURL.Host)
	require.NoError(t, err)

	var discoveryCalls atomic.Int32
	gceSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		discoveryCalls.Add(1)
		assert.Equal(t, "/compute/v1/projects/test-proj/aggregated/instances", r.URL.Path)
		assert.Equal(t, "status = RUNNING AND labels.app = openstatus-checker", r.URL.Query().Get("filter"))
		assert.Equal(t, discoveryFieldsParam, r.URL.Query().Get("fields"))

		payload := map[string]any{
			"items": map[string]any{
				"zones/europe-west4-a": map[string]any{
					"instances": []map[string]any{
						{
							"name":   "checker-stopped",
							"status": "TERMINATED",
							"labels": map[string]string{"checker_region": "europe-west4"},
							"networkInterfaces": []map[string]string{
								{"networkIP": "127.0.0.2"},
							},
						},
						{
							"name":   "checker-ew4",
							"status": "RUNNING",
							"labels": map[string]string{"checker_region": "europe-west4"},
							"networkInterfaces": []map[string]string{
								{"networkIP": liveHost},
							},
						},
					},
				},
				"zones/me-central1-b": map[string]any{
					"instances": []map[string]any{
						{
							"name":   "checker-me",
							"status": "RUNNING",
							"labels": map[string]string{},
							"networkInterfaces": []map[string]string{
								{"networkIP": liveHost},
							},
						},
					},
				},
			},
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(payload)
	}))
	defer gceSrv.Close()

	resolver, err := newGCEDiscoveryResolver(gceDiscoveryConfig{
		ProjectID:      "test-proj",
		ComputeBaseURL: gceSrv.URL,
		CheckerPort:    livePort,
		LabelKey:       "app",
		LabelValue:     "openstatus-checker",
		RegionLabel:    "checker_region",
		DiscoveryTTL:   1 * time.Minute,
		HTTPClient:     gceSrv.Client(),
	})
	require.NoError(t, err)

	targetsEW4, err := resolver.Resolve(t.Context(), "europe-west4")
	require.NoError(t, err)
	require.Len(t, targetsEW4, 1)
	assert.Equal(t, fmt.Sprintf("http://%s", net.JoinHostPort(liveHost, livePort)), targetsEW4[0].String())

	targetsME, err := resolver.Resolve(t.Context(), "me-central1")
	require.NoError(t, err)
	require.Len(t, targetsME, 1)
	assert.Equal(t, fmt.Sprintf("http://%s", net.JoinHostPort(liveHost, livePort)), targetsME[0].String())
	assert.Equal(t, int32(1), discoveryCalls.Load(), "discovery should cache across regions/requests")
}

func TestGCEDiscoveryRefreshOnDialFailure(t *testing.T) {
	liveLn, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	livePort := fmt.Sprintf("%d", liveLn.Addr().(*net.TCPAddr).Port)

	mux := http.NewServeMux()
	mux.HandleFunc("/ping/gcp_europe-west4", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"state":"success","rotated":true}`))
	})
	liveSrv := &http.Server{Handler: mux}
	go func() { _ = liveSrv.Serve(liveLn) }()
	t.Cleanup(func() { _ = liveSrv.Close() })

	var calls atomic.Int32
	gceSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := calls.Add(1)
		ip := "127.0.0.2"
		if n >= 2 {
			ip = "127.0.0.1"
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"items": map[string]any{
				"zones/europe-west4-a": map[string]any{
					"instances": []map[string]any{
						{
							"name":   fmt.Sprintf("checker-%d", n),
							"status": "RUNNING",
							"labels": map[string]string{"checker_region": "europe-west4"},
							"networkInterfaces": []map[string]string{
								{"networkIP": ip},
							},
						},
					},
				},
			},
		})
	}))
	defer gceSrv.Close()

	resolver, err := newGCEDiscoveryResolver(gceDiscoveryConfig{
		ProjectID:      "test-proj",
		ComputeBaseURL: gceSrv.URL,
		CheckerPort:    livePort,
		LabelKey:       "app",
		LabelValue:     "openstatus-checker",
		RegionLabel:    "checker_region",
		DiscoveryTTL:   5 * time.Minute,
		HTTPClient:     gceSrv.Client(),
	})
	require.NoError(t, err)

	staleTargets, err := resolver.Resolve(t.Context(), "europe-west4")
	require.NoError(t, err)
	require.Len(t, staleTargets, 1)
	assert.Contains(t, staleTargets[0].Host, "127.0.0.2:")
	assert.Equal(t, int32(1), calls.Load())

	proxySrv := newTestProxyServer(t, resolver)

	req, err := http.NewRequest(
		http.MethodPost,
		proxySrv.URL+"/ping/gcp_europe-west4",
		strings.NewReader(`{"url":"https://example.com"}`),
	)
	require.NoError(t, err)
	req.Header.Set("gcp-region", "europe-west4")

	resp, err := http.DefaultClient.Do(req)
	require.NoError(t, err)
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	require.NoError(t, err)
	assert.Equal(t, http.StatusOK, resp.StatusCode)
	assert.JSONEq(t, `{"state":"success","rotated":true}`, string(body))
	assert.Equal(t, int32(2), calls.Load(), "dial failure should invalidate discovery cache and refresh VM IP")
}

func TestGCEDiscoveryStaleCachePreservedAndFailoverDuringOutage(t *testing.T) {
	liveLn, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	livePort := fmt.Sprintf("%d", liveLn.Addr().(*net.TCPAddr).Port)

	mux := http.NewServeMux()
	mux.HandleFunc("/ping/gcp_europe-west4", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"state":"success","failover":true}`))
	})
	liveSrv := &http.Server{Handler: mux}
	go func() { _ = liveSrv.Serve(liveLn) }()
	t.Cleanup(func() { _ = liveSrv.Close() })

	// "http://127.0.0.1:<port>" sorts before "http://127.0.0.2:<port>".
	// With round-robin, request 1 hits 127.0.0.1 (ok), and request 2 hits 127.0.0.2
	// (dial failure -> GCE 503 preserves stale cache -> retry fails over to 127.0.0.1).
	var calls atomic.Int32
	gceSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := calls.Add(1)
		if n >= 2 {
			w.WriteHeader(http.StatusServiceUnavailable)
			_, _ = w.Write([]byte("compute API temporarily down"))
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"items": map[string]any{
				"zones/europe-west4-a": map[string]any{
					"instances": []map[string]any{
						{
							"name":   "checker-dead",
							"status": "RUNNING",
							"labels": map[string]string{"checker_region": "europe-west4"},
							"networkInterfaces": []map[string]string{
								{"networkIP": "127.0.0.2"},
							},
						},
						{
							"name":   "checker-live",
							"status": "RUNNING",
							"labels": map[string]string{"checker_region": "europe-west4"},
							"networkInterfaces": []map[string]string{
								{"networkIP": "127.0.0.1"},
							},
						},
					},
				},
			},
		})
	}))
	defer gceSrv.Close()

	resolver, err := newGCEDiscoveryResolver(gceDiscoveryConfig{
		ProjectID:      "test-proj",
		ComputeBaseURL: gceSrv.URL,
		CheckerPort:    livePort,
		LabelKey:       "app",
		LabelValue:     "openstatus-checker",
		RegionLabel:    "checker_region",
		DiscoveryTTL:   5 * time.Minute,
		HTTPClient:     gceSrv.Client(),
	})
	require.NoError(t, err)

	targets, err := resolver.Resolve(t.Context(), "europe-west4")
	require.NoError(t, err)
	require.Len(t, targets, 2)
	assert.Equal(t, fmt.Sprintf("http://127.0.0.1:%s", livePort), targets[0].String())
	assert.Equal(t, fmt.Sprintf("http://127.0.0.2:%s", livePort), targets[1].String())

	proxySrv := newTestProxyServer(t, resolver)

	// Request 1 hits targets[0] (127.0.0.1, live).
	// Request 2 hits targets[1] (127.0.0.2, dead) -> Invalidate() + GCE returns 503 ->
	// stale cache preserved -> retry skips 127.0.0.2 and fails over to 127.0.0.1.
	for i := 0; i < 2; i++ {
		req, err := http.NewRequest(
			http.MethodPost,
			proxySrv.URL+"/ping/gcp_europe-west4",
			strings.NewReader(`{"url":"https://example.com"}`),
		)
		require.NoError(t, err)
		req.Header.Set("gcp-region", "europe-west4")

		resp, err := http.DefaultClient.Do(req)
		require.NoError(t, err)
		body, readErr := io.ReadAll(resp.Body)
		resp.Body.Close()
		require.NoError(t, readErr)
		assert.Equal(t, http.StatusOK, resp.StatusCode)
		assert.JSONEq(t, `{"state":"success","failover":true}`, string(body))
	}
	assert.Equal(t, int32(2), calls.Load())
}

func TestGCEDiscoverySingleflightAndCancelledCallerIsolation(t *testing.T) {
	var calls atomic.Int32
	fetchStarted := make(chan struct{})
	releaseFetch := make(chan struct{})

	gceSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if calls.Add(1) == 1 {
			close(fetchStarted)
			<-releaseFetch
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"items": map[string]any{
				"zones/europe-west4-a": map[string]any{
					"instances": []map[string]any{
						{
							"name":   "checker-1",
							"status": "RUNNING",
							"labels": map[string]string{"checker_region": "europe-west4"},
							"networkInterfaces": []map[string]string{
								{"networkIP": "10.0.0.5"},
							},
						},
					},
				},
			},
		})
	}))
	defer gceSrv.Close()

	resolver, err := newGCEDiscoveryResolver(gceDiscoveryConfig{
		ProjectID:      "test-proj",
		ComputeBaseURL: gceSrv.URL,
		CheckerPort:    "8080",
		LabelKey:       "app",
		LabelValue:     "openstatus-checker",
		RegionLabel:    "checker_region",
		DiscoveryTTL:   1 * time.Minute,
		HTTPClient:     gceSrv.Client(),
	})
	require.NoError(t, err)

	ctx1, cancel1 := context.WithCancel(t.Context())
	defer cancel1()

	var wg sync.WaitGroup
	err1Ch := make(chan error, 1)
	wg.Add(1)
	go func() {
		defer wg.Done()
		_, err := resolver.Resolve(ctx1, "europe-west4")
		err1Ch <- err
	}()

	<-fetchStarted
	cancel1() // Caller 1 disconnects while refresh is in flight.

	const concurrentWaiters = 5
	results := make(chan []*url.URL, concurrentWaiters)
	errs := make(chan error, concurrentWaiters)
	for i := 0; i < concurrentWaiters; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			targets, resolveErr := resolver.Resolve(t.Context(), "europe-west4")
			if resolveErr != nil {
				errs <- resolveErr
				return
			}
			results <- targets
		}()
	}

	time.Sleep(25 * time.Millisecond)
	close(releaseFetch)
	wg.Wait()
	close(errs)
	close(results)

	assert.NoError(t, <-err1Ch)
	for resolveErr := range errs {
		require.NoError(t, resolveErr)
	}
	count := 0
	for targets := range results {
		count++
		require.Len(t, targets, 1)
		assert.Equal(t, "http://10.0.0.5:8080", targets[0].String())
	}
	assert.Equal(t, concurrentWaiters, count)
	assert.Equal(t, int32(1), calls.Load(), "concurrent callers must coalesce into a single GCE discovery fetch")
}

func TestGCEDiscoveryThrottlesRapidInvalidations(t *testing.T) {
	var calls atomic.Int32
	gceSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := calls.Add(1)
		_ = json.NewEncoder(w).Encode(map[string]any{
			"items": map[string]any{
				"zones/europe-west4-a": map[string]any{
					"instances": []map[string]any{
						{
							"name":   fmt.Sprintf("checker-%d", n),
							"status": "RUNNING",
							"labels": map[string]string{"checker_region": "europe-west4"},
							"networkInterfaces": []map[string]string{
								{"networkIP": fmt.Sprintf("10.0.0.%d", n)},
							},
						},
					},
				},
			},
		})
	}))
	defer gceSrv.Close()

	resolver, err := newGCEDiscoveryResolver(gceDiscoveryConfig{
		ProjectID:          "test-proj",
		ComputeBaseURL:     gceSrv.URL,
		CheckerPort:        "8080",
		LabelKey:           "app",
		LabelValue:         "openstatus-checker",
		RegionLabel:        "checker_region",
		DiscoveryTTL:       5 * time.Minute,
		MinRefreshInterval: 80 * time.Millisecond,
		HTTPClient:         gceSrv.Client(),
	})
	require.NoError(t, err)

	// Initial population.
	_, err = resolver.Resolve(t.Context(), "europe-west4")
	require.NoError(t, err)
	assert.Equal(t, int32(1), calls.Load())

	// First invalidation refreshes immediately.
	resolver.Invalidate()
	targets, err := resolver.Resolve(t.Context(), "europe-west4")
	require.NoError(t, err)
	assert.Equal(t, "http://10.0.0.2:8080", targets[0].String())
	assert.Equal(t, int32(2), calls.Load())

	// Immediate second invalidation is throttled by MinRefreshInterval.
	resolver.Invalidate()
	targets, err = resolver.Resolve(t.Context(), "europe-west4")
	require.NoError(t, err)
	assert.Equal(t, "http://10.0.0.2:8080", targets[0].String())
	assert.Equal(t, int32(2), calls.Load())

	// After MinRefreshInterval elapses, invalidation refreshes again.
	time.Sleep(100 * time.Millisecond)
	resolver.Invalidate()
	targets, err = resolver.Resolve(t.Context(), "europe-west4")
	require.NoError(t, err)
	assert.Equal(t, "http://10.0.0.3:8080", targets[0].String())
	assert.Equal(t, int32(3), calls.Load())
}

func TestStaticProxyRoundRobin(t *testing.T) {
	var hits1, hits2, otherHits atomic.Int32
	srv1 := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits1.Add(1)
		w.WriteHeader(http.StatusOK)
	}))
	defer srv1.Close()

	srv2 := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits2.Add(1)
		w.WriteHeader(http.StatusOK)
	}))
	defer srv2.Close()

	otherSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		otherHits.Add(1)
		w.WriteHeader(http.StatusOK)
	}))
	defer otherSrv.Close()

	u1, err := url.Parse(srv1.URL)
	require.NoError(t, err)
	u2, err := url.Parse(srv2.URL)
	require.NoError(t, err)
	uOther, err := url.Parse(otherSrv.URL)
	require.NoError(t, err)

	resolver := &staticResolver{
		targets: map[string][]*url.URL{
			"europe-west4": {u1, u2},
			"me-central1":  {uOther},
		},
	}
	proxySrv := newTestProxyServer(t, resolver)

	for i := 0; i < 4; i++ {
		req, err := http.NewRequest(http.MethodPost, proxySrv.URL+"/ping/gcp_europe-west4", nil)
		require.NoError(t, err)
		req.Header.Set("gcp-region", "europe-west4")

		resp, err := http.DefaultClient.Do(req)
		require.NoError(t, err)
		resp.Body.Close()
		assert.Equal(t, http.StatusOK, resp.StatusCode)

		// Interleave a request to another region between europe-west4 calls to verify
		// traffic in other regions does not advance or skew europe-west4 round-robin.
		otherReq, err := http.NewRequest(http.MethodPost, proxySrv.URL+"/ping/gcp_me-central1", nil)
		require.NoError(t, err)
		otherReq.Header.Set("gcp-region", "me-central1")

		otherResp, err := http.DefaultClient.Do(otherReq)
		require.NoError(t, err)
		otherResp.Body.Close()
		assert.Equal(t, http.StatusOK, otherResp.StatusCode)
	}

	assert.Equal(t, int32(2), hits1.Load())
	assert.Equal(t, int32(2), hits2.Load())
	assert.Equal(t, int32(4), otherHits.Load())
}

func TestGCEDiscoveryPreservesInvalidationDuringInFlightRefresh(t *testing.T) {
	var calls atomic.Int32
	firstStarted := make(chan struct{})
	releaseFirst := make(chan struct{})

	gceSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := calls.Add(1)
		ip := "10.0.0.1"
		if n == 1 {
			close(firstStarted)
			<-releaseFirst
		} else {
			ip = "10.0.0.2"
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"items": map[string]any{
				"zones/europe-west4-a": map[string]any{
					"instances": []map[string]any{
						{
							"name":   fmt.Sprintf("checker-%d", n),
							"status": "RUNNING",
							"labels": map[string]string{"checker_region": "europe-west4"},
							"networkInterfaces": []map[string]string{
								{"networkIP": ip},
							},
						},
					},
				},
			},
		})
	}))
	defer gceSrv.Close()

	resolver, err := newGCEDiscoveryResolver(gceDiscoveryConfig{
		ProjectID:          "test-proj",
		ComputeBaseURL:     gceSrv.URL,
		CheckerPort:        "8080",
		LabelKey:           "app",
		LabelValue:         "openstatus-checker",
		RegionLabel:        "checker_region",
		DiscoveryTTL:       5 * time.Minute,
		MinRefreshInterval: -1,
		HTTPClient:         gceSrv.Client(),
	})
	require.NoError(t, err)

	errCh := make(chan error, 1)
	go func() {
		_, resolveErr := resolver.Resolve(t.Context(), "europe-west4")
		errCh <- resolveErr
	}()

	<-firstStarted
	resolver.Invalidate()
	close(releaseFirst)
	require.NoError(t, <-errCh)

	targets, err := resolver.Resolve(t.Context(), "europe-west4")
	require.NoError(t, err)
	require.Len(t, targets, 1)
	assert.Equal(t, "http://10.0.0.2:8080", targets[0].String())
	assert.Equal(t, int32(2), calls.Load())
}

func TestGCEDiscoveryColdStartFailureCooldown(t *testing.T) {
	var calls atomic.Int32
	gceSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := calls.Add(1)
		if n == 1 {
			http.Error(w, "compute API outage", http.StatusServiceUnavailable)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"items": map[string]any{
				"zones/europe-west4-a": map[string]any{
					"instances": []map[string]any{
						{
							"name":   "checker-1",
							"status": "RUNNING",
							"labels": map[string]string{"checker_region": "europe-west4"},
							"networkInterfaces": []map[string]string{
								{"networkIP": "10.0.0.9"},
							},
						},
					},
				},
			},
		})
	}))
	defer gceSrv.Close()

	resolver, err := newGCEDiscoveryResolver(gceDiscoveryConfig{
		ProjectID:          "test-proj",
		ComputeBaseURL:     gceSrv.URL,
		CheckerPort:        "8080",
		LabelKey:           "app",
		LabelValue:         "openstatus-checker",
		RegionLabel:        "checker_region",
		DiscoveryTTL:       1 * time.Minute,
		MinRefreshInterval: 80 * time.Millisecond,
		HTTPClient:         gceSrv.Client(),
	})
	require.NoError(t, err)

	_, err = resolver.Resolve(t.Context(), "europe-west4")
	require.Error(t, err)
	assert.Equal(t, int32(1), calls.Load())

	_, err = resolver.Resolve(t.Context(), "europe-west4")
	require.Error(t, err)
	assert.Equal(t, int32(1), calls.Load(), "cold-start discovery failures must respect MinRefreshInterval cooldown")

	time.Sleep(100 * time.Millisecond)
	targets, err := resolver.Resolve(t.Context(), "europe-west4")
	require.NoError(t, err)
	require.Len(t, targets, 1)
	assert.Equal(t, "http://10.0.0.9:8080", targets[0].String())
	assert.Equal(t, int32(2), calls.Load())
}

func TestGCEDiscoveryRejectsOversizedResponse(t *testing.T) {
	gceSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"items":{"zones/europe-west4-a":{"instances":[{"name":"`))
		_, _ = w.Write(bytes.Repeat([]byte("x"), int(maxDiscoveryBodyBytes)+1024))
		_, _ = w.Write([]byte(`"}]}}}`))
	}))
	defer gceSrv.Close()

	resolver, err := newGCEDiscoveryResolver(gceDiscoveryConfig{
		ProjectID:      "test-proj",
		ComputeBaseURL: gceSrv.URL,
		CheckerPort:    "8080",
		LabelKey:       "app",
		LabelValue:     "openstatus-checker",
		RegionLabel:    "checker_region",
		DiscoveryTTL:   1 * time.Minute,
		HTTPClient:     gceSrv.Client(),
	})
	require.NoError(t, err)

	_, err = resolver.Resolve(t.Context(), "europe-west4")
	require.Error(t, err)
	assert.Contains(t, err.Error(), "exceeded")
}
