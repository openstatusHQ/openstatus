// @ts-nocheck — ConnectRPC's deep generic types (AnyFn, UnaryResponse, etc.)
// are incompatible with the test mocks. All runtime behavior is correct.
import { create } from "@bufbuild/protobuf";
import type { Interceptor } from "@connectrpc/connect";
import { Events } from "@openstatus/analytics";
import {
  DeclareIncidentRequestSchema,
  IncidentService,
  IncidentSeverity,
  IncidentStatus,
  SetIncidentStatusRequestSchema,
} from "@openstatus/proto/incident/v1";
import { MonitorService } from "@openstatus/proto/monitor/v1";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  type Mock,
  type MockInstance,
  test,
  vi,
} from "vitest";

import { RPC_CONTEXT_KEY } from "../auth";
import { RPC_EVENT_MAP, trackingInterceptor } from "../tracking";

// @openstatus/analytics is swapped for a double (test.importmap.json) whose
// setupAnalytics/track spies are exposed here on globalThis.
const { track: mockTrack, setupAnalytics: mockSetupAnalytics } = (
  globalThis as Record<string, unknown>
).__analyticsSpies as {
  track: Mock;
  setupAnalytics: Mock;
};

type NextFn = Parameters<ReturnType<Interceptor>>[0];

/** Let the fire-and-forget analytics chain (several awaits deep) settle. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Create a mock `next` that resolves with the given value. */
function mockNext(response: unknown): NextFn {
  return vi.fn(() => Promise.resolve(response)) as unknown as NextFn;
}

/** Create a mock `next` that rejects with the given error. */
function mockNextReject(error: Error): NextFn {
  return vi.fn(() => Promise.reject(error)) as unknown as NextFn;
}

const TEST_WORKSPACE = {
  id: 42,
  slug: "test-ws",
  plan: "free" as const,
  stripeId: null,
  name: "",
  createdAt: new Date(),
  updatedAt: new Date(),
  endsAt: null,
  paidUntil: null,
  subscriptionId: null,
  dsn: "",
};

function createMockRequest(
  serviceTypeName: string,
  methodName: string,
  message: Record<string, unknown> = {},
  opts?: { withAuth?: boolean; headers?: Record<string, string> },
) {
  const contextValues = new Map<unknown, unknown>();

  if (opts?.withAuth !== false) {
    contextValues.set(RPC_CONTEXT_KEY, {
      workspace: TEST_WORKSPACE,
      requestId: "test-req-id",
    });
  }

  return {
    service: { typeName: serviceTypeName },
    method: { name: methodName },
    message,
    header: new Headers({
      "x-forwarded-for": "1.2.3.4",
      "user-agent": "test-agent",
      ...opts?.headers,
    }),
    contextValues: {
      get: (key: unknown) => contextValues.get(key),
      set: (key: unknown, value: unknown) => contextValues.set(key, value),
    },
  } as unknown;
}

describe("trackingInterceptor", () => {
  let random: MockInstance<() => number>;

  beforeEach(() => {
    mockSetupAnalytics.mockClear();
    mockTrack.mockClear();
    // Keep every sampled request unless a test says otherwise.
    random = vi.spyOn(Math, "random").mockReturnValue(0);
  });

  afterEach(() => {
    random.mockRestore();
  });

  test("tracks mapped event on success", async () => {
    const interceptor = trackingInterceptor();
    const req = createMockRequest(
      "openstatus.monitor.v1.MonitorService",
      "DeleteMonitor",
    );
    const mockResponse = { id: "1" };
    const next = mockNext(mockResponse);

    const result = await interceptor(next)(req as never);

    expect(result).toEqual(mockResponse);
    expect(mockSetupAnalytics).toHaveBeenCalledTimes(1);
    expect(mockSetupAnalytics).toHaveBeenCalledWith({
      userId: "api_42",
      workspaceId: "42",
      workspaceName: "test-ws",
      plan: "free",
      source: "api",
      client: "other",
      profileProperties: { kind: "api" },
      location: "1.2.3.4",
      userAgent: "test-agent",
    });

    // Flush the .then() chain
    await flush();

    expect(mockTrack).toHaveBeenCalledTimes(2);
    expect(mockTrack).toHaveBeenCalledWith({
      ...Events.ApiRequest,
      service: "openstatus.monitor.v1.MonitorService",
      method: "DeleteMonitor",
      success: true,
      sampleRate: 0.1,
    });
    expect(mockTrack).toHaveBeenCalledWith({
      ...Events.DeleteMonitor,
    });
  });

  test("extracts additional props from nested create message", async () => {
    const interceptor = trackingInterceptor();
    const req = createMockRequest(
      "openstatus.monitor.v1.MonitorService",
      "CreateHTTPMonitor",
      { monitor: { url: "https://example.com", name: "my-monitor" } },
    );
    const next = mockNext({});

    await interceptor(next)(req as never);
    await flush();

    expect(mockTrack).toHaveBeenCalledWith({
      ...Events.CreateMonitor,
      url: "https://example.com",
      jobType: "http",
      otel: false,
      privateLocations: 0,
    });
  });

  test("stamps the monitor features a create or update request sets", async () => {
    const monitor = {
      url: "https://example.com",
      openTelemetry: { endpoint: "https://otel.example.com/v1/metrics" },
      privateLocationIds: ["1", "2"],
    };
    const interceptor = trackingInterceptor();

    await interceptor(mockNext({}))(
      createMockRequest(
        "openstatus.monitor.v1.MonitorService",
        "CreateHTTPMonitor",
        { monitor },
      ) as never,
    );
    await interceptor(mockNext({}))(
      createMockRequest(
        "openstatus.monitor.v1.MonitorService",
        "UpdateHTTPMonitor",
        { id: "1", monitor },
      ) as never,
    );
    await flush();

    expect(mockTrack).toHaveBeenCalledWith({
      ...Events.CreateMonitor,
      url: "https://example.com",
      jobType: "http",
      otel: true,
      privateLocations: 2,
    });
    expect(mockTrack).toHaveBeenCalledWith({
      ...Events.UpdateMonitor,
      otel: true,
      privateLocations: 2,
    });
  });

  test("maps icmp uri to url and stamps jobType", async () => {
    const interceptor = trackingInterceptor();
    const req = createMockRequest(
      "openstatus.monitor.v1.MonitorService",
      "CreateICMPMonitor",
      { monitor: { name: "ping", uri: "example.com" } },
    );
    const next = mockNext({});

    await interceptor(next)(req as never);
    await flush();

    expect(mockTrack).toHaveBeenCalledWith({
      ...Events.CreateMonitor,
      url: "example.com",
      jobType: "icmp",
      otel: false,
      privateLocations: 0,
    });
  });

  test("tracks only api_request for unmapped methods", async () => {
    const interceptor = trackingInterceptor();
    const req = createMockRequest(
      "openstatus.monitor.v1.MonitorService",
      "ListMonitors",
    );
    const mockResponse = { monitors: [] };
    const next = mockNext(mockResponse);

    const result = await interceptor(next)(req as never);
    await flush();

    expect(result).toEqual(mockResponse);
    expect(mockTrack).toHaveBeenCalledTimes(1);
    expect(mockTrack).toHaveBeenCalledWith({
      ...Events.ApiRequest,
      service: "openstatus.monitor.v1.MonitorService",
      method: "ListMonitors",
      success: true,
      sampleRate: 0.1,
    });
  });

  test("tracks failed api_request without the domain event", async () => {
    const interceptor = trackingInterceptor();
    const req = createMockRequest(
      "openstatus.monitor.v1.MonitorService",
      "DeleteMonitor",
    );
    const next = mockNextReject(new Error("not found"));

    await expect(interceptor(next)(req as never)).rejects.toThrow("not found");
    await flush();

    expect(mockSetupAnalytics).toHaveBeenCalledTimes(1);
    expect(mockTrack).toHaveBeenCalledTimes(1);
    expect(mockTrack).toHaveBeenCalledWith({
      ...Events.ApiRequest,
      service: "openstatus.monitor.v1.MonitorService",
      method: "DeleteMonitor",
      success: false,
      sampleRate: 0.1,
    });
  });

  test("tracks one cli_command per CLI invocation", async () => {
    const interceptor = trackingInterceptor();
    const invocation = crypto.randomUUID();
    const headers = {
      "user-agent": "openstatus-cli/v1.3.2 (darwin; arm64)",
      "x-openstatus-cli-command": "monitors list",
      "x-openstatus-cli-invocation": invocation,
    };

    for (let i = 0; i < 2; i++) {
      const req = createMockRequest(
        "openstatus.monitor.v1.MonitorService",
        "ListMonitors",
        {},
        { headers },
      );
      await interceptor(mockNext({}))(req as never);
      await flush();
    }

    expect(mockTrack).toHaveBeenCalledWith({
      ...Events.ApiRequest,
      service: "openstatus.monitor.v1.MonitorService",
      method: "ListMonitors",
      success: true,
      sampleRate: 1,
      cliCommand: "monitors list",
      cliVersion: "1.3.2",
    });
    const cliEvents = mockTrack.mock.calls.filter(
      ([event]) => event.name === Events.CliCommand.name,
    );
    expect(cliEvents).toHaveLength(1);
    expect(cliEvents[0][0]).toEqual({
      ...Events.CliCommand,
      command: "monitors list",
      invocation,
      version: "1.3.2",
      os: "darwin",
      arch: "arm64",
    });
  });

  test("drops non-CLI api_request outside the sample", async () => {
    random.mockReturnValue(0.5);

    const interceptor = trackingInterceptor();
    const req = createMockRequest(
      "openstatus.monitor.v1.MonitorService",
      "ListMonitors",
    );

    await interceptor(mockNext({}))(req as never);
    await flush();

    expect(mockSetupAnalytics).not.toHaveBeenCalled();
    expect(mockTrack).not.toHaveBeenCalled();
  });

  test("keeps the domain event when api_request is sampled out", async () => {
    random.mockReturnValue(0.5);

    const interceptor = trackingInterceptor();
    const req = createMockRequest(
      "openstatus.monitor.v1.MonitorService",
      "DeleteMonitor",
    );

    await interceptor(mockNext({}))(req as never);
    await flush();

    expect(mockTrack).toHaveBeenCalledTimes(1);
    expect(mockTrack).toHaveBeenCalledWith({ ...Events.DeleteMonitor });
  });

  test("always tracks CLI api_request", async () => {
    random.mockReturnValue(0.99);

    const interceptor = trackingInterceptor();
    const req = createMockRequest(
      "openstatus.monitor.v1.MonitorService",
      "ListMonitors",
      {},
      {
        headers: {
          "user-agent": "openstatus-cli/v1.3.2 (darwin; arm64)",
          "x-openstatus-cli-command": "monitors list",
          "x-openstatus-cli-invocation": crypto.randomUUID(),
        },
      },
    );

    await interceptor(mockNext({}))(req as never);
    await flush();

    expect(mockTrack).toHaveBeenCalledWith(
      expect.objectContaining({ ...Events.ApiRequest, sampleRate: 1 }),
    );
  });

  test("skips tracking when no RPC context", async () => {
    const interceptor = trackingInterceptor();
    const req = createMockRequest(
      "openstatus.monitor.v1.MonitorService",
      "DeleteMonitor",
      {},
      { withAuth: false },
    );
    const next = mockNext({});

    await interceptor(next)(req as never);

    expect(mockSetupAnalytics).not.toHaveBeenCalled();
  });

  test("still returns response when analytics fails", async () => {
    mockSetupAnalytics.mockImplementationOnce(() =>
      Promise.reject(new Error("analytics down")),
    );
    const interceptor = trackingInterceptor();
    const req = createMockRequest(
      "openstatus.monitor.v1.MonitorService",
      "DeleteMonitor",
    );
    const mockResponse = { id: "1" };
    const next = mockNext(mockResponse);

    const result = await interceptor(next)(req as never);

    expect(result).toEqual(mockResponse);

    // Flush the .catch() chain — should not throw
    await flush();

    expect(mockTrack).not.toHaveBeenCalled();
  });

  test("passes correct workspace context", async () => {
    const interceptor = trackingInterceptor();
    const req = createMockRequest(
      "openstatus.notification.v1.NotificationService",
      "CreateNotification",
      { provider: "slack" },
    );
    const next = mockNext({});

    await interceptor(next)(req as never);

    expect(mockSetupAnalytics).toHaveBeenCalledWith({
      userId: "api_42",
      workspaceId: "42",
      workspaceName: "test-ws",
      plan: "free",
      source: "api",
      client: "other",
      profileProperties: { kind: "api" },
      location: "1.2.3.4",
      userAgent: "test-agent",
    });

    // Flush the .then() chain
    await flush();

    expect(mockTrack).toHaveBeenCalledWith({
      ...Events.CreateNotification,
      provider: "slack",
    });
  });
});

describe("RPC_EVENT_MAP", () => {
  test("all mapped events reference valid Events entries", () => {
    const validEventNames = new Set(
      Object.values(Events).map((e) => e.name),
    ) as Set<string>;

    for (const [_key, mapping] of Object.entries(RPC_EVENT_MAP)) {
      expect(validEventNames.has(mapping.event.name)).toBe(true);
      expect(mapping.event.channel).toBeDefined();
    }
  });

  // Derived from the service definition rather than a hand-written list, so a
  // newly added Create*/Update*/Delete* RPC fails here instead of silently
  // going untracked — which is how ICMP was missed.
  test("every mutating MonitorService RPC is tracked", () => {
    const mutating = Object.values(MonitorService.method)
      .map((m) => m.name)
      .filter((name) => /^(Create|Update|Delete)/.test(name));

    expect(mutating.length).toBeGreaterThan(0);

    const untracked = mutating.filter(
      (name) =>
        !(`openstatus.monitor.v1.MonitorService/${name}` in RPC_EVENT_MAP),
    );

    expect(untracked).toEqual([]);
  });

  test("gRPC monitor mutations are tracked like the other monitor types", () => {
    const create =
      RPC_EVENT_MAP["openstatus.monitor.v1.MonitorService/CreateGRPCMonitor"];
    const update =
      RPC_EVENT_MAP["openstatus.monitor.v1.MonitorService/UpdateGRPCMonitor"];

    expect(create?.event).toEqual(Events.CreateMonitor);
    expect(update?.event).toEqual(Events.UpdateMonitor);
    expect(create?.eventProps).toEqual(
      RPC_EVENT_MAP["openstatus.monitor.v1.MonitorService/CreateDNSMonitor"]
        ?.eventProps,
    );
  });

  test("ICMP monitor mutations are tracked like the other monitor types", () => {
    const create =
      RPC_EVENT_MAP["openstatus.monitor.v1.MonitorService/CreateICMPMonitor"];
    const update =
      RPC_EVENT_MAP["openstatus.monitor.v1.MonitorService/UpdateICMPMonitor"];

    expect(create?.event).toEqual(Events.CreateMonitor);
    expect(update?.event).toEqual(Events.UpdateMonitor);
    // Same props as the sibling create entries.
    expect(create?.eventProps).toEqual(
      RPC_EVENT_MAP["openstatus.monitor.v1.MonitorService/CreateDNSMonitor"]
        ?.eventProps,
    );
  });
});

describe("IncidentService tracking", () => {
  beforeEach(() => {
    mockSetupAnalytics.mockClear();
    mockTrack.mockClear();
  });

  test("every mutating IncidentService RPC except unlink is tracked", () => {
    const mutating = Object.values(IncidentService.method)
      .map((m) => m.name)
      .filter((name) => !/^(Get|List)/.test(name));
    const untracked = mutating.filter(
      (name) =>
        !(`openstatus.incident.v1.IncidentService/${name}` in RPC_EVENT_MAP),
    );
    expect(untracked).toEqual(["UnlinkStatusReport"]);
  });

  test("declare carries the source and a readable severity", async () => {
    const interceptor = trackingInterceptor();
    const req = createMockRequest(
      "openstatus.incident.v1.IncidentService",
      "DeclareIncident",
      create(DeclareIncidentRequestSchema, {
        title: "API down",
        severity: IncidentSeverity.CRITICAL,
      }),
    );
    await interceptor(mockNext({}))(req as never);
    await Promise.resolve();
    expect(mockTrack).toHaveBeenCalledWith({
      ...Events.DeclareManagedIncident,
      source: "api",
      severity: "critical",
    });
  });

  test("a status change carries the target status", async () => {
    const interceptor = trackingInterceptor();
    const req = createMockRequest(
      "openstatus.incident.v1.IncidentService",
      "SetIncidentStatus",
      create(SetIncidentStatusRequestSchema, {
        id: "1",
        status: IncidentStatus.RESOLVED,
      }),
    );
    await interceptor(mockNext({}))(req as never);
    await Promise.resolve();
    expect(mockTrack).toHaveBeenCalledWith({
      ...Events.ChangeManagedIncidentStatus,
      source: "api",
      status: "resolved",
    });
  });
});
