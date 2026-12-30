package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"os/signal"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"cloud.google.com/go/auth/credentials"
	"cloud.google.com/go/auth/httptransport"
	"github.com/gin-gonic/gin"
	"github.com/rs/zerolog/log"
)

const (
	defaultComputeBaseURL     = "https://compute.googleapis.com"
	defaultDiscoveryTTL       = 30 * time.Second
	defaultMinRefreshInterval = 2 * time.Second
	defaultRefreshTimeout     = 10 * time.Second
	defaultCheckerPort        = "8080"
	defaultInstanceLabel      = "app=openstatus-checker"
	defaultRegionLabel        = "checker_region"
	computeReadOnlyScope      = "https://www.googleapis.com/auth/compute.readonly"
	defaultMaxBodyBytes       = int64(4 << 20)
	maxDiscoveryBodyBytes     = int64(4 << 20)
	discoveryFieldsParam      = "nextPageToken,items/*/instances(name,status,labels,networkInterfaces/networkIP)"
)

type targetResolver interface {
	Resolve(ctx context.Context, region string) ([]*url.URL, error)
	Invalidate()
}

type staticResolver struct {
	targets map[string][]*url.URL
}

func newStaticResolver(raw string) (*staticResolver, error) {
	var parsed map[string]string
	if err := json.Unmarshal([]byte(raw), &parsed); err != nil {
		return nil, fmt.Errorf("parse GCP_REGION_TARGETS: %w", err)
	}

	targets := make(map[string][]*url.URL, len(parsed))
	for regionKey, target := range parsed {
		region := normalizeRegion(regionKey)
		if region == "" {
			return nil, fmt.Errorf("empty region key in GCP_REGION_TARGETS")
		}
		remote, err := url.Parse(target)
		if err != nil || remote.Scheme == "" || remote.Host == "" {
			return nil, fmt.Errorf("invalid target URL %q for region %s", target, regionKey)
		}
		targets[region] = append(targets[region], remote)
	}
	for regionKey, regionTargets := range targets {
		slices.SortFunc(regionTargets, func(a, b *url.URL) int {
			return strings.Compare(a.String(), b.String())
		})
		targets[regionKey] = regionTargets
	}

	return &staticResolver{targets: targets}, nil
}

func (s *staticResolver) Resolve(_ context.Context, region string) ([]*url.URL, error) {
	return slices.Clone(s.targets[normalizeRegion(region)]), nil
}

func (s *staticResolver) Invalidate() {}

type gceDiscoveryConfig struct {
	ProjectID          string
	ComputeBaseURL     string
	CheckerPort        string
	LabelKey           string
	LabelValue         string
	RegionLabel        string
	DiscoveryTTL       time.Duration
	MinRefreshInterval time.Duration
	RefreshTimeout     time.Duration
	HTTPClient         *http.Client
}

type gceDiscoveryResolver struct {
	cfg                    gceDiscoveryConfig
	mu                     sync.RWMutex
	cached                 map[string][]*url.URL
	expiresAt              time.Time
	errExpiresAt           time.Time
	invalidated            bool
	invalidationGen        uint64
	lastInvalidatedRefresh time.Time
	refreshing             bool
	refreshCh              chan struct{}
	lastErr                error
}

func newGCEDiscoveryResolver(cfg gceDiscoveryConfig) (*gceDiscoveryResolver, error) {
	if cfg.ProjectID == "" {
		return nil, errors.New("GCP_PROJECT_ID is required when GCP_REGION_TARGETS is unset")
	}
	if cfg.ComputeBaseURL == "" {
		cfg.ComputeBaseURL = defaultComputeBaseURL
	}
	cfg.ComputeBaseURL = strings.TrimRight(cfg.ComputeBaseURL, "/")
	if cfg.CheckerPort == "" {
		cfg.CheckerPort = defaultCheckerPort
	}
	if cfg.RegionLabel == "" {
		cfg.RegionLabel = defaultRegionLabel
	}
	if cfg.DiscoveryTTL <= 0 {
		cfg.DiscoveryTTL = defaultDiscoveryTTL
	}
	if cfg.MinRefreshInterval == 0 {
		cfg.MinRefreshInterval = defaultMinRefreshInterval
	} else if cfg.MinRefreshInterval < 0 {
		cfg.MinRefreshInterval = 0
	}
	if cfg.RefreshTimeout <= 0 {
		cfg.RefreshTimeout = defaultRefreshTimeout
	}
	if cfg.HTTPClient == nil {
		creds, err := credentials.DetectDefault(&credentials.DetectOptions{
			Scopes: []string{computeReadOnlyScope},
		})
		if err != nil {
			return nil, fmt.Errorf("detecting GCE discovery credentials: %w", err)
		}
		client, err := httptransport.NewClient(&httptransport.Options{
			Credentials: creds,
			BaseRoundTripper: &http.Transport{
				DialContext: (&net.Dialer{Timeout: 5 * time.Second}).DialContext,
			},
		})
		if err != nil {
			return nil, fmt.Errorf("creating authenticated GCE HTTP client: %w", err)
		}
		client.Timeout = 10 * time.Second
		cfg.HTTPClient = client
	}

	return &gceDiscoveryResolver{cfg: cfg}, nil
}

func (g *gceDiscoveryResolver) Resolve(ctx context.Context, region string) ([]*url.URL, error) {
	region = normalizeRegion(region)
	now := time.Now()

	g.mu.RLock()
	if g.cached != nil && now.Before(g.expiresAt) {
		targets := slices.Clone(g.cached[region])
		g.mu.RUnlock()
		return targets, nil
	}
	if g.cached == nil && g.lastErr != nil && now.Before(g.errExpiresAt) {
		err := g.lastErr
		g.mu.RUnlock()
		return nil, err
	}
	g.mu.RUnlock()

	g.mu.Lock()
	now = time.Now()
	if g.cached != nil && now.Before(g.expiresAt) {
		targets := slices.Clone(g.cached[region])
		g.mu.Unlock()
		return targets, nil
	}
	if g.cached == nil && g.lastErr != nil && now.Before(g.errExpiresAt) {
		err := g.lastErr
		g.mu.Unlock()
		return nil, err
	}
	if g.cached != nil && g.invalidated && g.cfg.MinRefreshInterval > 0 &&
		!g.lastInvalidatedRefresh.IsZero() && now.Sub(g.lastInvalidatedRefresh) < g.cfg.MinRefreshInterval {
		targets := slices.Clone(g.cached[region])
		g.mu.Unlock()
		return targets, nil
	}
	if g.refreshing {
		waitCh := g.refreshCh
		g.mu.Unlock()

		select {
		case <-waitCh:
		case <-ctx.Done():
			return nil, ctx.Err()
		}

		g.mu.RLock()
		defer g.mu.RUnlock()
		if g.cached != nil {
			return slices.Clone(g.cached[region]), nil
		}
		return nil, g.lastErr
	}

	g.refreshing = true
	waitCh := make(chan struct{})
	g.refreshCh = waitCh
	wasInvalidated := g.invalidated
	startGen := g.invalidationGen
	g.mu.Unlock()

	refreshCtx, cancel := context.WithTimeout(context.Background(), g.cfg.RefreshTimeout)
	defer cancel()
	discovered, err := g.fetchTargets(refreshCtx)

	g.mu.Lock()
	g.refreshing = false
	invalidatedDuringRefresh := g.invalidationGen != startGen
	refreshDone := time.Now()
	if !invalidatedDuringRefresh {
		g.invalidated = false
	}
	if err != nil {
		g.lastErr = err
		if g.cached != nil {
			log.Warn().Err(err).Msg("GCE discovery refresh failed, serving stale cache")
			if g.cfg.MinRefreshInterval > 0 {
				g.lastInvalidatedRefresh = refreshDone
				if !invalidatedDuringRefresh {
					g.expiresAt = refreshDone.Add(g.cfg.MinRefreshInterval)
				}
			}
			targets := slices.Clone(g.cached[region])
			close(waitCh)
			g.mu.Unlock()
			return targets, nil
		}
		if g.cfg.MinRefreshInterval > 0 {
			g.errExpiresAt = refreshDone.Add(g.cfg.MinRefreshInterval)
		}
		close(waitCh)
		g.mu.Unlock()
		return nil, err
	}

	g.lastErr = nil
	g.errExpiresAt = time.Time{}
	g.cached = discovered
	if wasInvalidated {
		g.lastInvalidatedRefresh = refreshDone
	}
	if invalidatedDuringRefresh {
		g.expiresAt = time.Time{}
		g.invalidated = true
	} else {
		g.expiresAt = refreshDone.Add(g.cfg.DiscoveryTTL)
	}
	targets := slices.Clone(g.cached[region])
	close(waitCh)
	g.mu.Unlock()
	return targets, nil
}

func (g *gceDiscoveryResolver) Invalidate() {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.expiresAt = time.Time{}
	g.invalidated = true
	g.invalidationGen++
}

type aggregatedInstancesResponse struct {
	Items         map[string]zoneInstances `json:"items"`
	NextPageToken string                   `json:"nextPageToken"`
}

type zoneInstances struct {
	Instances []gceInstance `json:"instances"`
}

type gceInstance struct {
	Name              string                `json:"name"`
	Status            string                `json:"status"`
	Labels            map[string]string     `json:"labels"`
	NetworkInterfaces []gceNetworkInterface `json:"networkInterfaces"`
}

type gceNetworkInterface struct {
	NetworkIP string `json:"networkIP"`
}

func (g *gceDiscoveryResolver) fetchTargets(ctx context.Context) (map[string][]*url.URL, error) {
	filter := fmt.Sprintf("status = RUNNING AND labels.%s = %s", g.cfg.LabelKey, g.cfg.LabelValue)
	result := make(map[string][]*url.URL)
	pageToken := ""

	for {
		endpoint, err := url.Parse(fmt.Sprintf("%s/compute/v1/projects/%s/aggregated/instances",
			g.cfg.ComputeBaseURL, url.PathEscape(g.cfg.ProjectID)))
		if err != nil {
			return nil, fmt.Errorf("build GCE URL: %w", err)
		}
		q := endpoint.Query()
		q.Set("filter", filter)
		q.Set("fields", discoveryFieldsParam)
		if pageToken != "" {
			q.Set("pageToken", pageToken)
		}
		endpoint.RawQuery = q.Encode()

		req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint.String(), nil)
		if err != nil {
			return nil, fmt.Errorf("build GCE request: %w", err)
		}

		resp, err := g.cfg.HTTPClient.Do(req)
		if err != nil {
			return nil, fmt.Errorf("query GCE instances: %w", err)
		}

		bodyBytes, readErr := io.ReadAll(io.LimitReader(resp.Body, maxDiscoveryBodyBytes+1))
		resp.Body.Close()
		if readErr != nil {
			return nil, fmt.Errorf("read GCE response: %w", readErr)
		}
		if resp.StatusCode != http.StatusOK {
			return nil, fmt.Errorf("GCE instances API returned %d: %s", resp.StatusCode, strings.TrimSpace(string(bodyBytes)))
		}
		if int64(len(bodyBytes)) > maxDiscoveryBodyBytes {
			return nil, fmt.Errorf("GCE instances response exceeded %d bytes", maxDiscoveryBodyBytes)
		}

		var page aggregatedInstancesResponse
		if err := json.Unmarshal(bodyBytes, &page); err != nil {
			return nil, fmt.Errorf("decode GCE instances: %w", err)
		}

		for scopeKey, scopeData := range page.Items {
			for _, inst := range scopeData.Instances {
				if inst.Status != "RUNNING" || len(inst.NetworkInterfaces) == 0 {
					continue
				}
				ip := strings.TrimSpace(inst.NetworkInterfaces[0].NetworkIP)
				if ip == "" {
					continue
				}
				region := resolveInstanceRegion(inst.Labels, g.cfg.RegionLabel, scopeKey)
				if region == "" {
					continue
				}
				target, err := url.Parse(fmt.Sprintf("http://%s", net.JoinHostPort(ip, g.cfg.CheckerPort)))
				if err != nil {
					continue
				}
				result[region] = append(result[region], target)
			}
		}

		if page.NextPageToken == "" {
			break
		}
		pageToken = page.NextPageToken
	}

	for regionKey, targets := range result {
		slices.SortFunc(targets, func(a, b *url.URL) int {
			return strings.Compare(a.String(), b.String())
		})
		result[regionKey] = targets
	}

	return result, nil
}

func resolveInstanceRegion(labels map[string]string, regionLabel, scopeKey string) string {
	if labels != nil {
		if r := normalizeRegion(labels[regionLabel]); r != "" {
			return r
		}
	}
	zone := strings.TrimPrefix(scopeKey, "zones/")
	if zone == "" || strings.HasPrefix(zone, "regions/") {
		return ""
	}
	if idx := strings.LastIndex(zone, "-"); idx > 0 {
		return normalizeRegion(zone[:idx])
	}
	return ""
}

func normalizeRegion(region string) string {
	return strings.TrimPrefix(strings.TrimSpace(region), "gcp_")
}

// retryTransport retries a request when the underlying dial fails.
// Safe because a dial failure means the request never reached the upstream,
// so there's no risk of duplicating side effects. When using dynamic discovery,
// a dial failure also invalidates the cache and refreshes targets (e.g. after a
// MIG rolling replace rotates the VM IP).
type retryTransport struct {
	base         http.RoundTripper
	resolver     targetResolver
	maxRetries   int
	backoff      time.Duration
	maxBodyBytes int64
}

func (rt *retryTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	maxBytes := rt.maxBodyBytes
	if maxBytes <= 0 {
		maxBytes = defaultMaxBodyBytes
	}

	var body []byte
	hasBody := false
	if req.Body != nil && req.Body != http.NoBody {
		b, err := io.ReadAll(io.LimitReader(req.Body, maxBytes+1))
		req.Body.Close()
		if err != nil {
			return nil, err
		}
		if int64(len(b)) > maxBytes {
			return nil, &http.MaxBytesError{Limit: maxBytes}
		}
		body = b
		hasBody = true
	}

	region := normalizeRegion(req.Header.Get("gcp-region"))
	currentTarget := &url.URL{Scheme: req.URL.Scheme, Host: req.URL.Host}
	tried := map[string]struct{}{}
	if currentTarget.Host != "" {
		tried[currentTarget.Host] = struct{}{}
	}

	var lastErr error
	for attempt := 0; attempt <= rt.maxRetries; attempt++ {
		if attempt > 0 {
			select {
			case <-req.Context().Done():
				return nil, req.Context().Err()
			case <-time.After(rt.backoff):
			}
			rt.resolver.Invalidate()
			if targets, resolveErr := rt.resolver.Resolve(req.Context(), region); resolveErr == nil && len(targets) > 0 {
				var nextTarget *url.URL
				for _, t := range targets {
					if _, seen := tried[t.Host]; !seen {
						nextTarget = t
						break
					}
				}
				if nextTarget == nil {
					nextTarget = targets[attempt%len(targets)]
				}
				currentTarget = nextTarget
				tried[currentTarget.Host] = struct{}{}
			}
		}

		attemptReq := req.Clone(req.Context())
		attemptReq.URL.Scheme = currentTarget.Scheme
		attemptReq.URL.Host = currentTarget.Host
		attemptReq.Host = currentTarget.Host
		if hasBody {
			bodyBytes := body
			attemptReq.Body = io.NopCloser(bytes.NewReader(bodyBytes))
			attemptReq.ContentLength = int64(len(bodyBytes))
			attemptReq.GetBody = func() (io.ReadCloser, error) {
				return io.NopCloser(bytes.NewReader(bodyBytes)), nil
			}
		}

		resp, err := rt.base.RoundTrip(attemptReq)
		if err == nil {
			return resp, nil
		}
		lastErr = err

		if !isDialError(err) {
			return nil, err
		}

		log.Warn().
			Err(err).
			Int("attempt", attempt+1).
			Str("region", region).
			Str("url", attemptReq.URL.String()).
			Msg("retrying after dial failure")
	}
	return nil, lastErr
}

func isDialError(err error) bool {
	var opErr *net.OpError
	if errors.As(err, &opErr) {
		return opErr.Op == "dial"
	}
	return false
}

// The checker responds only after its whole retry loop, which can run for
// several monitor timeouts (up to 5m each).
const checkerResponseTimeout = 30 * time.Minute

func newTransport() *http.Transport {
	return &http.Transport{
		DialContext: (&net.Dialer{
			Timeout:   5 * time.Second,
			KeepAlive: 30 * time.Second,
		}).DialContext,
		MaxIdleConns:          200,
		MaxIdleConnsPerHost:   50,
		IdleConnTimeout:       60 * time.Second,
		TLSHandshakeTimeout:   10 * time.Second,
		ExpectContinueTimeout: 1 * time.Second,
		ResponseHeaderTimeout: checkerResponseTimeout,
		ForceAttemptHTTP2:     true,
	}
}

func requestLogger() gin.HandlerFunc {
	return func(c *gin.Context) {
		start := time.Now()
		c.Next()

		status := c.Writer.Status()
		evt := log.Info()
		switch {
		case status >= 500:
			evt = log.Error()
		case status >= 400:
			evt = log.Warn()
		}

		evt.
			Str("method", c.Request.Method).
			Str("path", c.Request.URL.Path).
			Str("region", normalizeRegion(c.Request.Header.Get("gcp-region"))).
			Int("status", status).
			Dur("duration", time.Since(start)).
			Msg("request")
	}
}

func proxyHandler(resolver targetResolver, transport http.RoundTripper, maxBodyBytes int64) gin.HandlerFunc {
	var rrMu sync.RWMutex
	regionRRs := make(map[string]*atomic.Uint64)
	nextTarget := func(region string, targets []*url.URL) *url.URL {
		if len(targets) <= 1 {
			return targets[0]
		}
		rrMu.RLock()
		counter := regionRRs[region]
		rrMu.RUnlock()
		if counter == nil {
			rrMu.Lock()
			counter = regionRRs[region]
			if counter == nil {
				counter = &atomic.Uint64{}
				regionRRs[region] = counter
			}
			rrMu.Unlock()
		}
		return targets[(counter.Add(1)-1)%uint64(len(targets))]
	}

	return func(c *gin.Context) {
		region := normalizeRegion(c.Request.Header.Get("gcp-region"))
		if region == "" {
			log.Warn().
				Str("region", region).
				Str("path", c.Request.URL.Path).
				Msg("unknown or missing gcp-region header")
			c.JSON(http.StatusBadGateway, gin.H{"error": "unknown region", "region": region})
			return
		}

		if maxBodyBytes > 0 && c.Request.ContentLength > maxBodyBytes {
			log.Warn().
				Str("region", region).
				Str("path", c.Request.URL.Path).
				Int64("content_length", c.Request.ContentLength).
				Int64("max_body_bytes", maxBodyBytes).
				Msg("request body exceeded maximum allowed size")
			c.JSON(http.StatusRequestEntityTooLarge, gin.H{"error": "request body too large"})
			return
		}

		targets, err := resolver.Resolve(c.Request.Context(), region)
		if err != nil {
			log.Error().
				Err(err).
				Str("region", region).
				Str("path", c.Request.URL.Path).
				Msg("failed to resolve region targets")
			c.JSON(http.StatusBadGateway, gin.H{"error": "region lookup failed", "region": region})
			return
		}
		if len(targets) == 0 {
			log.Warn().
				Str("region", region).
				Str("path", c.Request.URL.Path).
				Msg("unknown or missing gcp-region target")
			c.JSON(http.StatusBadGateway, gin.H{"error": "unknown region", "region": region})
			return
		}

		if maxBodyBytes > 0 && c.Request.Body != nil && c.Request.Body != http.NoBody {
			c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxBodyBytes)
		}

		remote := nextTarget(region, targets)
		proxy := &httputil.ReverseProxy{
			Transport: transport,
			Rewrite: func(r *httputil.ProxyRequest) {
				r.SetURL(remote)
				r.Out.Host = remote.Host
			},
			ErrorHandler: func(rw http.ResponseWriter, req *http.Request, err error) {
				target := remote.String()
				if req.URL != nil && req.URL.Host != "" {
					target = req.URL.Scheme + "://" + req.URL.Host
				}
				var maxBytesErr *http.MaxBytesError
				if errors.As(err, &maxBytesErr) {
					log.Warn().
						Err(err).
						Str("region", region).
						Str("target", target).
						Str("method", req.Method).
						Str("path", req.URL.Path).
						Int64("max_body_bytes", maxBytesErr.Limit).
						Msg("request body exceeded maximum allowed size")
					rw.Header().Set("Content-Type", "application/json")
					rw.WriteHeader(http.StatusRequestEntityTooLarge)
					_, _ = rw.Write([]byte(`{"error":"request body too large"}`))
					return
				}
				log.Error().
					Err(err).
					Str("region", region).
					Str("target", target).
					Str("method", req.Method).
					Str("path", req.URL.Path).
					Msg("reverse proxy transport error")
				rw.WriteHeader(http.StatusBadGateway)
			},
			ModifyResponse: func(resp *http.Response) error {
				target := remote.String()
				if resp.Request != nil && resp.Request.URL != nil && resp.Request.URL.Host != "" {
					target = resp.Request.URL.Scheme + "://" + resp.Request.URL.Host
				}
				if resp.StatusCode >= 500 {
					log.Error().
						Str("region", region).
						Str("target", target).
						Str("method", resp.Request.Method).
						Str("path", resp.Request.URL.Path).
						Int("status", resp.StatusCode).
						Msg("upstream returned server error")
				} else if resp.StatusCode >= 400 {
					log.Warn().
						Str("region", region).
						Str("target", target).
						Str("method", resp.Request.Method).
						Str("path", resp.Request.URL.Path).
						Int("status", resp.StatusCode).
						Msg("upstream returned client error")
				}
				return nil
			},
		}
		proxy.ServeHTTP(c.Writer, c.Request)
	}
}

func buildRouter(resolver targetResolver, transport http.RoundTripper, cloudProvider, region string, maxBodyBytes int64) *gin.Engine {
	router := gin.New()
	router.Use(gin.Recovery(), requestLogger())
	router.GET("/healthz", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"message": "pong", "region": region, "provider": cloudProvider})
	})
	router.NoRoute(proxyHandler(resolver, transport, maxBodyBytes))
	return router
}

func resolverFromEnv() (targetResolver, error) {
	if raw := strings.TrimSpace(os.Getenv("GCP_REGION_TARGETS")); raw != "" {
		return newStaticResolver(raw)
	}

	labelSpec := env("GCP_INSTANCE_LABEL", defaultInstanceLabel)
	labelKey, labelValue, ok := strings.Cut(labelSpec, "=")
	if !ok || labelKey == "" || labelValue == "" {
		return nil, fmt.Errorf("invalid GCP_INSTANCE_LABEL %q (expected key=value)", labelSpec)
	}

	return newGCEDiscoveryResolver(gceDiscoveryConfig{
		ProjectID:          env("GCP_PROJECT_ID", ""),
		ComputeBaseURL:     env("GCP_COMPUTE_BASE_URL", defaultComputeBaseURL),
		CheckerPort:        env("GCP_CHECKER_PORT", defaultCheckerPort),
		LabelKey:           labelKey,
		LabelValue:         labelValue,
		RegionLabel:        env("GCP_REGION_LABEL", defaultRegionLabel),
		DiscoveryTTL:       envDuration("GCP_DISCOVERY_TTL", defaultDiscoveryTTL),
		MinRefreshInterval: defaultMinRefreshInterval,
		RefreshTimeout:     defaultRefreshTimeout,
	})
}

func main() {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan os.Signal, 1)
	signal.Notify(done, os.Interrupt, syscall.SIGINT, syscall.SIGTERM)

	go func() {
		<-done
		cancel()
	}()

	cloudProvider := env("CLOUD_PROVIDER", "gcp")
	region := env("GCP_REGION", env("REGION", "local"))

	resolver, err := resolverFromEnv()
	if err != nil {
		log.Fatal().Err(err).Msg("failed to configure target resolver")
	}

	transport := &retryTransport{
		base:         newTransport(),
		resolver:     resolver,
		maxRetries:   2,
		backoff:      200 * time.Millisecond,
		maxBodyBytes: defaultMaxBodyBytes,
	}

	router := buildRouter(resolver, transport, cloudProvider, region, defaultMaxBodyBytes)

	httpServer := &http.Server{
		Addr:              fmt.Sprintf("0.0.0.0:%s", env("PORT", "8080")),
		Handler:           router,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       60 * time.Second,
		WriteTimeout:      checkerResponseTimeout,
		IdleTimeout:       120 * time.Second,
	}

	serverErrCh := make(chan error, 1)
	go func() {
		if err := httpServer.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Error().Err(err).Msg("failed to start http server")
			serverErrCh <- err
			cancel()
		}
	}()

	<-ctx.Done()

	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer shutdownCancel()
	if err := httpServer.Shutdown(shutdownCtx); err != nil {
		log.Error().Err(err).Msg("failed to shutdown http server")
	}

	select {
	case err := <-serverErrCh:
		if err != nil {
			os.Exit(1)
		}
	default:
	}
}

func envDuration(key string, fallback time.Duration) time.Duration {
	value, err := time.ParseDuration(env(key, ""))
	if err != nil || value <= 0 {
		return fallback
	}
	return value
}

func env(key, fallback string) string {
	if value, ok := os.LookupEnv(key); ok {
		return value
	}
	return fallback
}
