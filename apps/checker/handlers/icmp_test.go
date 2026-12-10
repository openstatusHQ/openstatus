package handlers_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/openstatushq/openstatus/apps/checker/handlers"
	"github.com/openstatushq/openstatus/apps/checker/request"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestICMPHandler_RejectsUnauthorized(t *testing.T) {
	h := handlers.Handler{TbClient: testTinybird(t), Secret: "test", Region: "local"}
	router := gin.New()
	router.POST("/checker/icmp", h.ICMPHandler)

	w := httptest.NewRecorder()
	r, _ := http.NewRequest(http.MethodPost, "/checker/icmp", strings.NewReader(`{"uri":"1.1.1.1"}`))
	r.Header.Set("Authorization", "Basic wrong")
	router.ServeHTTP(w, r)

	assert.Equal(t, http.StatusUnauthorized, w.Code)
}

func TestICMPHandler_RejectsBadPayload(t *testing.T) {
	h := handlers.Handler{TbClient: testTinybird(t), Secret: "test", Region: "local"}
	router := gin.New()
	router.POST("/checker/icmp", h.ICMPHandler)

	w := httptest.NewRecorder()
	r, _ := http.NewRequest(http.MethodPost, "/checker/icmp", strings.NewReader(`{not json`))
	r.Header.Set("Authorization", "Basic test")
	router.ServeHTTP(w, r)

	assert.Equal(t, http.StatusBadRequest, w.Code)
}

func TestICMPHandlerRegion_RequiresRegion(t *testing.T) {
	h := handlers.Handler{TbClient: testTinybird(t), Secret: "test", Region: "local"}
	router := gin.New()
	router.POST("/icmp/:region", h.ICMPHandlerRegion)

	w := httptest.NewRecorder()
	r, _ := http.NewRequest(http.MethodPost, "/icmp/local", strings.NewReader(`{"uri":"1.1.1.1"}`))
	r.Header.Set("Authorization", "Basic wrong")
	router.ServeHTTP(w, r)

	assert.Equal(t, http.StatusUnauthorized, w.Code)
}

// A check that exhausts its retries is still returned under `?data=true`, so it
// has to carry the same identifying fields as a successful one — the success
// path sets them inside op(), which never runs when every attempt fails.
func TestICMPHandler_FailureResponseKeepsJobTypeAndRegion(t *testing.T) {
	h := handlers.Handler{TbClient: testTinybird(t), Secret: "test", Region: "local"}
	router := gin.New()
	router.POST("/checker/icmp", h.ICMPHandler)

	w := httptest.NewRecorder()
	// 192.0.2.1 is TEST-NET-1 (RFC 5737): never answers, so every retry fails.
	body := `{"uri":"192.0.2.1","timeout":200,"retry":1,"workspaceId":"1","monitorId":"1"}`
	r, _ := http.NewRequest(http.MethodPost, "/checker/icmp?data=true", strings.NewReader(body))
	r.Header.Set("Authorization", "Basic test")
	router.ServeHTTP(w, r)

	assert.Equal(t, http.StatusOK, w.Code)

	var res map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &res); err != nil {
		t.Fatalf("failed to decode response %q: %v", w.Body.String(), err)
	}

	assert.Equal(t, "icmp", res["jobType"], "jobType is the discriminator callers match on")
	assert.Equal(t, "local", res["region"])
	assert.Equal(t, float64(1), res["error"])
	assert.Greater(t, res["timestamp"], float64(0))
	assert.NotEmpty(t, res["errorMessage"])
}

func TestICMPHandler_FailureTinybirdRowHasTimestampAndErrorMessage(t *testing.T) {
	var sent [][]byte
	h := handlers.Handler{TbClient: capturingTinybird(t, &sent), Secret: "test", Region: "local"}
	router := gin.New()
	router.POST("/checker/icmp", h.ICMPHandler)

	w := httptest.NewRecorder()
	body := `{"uri":"192.0.2.1","timeout":200,"retry":1,"status":"error","workspaceId":"1","monitorId":"1"}`
	r, _ := http.NewRequest(http.MethodPost, "/checker/icmp", strings.NewReader(body))
	r.Header.Set("Authorization", "Basic test")
	router.ServeHTTP(w, r)

	require.Equal(t, http.StatusOK, w.Code)
	require.Len(t, sent, 1)

	var row struct {
		Timestamp    int64  `json:"timestamp"`
		ErrorMessage string `json:"errorMessage"`
		Error        uint8  `json:"error"`
	}
	require.NoError(t, json.Unmarshal(sent[0], &row))
	assert.Equal(t, uint8(1), row.Error)
	assert.Greater(t, row.Timestamp, int64(0))
	assert.NotEmpty(t, row.ErrorMessage)
}

func TestRunICMPCheck_CancelledContextSkipsRecording(t *testing.T) {
	var sent [][]byte
	h := handlers.Handler{TbClient: capturingTinybird(t, &sent), Region: "local"}

	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	_, err := h.RunICMPCheck(ctx, request.ICMPCheckerRequest{
		URI:         "192.0.2.1",
		Timeout:     500,
		Retry:       1,
		Status:      "error",
		WorkspaceID: "1",
		MonitorID:   "1",
	})
	require.ErrorIs(t, err, context.Canceled)
	assert.Empty(t, sent)
}
