package checker_test

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/openstatushq/openstatus/apps/checker/checker"
	"github.com/openstatushq/openstatus/apps/checker/request"
)

// RoundTripFunc .
type RoundTripFunc func(req *http.Request) *http.Response

// RoundTrip .
func (f RoundTripFunc) RoundTrip(req *http.Request) (*http.Response, error) {
	return f(req), nil
}

// NewTestClient returns *http.Client with Transport replaced to avoid making real calls
func NewTestClient(fn RoundTripFunc) *http.Client {
	return &http.Client{
		Transport: RoundTripFunc(fn),
	}
}

func Test_HttpCapsResponseBody(t *testing.T) {
	client := NewTestClient(func(req *http.Request) *http.Response {
		return &http.Response{
			StatusCode: http.StatusOK,
			Body:       io.NopCloser(bytes.NewReader(bytes.Repeat([]byte("b"), 20<<20))),
			Header:     make(http.Header),
		}
	})

	got, err := checker.Http(context.Background(), client, request.HttpCheckerRequest{URL: "https://openstat.us", CronTimestamp: 1})
	if err != nil {
		t.Fatalf("Http() error = %v", err)
	}
	if got.Body != string(bytes.Repeat([]byte("b"), 10<<20)) {
		t.Errorf("Http() body length = %d, want %d (capped by maxResponseBodyBytes)", len(got.Body), 10<<20)
	}
}

func Test_ping(t *testing.T) {

	type args struct {
		client    *http.Client
		inputData request.HttpCheckerRequest
	}
	tests := []struct {
		name    string
		args    args
		want    checker.Response
		wantErr bool
	}{
		{name: "200", args: args{client: NewTestClient(func(req *http.Request) *http.Response {
			return &http.Response{
				StatusCode: http.StatusOK,
				Body:       io.NopCloser(bytes.NewBufferString(`OK`)),
				Header:     make(http.Header),
			}
		}), inputData: request.HttpCheckerRequest{URL: "https://openstat.us", CronTimestamp: 1, Headers: []struct {
			Key   string `json:"key"`
			Value string `json:"value"`
		}{{Key: "", Value: ""}}}}, want: checker.Response{Status: 200, Body: "OK"}, wantErr: false},

		{name: "200 with headers", args: args{client: NewTestClient(func(req *http.Request) *http.Response {
			assert.Equal(t, "Value", req.Header.Get("Test"))
			return &http.Response{
				StatusCode: http.StatusOK,
				Body:       io.NopCloser(bytes.NewBufferString(`OK`)),
				Header:     make(http.Header),
			}
		}), inputData: request.HttpCheckerRequest{URL: "https://openstat.us", CronTimestamp: 1, Headers: []struct {
			Key   string `json:"key"`
			Value string `json:"value"`
		}{{Key: "Test", Value: "Value"}}}}, want: checker.Response{Status: 200, Body: "OK"}, wantErr: false},

		{name: "500", args: args{client: NewTestClient(func(req *http.Request) *http.Response {
			return &http.Response{
				StatusCode: http.StatusInternalServerError,
				Body:       io.NopCloser(bytes.NewBufferString(`OK`)),
				Header:     make(http.Header),
			}
		}), inputData: request.HttpCheckerRequest{URL: "https://openstat.us/500", CronTimestamp: 1}},
			want: checker.Response{Status: 500, Body: "OK"}, wantErr: false},

		{name: "Wrong url should return an error", args: args{client: &http.Client{}, inputData: request.HttpCheckerRequest{URL: "https://somethingthatwillfail.ed", CronTimestamp: 1}},
			want: checker.Response{Status: 0}, wantErr: false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := checker.Http(context.Background(), tt.args.client, tt.args.inputData)

			if (err != nil) != tt.wantErr {
				t.Errorf("Ping() error = %v, wantErr %v", err, tt.wantErr)
				return
			}

			if got.Status != tt.want.Status {
				t.Errorf("Ping() = %v, want %v", got, tt.want)
			}

			if got.Body != tt.want.Body {
				t.Errorf("Ping() = %v, want %v", got, tt.want)
			}

			// For the error test case, verify Response.Error is populated
			if tt.name == "Wrong url should return an error" && got.Error == "" {
				t.Errorf("Expected Response.Error to be populated for transport failure")
			}
		})
	}
}

// Each probe must open its own connection: a pooled one would skip DNS,
// connect and TLS, and report those timings as zero.
func TestNewHTTPClientDoesNotReuseConnections(t *testing.T) {
	var newConns atomic.Int32

	server := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	server.Config.ConnState = func(_ net.Conn, state http.ConnState) {
		if state == http.StateNew {
			newConns.Add(1)
		}
	}
	server.Start()
	t.Cleanup(server.Close)

	client := checker.NewHTTPClient(5*time.Second, true)
	defer client.CloseIdleConnections()

	for range 2 {
		input := request.HttpCheckerRequest{URL: server.URL, Method: http.MethodGet}
		res, err := checker.Http(context.Background(), client, input)
		assert.NoError(t, err)
		assert.Equal(t, http.StatusOK, res.Status)
		assert.NotZero(t, res.Timing.ConnectStart)
	}

	assert.Equal(t, int32(2), newConns.Load())
}

func Test_HttpDecodesBinaryBodyForAnyContentTypeCase(t *testing.T) {
	var got []byte
	client := NewTestClient(func(req *http.Request) *http.Response {
		got, _ = io.ReadAll(req.Body)
		return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(bytes.NewReader(nil)), Header: make(http.Header)}
	})

	_, err := checker.Http(context.Background(), client, request.HttpCheckerRequest{
		URL:    "https://openstat.us",
		Method: http.MethodPost,
		Body:   "data:application/octet-stream;base64,aGVsbG8=",
		Headers: []struct {
			Key   string `json:"key"`
			Value string `json:"value"`
		}{{Key: "content-type", Value: "application/octet-stream"}},
	})

	assert.NoError(t, err)
	assert.Equal(t, []byte("hello"), got)
}

type errReadCloser struct {
	err error
}

func (e errReadCloser) Read([]byte) (int, error) { return 0, e.err }
func (e errReadCloser) Close() error             { return nil }

func Test_HttpBodyReadErrorReturnsResponseWithError(t *testing.T) {
	hdr := make(http.Header)
	hdr.Set("X-Test", "preserved")

	client := NewTestClient(func(req *http.Request) *http.Response {
		return &http.Response{
			StatusCode: http.StatusOK,
			Body:       errReadCloser{err: io.ErrUnexpectedEOF},
			Header:     hdr,
		}
	})

	res, err := checker.Http(context.Background(), client, request.HttpCheckerRequest{
		URL:    "https://openstat.us",
		Method: http.MethodGet,
	})

	assert.NoError(t, err)
	assert.Equal(t, http.StatusOK, res.Status)
	assert.Contains(t, res.Error, "Cannot read response body")
	assert.Equal(t, "preserved", res.Headers["X-Test"])
}

func Test_HttpRequestIDHeader(t *testing.T) {
	type customHeader = struct {
		Key   string `json:"key"`
		Value string `json:"value"`
	}

	tests := []struct {
		name      string
		requestID string
		headers   []customHeader
		want      []string
	}{
		{name: "sent when set", requestID: "id-1", want: []string{"id-1"}},
		{
			name:      "a custom header cannot overwrite it",
			requestID: "id-1",
			headers:   []customHeader{{Key: "X-OpenStatus-Request-ID", Value: "custom"}},
			want:      []string{"id-1"},
		},
		{name: "absent when empty", want: nil},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var got []string
			client := NewTestClient(func(req *http.Request) *http.Response {
				got = req.Header.Values(request.RequestIDHeader)
				return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(bytes.NewReader(nil)), Header: make(http.Header)}
			})

			_, err := checker.Http(context.Background(), client, request.HttpCheckerRequest{
				URL:       "https://openstat.us",
				Method:    http.MethodGet,
				RequestID: tt.requestID,
				Headers:   tt.headers,
			})

			assert.NoError(t, err)
			assert.Equal(t, tt.want, got)
		})
	}
}

func Test_HttpHostHeader(t *testing.T) {
	type customHeader = struct {
		Key   string `json:"key"`
		Value string `json:"value"`
	}

	hosts := make(chan string, 3)
	var otherHost string
	record := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hosts <- r.Host
		switch r.URL.Path {
		case "/relative":
			w.Header().Set("Location", "/")
			w.WriteHeader(http.StatusFound)
		case "/absolute":
			w.Header().Set("Location", "http://"+r.Context().Value(http.LocalAddrContextKey).(net.Addr).String()+"/")
			w.WriteHeader(http.StatusFound)
		case "/scheme-relative":
			w.Header().Set("Location", "//"+otherHost+"/relative")
			w.WriteHeader(http.StatusFound)
		}
	})

	other := httptest.NewServer(record)
	defer other.Close()
	otherHost = strings.TrimPrefix(other.URL, "http://")

	plain := httptest.NewServer(record)
	defer plain.Close()
	plainHost := strings.TrimPrefix(plain.URL, "http://")

	h2 := httptest.NewUnstartedServer(record)
	h2.EnableHTTP2 = true
	h2.StartTLS()
	defer h2.Close()

	proxyURL, err := url.Parse(plain.URL)
	require.NoError(t, err)
	proxied := &http.Client{Transport: &http.Transport{Proxy: http.ProxyURL(proxyURL)}}

	redirecting := checker.NewHTTPClient(10*time.Second, true)

	custom := []customHeader{{Key: "host", Value: "app.example.com"}}

	tests := []struct {
		name    string
		client  *http.Client
		url     string
		headers []customHeader
		want    []string
	}{
		{name: "defaults to the URL host", client: plain.Client(), url: plain.URL, want: []string{plainHost}},
		{name: "empty value keeps the URL host", client: plain.Client(), url: plain.URL, headers: []customHeader{{Key: "Host"}}, want: []string{plainHost}},
		{name: "blank value keeps the URL host", client: plain.Client(), url: plain.URL, headers: []customHeader{{Key: "Host", Value: " "}}, want: []string{plainHost}},
		{name: "spaces around the value are trimmed", client: plain.Client(), url: plain.URL, headers: []customHeader{{Key: "Host", Value: " app.example.com "}}, want: []string{"app.example.com"}},
		{name: "last value wins", client: plain.Client(), url: plain.URL, headers: []customHeader{{Key: "Host", Value: "app.example.com"}, {Key: "Host"}}, want: []string{plainHost}},
		{name: "an HTTP proxy still gets the URL host", client: proxied, url: "http://origin.example:8080/", headers: custom, want: []string{"origin.example:8080"}},
		{name: "custom value over HTTP/1.1", client: plain.Client(), url: plain.URL, headers: custom, want: []string{"app.example.com"}},
		{name: "custom value over HTTP/2", client: h2.Client(), url: h2.URL, headers: custom, want: []string{"app.example.com"}},
		{name: "kept on a relative redirect", client: redirecting, url: plain.URL + "/relative", headers: custom, want: []string{"app.example.com", "app.example.com"}},
		{name: "dropped on an absolute redirect", client: redirecting, url: plain.URL + "/absolute", headers: custom, want: []string{"app.example.com", plainHost}},
		{name: "dropped on a scheme-relative redirect to another host", client: redirecting, url: plain.URL + "/scheme-relative", headers: custom, want: []string{"app.example.com", otherHost, otherHost}},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			res, err := checker.Http(context.Background(), tt.client, request.HttpCheckerRequest{
				URL:     tt.url,
				Method:  http.MethodGet,
				Headers: tt.headers,
			})
			require.NoError(t, err)
			require.Empty(t, res.Error)

			got := make([]string, 0, len(tt.want))
			for len(hosts) > 0 {
				got = append(got, <-hosts)
			}
			assert.Equal(t, tt.want, got)
		})
	}
}

func TestTruncateBody(t *testing.T) {
	t.Run("caps ASCII exactly at limit", func(t *testing.T) {
		got := checker.TruncateBody(strings.Repeat("a", 20), 10)
		assert.Equal(t, strings.Repeat("a", 10), got)
	})

	t.Run("does not split multi-byte UTF-8 rune", func(t *testing.T) {
		// Each emoji is 4 UTF-8 bytes.
		input := strings.Repeat("🚀", 5)
		got := checker.TruncateBody(input, 10)
		assert.True(t, utf8.ValidString(got))
		assert.Equal(t, "🚀🚀", got)
	})

	t.Run("non-UTF-8 binary payload keeps bounded JSON size without walking back to empty", func(t *testing.T) {
		input := strings.Repeat("\x80", 100)
		got := checker.TruncateBody(input, 60)
		assert.NotEmpty(t, got)
		encoded, err := json.Marshal(got)
		require.NoError(t, err)
		assert.LessOrEqual(t, len(encoded)-2, 60)
	})

	t.Run("HTML escaping stays within JSON limit", func(t *testing.T) {
		input := strings.Repeat("<>", 20)
		got := checker.TruncateBody(input, 20)
		assert.Equal(t, "<><", got)
		encoded, err := json.Marshal(got)
		require.NoError(t, err)
		assert.LessOrEqual(t, len(encoded)-2, 20)
	})

	t.Run("non-positive limit returns empty string", func(t *testing.T) {
		assert.Empty(t, checker.TruncateBody("abc", 0))
		assert.Empty(t, checker.TruncateBody("abc", -5))
	})
}

func Test_HttpRedirectResetsTimingBetweenHops(t *testing.T) {
	hop2 := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("final"))
	}))
	defer hop2.Close()

	hop1 := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, hop2.URL, http.StatusFound)
	}))
	defer hop1.Close()

	client := &http.Client{
		Timeout: 5 * time.Second,
		Transport: &http.Transport{
			DisableKeepAlives: true,
			TLSClientConfig:   &tls.Config{InsecureSkipVerify: true},
		},
	}

	res, err := checker.Http(context.Background(), client, request.HttpCheckerRequest{
		URL:    hop1.URL,
		Method: http.MethodGet,
	})
	assert.NoError(t, err)
	assert.Equal(t, http.StatusOK, res.Status)
	assert.Equal(t, "final", res.Body)
	assert.Zero(t, res.Timing.TlsHandshakeStart, "TLS timing from HTTPS hop 1 must not leak into plain HTTP hop 2")
	assert.Zero(t, res.Timing.TlsHandshakeDone, "TLS timing from HTTPS hop 1 must not leak into plain HTTP hop 2")
	assert.NotZero(t, res.Timing.ConnectStart)
	assert.NotZero(t, res.Timing.FirstByteDone)
}

func Test_HttpLatencyExcludesBodyTransfer(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
		if f, ok := w.(http.Flusher); ok {
			f.Flush()
		}
		time.Sleep(150 * time.Millisecond)
		_, _ = w.Write([]byte("delayed-body"))
	}))
	defer srv.Close()

	client := checker.NewHTTPClient(5*time.Second, false)
	defer client.CloseIdleConnections()

	res, err := checker.Http(context.Background(), client, request.HttpCheckerRequest{
		URL:    srv.URL,
		Method: http.MethodGet,
	})
	assert.NoError(t, err)
	assert.Equal(t, http.StatusOK, res.Status)
	assert.Equal(t, "delayed-body", res.Body)
	transfer := res.Timing.TransferDone - res.Timing.TransferStart
	assert.GreaterOrEqual(t, transfer, int64(130))
	assert.Less(t, res.Latency, transfer)
}

func Test_HttpPreservesMultiValueHeaders(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Add("Set-Cookie", "a=1")
		w.Header().Add("Set-Cookie", "b=2")
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()

	client := checker.NewHTTPClient(5*time.Second, false)
	defer client.CloseIdleConnections()

	res, err := checker.Http(context.Background(), client, request.HttpCheckerRequest{
		URL:    srv.URL,
		Method: http.MethodGet,
	})
	assert.NoError(t, err)
	assert.Equal(t, "a=1, b=2", res.Headers["Set-Cookie"])
}
