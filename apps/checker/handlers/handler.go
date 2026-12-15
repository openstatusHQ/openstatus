package handlers

import (
	"context"
	"crypto/subtle"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/rs/zerolog/log"

	"github.com/openstatushq/openstatus/apps/checker/checker"
	"github.com/openstatushq/openstatus/apps/checker/pkg/tinybird"
)

var updateStatus = checker.UpdateStatus

// evaluateStatusTransition returns the monitor status ("active", "degraded",
// or "error"), the Tinybird requestStatus ("success", "degraded", or "error"),
// and whether the status changed from currentStatus.
// A check is degraded strictly when degradedAfter > 0 && latency > degradedAfter;
// latency == degradedAfter is healthy.
func evaluateStatusTransition(currentStatus string, isHealthy bool, latency, degradedAfter int64) (newStatus, requestStatus string, changed bool) {
	switch {
	case !isHealthy:
		return "error", "error", currentStatus != "error"
	case degradedAfter > 0 && latency > degradedAfter:
		return "degraded", "degraded", currentStatus != "degraded"
	default:
		return "active", "success", currentStatus != "active"
	}
}

// retryBudget stops scheduling new attempts once a cron check's retry loop has
// run this long. The attempt in flight still finishes, so the worst case is
// retryBudget plus one monitor timeout (max 5m): 20m, inside both the 30m Cloud
// Tasks dispatch deadline and the 25m Pub/Sub lease extension (pkg/queue).
// Past either, the check is redelivered and recorded twice.
var retryBudget = 15 * time.Minute

type Handler struct {
	TbClient      tinybird.Client
	Secret        string
	CloudProvider string
	Region        string
}

// withMonitorLogger tags every log line of a check with the monitor it belongs
// to: the probed URL alone does not say which workspace to look at.
func withMonitorLogger(ctx context.Context, monitorID, workspaceID string) context.Context {
	return log.Ctx(ctx).With().
		Str("monitor_id", monitorID).
		Str("workspace_id", workspaceID).
		Logger().
		WithContext(ctx)
}

// InvalidRequestError marks a check request that can never succeed, so a
// transport must drop it instead of retrying.
type InvalidRequestError struct {
	Reason string
}

func (e InvalidRequestError) Error() string {
	return e.Reason
}

func (h Handler) authorize(c *gin.Context) bool {
	if h.Secret == "" {
		c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
		return false
	}

	got := c.GetHeader("Authorization")
	want := "Basic " + h.Secret
	if subtle.ConstantTimeCompare([]byte(got), []byte(want)) != 1 {
		c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
		return false
	}

	return true
}

func (h Handler) replayRegion(c *gin.Context, targetRegion string) bool {
	if h.CloudProvider == "fly" && targetRegion != "" && targetRegion != h.Region {
		c.Header("fly-replay", fmt.Sprintf("region=%s", targetRegion))
		c.String(http.StatusAccepted, "Forwarding request to %s", targetRegion)
		c.Abort()

		return false
	}

	return true
}

// acceptCron answers the request itself when it is unauthorized or belongs to
// another fly region, and reports whether the handler should go on.
func (h Handler) acceptCron(c *gin.Context) bool {
	if !h.authorize(c) {
		return false
	}

	return h.replayRegion(c, c.GetHeader("fly-prefer-region"))
}

// acceptRegion answers the request itself when it is unauthorized, missing
// :region, or belongs to another fly region, and returns the requested region
// and whether the handler should go on.
func (h Handler) acceptRegion(c *gin.Context) (string, bool) {
	if !h.authorize(c) {
		return "", false
	}

	region := c.Param("region")
	if region == "" {
		c.String(http.StatusBadRequest, "region is required")
		c.Abort()

		return "", false
	}

	if !h.replayRegion(c, region) {
		return "", false
	}

	return region, true
}

func cronTrigger(trigger string) string {
	if trigger == "" {
		return "cron"
	}

	return trigger
}

func setCheckerEvent(c *gin.Context, uri, workspaceID, monitorID, trigger, jobType string) {
	e, f := c.Get("event")
	if !f {
		return
	}
	t := e.(map[string]any)
	t["checker"] = map[string]any{
		"uri":          uri,
		"workspace_id": workspaceID,
		"monitor_id":   monitorID,
		"trigger":      trigger,
		"type":         jobType,
	}
	c.Set("event", t)
}

// respondInvalid answers 400 when err is an InvalidRequestError and reports
// whether it did.
func respondInvalid(c *gin.Context, err error) bool {
	var invalid InvalidRequestError
	if !errors.As(err, &invalid) {
		return false
	}
	c.JSON(http.StatusBadRequest, gin.H{"error": invalid.Reason})

	return true
}
