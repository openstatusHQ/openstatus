package handlers

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"github.com/cenkalti/backoff/v5"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/rs/zerolog/log"

	"github.com/openstatushq/openstatus/apps/checker/checker"
	"github.com/openstatushq/openstatus/apps/checker/pkg/assertions"
	otelOS "github.com/openstatushq/openstatus/apps/checker/pkg/otel"
	"github.com/openstatushq/openstatus/apps/checker/request"
)

type statusCode int

func (s statusCode) IsSuccessful() bool {
	return s >= 200 && s < 300
}

type PingData struct {
	ID            string `json:"id"`
	WorkspaceID   string `json:"workspaceId"`
	MonitorID     string `json:"monitorId"`
	URL           string `json:"url"`
	Method        string `json:"method"`
	Region        string `json:"region"`
	Message       string `json:"message,omitempty"`
	Timing        string `json:"timing,omitempty"`
	Headers       string `json:"headers,omitempty"`
	Assertions    string `json:"assertions"`
	Body          string `json:"body,omitempty"`
	Trigger       string `json:"trigger,omitempty"`
	RequestStatus string `json:"requestStatus,omitempty"`
	Latency       int64  `json:"latency"`
	CronTimestamp int64  `json:"cronTimestamp"`
	Timestamp     int64  `json:"timestamp"`
	StatusCode    int    `json:"statusCode,omitempty"`
	Error         uint8  `json:"error"`
	Attempts      int    `json:"attempts,omitempty"`
}

func (h Handler) HTTPCheckerHandler(c *gin.Context) {
	ctx := c.Request.Context()

	if !h.acceptCron(c) {
		return
	}

	var req request.HttpCheckerRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		log.Ctx(ctx).Error().Err(err).Msg("failed to decode checker request")
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid request"})

		return
	}

	setCheckerEvent(c, req.URL, req.WorkspaceID, req.MonitorID, cronTrigger(req.Trigger), "http")

	result, _ := h.RunHTTPCheck(ctx, req)

	returnData := c.Query("data")
	if returnData == "true" {

		if len(result.Body) > 1024 {
			result.Body = result.Body[:1000]
		}

		c.JSON(http.StatusOK, result)

		return
	}

	c.JSON(http.StatusOK, nil)
}

// RunHTTPCheck probes and records one cron HTTP check. A nil error means the
// result was recorded, whether the monitor passed or not.
func (h Handler) RunHTTPCheck(ctx context.Context, req request.HttpCheckerRequest) (checker.Response, error) {
	const defaultRetry = 3
	dataSourceName := "ping_response__v8"

	ctx = withMonitorLogger(ctx, req.MonitorID, req.WorkspaceID)

	requestClient := checker.NewHTTPClient(time.Duration(req.Timeout)*time.Millisecond, req.FollowRedirects)
	defer requestClient.CloseIdleConnections()

	// Might be a more efficient way to do it
	var i interface{} = req.RawAssertions
	jsonBytes, _ := json.Marshal(i)
	assertionAsString := string(jsonBytes)

	if assertionAsString == "null" {
		assertionAsString = ""
	}

	trigger := cronTrigger(req.Trigger)

	var called int

	var result checker.Response

	var recordErr error

	retry := defaultRetry
	if req.Retry != 0 {
		retry = int(req.Retry)
	}

	id, err := uuid.NewV7()
	if err != nil {
		log.Ctx(ctx).Error().Err(err).Msg("failed to generate request id")
		return result, fmt.Errorf("error while generating uuid: %w", err)
	}
	req.RequestID = id.String()

	op := func() (struct{}, error) {
		called++
		attemptCtx := log.Ctx(ctx).With().Int("attempt", called).Logger().WithContext(ctx)
		res, err := checker.Http(attemptCtx, requestClient, req)

		if err != nil {
			return struct{}{}, fmt.Errorf("unable to ping: %w", err)
		}

		// In TB we need to store them as string
		timingAsString, err := json.Marshal(res.Timing)
		if err != nil {
			return struct{}{}, fmt.Errorf("error while parsing timing data %s: %w", req.URL, err)
		}

		headersAsString, err := json.Marshal(res.Headers)
		if err != nil {
			return struct{}{}, fmt.Errorf("error while parsing headers %s: %w", req.URL, err)
		}

		var requestStatus = ""
		switch req.Status {
		case "active":
			requestStatus = "success"
		case "error":
			requestStatus = "error"
		case "degraded":
			requestStatus = "degraded"
		}

		data := PingData{
			Attempts:      called,
			ID:            req.RequestID,
			Latency:       res.Latency,
			StatusCode:    res.Status,
			MonitorID:     req.MonitorID,
			Region:        h.Region,
			WorkspaceID:   req.WorkspaceID,
			Timestamp:     res.Timestamp,
			CronTimestamp: req.CronTimestamp,
			URL:           req.URL,
			Method:        req.Method,
			Timing:        string(timingAsString),
			Headers:       string(headersAsString),
			Body:          string(res.Body),
			Trigger:       trigger,
			RequestStatus: requestStatus,
			Message:       res.Error,
		}

		var isSuccessfull bool = true
		isSuccessfull, err = EvaluateHTTPAssertions(req.RawAssertions, data, res)
		if err != nil {
			return struct{}{}, err
		}

		// let's retry at least once if the status code is not successful.
		if !isSuccessfull && called < retry {
			if res.Error != "" {
				return struct{}{}, fmt.Errorf("unable to ping %s: %s", req.URL, res.Error)
			}
			return struct{}{}, fmt.Errorf("unable to ping %s: status %d", req.URL, res.Status)
		}

		result = res
		result.Region = h.Region
		result.JobType = "http"

		// it's in error if not successful
		if isSuccessfull {
			data.Error = 0
			if req.DegradedAfter != 0 && res.Latency > req.DegradedAfter {
				data.Body = checker.TruncateBody(res.Body, checker.MaxStoredBodyBytes)

			} else {
				data.Body = ""

			}
			// Small trick to avoid sending the body at the moment to TB
		} else {
			data.Error = 1
			data.Body = checker.TruncateBody(res.Body, checker.MaxStoredBodyBytes)
			result.Error = "Error"
		}

		data.Assertions = assertionAsString

		if !isSuccessfull && req.Status != "error" {
			// Q: Why here we do not check if the status was previously active?
			checker.UpdateStatus(ctx, checker.UpdateData{
				MonitorId:     req.MonitorID,
				Status:        "error",
				StatusCode:    res.Status,
				Region:        h.Region,
				Message:       res.Error,
				CronTimestamp: req.CronTimestamp,
				Latency:       res.Latency,
			})
			data.RequestStatus = "error"
		}
		// it's degraded
		if isSuccessfull && req.DegradedAfter > 0 && res.Latency > req.DegradedAfter && req.Status != "degraded" {
			checker.UpdateStatus(ctx, checker.UpdateData{
				MonitorId:     req.MonitorID,
				Status:        "degraded",
				Region:        h.Region,
				StatusCode:    res.Status,
				CronTimestamp: req.CronTimestamp,
				Latency:       res.Latency,
			})
			data.RequestStatus = "degraded"
		}
		// it's active
		if isSuccessfull && req.DegradedAfter == 0 && req.Status != "active" {
			checker.UpdateStatus(ctx, checker.UpdateData{
				MonitorId:     req.MonitorID,
				Status:        "active",
				Region:        h.Region,
				StatusCode:    res.Status,
				CronTimestamp: req.CronTimestamp,
				Latency:       res.Latency,
			})
			data.RequestStatus = "success"
		}
		// it's active
		if isSuccessfull && res.Latency < req.DegradedAfter && req.DegradedAfter != 0 && req.Status != "active" {
			checker.UpdateStatus(ctx, checker.UpdateData{
				MonitorId:     req.MonitorID,
				Status:        "active",
				Region:        h.Region,
				StatusCode:    res.Status,
				CronTimestamp: req.CronTimestamp,
				Latency:       res.Latency,
			})
			data.RequestStatus = "success"
		}

		if err := h.TbClient.SendEvent(ctx, data, dataSourceName); err != nil {
			log.Ctx(ctx).Error().Err(err).Msg("failed to send event to tinybird")
			recordErr = err
		}

		return struct{}{}, nil
	}

	if _, err := backoff.Retry(ctx, op, backoff.WithBackOff(backoff.NewExponentialBackOff()), backoff.WithMaxTries(uint(retry)), backoff.WithMaxElapsedTime(retryBudget)); err != nil {
		now := time.Now().UTC().UnixMilli()
		data := PingData{
			Attempts:      called,
			ID:            req.RequestID,
			URL:           req.URL,
			Method:        req.Method,
			Region:        h.Region,
			Message:       err.Error(),
			CronTimestamp: req.CronTimestamp,
			Timestamp:     now,
			MonitorID:     req.MonitorID,
			WorkspaceID:   req.WorkspaceID,
			Error:         1,
			Assertions:    assertionAsString,
			Body:          "",
			Trigger:       trigger,
			RequestStatus: "error",
		}

		if err := h.TbClient.SendEvent(ctx, data, dataSourceName); err != nil {
			log.Ctx(ctx).Error().Err(err).Msg("failed to send event to tinybird")
			recordErr = err
		}

		if req.Status != "error" {
			checker.UpdateStatus(ctx, checker.UpdateData{
				MonitorId:     req.MonitorID,
				Status:        "error",
				Message:       err.Error(),
				Region:        h.Region,
				CronTimestamp: req.CronTimestamp,
			})
		}

		result.Region = h.Region
		result.JobType = "http"
		result.Error = err.Error()
		result.Timestamp = now
	}

	if req.OtelConfig.Endpoint != "" {
		otelOS.RecordHTTPMetrics(ctx, req, result, h.Region)
	}

	return result, recordErr
}

func EvaluateHTTPAssertions(raw []json.RawMessage, data PingData, res checker.Response) (bool, error) {
	// If there's a transport error, always fail regardless of assertions
	// This prevents false positives where empty responses might satisfy assertions
	if res.Error != "" {
		return false, nil
	}

	statusCode := statusCode(res.Status)
	if len(raw) == 0 {
		return statusCode.IsSuccessful(), nil
	}
	isSuccessful := true
	for _, a := range raw {
		var assert request.Assertion
		if err := json.Unmarshal(a, &assert); err != nil {
			return false, fmt.Errorf("unable to unmarshal assertion: %w", err)
		}
		switch assert.AssertionType {
		case request.AssertionHeader:
			var target assertions.HeaderTarget
			if err := json.Unmarshal(a, &target); err != nil {
				return false, fmt.Errorf("unable to unmarshal HeaderTarget: %w", err)
			}
			isSuccessful = isSuccessful && target.HeaderEvaluate(data.Headers)
		case request.AssertionTextBody:
			var target assertions.StringTargetType
			if err := json.Unmarshal(a, &target); err != nil {
				return false, fmt.Errorf("unable to unmarshal StringTargetType: %w", err)
			}
			isSuccessful = isSuccessful && target.StringEvaluate(data.Body)
		case request.AssertionStatus:
			var target assertions.StatusTarget
			if err := json.Unmarshal(a, &target); err != nil {
				return false, fmt.Errorf("unable to unmarshal StatusTarget: %w", err)
			}
			isSuccessful = isSuccessful && target.StatusEvaluate(int64(res.Status))
		case request.AssertionJsonBody:
			// TODO: Implement JSON body assertion
		default:
			fmt.Println("unknown assertion type: ", assert.AssertionType)
			// TODO: Handle unknown assertion type
		}
	}
	return isSuccessful, nil
}
