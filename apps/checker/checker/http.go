package checker

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptrace"
	"net/url"
	"strings"
	"sync"
	"syscall"
	"time"
	"unicode/utf8"

	"github.com/openstatushq/openstatus/apps/checker/request"
	"github.com/rs/zerolog/log"
)

type Timing struct {
	DnsStart          int64 `json:"dnsStart"`
	DnsDone           int64 `json:"dnsDone"`
	ConnectStart      int64 `json:"connectStart"`
	ConnectDone       int64 `json:"connectDone"`
	TlsHandshakeStart int64 `json:"tlsHandshakeStart"`
	TlsHandshakeDone  int64 `json:"tlsHandshakeDone"`
	FirstByteStart    int64 `json:"firstByteStart"`
	FirstByteDone     int64 `json:"firstByteDone"`
	TransferStart     int64 `json:"transferStart"`
	TransferDone      int64 `json:"transferDone"`
}

// clearIncompletePhases zeroes any phase whose start or done hook never
// fired (e.g. a timeout before the first byte), or whose timestamps are
// inverted (done < start, e.g. a redial overwriting start before done).
// Downstream computes done - start, so either case would yield a negative duration.
func (t *Timing) clearIncompletePhases() {
	for _, phase := range [][2]*int64{
		{&t.DnsStart, &t.DnsDone},
		{&t.ConnectStart, &t.ConnectDone},
		{&t.TlsHandshakeStart, &t.TlsHandshakeDone},
		{&t.FirstByteStart, &t.FirstByteDone},
		{&t.TransferStart, &t.TransferDone},
	} {
		if *phase[0] == 0 || *phase[1] == 0 || *phase[1] < *phase[0] {
			*phase[0], *phase[1] = 0, 0
		}
	}
}

// httpTimer guards the phase struct: net/http can still run ConnectDone or
// TLSHandshakeDone on its dial goroutine after client.Do has timed out.
type httpTimer struct {
	mu     sync.Mutex
	timing Timing
}

func (h *httpTimer) set(apply func(t *Timing)) {
	h.mu.Lock()
	defer h.mu.Unlock()
	apply(&h.timing)
}

// snapshot returns a copy with incomplete phases cleared, so a hook firing
// after it cannot put a lone timestamp back into the response.
func (h *httpTimer) snapshot() Timing {
	h.mu.Lock()
	defer h.mu.Unlock()
	timing := h.timing
	timing.clearIncompletePhases()
	return timing
}

type Response struct {
	Headers   map[string]string `json:"headers,omitempty"`
	Body      string            `json:"body,omitempty"`
	Error     string            `json:"error,omitempty"`
	Region    string            `json:"region"`
	JobType   string            `json:"jobType"`
	Latency   int64             `json:"latency"`
	Timestamp int64             `json:"timestamp"`
	Status    int               `json:"status,omitempty"`
	Timing    Timing            `json:"timing"`
	Permanent bool              `json:"-"`
}

// maxResponseBodyBytes caps the read of a probed response body so a large body
// cannot OOM the 512 MB checker machines (exit 137 waves).
const maxResponseBodyBytes = 10 << 20 // 10 MiB

// MaxStoredBodyBytes caps the JSON-encoded size of a stored HTTP response body.
const MaxStoredBodyBytes = 5 << 20 // 5 MiB

// TruncateBody trims body so its JSON-encoded representation fits within limit
// bytes without splitting a multi-byte UTF-8 rune.
func TruncateBody(body string, limit int) string {
	if limit <= 0 {
		return ""
	}
	if len(body)*6 <= limit {
		return body
	}
	used := 0
	for i := 0; i < len(body); {
		var width, jsonBytes int
		if b := body[i]; b < utf8.RuneSelf {
			width = 1
			switch b {
			case '"', '\\', '\n', '\r', '\t':
				jsonBytes = 2
			case '<', '>', '&':
				jsonBytes = 6
			default:
				if b < 0x20 {
					jsonBytes = 6
				} else {
					jsonBytes = 1
				}
			}
		} else {
			r, size := utf8.DecodeRuneInString(body[i:])
			width = size
			switch {
			case r == utf8.RuneError && size == 1:
				jsonBytes = 3 // encoding/json replaces invalid bytes with U+FFFD
			case r == '\u2028' || r == '\u2029':
				jsonBytes = 6
			default:
				jsonBytes = size
			}
		}
		if used+jsonBytes > limit {
			return body[:i]
		}
		used += jsonBytes
		i += width
	}
	return body
}

// decodeBase64Body decodes a data URL base64 body if needed
func decodeBase64Body(body string) ([]byte, error) {
	data := strings.Split(body, ",")
	if len(data) == 2 {
		return base64.StdEncoding.DecodeString(data[1])
	}
	return nil, fmt.Errorf("invalid base64 data url format")
}

// defaultHTTPTimeout bounds a probe whose monitor has no timeout set: a zero
// timeout would otherwise let a dial or TLS handshake hang forever.
const defaultHTTPTimeout = 45 * time.Second

// NewHTTPClient returns a client with a transport of its own. Leaving Transport
// nil shares http.DefaultTransport: a probe could then be handed a pooled
// connection (no DNS/connect/TLS timing), and CloseIdleConnections would tear
// down the connections of every concurrent probe and of the Tinybird client.
// With keep-alives off, every probe is sent with "Connection: close".
func NewHTTPClient(timeout time.Duration, followRedirects bool) *http.Client {
	if timeout <= 0 {
		timeout = defaultHTTPTimeout
	}

	// Dial and TLS get the monitor's whole timeout: http.DefaultTransport caps
	// them at 30s and 10s, which cut a check short of what the user set.
	transport := &http.Transport{
		Proxy:                 guardProxy,
		DialContext:           (&net.Dialer{Timeout: timeout, Control: guardControl}).DialContext,
		TLSHandshakeTimeout:   timeout,
		ExpectContinueTimeout: time.Second,
		ForceAttemptHTTP2:     true,
		DisableKeepAlives:     true,
	}

	client := &http.Client{
		Timeout:   timeout,
		Transport: transport,
	}

	if !followRedirects {
		client.CheckRedirect = func(req *http.Request, via []*http.Request) error {
			return http.ErrUseLastResponse
		}
	} else {
		// Explicitly limit the number of redirects to 10 (Go's default)
		client.CheckRedirect = func(req *http.Request, via []*http.Request) error {
			if len(via) >= 10 {
				return http.ErrUseLastResponse
			}
			// net/http keeps a custom Host on any redirect without a scheme, even
			// one to another host (Location: //other.example/).
			if req.URL.Host != via[len(via)-1].URL.Host {
				req.Host = ""
			}

			return nil
		}
	}

	return client
}

// httpErrorMessage turns a failed request into the message stored for the
// customer: common transport failures get a short fixed message, and anything
// else loses the method and URL prefix. DNS messages leave out the resolver,
// which on fly is an internal address ([fdaa::3]:53).
func httpErrorMessage(err error, latency int64) string {
	var urlErr *url.Error
	if errors.As(err, &urlErr) && urlErr.Timeout() {
		return fmt.Sprintf("Timeout after %d ms", latency)
	}

	if errors.Is(err, ErrPrivateTarget) {
		return "Target resolves to a private or internal address"
	}

	var dnsErr *net.DNSError
	if errors.As(err, &dnsErr) {
		return fmt.Sprintf("DNS lookup failed for %s: %s", dnsErr.Name, dnsErr.Err)
	}

	var certErr *tls.CertificateVerificationError
	if errors.As(err, &certErr) {
		return fmt.Sprintf("TLS certificate verification failed: %s", certErr.Err)
	}

	var opErr *net.OpError
	if errors.As(err, &opErr) && opErr.Op == "remote error" {
		return fmt.Sprintf("TLS handshake failed: %s", opErr.Err)
	}

	switch {
	case errors.Is(err, syscall.ECONNREFUSED):
		return "Connection refused"
	case errors.Is(err, syscall.ECONNRESET):
		return "Connection reset by peer"
	case errors.Is(err, io.EOF), errors.Is(err, io.ErrUnexpectedEOF):
		return "Connection closed by server before a response was received"
	}

	if urlErr != nil {
		return urlErr.Err.Error()
	}

	return err.Error()
}

// viaHTTPProxy reports whether req goes to an HTTP proxy without a tunnel.
// net/http then puts req.Host in the request line, so the proxy would connect
// to that host instead of the one in the URL.
func viaHTTPProxy(client *http.Client, req *http.Request) bool {
	transport, ok := client.Transport.(*http.Transport)
	if !ok || transport.Proxy == nil || req.URL.Scheme != "http" {
		return false
	}
	proxy, err := transport.Proxy(req)
	return err == nil && proxy != nil && strings.HasPrefix(proxy.Scheme, "http")
}

// FIXME: This should only return the TCP Timing Data;
func Http(ctx context.Context, client *http.Client, inputData request.HttpCheckerRequest) (Response, error) {
	logger := log.Ctx(ctx).With().Str("monitor", inputData.URL).Logger()

	var bodyBytes []byte
	if inputData.Method == http.MethodPost {
		contentType := ""
		for _, header := range inputData.Headers {
			if strings.EqualFold(header.Key, "Content-Type") {
				contentType = header.Value
				break
			}
		}
		if contentType == "application/octet-stream" {
			decoded, err := decodeBase64Body(inputData.Body)
			if err != nil {
				return Response{}, fmt.Errorf("error while decoding base64: %w", err)
			}
			bodyBytes = decoded
		} else {
			bodyBytes = []byte(inputData.Body)
		}
	} else {
		bodyBytes = []byte(inputData.Body)
	}

	req, err := http.NewRequestWithContext(ctx, inputData.Method, inputData.URL, bytes.NewReader(bodyBytes))
	if err != nil {
		logger.Error().Err(err).Msg("error while creating req")
		return Response{}, fmt.Errorf("unable to create req: %w", err)
	}
	req.Header.Set("User-Agent", "OpenStatus/1.0")
	for _, header := range inputData.Headers {
		if header.Key != "" {
			req.Header.Set(header.Key, header.Value)
		}
	}
	// net/http sends req.Host and ignores a Host entry in req.Header.
	if host := strings.TrimSpace(req.Header.Get("Host")); host != "" && !viaHTTPProxy(client, req) {
		req.Host = host
	}
	if inputData.RequestID != "" {
		req.Header.Set(request.RequestIDHeader, inputData.RequestID)
	}

	// Maybe we should remove the default post to application JSON
	// Default POST Content-Type
	if inputData.Method == http.MethodPost && req.Header.Get("Content-Type") == "" {
		req.Header.Set("Content-Type", "application/json")
	}

	timer := &httpTimer{}
	now := func() int64 { return time.Now().UTC().UnixMilli() }

	trace := &httptrace.ClientTrace{
		GetConn:           func(_ string) { timer.set(func(t *Timing) { *t = Timing{} }) },
		DNSStart:          func(_ httptrace.DNSStartInfo) { timer.set(func(t *Timing) { t.DnsStart = now() }) },
		DNSDone:           func(_ httptrace.DNSDoneInfo) { timer.set(func(t *Timing) { t.DnsDone = now() }) },
		ConnectStart:      func(_, _ string) { timer.set(func(t *Timing) { t.ConnectStart = now() }) },
		ConnectDone:       func(_, _ string, _ error) { timer.set(func(t *Timing) { t.ConnectDone = now() }) },
		TLSHandshakeStart: func() { timer.set(func(t *Timing) { t.TlsHandshakeStart = now() }) },
		TLSHandshakeDone: func(_ tls.ConnectionState, _ error) {
			timer.set(func(t *Timing) { t.TlsHandshakeDone = now() })
		},
		GotConn: func(_ httptrace.GotConnInfo) {
			timer.set(func(t *Timing) { t.FirstByteStart = now() })
		},
		GotFirstResponseByte: func() {
			timer.set(func(t *Timing) {
				t.FirstByteDone = now()
				t.TransferStart = now()
			})
		},
	}

	req = req.WithContext(httptrace.WithClientTrace(req.Context(), trace))

	start := time.Now()

	response, err := client.Do(req)
	// Latency stops at response headers; body transfer is tracked separately in Timing.
	latency := time.Since(start).Milliseconds()

	if err != nil {
		errorMsg := httpErrorMessage(err, latency)
		timing := timer.snapshot()

		// A failing customer endpoint is expected, not a checker error.
		logger.Warn().Err(err).Msg("error while pinging")

		// Return Response with error field instead of returning a Go error
		// This ensures all failures (timeouts, connection refused, DNS failures, etc.)
		// are properly ingested and displayed in the dashboard
		return Response{
			Latency:   latency,
			Timing:    timing,
			Timestamp: start.UTC().UnixMilli(),
			Error:     errorMsg,
			Status:    0,
			Permanent: errors.Is(err, ErrPrivateTarget),
		}, nil
	}

	defer response.Body.Close()

	// Cap the response body: an endpoint returning a large body would
	// otherwise OOM these 512 MB machines (fleet-wide exit 137 waves).
	body, err := io.ReadAll(io.LimitReader(response.Body, maxResponseBodyBytes))

	timer.set(func(t *Timing) { t.TransferDone = now() })
	timing := timer.snapshot()

	headers := make(map[string]string, len(response.Header))
	for key, values := range response.Header {
		headers[key] = strings.Join(values, ", ")
	}

	if err != nil {
		logger.Warn().Err(err).Msg("error while reading response body")
		return Response{
			Timestamp: start.UTC().UnixMilli(),
			Status:    response.StatusCode,
			Headers:   headers,
			Timing:    timing,
			Latency:   latency,
			Error:     fmt.Sprintf("Cannot read response body: %s", err.Error()),
		}, nil
	}

	return Response{
		Timestamp: start.UTC().UnixMilli(),
		Status:    response.StatusCode,
		Headers:   headers,
		Timing:    timing,
		Latency:   latency,
		Body:      string(body),
	}, nil

}
