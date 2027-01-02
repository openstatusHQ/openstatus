package otel

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/openstatushq/openstatus/apps/checker/checker"
	"github.com/openstatushq/openstatus/apps/checker/request"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/metric"
	sdkMetrics "go.opentelemetry.io/otel/sdk/metric"
	"go.opentelemetry.io/otel/sdk/metric/metricdata"
)

func newTestMeter(t *testing.T) (metric.Meter, *sdkMetrics.ManualReader) {
	t.Helper()
	reader := sdkMetrics.NewManualReader()
	provider := sdkMetrics.NewMeterProvider(sdkMetrics.WithReader(reader))
	t.Cleanup(func() {
		require.NoError(t, provider.Shutdown(context.Background()))
	})
	return provider.Meter("test"), reader
}

func collectMetrics(t *testing.T, reader *sdkMetrics.ManualReader) metricdata.ResourceMetrics {
	t.Helper()
	var rm metricdata.ResourceMetrics
	require.NoError(t, reader.Collect(context.Background(), &rm))
	return rm
}

func newOTLPTestServer(t *testing.T) *httptest.Server {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	t.Cleanup(server.Close)
	return server
}

// With the guard on, the exporter must not connect to a non-public address.
func TestExportRefusesPrivateTarget(t *testing.T) {
	var hits atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		hits.Add(1)
		w.WriteHeader(http.StatusOK)
	}))
	t.Cleanup(server.Close)

	export := func() {
		withMeter(context.Background(), server.URL, nil, func(meter metric.Meter) {
			require.NoError(t, recordGauge(context.Background(), meter, "test.gauge", "test", 1, metric.WithAttributes()))
		})
	}

	export()
	require.Equal(t, int32(1), hits.Load(), "guard off: the export arrives")

	checker.BlockPrivateTargets(true)
	t.Cleanup(func() { checker.BlockPrivateTargets(false) })

	export()
	assert.Equal(t, int32(1), hits.Load(), "guard on: nothing reaches a loopback server")
}

func TestExportTimeLimitCoversRetries(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	t.Cleanup(server.Close)

	previous := exportTimeout
	exportTimeout = 200 * time.Millisecond
	t.Cleanup(func() { exportTimeout = previous })

	start := time.Now()
	withMeter(context.Background(), server.URL, nil, func(meter metric.Meter) {
		require.NoError(t, recordGauge(context.Background(), meter, "test.gauge", "test", 1, metric.WithAttributes()))
	})

	assert.Less(t, time.Since(start), 3*time.Second, "a collector that keeps refusing must not be retried past the limit")
}

// --- recordGauge tests ---

func TestRecordGauge(t *testing.T) {
	meter, reader := newTestMeter(t)
	ctx := context.Background()
	att := metric.WithAttributes(attribute.String("test.key", "test-value"))

	err := recordGauge(ctx, meter, "test.gauge", "A test gauge", 42.5, att)
	require.NoError(t, err)

	rm := collectMetrics(t, reader)
	require.Len(t, rm.ScopeMetrics, 1)

	sm := rm.ScopeMetrics[0]
	require.Len(t, sm.Metrics, 1)

	m := sm.Metrics[0]
	assert.Equal(t, "test.gauge", m.Name)
	assert.Equal(t, "A test gauge", m.Description)
	assert.Equal(t, "ms", m.Unit)

	gauge, ok := m.Data.(metricdata.Gauge[float64])
	require.True(t, ok, "expected Gauge[float64] data type")
	require.Len(t, gauge.DataPoints, 1)
	assert.Equal(t, 42.5, gauge.DataPoints[0].Value)

	attrs := gauge.DataPoints[0].Attributes
	val, found := attrs.Value(attribute.Key("test.key"))
	assert.True(t, found)
	assert.Equal(t, "test-value", val.AsString())
}

func TestRecordGaugeWithUnit(t *testing.T) {
	for _, tc := range []struct {
		name string
		unit string
	}{
		{name: "percentage", unit: unitPercent},
		{name: "duration", unit: unitMilliseconds},
		{name: "unitless", unit: ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			meter, reader := newTestMeter(t)
			att := metric.WithAttributes(attribute.String("region", "ams"))

			err := recordGaugeWithUnit(context.Background(), meter, "test.gauge", "A test gauge", tc.unit, 12.5, att)
			require.NoError(t, err)

			rm := collectMetrics(t, reader)
			require.Len(t, rm.ScopeMetrics, 1)
			require.Len(t, rm.ScopeMetrics[0].Metrics, 1)

			m := rm.ScopeMetrics[0].Metrics[0]
			assert.Equal(t, tc.unit, m.Unit)

			gauge, ok := m.Data.(metricdata.Gauge[float64])
			require.True(t, ok)
			require.Len(t, gauge.DataPoints, 1)
			assert.Equal(t, 12.5, gauge.DataPoints[0].Value)
		})
	}
}

// The two ICMP gauges carry different units, so they cannot share the
// ms-defaulting helper: a percentage exported as "ms" is rendered as a duration
// by the backend.
func TestICMPGaugeUnits(t *testing.T) {
	meter, reader := newTestMeter(t)
	att := metric.WithAttributes(attribute.String("openstatus.probes", "ams"))

	recordICMPInstruments(context.Background(), meter, checker.ICMPResponse{
		Latency:         42,
		PacketsSent:     3,
		PacketsReceived: 2,
	}, att)

	units := map[string]string{}
	values := map[string]float64{}
	for _, sm := range collectMetrics(t, reader).ScopeMetrics {
		for _, m := range sm.Metrics {
			units[m.Name] = m.Unit
			if gauge, ok := m.Data.(metricdata.Gauge[float64]); ok && len(gauge.DataPoints) == 1 {
				values[m.Name] = gauge.DataPoints[0].Value
			}
		}
	}

	assert.Equal(t, "ms", units["openstatus.icmp.request.duration"])
	assert.Equal(t, "%", units["openstatus.icmp.packet.loss"],
		"packet loss is a percentage, not a duration")

	assert.Equal(t, float64(42), values["openstatus.icmp.request.duration"])
	assert.InDelta(t, 33.33, values["openstatus.icmp.packet.loss"], 0.01,
		"1 of 3 packets lost is ~33%, confirming the value really is a percentage")
}

func TestRecordGauge_MultipleMetrics(t *testing.T) {
	meter, reader := newTestMeter(t)
	ctx := context.Background()
	att := metric.WithAttributes(attribute.String("region", "us-east-1"))

	gauges := []struct {
		name  string
		desc  string
		value float64
	}{
		{"http.dns.duration", "DNS duration", 10.0},
		{"http.tls.duration", "TLS duration", 25.0},
		{"http.ttfb.duration", "TTFB duration", 50.0},
	}

	for _, g := range gauges {
		require.NoError(t, recordGauge(ctx, meter, g.name, g.desc, g.value, att))
	}

	rm := collectMetrics(t, reader)
	require.Len(t, rm.ScopeMetrics, 1)
	assert.Len(t, rm.ScopeMetrics[0].Metrics, 3)
}

// --- recordErrorCounter tests ---

func TestRecordErrorCounter(t *testing.T) {
	meter, reader := newTestMeter(t)
	ctx := context.Background()
	att := metric.WithAttributes(attribute.String("region", "us-east-1"))

	recordErrorCounter(ctx, meter, att)

	rm := collectMetrics(t, reader)
	require.Len(t, rm.ScopeMetrics, 1)
	require.Len(t, rm.ScopeMetrics[0].Metrics, 1)

	m := rm.ScopeMetrics[0].Metrics[0]
	assert.Equal(t, "openstatus.error", m.Name)

	sum, ok := m.Data.(metricdata.Sum[int64])
	require.True(t, ok, "expected Sum[int64] data type")
	require.Len(t, sum.DataPoints, 1)
	assert.Equal(t, int64(1), sum.DataPoints[0].Value)
}

// --- recordStatusCounter tests ---

func TestRecordStatusCounter(t *testing.T) {
	meter, reader := newTestMeter(t)
	ctx := context.Background()
	att := metric.WithAttributes(attribute.String("region", "us-east-1"))

	recordStatusCounter(ctx, meter, att)

	rm := collectMetrics(t, reader)
	require.Len(t, rm.ScopeMetrics, 1)
	require.Len(t, rm.ScopeMetrics[0].Metrics, 1)

	m := rm.ScopeMetrics[0].Metrics[0]
	assert.Equal(t, "openstatus.status", m.Name)

	sum, ok := m.Data.(metricdata.Sum[int64])
	require.True(t, ok, "expected Sum[int64] data type")
	require.Len(t, sum.DataPoints, 1)
	assert.Equal(t, int64(1), sum.DataPoints[0].Value)
}

// --- setupOTelSDK tests ---

func TestSetupOTelSDK(t *testing.T) {
	server := newOTLPTestServer(t)
	ctx := context.Background()

	meter, shutdown, err := setupOTelSDK(ctx, server.URL, nil)
	require.NoError(t, err)
	require.NotNil(t, meter)
	require.NotNil(t, shutdown)
	assert.NoError(t, shutdown(ctx))
}

func TestSetupOTelSDK_InvalidURL(t *testing.T) {
	ctx := context.Background()

	meter, shutdown, err := setupOTelSDK(ctx, "://invalid", nil)
	if err != nil {
		assert.Nil(t, meter, "meter should be nil when setup fails")
		assert.Nil(t, shutdown, "shutdown should be nil when setup fails")
	} else {
		require.NotNil(t, meter)
		require.NotNil(t, shutdown)
		_ = shutdown(ctx)
	}
}

// --- withMeter tests ---

func TestWithMeter(t *testing.T) {
	server := newOTLPTestServer(t)
	called := false

	withMeter(context.Background(), server.URL, nil, func(meter metric.Meter) {
		called = true
		assert.NotNil(t, meter)
	})

	assert.True(t, called, "callback should be called")
}

func TestWithMeter_InvalidEndpoint(t *testing.T) {
	called := false

	// Must not panic. The OTLP exporter no longer fails at creation for
	// invalid URLs (it defers the error to export time), so the callback
	// will still be invoked.
	withMeter(context.Background(), "://invalid", nil, func(meter metric.Meter) {
		called = true
	})

	assert.True(t, called, "callback should be called since exporter defers URL validation")
}

// --- RecordHTTPMetrics tests ---

func TestRecordHTTPMetrics_Success(t *testing.T) {
	server := newOTLPTestServer(t)

	req := request.HttpCheckerRequest{
		URL:       "https://example.com",
		MonitorID: "mon-1",
	}
	req.OtelConfig.Endpoint = server.URL

	result := checker.Response{
		Status:  200,
		Latency: 150,
		Timing: checker.Timing{
			DnsStart:          0,
			DnsDone:           10,
			ConnectStart:      10,
			ConnectDone:       30,
			TlsHandshakeStart: 30,
			TlsHandshakeDone:  55,
			FirstByteStart:    55,
			FirstByteDone:     100,
			TransferStart:     100,
			TransferDone:      150,
		},
	}

	// Should not panic.
	RecordHTTPMetrics(context.Background(), req, result, "us-east-1")
}

func TestRecordHTTPMetrics_Error(t *testing.T) {
	server := newOTLPTestServer(t)

	req := request.HttpCheckerRequest{
		URL:       "https://example.com",
		MonitorID: "mon-1",
	}
	req.OtelConfig.Endpoint = server.URL

	result := checker.Response{
		Status: 500,
		Error:  "connection refused",
	}

	// Should record error counter and not panic.
	RecordHTTPMetrics(context.Background(), req, result, "us-east-1")
}

func TestRecordHTTPMetrics_SetupFailure(t *testing.T) {
	req := request.HttpCheckerRequest{
		URL:       "https://example.com",
		MonitorID: "mon-1",
	}
	req.OtelConfig.Endpoint = "://invalid"

	result := checker.Response{
		Status:  200,
		Latency: 100,
	}

	// Must not panic — this was the original nil pointer bug.
	RecordHTTPMetrics(context.Background(), req, result, "us-east-1")
}

// --- RecordTCPMetrics tests ---

func TestRecordTCPMetrics_Success(t *testing.T) {
	server := newOTLPTestServer(t)

	req := request.TCPCheckerRequest{
		URI:       "example.com:443",
		MonitorID: "mon-2",
	}
	req.OtelConfig.Endpoint = server.URL

	result := checker.TCPResponse{
		Latency: 45,
		Timing: checker.TCPResponseTiming{
			TCPStart: 0,
			TCPDone:  45,
		},
	}

	// Should not panic.
	RecordTCPMetrics(context.Background(), req, result, "us-east-1")
}

func TestRecordTCPMetrics_Error(t *testing.T) {
	server := newOTLPTestServer(t)

	req := request.TCPCheckerRequest{
		URI:       "example.com:443",
		MonitorID: "mon-2",
	}
	req.OtelConfig.Endpoint = server.URL

	result := checker.TCPResponse{
		Error: 1,
	}

	// Should record error counter and not panic.
	RecordTCPMetrics(context.Background(), req, result, "us-east-1")
}

func TestRecordTCPMetrics_SetupFailure(t *testing.T) {
	req := request.TCPCheckerRequest{
		URI:       "example.com:443",
		MonitorID: "mon-2",
	}
	req.OtelConfig.Endpoint = "://invalid"

	result := checker.TCPResponse{
		Latency: 45,
	}

	// Must not panic — same nil pointer guard as HTTP.
	RecordTCPMetrics(context.Background(), req, result, "us-east-1")
}

// --- RecordDNSMetrics tests ---

func TestRecordDNSMetrics_Success(t *testing.T) {
	server := newOTLPTestServer(t)

	req := request.DNSCheckerRequest{
		URI:       "example.com",
		MonitorID: "mon-3",
	}
	req.OtelConfig.Endpoint = server.URL

	// Should not panic.
	RecordDNSMetrics(context.Background(), req, 30, false, "us-east-1")
}

func TestRecordDNSMetrics_Error(t *testing.T) {
	server := newOTLPTestServer(t)

	req := request.DNSCheckerRequest{
		URI:       "example.com",
		MonitorID: "mon-3",
	}
	req.OtelConfig.Endpoint = server.URL

	// Should record error counter and not panic.
	RecordDNSMetrics(context.Background(), req, 0, true, "us-east-1")
}

func TestRecordDNSMetrics_SetupFailure(t *testing.T) {
	req := request.DNSCheckerRequest{
		URI:       "example.com",
		MonitorID: "mon-3",
	}
	req.OtelConfig.Endpoint = "://invalid"

	// Must not panic — same nil pointer guard as HTTP.
	RecordDNSMetrics(context.Background(), req, 30, false, "us-east-1")
}

// grpcMetricValues collects every gauge and counter one recordGRPCInstruments
// call produced, keyed by metric name.
func grpcMetricValues(t *testing.T, reader *sdkMetrics.ManualReader) (map[string]float64, map[string]int64) {
	t.Helper()

	gauges := map[string]float64{}
	counters := map[string]int64{}
	for _, sm := range collectMetrics(t, reader).ScopeMetrics {
		for _, m := range sm.Metrics {
			if gauge, ok := m.Data.(metricdata.Gauge[float64]); ok && len(gauge.DataPoints) == 1 {
				gauges[m.Name] = gauge.DataPoints[0].Value
			}
			if sum, ok := m.Data.(metricdata.Sum[int64]); ok && len(sum.DataPoints) == 1 {
				counters[m.Name] = sum.DataPoints[0].Value
			}
		}
	}

	return gauges, counters
}

func TestRecordGRPCInstrumentsServing(t *testing.T) {
	meter, reader := newTestMeter(t)
	att := metric.WithAttributes(attribute.String("openstatus.probes", "ams"))

	recordGRPCInstruments(context.Background(), meter, checker.GRPCResponse{
		Latency:       120,
		Completed:     true,
		ServingStatus: checker.ServingStatusServing,
		Timing: checker.GRPCResponseTiming{
			DnsStart: 100, DnsDone: 104,
			ConnectStart: 104, ConnectDone: 114,
			TlsHandshakeStart: 114, TlsHandshakeDone: 150,
			FirstByteStart: 150, FirstByteDone: 220,
		},
	}, att)

	gauges, counters := grpcMetricValues(t, reader)

	assert.Equal(t, float64(120), gauges["openstatus.grpc.request.duration"])
	assert.Equal(t, float64(4), gauges["openstatus.grpc.dns.duration"])
	assert.Equal(t, float64(10), gauges["openstatus.grpc.connection.duration"])
	assert.Equal(t, float64(36), gauges["openstatus.grpc.tls.duration"])
	assert.Equal(t, float64(70), gauges["openstatus.grpc.ttfb.duration"])
	assert.Equal(t, float64(1), gauges["openstatus.grpc.serving_status"])

	assert.Equal(t, int64(1), counters["openstatus.status"])
	assert.NotContains(t, counters, "openstatus.error")
}

// A NOT_SERVING check sets the error flag but completed, so it must still
// report its real durations and a serving_status of 0. Gating on the error flag
// the way the ICMP path does would leave this gauge only ever emitting 1.
func TestRecordGRPCInstrumentsNotServing(t *testing.T) {
	meter, reader := newTestMeter(t)
	att := metric.WithAttributes(attribute.String("openstatus.probes", "ams"))

	recordGRPCInstruments(context.Background(), meter, checker.GRPCResponse{
		Latency:       90,
		Completed:     true,
		Error:         1,
		ServingStatus: checker.ServingStatusNotServing,
		Timing: checker.GRPCResponseTiming{
			FirstByteStart: 10, FirstByteDone: 100,
		},
	}, att)

	gauges, counters := grpcMetricValues(t, reader)

	assert.Equal(t, float64(0), gauges["openstatus.grpc.serving_status"])
	assert.Equal(t, float64(90), gauges["openstatus.grpc.request.duration"])
	assert.Equal(t, float64(90), gauges["openstatus.grpc.ttfb.duration"])
	assert.Equal(t, int64(1), counters["openstatus.error"])
	assert.NotContains(t, counters, "openstatus.status")
}

func TestRecordGRPCInstrumentsTransportFailure(t *testing.T) {
	meter, reader := newTestMeter(t)
	att := metric.WithAttributes(attribute.String("openstatus.probes", "ams"))

	recordGRPCInstruments(context.Background(), meter, checker.GRPCResponse{
		Completed: false,
		Error:     1,
	}, att)

	gauges, counters := grpcMetricValues(t, reader)

	assert.Equal(t, int64(1), counters["openstatus.error"])
	assert.Empty(t, gauges, "a call that never completed has no durations to report")
}

// A phase whose hook never fired leaves a zero, and subtracting absolute epoch
// stamps from it would report a value in the trillions.
func TestGRPCPhaseIgnoresUnfiredHooks(t *testing.T) {
	assert.Equal(t, float64(0), grpcPhase(0, 1761000000000))
	assert.Equal(t, float64(0), grpcPhase(1761000000000, 0))
	assert.Equal(t, float64(25), grpcPhase(100, 125))
}

func TestGRPCServingStatusIsUnitless(t *testing.T) {
	meter, reader := newTestMeter(t)
	att := metric.WithAttributes(attribute.String("openstatus.probes", "ams"))

	recordGRPCInstruments(context.Background(), meter, checker.GRPCResponse{
		Latency:       10,
		Completed:     true,
		ServingStatus: checker.ServingStatusServing,
	}, att)

	units := map[string]string{}
	for _, sm := range collectMetrics(t, reader).ScopeMetrics {
		for _, m := range sm.Metrics {
			units[m.Name] = m.Unit
		}
	}

	assert.Equal(t, "", units["openstatus.grpc.serving_status"])
	assert.Equal(t, "ms", units["openstatus.grpc.request.duration"])
}

func TestICMPZeroPacketsSentSkipsPacketLoss(t *testing.T) {
	meter, reader := newTestMeter(t)
	att := metric.WithAttributes(attribute.String("openstatus.probes", "ams"))

	recordICMPInstruments(context.Background(), meter, checker.ICMPResponse{
		Latency:         0,
		PacketsSent:     0,
		PacketsReceived: 0,
	}, att)

	names := map[string]bool{}
	for _, sm := range collectMetrics(t, reader).ScopeMetrics {
		for _, m := range sm.Metrics {
			names[m.Name] = true
		}
	}

	assert.True(t, names["openstatus.icmp.request.duration"])
	assert.False(t, names["openstatus.icmp.packet.loss"])
}

func TestWithMeter_ConcurrentIsolation(t *testing.T) {
	newCapturingServer := func() (*httptest.Server, *[][]byte, *sync.Mutex) {
		var mu sync.Mutex
		var bodies [][]byte
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			b, _ := io.ReadAll(r.Body)
			mu.Lock()
			bodies = append(bodies, b)
			mu.Unlock()
			w.WriteHeader(http.StatusOK)
		}))
		t.Cleanup(srv.Close)
		return srv, &bodies, &mu
	}

	srvA, bodiesA, muA := newCapturingServer()
	srvB, bodiesB, muB := newCapturingServer()

	const workers = 10
	var wg sync.WaitGroup
	wg.Add(workers * 2)

	for range workers {
		go func() {
			defer wg.Done()
			req := request.HttpCheckerRequest{URL: "https://tenant-a.example", MonitorID: "mon-a"}
			req.OtelConfig.Endpoint = srvA.URL
			RecordHTTPMetrics(context.Background(), req, checker.Response{Status: 200, Latency: 10}, "ams")
		}()
		go func() {
			defer wg.Done()
			req := request.HttpCheckerRequest{URL: "https://tenant-b.example", MonitorID: "mon-b"}
			req.OtelConfig.Endpoint = srvB.URL
			RecordHTTPMetrics(context.Background(), req, checker.Response{Status: 200, Latency: 20}, "cdg")
		}()
	}
	wg.Wait()

	muA.Lock()
	assert.Len(t, *bodiesA, workers)
	for _, b := range *bodiesA {
		assert.True(t, bytes.Contains(b, []byte("tenant-a.example")), "server A missing tenant-a payload")
		assert.False(t, bytes.Contains(b, []byte("tenant-b.example")), "server A leaked tenant-b metrics")
	}
	muA.Unlock()

	muB.Lock()
	assert.Len(t, *bodiesB, workers)
	for _, b := range *bodiesB {
		assert.True(t, bytes.Contains(b, []byte("tenant-b.example")), "server B missing tenant-b payload")
		assert.False(t, bytes.Contains(b, []byte("tenant-a.example")), "server B leaked tenant-a metrics")
	}
	muB.Unlock()
}
