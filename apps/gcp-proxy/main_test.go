package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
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
	t.Helper()
	transport := &retryTransport{
		base:       newTransport(),
		resolver:   resolver,
		maxRetries: 2,
		backoff:    10 * time.Millisecond,
	}
	router := buildRouter(resolver, transport, "gcp", "europe-west4")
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
