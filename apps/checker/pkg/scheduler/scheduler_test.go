package scheduler_test

import (
	"context"
	"errors"
	"sync/atomic"

	"slices"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"connectrpc.com/connect"
	"github.com/madflojo/tasks"
	"github.com/openstatushq/openstatus/apps/checker/pkg/job"
	"github.com/openstatushq/openstatus/apps/checker/pkg/scheduler"
	v1 "github.com/openstatushq/openstatus/apps/checker/proto/private_location/v1"
)

// mockJobRunner implements job.JobRunner for testing
type mockJobRunner struct {
	HTTPJobCalled atomic.Bool
	TCPJobCalled  atomic.Bool
	DNSJobCalled  atomic.Bool
	GRPCJobCalled atomic.Bool
	GRPCJobErr    error
	mu            sync.Mutex
	httpRegion    string
	tcpRegion     string
	dnsRegion     string
	httpMonitor   *v1.HTTPMonitor
}

func (m *mockJobRunner) HTTPJob(ctx context.Context, monitor *v1.HTTPMonitor, region string) (*job.HttpPrivateRegionData, error) {
	m.HTTPJobCalled.Store(true)
	m.mu.Lock()
	m.httpRegion = region
	m.httpMonitor = monitor
	m.mu.Unlock()
	return &job.HttpPrivateRegionData{}, nil
}

func (m *mockJobRunner) HTTPMonitor() *v1.HTTPMonitor {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.httpMonitor
}
func (m *mockJobRunner) TCPJob(ctx context.Context, monitor *v1.TCPMonitor, region string) (*job.TCPPrivateRegionData, error) {

	m.TCPJobCalled.Store(true)
	m.mu.Lock()
	m.tcpRegion = region
	m.mu.Unlock()
	return &job.TCPPrivateRegionData{}, nil
}

func (m *mockJobRunner) HTTPRegion() string {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.httpRegion
}

func (m *mockJobRunner) TCPRegion() string {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.tcpRegion
}

func (m *mockJobRunner) DNSJob(ctx context.Context, monitor *v1.DNSMonitor, region string) (*job.DNSPrivateRegionData, error) {
	m.DNSJobCalled.Store(true)
	m.mu.Lock()
	m.dnsRegion = region
	m.mu.Unlock()
	return &job.DNSPrivateRegionData{
		ID:            "dns-result-1",
		URI:           monitor.Uri,
		RequestStatus: "success",
		Latency:       42,
		Timestamp:     1700000000000,
		CronTimestamp: 1700000000000,
		Records:       map[string][]string{"A": {"192.168.1.1"}},
	}, nil
}

func (m *mockJobRunner) DNSRegion() string {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.dnsRegion
}

func (m *mockJobRunner) ICMPJob(ctx context.Context, monitor *v1.ICMPMonitor, region string) (*job.ICMPPrivateRegionData, error) {
	return &job.ICMPPrivateRegionData{}, nil
}

func (m *mockJobRunner) GRPCJob(ctx context.Context, monitor *v1.GRPCMonitor, region string) (*job.GRPCPrivateRegionData, error) {
	m.GRPCJobCalled.Store(true)
	if m.GRPCJobErr != nil {
		return nil, m.GRPCJobErr
	}
	return &job.GRPCPrivateRegionData{ID: "grpc-result", Timestamp: 1, CronTimestamp: 1}, nil
}

// mockClient implements v1.PrivateLocationServiceClient for testing
type mockClient struct {
	MonitorsFunc   func(ctx context.Context, req *connect.Request[v1.MonitorsRequest]) (*connect.Response[v1.MonitorsResponse], error)
	IngestHTTPFunc func(ctx context.Context, req *connect.Request[v1.IngestHTTPRequest]) (*connect.Response[v1.IngestHTTPResponse], error)
	IngestTCPFunc  func(ctx context.Context, req *connect.Request[v1.IngestTCPRequest]) (*connect.Response[v1.IngestTCPResponse], error)
	IngestDNSFunc  func(ctx context.Context, req *connect.Request[v1.IngestDNSRequest]) (*connect.Response[v1.IngestDNSResponse], error)
	IngestICMPFunc func(ctx context.Context, req *connect.Request[v1.IngestICMPRequest]) (*connect.Response[v1.IngestICMPResponse], error)
	IngestGRPCFunc func(ctx context.Context, req *connect.Request[v1.IngestGRPCRequest]) (*connect.Response[v1.IngestGRPCResponse], error)
}

func (m *mockClient) Monitors(ctx context.Context, req *connect.Request[v1.MonitorsRequest]) (*connect.Response[v1.MonitorsResponse], error) {
	return m.MonitorsFunc(ctx, req)
}
func (m *mockClient) IngestHTTP(ctx context.Context, req *connect.Request[v1.IngestHTTPRequest]) (*connect.Response[v1.IngestHTTPResponse], error) {
	return m.IngestHTTPFunc(ctx, req)
}
func (m *mockClient) IngestTCP(ctx context.Context, req *connect.Request[v1.IngestTCPRequest]) (*connect.Response[v1.IngestTCPResponse], error) {
	return m.IngestTCPFunc(ctx, req)
}
func (m *mockClient) IngestDNS(ctx context.Context, req *connect.Request[v1.IngestDNSRequest]) (*connect.Response[v1.IngestDNSResponse], error) {
	return m.IngestDNSFunc(ctx, req)
}
func (m *mockClient) IngestICMP(ctx context.Context, req *connect.Request[v1.IngestICMPRequest]) (*connect.Response[v1.IngestICMPResponse], error) {
	return m.IngestICMPFunc(ctx, req)
}
func (m *mockClient) IngestGRPC(ctx context.Context, req *connect.Request[v1.IngestGRPCRequest]) (*connect.Response[v1.IngestGRPCResponse], error) {
	return m.IngestGRPCFunc(ctx, req)
}

func TestMonitorManager_StartAndStopJobs_WithJobRunner(t *testing.T) {
	ctx := t.Context()

	httpMonitor := &v1.HTTPMonitor{Id: "http1", Url: "http://openstat.us", Periodicity: "10s"}
	tcpMonitor := &v1.TCPMonitor{Id: "tcp1", Uri: "openstatus:80", Periodicity: "10s"}
	const wantRegion = "frankfurt-dc1"

	// Regression guard: the tasks scheduler never populates TaskContext.Context,
	// so jobs must pass a non-nil context to the connect client or IngestTCP panics.
	var tcpIngestCtxNonNil atomic.Bool

	client := &mockClient{
		MonitorsFunc: func(ctx context.Context, req *connect.Request[v1.MonitorsRequest]) (*connect.Response[v1.MonitorsResponse], error) {
			return connect.NewResponse(&v1.MonitorsResponse{
				HttpMonitors: []*v1.HTTPMonitor{httpMonitor},
				TcpMonitors:  []*v1.TCPMonitor{tcpMonitor},
				Region:       wantRegion,
			}), nil
		},
		IngestHTTPFunc: func(ctx context.Context, req *connect.Request[v1.IngestHTTPRequest]) (*connect.Response[v1.IngestHTTPResponse], error) {
			return connect.NewResponse(&v1.IngestHTTPResponse{}), nil
		},
		IngestTCPFunc: func(ctx context.Context, req *connect.Request[v1.IngestTCPRequest]) (*connect.Response[v1.IngestTCPResponse], error) {
			if ctx != nil {
				tcpIngestCtxNonNil.Store(true)
			}
			return connect.NewResponse(&v1.IngestTCPResponse{}), nil
		},
	}
	jobRunner := &mockJobRunner{}

	s := tasks.New()
	defer s.Stop()

	mm := &scheduler.MonitorManager{

		Client:    client,
		JobRunner: jobRunner,
		Scheduler: s,
	}

	mm.UpdateMonitors(ctx)
	time.Sleep(12 * time.Second) // allow jobs to run

	if !jobRunner.HTTPJobCalled.Load() == true {
		t.Errorf("expected HTTPJob to be called")
	}
	if !jobRunner.TCPJobCalled.Load() == true {
		t.Errorf("expected TCPJob to be called")
	}
	if got := jobRunner.HTTPRegion(); got != wantRegion {
		t.Errorf("expected HTTPJob to receive region %q, got %q", wantRegion, got)
	}
	if got := jobRunner.TCPRegion(); got != wantRegion {
		t.Errorf("expected TCPJob to receive region %q, got %q", wantRegion, got)
	}
	if !tcpIngestCtxNonNil.Load() {
		t.Errorf("expected IngestTCP to receive a non-nil context")
	}

	// Remove monitors and ensure jobs are stopped
	client.MonitorsFunc = func(ctx context.Context, req *connect.Request[v1.MonitorsRequest]) (*connect.Response[v1.MonitorsResponse], error) {
		return connect.NewResponse(&v1.MonitorsResponse{
			HttpMonitors: []*v1.HTTPMonitor{},
			TcpMonitors:  []*v1.TCPMonitor{},
		}), nil
	}
	mm.UpdateMonitors(ctx)
	time.Sleep(1 * time.Second)

	if _, err := mm.Scheduler.Lookup("http1"); err == nil {
		t.Errorf("expected HTTP job to be removed")
	}
	if _, err := mm.Scheduler.Lookup("tcp1"); err == nil {
		t.Errorf("expected TCP job to be removed")
	}

}

// runScheduledTask executes an already scheduled task synchronously, so a test
// can observe the monitor config its closure captured without waiting for the
// interval to elapse.
func runScheduledTask(t *testing.T, s *tasks.Scheduler, id string) {
	t.Helper()

	task, err := s.Lookup(id)
	if err != nil {
		t.Fatalf("expected a task scheduled for %s: %v", id, err)
	}
	if err := task.FuncWithTaskContext(tasks.TaskContext{}); err != nil {
		t.Fatalf("task %s returned an error: %v", id, err)
	}
}

func TestMonitorManager_ReschedulesOnConfigChange(t *testing.T) {
	synctest.Test(t, testReschedulesOnConfigChange)
}

func testReschedulesOnConfigChange(t *testing.T) {
	ctx := t.Context()

	// Long periodicity: after the first run, the task only runs when the test invokes it.
	withoutHeader := &v1.HTTPMonitor{Id: "http1", Url: "https://openstat.us", Periodicity: "1h"}
	unchanged := &v1.HTTPMonitor{Id: "http1", Url: "https://openstat.us", Periodicity: "1h"}
	withHeader := &v1.HTTPMonitor{
		Id: "http1", Url: "https://openstat.us", Periodicity: "1h",
		Headers: []*v1.Headers{{Key: "X-Auth-Token", Value: "secret"}},
	}

	current := withoutHeader
	client := &mockClient{
		MonitorsFunc: func(ctx context.Context, req *connect.Request[v1.MonitorsRequest]) (*connect.Response[v1.MonitorsResponse], error) {
			return connect.NewResponse(&v1.MonitorsResponse{
				HttpMonitors: []*v1.HTTPMonitor{current},
				Region:       "frankfurt-dc1",
			}), nil
		},
		IngestHTTPFunc: func(ctx context.Context, req *connect.Request[v1.IngestHTTPRequest]) (*connect.Response[v1.IngestHTTPResponse], error) {
			return connect.NewResponse(&v1.IngestHTTPResponse{}), nil
		},
	}
	jobRunner := &mockJobRunner{}

	s := tasks.New()
	defer s.Stop()

	mm := &scheduler.MonitorManager{Client: client, JobRunner: jobRunner, Scheduler: s}

	mm.UpdateMonitors(ctx)
	synctest.Wait()
	if got := jobRunner.HTTPMonitor(); got != withoutHeader {
		t.Fatalf("expected the job to run with the fetched monitor, got %v", got)
	}

	// Same config, fresh pointer: rescheduling here would reset the interval timer.
	current = unchanged
	mm.UpdateMonitors(ctx)
	runScheduledTask(t, mm.Scheduler, "http1")
	if got := jobRunner.HTTPMonitor(); got != withoutHeader {
		t.Errorf("expected an unchanged monitor to keep its task, got a rescheduled one")
	}

	current = withHeader
	mm.UpdateMonitors(ctx)
	synctest.Wait()

	got := jobRunner.HTTPMonitor()
	if got != withHeader {
		t.Fatalf("expected the job to run with the updated monitor, got %v", got)
	}
	if len(got.Headers) != 1 || got.Headers[0].Key != "X-Auth-Token" || got.Headers[0].Value != "secret" {
		t.Errorf("expected the added header to reach the job, got %v", got.Headers)
	}
}

// TestMonitorManager_IngestsDNSResult guards against sending an ingest request
// that carries only the monitor id: the check result was dropped on the floor
// and the server rejected every DNS request for a zero timestamp.
func TestMonitorManager_IngestsDNSResult(t *testing.T) {
	synctest.Test(t, testIngestsDNSResult)
}

func testIngestsDNSResult(t *testing.T) {
	ctx := t.Context()

	dnsMonitor := &v1.DNSMonitor{Id: "dns1", Uri: "openstatus.dev", Periodicity: "1h"}

	var ingested *v1.IngestDNSRequest
	client := &mockClient{
		MonitorsFunc: func(ctx context.Context, req *connect.Request[v1.MonitorsRequest]) (*connect.Response[v1.MonitorsResponse], error) {
			return connect.NewResponse(&v1.MonitorsResponse{
				DnsMonitors: []*v1.DNSMonitor{dnsMonitor},
				Region:      "frankfurt-dc1",
			}), nil
		},
		IngestDNSFunc: func(ctx context.Context, req *connect.Request[v1.IngestDNSRequest]) (*connect.Response[v1.IngestDNSResponse], error) {
			ingested = req.Msg
			return connect.NewResponse(&v1.IngestDNSResponse{}), nil
		},
	}
	jobRunner := &mockJobRunner{}

	s := tasks.New()
	defer s.Stop()

	mm := &scheduler.MonitorManager{Client: client, JobRunner: jobRunner, Scheduler: s}

	mm.UpdateMonitors(ctx)
	synctest.Wait()

	if !jobRunner.DNSJobCalled.Load() {
		t.Fatalf("expected DNSJob to be called")
	}
	if got := jobRunner.DNSRegion(); got != "frankfurt-dc1" {
		t.Errorf("expected DNSJob to receive region %q, got %q", "frankfurt-dc1", got)
	}
	if ingested == nil {
		t.Fatalf("expected IngestDNS to be called")
	}
	if ingested.MonitorId != "dns1" {
		t.Errorf("expected monitor id %q, got %q", "dns1", ingested.MonitorId)
	}
	if ingested.Id != "dns-result-1" {
		t.Errorf("expected the check result id to be forwarded, got %q", ingested.Id)
	}
	if ingested.Uri != "openstatus.dev" {
		t.Errorf("expected uri %q, got %q", "openstatus.dev", ingested.Uri)
	}
	if ingested.RequestStatus != "success" {
		t.Errorf("expected request status %q, got %q", "success", ingested.RequestStatus)
	}
	if ingested.Latency != 42 {
		t.Errorf("expected latency 42, got %d", ingested.Latency)
	}
	// The ingest server rejects a non-positive timestamp outright.
	if ingested.Timestamp <= 0 {
		t.Errorf("expected a positive timestamp, got %d", ingested.Timestamp)
	}
	if ingested.CronTimestamp <= 0 {
		t.Errorf("expected a positive cron timestamp, got %d", ingested.CronTimestamp)
	}
	if got := ingested.Records["A"].GetRecord(); len(got) != 1 || got[0] != "192.168.1.1" {
		t.Errorf("expected the A records to be forwarded, got %v", got)
	}
}

func TestMonitorManager_SchedulesGRPCMonitors(t *testing.T) {
	synctest.Test(t, testSchedulesGRPCMonitors)
}

func testSchedulesGRPCMonitors(t *testing.T) {
	ctx := t.Context()

	grpcMonitor := &v1.GRPCMonitor{Id: "grpc1", Uri: "api.example.com:443", Periodicity: "10s", TlsMode: "tls"}

	var ingested atomic.Bool
	var ingestedID atomic.Value

	client := &mockClient{
		MonitorsFunc: func(ctx context.Context, req *connect.Request[v1.MonitorsRequest]) (*connect.Response[v1.MonitorsResponse], error) {
			return connect.NewResponse(&v1.MonitorsResponse{
				GrpcMonitors: []*v1.GRPCMonitor{grpcMonitor},
				Region:       "frankfurt-dc1",
			}), nil
		},
		IngestGRPCFunc: func(ctx context.Context, req *connect.Request[v1.IngestGRPCRequest]) (*connect.Response[v1.IngestGRPCResponse], error) {
			ingested.Store(true)
			ingestedID.Store(req.Msg.Id)
			return connect.NewResponse(&v1.IngestGRPCResponse{}), nil
		},
	}

	jobRunner := &mockJobRunner{}
	s := tasks.New()
	defer s.Stop()

	mm := &scheduler.MonitorManager{Client: client, JobRunner: jobRunner, Scheduler: s}
	mm.UpdateMonitors(ctx)
	synctest.Wait()

	if !jobRunner.GRPCJobCalled.Load() {
		t.Error("expected GRPCJob to be called")
	}
	if !ingested.Load() {
		t.Error("expected IngestGRPC to be called")
	}
	if got := ingestedID.Load(); got != "grpc-result" {
		t.Errorf("expected the job result to be forwarded, got %v", got)
	}
}

// GRPCJob returns (nil, err) when the retry loop itself fails. The task must
// stop there: reading data.ID after only logging the error would panic.
func TestMonitorManager_GRPCJobErrorSkipsIngest(t *testing.T) {
	synctest.Test(t, testGRPCJobErrorSkipsIngest)
}

func testGRPCJobErrorSkipsIngest(t *testing.T) {
	ctx := t.Context()

	grpcMonitor := &v1.GRPCMonitor{Id: "grpc-fail", Uri: "api.example.com:443", Periodicity: "10s"}

	var ingested atomic.Bool

	client := &mockClient{
		MonitorsFunc: func(ctx context.Context, req *connect.Request[v1.MonitorsRequest]) (*connect.Response[v1.MonitorsResponse], error) {
			return connect.NewResponse(&v1.MonitorsResponse{
				GrpcMonitors: []*v1.GRPCMonitor{grpcMonitor},
				Region:       "frankfurt-dc1",
			}), nil
		},
		IngestGRPCFunc: func(ctx context.Context, req *connect.Request[v1.IngestGRPCRequest]) (*connect.Response[v1.IngestGRPCResponse], error) {
			ingested.Store(true)
			return connect.NewResponse(&v1.IngestGRPCResponse{}), nil
		},
	}

	jobRunner := &mockJobRunner{GRPCJobErr: errors.New("job failed")}
	s := tasks.New()
	defer s.Stop()

	mm := &scheduler.MonitorManager{Client: client, JobRunner: jobRunner, Scheduler: s}
	mm.UpdateMonitors(ctx)
	synctest.Wait()

	task, err := mm.Scheduler.Lookup("grpc-fail")
	if err != nil {
		t.Fatalf("expected a scheduled task: %v", err)
	}
	if err := task.FuncWithTaskContext(tasks.TaskContext{}); err == nil {
		t.Error("expected the task to surface the job error")
	}

	if ingested.Load() {
		t.Error("a failed job must not be forwarded to IngestGRPC")
	}
}

type ctxCapturingJobRunner struct {
	mockJobRunner
	gotCtx chan context.Context
}

func (r *ctxCapturingJobRunner) HTTPJob(ctx context.Context, monitor *v1.HTTPMonitor, region string) (*job.HttpPrivateRegionData, error) {
	r.gotCtx <- ctx
	return &job.HttpPrivateRegionData{}, nil
}

func TestMonitorManager_PropagatesShutdownContextToJobs(t *testing.T) {
	shutdownCtx, cancel := context.WithCancel(context.Background())
	defer cancel()

	httpMonitor := &v1.HTTPMonitor{Id: "http-ctx", Url: "https://openstat.us", Periodicity: "1h"}
	client := &mockClient{
		MonitorsFunc: func(ctx context.Context, req *connect.Request[v1.MonitorsRequest]) (*connect.Response[v1.MonitorsResponse], error) {
			return connect.NewResponse(&v1.MonitorsResponse{
				HttpMonitors: []*v1.HTTPMonitor{httpMonitor},
				Region:       "frankfurt-dc1",
			}), nil
		},
		IngestHTTPFunc: func(ctx context.Context, req *connect.Request[v1.IngestHTTPRequest]) (*connect.Response[v1.IngestHTTPResponse], error) {
			return connect.NewResponse(&v1.IngestHTTPResponse{}), nil
		},
	}

	jobRunner := &ctxCapturingJobRunner{gotCtx: make(chan context.Context, 1)}
	s := tasks.New()
	defer s.Stop()

	mm := &scheduler.MonitorManager{
		Client:    client,
		JobRunner: jobRunner,
		Scheduler: s,
		Ctx:       shutdownCtx,
	}
	mm.UpdateMonitors(context.Background())

	jobCtx := <-jobRunner.gotCtx
	if jobCtx.Err() != nil {
		t.Fatalf("expected job context to be active before shutdown, got %v", jobCtx.Err())
	}

	cancel()
	if !errors.Is(jobCtx.Err(), context.Canceled) {
		t.Fatalf("expected cancelling MonitorManager context to cancel job context, got %v", jobCtx.Err())
	}
}

func TestMonitorManager_NilCtxDoesNotUseUpdateMonitorsCtx(t *testing.T) {
	refreshCtx, cancel := context.WithCancel(context.Background())
	defer cancel()

	httpMonitor := &v1.HTTPMonitor{Id: "http-nil-ctx", Url: "https://openstat.us", Periodicity: "1h"}
	client := &mockClient{
		MonitorsFunc: func(ctx context.Context, req *connect.Request[v1.MonitorsRequest]) (*connect.Response[v1.MonitorsResponse], error) {
			return connect.NewResponse(&v1.MonitorsResponse{
				HttpMonitors: []*v1.HTTPMonitor{httpMonitor},
				Region:       "frankfurt-dc1",
			}), nil
		},
		IngestHTTPFunc: func(ctx context.Context, req *connect.Request[v1.IngestHTTPRequest]) (*connect.Response[v1.IngestHTTPResponse], error) {
			return connect.NewResponse(&v1.IngestHTTPResponse{}), nil
		},
	}

	jobRunner := &ctxCapturingJobRunner{gotCtx: make(chan context.Context, 1)}
	s := tasks.New()
	defer s.Stop()

	mm := &scheduler.MonitorManager{
		Client:    client,
		JobRunner: jobRunner,
		Scheduler: s,
	}
	mm.UpdateMonitors(refreshCtx)
	cancel()

	jobCtx := <-jobRunner.gotCtx
	if jobCtx.Err() != nil {
		t.Fatalf("expected nil mm.Ctx to default to background even after refreshCtx cancels, got %v", jobCtx.Err())
	}
}

func TestMonitorManager_RunsFirstCheckAtOnce(t *testing.T) {
	synctest.Test(t, testRunsFirstCheckAtOnce)
}

func testRunsFirstCheckAtOnce(t *testing.T) {
	var ingests atomic.Int32
	client := &mockClient{
		MonitorsFunc: func(ctx context.Context, req *connect.Request[v1.MonitorsRequest]) (*connect.Response[v1.MonitorsResponse], error) {
			return connect.NewResponse(&v1.MonitorsResponse{
				HttpMonitors: []*v1.HTTPMonitor{{Id: "http1", Url: "https://openstat.us", Periodicity: "1h"}},
			}), nil
		},
		IngestHTTPFunc: func(ctx context.Context, req *connect.Request[v1.IngestHTTPRequest]) (*connect.Response[v1.IngestHTTPResponse], error) {
			ingests.Add(1)
			return connect.NewResponse(&v1.IngestHTTPResponse{}), nil
		},
	}

	s := tasks.New()
	defer s.Stop()

	mm := &scheduler.MonitorManager{Client: client, JobRunner: &mockJobRunner{}, Scheduler: s}

	mm.UpdateMonitors(t.Context())
	synctest.Wait()
	if got := ingests.Load(); got != 1 {
		t.Fatalf("expected one check as soon as the monitor is scheduled, got %d", got)
	}

	mm.UpdateMonitors(t.Context())
	synctest.Wait()
	if got := ingests.Load(); got != 1 {
		t.Fatalf("expected no new check for an unchanged monitor, got %d", got)
	}

	time.Sleep(time.Hour)
	synctest.Wait()
	if got := ingests.Load(); got != 2 {
		t.Fatalf("expected the next check after one interval, got %d", got)
	}
}

const slowURL = "https://slow.openstat.us"

// slowJobRunner holds a check of slowURL until its context ends.
type slowJobRunner struct {
	mockJobRunner
	slowRuns atomic.Int32
}

func (r *slowJobRunner) HTTPJob(ctx context.Context, monitor *v1.HTTPMonitor, region string) (*job.HttpPrivateRegionData, error) {
	if monitor.Url == slowURL {
		r.slowRuns.Add(1)
		<-ctx.Done()
		return nil, ctx.Err()
	}
	return &job.HttpPrivateRegionData{}, nil
}

func TestMonitorManager_CancelsRunningCheck(t *testing.T) {
	const newURL = "https://openstat.us"

	tests := []struct {
		name string
		next []*v1.HTTPMonitor
		want []string
	}{
		{"edited monitor", []*v1.HTTPMonitor{{Id: "http1", Url: newURL, Periodicity: "30s"}}, []string{newURL}},
		{"removed monitor", nil, nil},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				current := []*v1.HTTPMonitor{{Id: "http1", Url: slowURL, Periodicity: "30s"}}
				var ingested []string
				client := &mockClient{
					MonitorsFunc: func(ctx context.Context, req *connect.Request[v1.MonitorsRequest]) (*connect.Response[v1.MonitorsResponse], error) {
						return connect.NewResponse(&v1.MonitorsResponse{HttpMonitors: current}), nil
					},
					IngestHTTPFunc: func(ctx context.Context, req *connect.Request[v1.IngestHTTPRequest]) (*connect.Response[v1.IngestHTTPResponse], error) {
						ingested = append(ingested, req.Msg.Url)
						return connect.NewResponse(&v1.IngestHTTPResponse{}), nil
					},
				}
				jobRunner := &slowJobRunner{}

				s := tasks.New()
				defer s.Stop()

				mm := &scheduler.MonitorManager{Client: client, JobRunner: jobRunner, Scheduler: s}

				mm.UpdateMonitors(t.Context())
				time.Sleep(time.Minute)
				synctest.Wait()
				if got := jobRunner.slowRuns.Load(); got != 1 {
					t.Fatalf("expected scheduled runs to skip while the first check runs, got %d runs", got)
				}

				current = tt.next
				mm.UpdateMonitors(t.Context())
				synctest.Wait()
				if !slices.Equal(ingested, tt.want) {
					t.Errorf("expected ingests %v, got %v", tt.want, ingested)
				}
			})
		})
	}
}
