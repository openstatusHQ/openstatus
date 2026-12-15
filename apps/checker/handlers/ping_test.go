package handlers_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/openstatushq/openstatus/apps/checker/checker"
	"github.com/openstatushq/openstatus/apps/checker/handlers"
	"github.com/openstatushq/openstatus/apps/checker/pkg/tinybird"
	"github.com/openstatushq/openstatus/apps/checker/request"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type RoundTripFunc func(req *http.Request) *http.Response

func (f RoundTripFunc) RoundTrip(req *http.Request) (*http.Response, error) {
	return f(req), nil
}

func TestHandler_PingRegion(t *testing.T) {

	hclient := &http.Client{Transport: RoundTripFunc(func(req *http.Request) *http.Response {
		return &http.Response{
			StatusCode: http.StatusAccepted,
			Body:       io.NopCloser(strings.NewReader(`Status Accepted`)),
		}
	})}
	client := tinybird.NewClient(hclient, "apiKey")

	t.Run("it should return 401 if there's no auth", func(t *testing.T) {

		region := "local"
		h := handlers.Handler{
			TbClient:      client,
			Secret:        "",
			CloudProvider: "fly",
			Region:        region,
		}
		router := gin.New()
		router.POST("/checker/:region", h.PingRegionHandler)

		w := httptest.NewRecorder()

		data := request.PingRequest{
			URL: "https://www.openstatus.dev",
		}
		dataJson, _ := json.Marshal(data)
		req, _ := http.NewRequest(http.MethodPost, "/checker/"+region, strings.NewReader(string(dataJson)))
		router.ServeHTTP(w, req)

		assert.Equal(t, 401, w.Code)
	})

	t.Run("it should return 400 if the payload is not ok", func(t *testing.T) {
		region := "local"

		h := handlers.Handler{
			TbClient:      client,
			Secret:        "test",
			CloudProvider: "fly",
			Region:        region,
		}
		router := gin.New()
		router.POST("/checker/:region", h.PingRegionHandler)

		w := httptest.NewRecorder()

		data := request.HttpCheckerRequest{
			URL: "https://www.openstatus.dev",
		}
		dataJson, _ := json.Marshal(data)
		req, _ := http.NewRequest(http.MethodPost, "/checker/"+region, strings.NewReader(string(dataJson)))
		req.Header.Set("Authorization", "Basic test")
		router.ServeHTTP(w, req)

		assert.Equal(t, 400, w.Code)
		assert.Contains(t, w.Body.String(), "{\"error\":\"invalid request\"}")
	})

	t.Run("it should return 200 if the payload is ok", func(t *testing.T) {
		region := "local"

		httptest.NewRequest(http.MethodGet, "http://www.openstatus.dev", nil)
		httptest.NewRecorder()

		h := handlers.Handler{
			TbClient:      client,
			Secret:        "test",
			CloudProvider: "fly",
			Region:        region,
		}
		router := gin.New()
		router.POST("/checker/:region", h.PingRegionHandler)

		w := httptest.NewRecorder()

		data := request.PingRequest{
			URL:     "https://www.openstatus.dev",
			Method:  "GET",
			Headers: map[string]string{},
			Body:    "",
		}
		dataJson, _ := json.Marshal(data)
		req, _ := http.NewRequest(http.MethodPost, "/checker/"+region, strings.NewReader(string(dataJson)))
		req.Header.Set("Authorization", "Basic test")
		router.ServeHTTP(w, req)

		assert.Equal(t, 200, w.Code)
		fmt.Println(w.Body.String())
	})

	t.Run("it retries and skips tinybird ingestion on body read error", func(t *testing.T) {
		var attempts atomic.Int32
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			attempts.Add(1)
			hj, ok := w.(http.Hijacker)
			require.True(t, ok)
			conn, bufrw, err := hj.Hijack()
			require.NoError(t, err)
			_, _ = bufrw.WriteString("HTTP/1.1 200 OK\r\nContent-Length: 1000\r\n\r\npartial")
			_ = bufrw.Flush()
			_ = conn.Close()
		}))
		defer srv.Close()

		var sent [][]byte
		h := handlers.Handler{
			TbClient:      capturingTinybird(t, &sent),
			Secret:        "test",
			CloudProvider: "fly",
			Region:        "local",
		}
		router := gin.New()
		router.POST("/ping/:region", h.PingRegionHandler)

		dataJson, err := json.Marshal(request.PingRequest{
			URL:       srv.URL,
			Method:    http.MethodGet,
			RequestId: 1,
		})
		require.NoError(t, err)

		w := httptest.NewRecorder()
		req, err := http.NewRequest(http.MethodPost, "/ping/local", strings.NewReader(string(dataJson)))
		require.NoError(t, err)
		req.Header.Set("Authorization", "Basic test")
		router.ServeHTTP(w, req)

		require.Equal(t, http.StatusOK, w.Code)
		assert.JSONEq(t, `{"message":"url not reachable"}`, w.Body.String())
		assert.Equal(t, int32(3), attempts.Load())
		assert.Empty(t, sent)
	})

	t.Run("it caps stored body at 5 MiB when sending to tinybird", func(t *testing.T) {
		const fiveMiB = 5 << 20
		payload := bytes.Repeat([]byte("a"), 6<<20)
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write(payload)
		}))
		defer srv.Close()

		var sent [][]byte
		h := handlers.Handler{
			TbClient:      capturingTinybird(t, &sent),
			Secret:        "test",
			CloudProvider: "fly",
			Region:        "local",
		}
		router := gin.New()
		router.POST("/ping/:region", h.PingRegionHandler)

		dataJson, err := json.Marshal(request.PingRequest{
			URL:       srv.URL,
			Method:    http.MethodGet,
			RequestId: 1,
		})
		require.NoError(t, err)

		w := httptest.NewRecorder()
		req, err := http.NewRequest(http.MethodPost, "/ping/local", strings.NewReader(string(dataJson)))
		require.NoError(t, err)
		req.Header.Set("Authorization", "Basic test")
		router.ServeHTTP(w, req)

		require.Equal(t, http.StatusOK, w.Code)
		require.Len(t, sent, 1)

		var row struct {
			Body string `json:"body"`
		}
		require.NoError(t, json.Unmarshal(sent[0], &row))
		assert.Len(t, row.Body, fiveMiB)
	})

	t.Run("it does not retry permanent http errors", func(t *testing.T) {
		var calls atomic.Int32
		handlers.SetHTTPCheckForTest(t, func(ctx context.Context, client *http.Client, req request.HttpCheckerRequest) (checker.Response, error) {
			calls.Add(1)
			return checker.Http(ctx, client, req)
		})

		var sent [][]byte
		h := handlers.Handler{
			TbClient:      capturingTinybird(t, &sent),
			Secret:        "test",
			CloudProvider: "fly",
			Region:        "local",
		}
		router := gin.New()
		router.POST("/ping/:region", h.PingRegionHandler)

		dataJson, err := json.Marshal(request.PingRequest{
			URL:       "https://openstat.us",
			Method:    "BAD METHOD",
			RequestId: 1,
		})
		require.NoError(t, err)

		w := httptest.NewRecorder()
		req, err := http.NewRequest(http.MethodPost, "/ping/local", strings.NewReader(string(dataJson)))
		require.NoError(t, err)
		req.Header.Set("Authorization", "Basic test")
		router.ServeHTTP(w, req)

		require.Equal(t, http.StatusOK, w.Code)
		assert.JSONEq(t, `{"message":"url not reachable"}`, w.Body.String())
		assert.Equal(t, int32(1), calls.Load())
		assert.Empty(t, sent)
	})
}
