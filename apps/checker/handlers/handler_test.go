package handlers_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/openstatushq/openstatus/apps/checker/handlers"
	"github.com/stretchr/testify/assert"
)

func TestHandler_AuthRejectsEmptySecret(t *testing.T) {
	h := handlers.Handler{
		TbClient:      testTinybird(t),
		Secret:        "",
		CloudProvider: "fly",
		Region:        "fra",
	}

	router := gin.New()
	router.POST("/checker", h.HTTPCheckerHandler)
	router.POST("/tcp/:region", h.TCPHandlerRegion)

	for _, path := range []string{"/checker", "/tcp/fra"} {
		t.Run(path, func(t *testing.T) {
			w := httptest.NewRecorder()
			req, _ := http.NewRequest(http.MethodPost, path, strings.NewReader(`{}`))
			req.Header.Set("Authorization", "Basic ")
			router.ServeHTTP(w, req)

			assert.Equal(t, http.StatusUnauthorized, w.Code)
		})
	}
}

func TestHandler_AuthWrongAndValidSecret(t *testing.T) {
	h := handlers.Handler{
		TbClient:      testTinybird(t),
		Secret:        "top-secret",
		CloudProvider: "fly",
		Region:        "fra",
	}

	router := gin.New()
	router.POST("/checker/tcp", h.TCPHandler)

	t.Run("wrong secret returns 401", func(t *testing.T) {
		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodPost, "/checker/tcp", strings.NewReader(`{}`))
		req.Header.Set("Authorization", "Basic wrong")
		router.ServeHTTP(w, req)

		assert.Equal(t, http.StatusUnauthorized, w.Code)
	})

	t.Run("valid secret proceeds to validation", func(t *testing.T) {
		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodPost, "/checker/tcp", strings.NewReader(`{not json`))
		req.Header.Set("Authorization", "Basic top-secret")
		router.ServeHTTP(w, req)

		assert.Equal(t, http.StatusBadRequest, w.Code)
	})
}

func TestHandler_RegionRoutesReplayByPathParam(t *testing.T) {
	h := handlers.Handler{
		TbClient:      testTinybird(t),
		Secret:        "test",
		CloudProvider: "fly",
		Region:        "fra",
	}

	router := gin.New()
	router.POST("/ping/:region", h.PingRegionHandler)
	router.POST("/tcp/:region", h.TCPHandlerRegion)
	router.POST("/dns/:region", h.DNSHandlerRegion)
	router.POST("/icmp/:region", h.ICMPHandlerRegion)
	router.POST("/grpc/:region", h.GRPCHandlerRegion)

	paths := []string{"/ping/ams", "/tcp/ams", "/dns/ams", "/icmp/ams", "/grpc/ams"}

	for _, path := range paths {
		for _, preferRegion := range []string{"", "fra"} {
			name := path
			if preferRegion != "" {
				name += " with fly-prefer-region=" + preferRegion
			}
			t.Run(name, func(t *testing.T) {
				w := httptest.NewRecorder()
				req, _ := http.NewRequest(http.MethodPost, path, strings.NewReader(`{}`))
				req.Header.Set("Authorization", "Basic test")
				if preferRegion != "" {
					req.Header.Set("fly-prefer-region", preferRegion)
				}
				router.ServeHTTP(w, req)

				assert.Equal(t, http.StatusAccepted, w.Code)
				assert.Equal(t, "region=ams", w.Header().Get("fly-replay"))
			})
		}
	}
}

func TestHandler_CronRouteReplaysByFlyPreferRegion(t *testing.T) {
	h := handlers.Handler{
		TbClient:      testTinybird(t),
		Secret:        "test",
		CloudProvider: "fly",
		Region:        "fra",
	}

	router := gin.New()
	router.POST("/checker/tcp", h.TCPHandler)

	w := httptest.NewRecorder()
	req, _ := http.NewRequest(http.MethodPost, "/checker/tcp", strings.NewReader(`{}`))
	req.Header.Set("Authorization", "Basic test")
	req.Header.Set("fly-prefer-region", "ams")
	router.ServeHTTP(w, req)

	assert.Equal(t, http.StatusAccepted, w.Code)
	assert.Equal(t, "region=ams", w.Header().Get("fly-replay"))
}
