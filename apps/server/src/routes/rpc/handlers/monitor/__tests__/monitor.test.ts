import { and, db, eq, inArray } from "@openstatus/db";
import {
  auditLog,
  environmentVariable,
  monitor,
  pageComponent,
  privateLocation,
  privateLocationToMonitors,
  workspace,
} from "@openstatus/db/src/schema";
import { monitorRun } from "@openstatus/db/src/schema/monitor_run/monitor_run";
import { monitorStatusTable } from "@openstatus/db/src/schema/monitor_status/monitor_status";
import { createTestWorkspace } from "@openstatus/db/src/test/factories";
import {
  createMonitor,
  createWorkspace,
} from "@openstatus/db/src/test/factories";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "vitest";

import { app } from "../../../../../index";

/**
 * Helper to make ConnectRPC requests using the Connect protocol (JSON).
 * Connect uses POST with JSON body at /rpc/<service>/<method>
 */
async function connectRequest(
  method: string,
  body: Record<string, unknown> = {},
  headers: Record<string, string> = {},
) {
  return app.request(`/rpc/openstatus.monitor.v1.MonitorService/${method}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

const TEST_PREFIX = "rpc-monitor-test";
let FREE_PLAN_KEY: string;
let testHttpMonitorId: number;
let testTcpMonitorId: number;
let testDnsMonitorId: number;
let testIcmpMonitorId: number;
let testGrpcMonitorId: number;
let testMonitorToDeleteId: number;
let testMonitorWithStatusId: number;

type TinybirdMockData = {
  httpListBiweekly: unknown[];
  httpGetBiweekly: unknown[];
};

type TinybirdMockCalls = {
  httpListBiweekly: unknown[];
  httpGetBiweekly: unknown[];
};

function getTinybirdMocks() {
  return {
    data: (
      globalThis as typeof globalThis & {
        __tinybirdMockData: TinybirdMockData;
      }
    ).__tinybirdMockData,
    calls: (
      globalThis as typeof globalThis & {
        __tinybirdMockCalls: TinybirdMockCalls;
      }
    ).__tinybirdMockCalls,
  };
}

function responseLog(overrides: Record<string, unknown> = {}) {
  return {
    id: "log_1",
    latency: 123,
    statusCode: 503,
    monitorId: String(testHttpMonitorId),
    requestStatus: "error",
    region: "iad",
    cronTimestamp: 1777667323000,
    trigger: "api",
    timestamp: 1777667323740,
    timing: {
      dns: 1,
      connect: 2,
      tls: 3,
      ttfb: 4,
      transfer: 5,
    },
    ...overrides,
  };
}

beforeEach(() => {
  const { data, calls } = getTinybirdMocks();
  data.httpListBiweekly = [];
  data.httpGetBiweekly = [];
  calls.httpListBiweekly = [];
  calls.httpGetBiweekly = [];
});

// A second, free-plan workspace: used both for cross-workspace isolation
// assertions and for the plan-limit rejections. Private to this suite because
// sibling suites assert the seeded free workspace owns nothing.
let OTHER_WORKSPACE_ID: number;

beforeAll(async () => {
  OTHER_WORKSPACE_ID = (await createTestWorkspace({ plan: "free" })).workspace
    .id;
  FREE_PLAN_KEY = String(OTHER_WORKSPACE_ID);
  // Clean up any existing test data
  await db.delete(monitor).where(eq(monitor.name, `${TEST_PREFIX}-http`));
  await db.delete(monitor).where(eq(monitor.name, `${TEST_PREFIX}-tcp`));
  await db.delete(monitor).where(eq(monitor.name, `${TEST_PREFIX}-dns`));
  await db.delete(monitor).where(eq(monitor.name, `${TEST_PREFIX}-icmp`));
  await db.delete(monitor).where(eq(monitor.name, `${TEST_PREFIX}-to-delete`));
  await db
    .delete(monitor)
    .where(eq(monitor.name, `${TEST_PREFIX}-with-status`));

  // Create test HTTP monitor
  const httpMon = await db
    .insert(monitor)
    .values({
      workspaceId: 1,
      name: `${TEST_PREFIX}-http`,
      url: "https://example.com",
      periodicity: "1m",
      active: true,
      regions: "ams",
      jobType: "http",
      method: "GET",
      timeout: 30000,
      headers: JSON.stringify([{ key: "X-Test", value: "test-value" }]),
      assertions: JSON.stringify([
        { type: "status", compare: "eq", target: 200 },
        { type: "textBody", compare: "contains", target: "success" },
        {
          type: "header",
          compare: "eq",
          target: "application/json",
          key: "content-type",
        },
      ]),
    })
    .returning()
    .get();
  testHttpMonitorId = httpMon.id;

  // Create test TCP monitor
  const tcpMon = await db
    .insert(monitor)
    .values({
      workspaceId: 1,
      name: `${TEST_PREFIX}-tcp`,
      url: "tcp://example.com:443",
      periodicity: "5m",
      active: true,
      regions: "ams",
      jobType: "tcp",
      timeout: 10000,
    })
    .returning()
    .get();
  testTcpMonitorId = tcpMon.id;

  // Create test DNS monitor
  const dnsMon = await db
    .insert(monitor)
    .values({
      workspaceId: 1,
      name: `${TEST_PREFIX}-dns`,
      url: "example.com",
      periodicity: "10m",
      active: true,
      regions: "ams",
      jobType: "dns",
      timeout: 5000,
      assertions: JSON.stringify([
        { type: "dnsRecord", compare: "eq", target: "93.184.216.34", key: "A" },
      ]),
    })
    .returning()
    .get();
  testDnsMonitorId = dnsMon.id;

  // Create test ICMP monitor
  const icmpMon = await db
    .insert(monitor)
    .values({
      workspaceId: 1,
      name: `${TEST_PREFIX}-icmp`,
      url: "1.1.1.1",
      periodicity: "10m",
      active: true,
      regions: "ams",
      jobType: "icmp",
      timeout: 5000,
    })
    .returning()
    .get();
  testIcmpMonitorId = icmpMon.id;

  const grpcMon = await db
    .insert(monitor)
    .values({
      workspaceId: 1,
      name: `${TEST_PREFIX}-grpc`,
      url: "api.example.com:443",
      periodicity: "10m",
      active: true,
      regions: "ams",
      jobType: "grpc",
      timeout: 5000,
      grpcService: "checkout.v1.CheckoutService",
      grpcTls: "tls",
    })
    .returning()
    .get();
  testGrpcMonitorId = grpcMon.id;

  // Create monitor to be deleted
  const deleteMon = await db
    .insert(monitor)
    .values({
      workspaceId: 1,
      name: `${TEST_PREFIX}-to-delete`,
      url: "https://to-delete.example.com",
      periodicity: "1m",
      active: true,
      regions: "ams",
      jobType: "http",
    })
    .returning()
    .get();
  testMonitorToDeleteId = deleteMon.id;

  // Create monitor with status entries for GetMonitorStatus tests
  const statusMon = await db
    .insert(monitor)
    .values({
      workspaceId: 1,
      name: `${TEST_PREFIX}-with-status`,
      url: "https://with-status.example.com",
      periodicity: "1m",
      active: true,
      regions: "ams,iad,fra",
      jobType: "http",
    })
    .returning()
    .get();
  testMonitorWithStatusId = statusMon.id;

  // Create status entries for the monitor
  await db.insert(monitorStatusTable).values([
    { monitorId: statusMon.id, region: "ams", status: "active" },
    { monitorId: statusMon.id, region: "iad", status: "error" },
    { monitorId: statusMon.id, region: "fra", status: "degraded" },
    // Add a stale region entry that is not in the monitor's configured regions
    { monitorId: statusMon.id, region: "lhr", status: "active" },
  ]);
});

afterAll(async () => {
  // Clean up monitor status entries first (due to foreign key)
  await db
    .delete(monitorStatusTable)
    .where(eq(monitorStatusTable.monitorId, testMonitorWithStatusId));
  // Clean up test data
  await db.delete(monitor).where(eq(monitor.name, `${TEST_PREFIX}-http`));
  await db.delete(monitor).where(eq(monitor.name, `${TEST_PREFIX}-tcp`));
  await db.delete(monitor).where(eq(monitor.name, `${TEST_PREFIX}-dns`));
  await db.delete(monitor).where(eq(monitor.name, `${TEST_PREFIX}-icmp`));
  await db.delete(monitor).where(eq(monitor.name, `${TEST_PREFIX}-to-delete`));
  await db
    .delete(monitor)
    .where(eq(monitor.name, `${TEST_PREFIX}-with-status`));
});

describe("MonitorService.ListMonitors", () => {
  test("returns monitors for authenticated workspace", async () => {
    const res = await connectRequest(
      "ListMonitors",
      {},
      {
        "x-openstatus-key": "1",
      },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("httpMonitors");
    expect(data).toHaveProperty("tcpMonitors");
    expect(data).toHaveProperty("dnsMonitors");
    expect(Array.isArray(data.httpMonitors)).toBe(true);
    expect(Array.isArray(data.tcpMonitors)).toBe(true);
    expect(Array.isArray(data.dnsMonitors)).toBe(true);
  });

  test("returns HTTP monitors with correct structure", async () => {
    const res = await connectRequest(
      "ListMonitors",
      { limit: 100 }, // Request more to ensure we get our test monitors
      {
        "x-openstatus-key": "1",
      },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    // Proto3 may omit empty arrays
    const httpMonitors = data.httpMonitors || [];
    const httpMon = httpMonitors.find(
      (m: { id: string }) => m.id === String(testHttpMonitorId),
    );

    expect(httpMon).toBeDefined();
    expect(httpMon.url).toBe("https://example.com");
    expect(httpMon.periodicity).toBe("PERIODICITY_1M");
    expect(httpMon.method).toBe("HTTP_METHOD_GET");
    expect(httpMon.headers).toBeDefined();
    expect(httpMon.statusCodeAssertions).toBeDefined();
    expect(httpMon.bodyAssertions).toBeDefined();
    expect(httpMon.headerAssertions).toBeDefined();
  });

  test("returns TCP monitors with correct structure", async () => {
    const res = await connectRequest(
      "ListMonitors",
      { limit: 100 }, // Request more to ensure we get our test monitors
      {
        "x-openstatus-key": "1",
      },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    // Proto3 may omit empty arrays
    const tcpMonitors = data.tcpMonitors || [];
    const tcpMon = tcpMonitors.find(
      (m: { id: string }) => m.id === String(testTcpMonitorId),
    );

    expect(tcpMon).toBeDefined();
    expect(tcpMon.uri).toBe("tcp://example.com:443");
    expect(tcpMon.periodicity).toBe("PERIODICITY_5M");
  });

  test("returns DNS monitors with correct structure", async () => {
    const res = await connectRequest(
      "ListMonitors",
      { limit: 100 }, // Request more to ensure we get our test monitors
      {
        "x-openstatus-key": "1",
      },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    // Proto3 may omit empty arrays
    const dnsMonitors = data.dnsMonitors || [];
    const dnsMon = dnsMonitors.find(
      (m: { id: string }) => m.id === String(testDnsMonitorId),
    );

    expect(dnsMon).toBeDefined();
    expect(dnsMon.uri).toBe("example.com");
    expect(dnsMon.periodicity).toBe("PERIODICITY_10M");
    expect(dnsMon.recordAssertions).toBeDefined();
  });

  test("returns ICMP monitors with correct structure", async () => {
    const res = await connectRequest(
      "ListMonitors",
      { limit: 100 },
      {
        "x-openstatus-key": "1",
      },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    const icmpMonitors = data.icmpMonitors || [];
    const icmpMon = icmpMonitors.find(
      (m: { id: string }) => m.id === String(testIcmpMonitorId),
    );

    expect(icmpMon).toBeDefined();
    expect(icmpMon.uri).toBe("1.1.1.1");
    expect(icmpMon.periodicity).toBe("PERIODICITY_10M");
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("ListMonitors", {});

    expect(res.status).toBe(401);
  });

  test("respects limit parameter", async () => {
    const res = await connectRequest(
      "ListMonitors",
      { limit: 2 },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    // Proto3 may omit empty repeated fields from JSON output
    const totalMonitors =
      (data.httpMonitors?.length || 0) +
      (data.tcpMonitors?.length || 0) +
      (data.dnsMonitors?.length || 0) +
      (data.icmpMonitors?.length || 0);

    // Should return at most 2 monitors total
    expect(totalMonitors).toBeLessThanOrEqual(2);
  });

  test("returns totalSize for pagination", async () => {
    const res = await connectRequest(
      "ListMonitors",
      { limit: 1 },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    // Should have totalSize indicating total number of monitors
    expect(data).toHaveProperty("totalSize");
    expect(typeof data.totalSize).toBe("number");
  });

  test("uses offset for pagination", async () => {
    // Isolate in a dedicated workspace so concurrent monitor inserts/deletes
    // on the seeded workspace can't shift the pagination window mid-test.
    // Distinct createdAt values give the `desc(createdAt)` order a
    // deterministic sequence (it has no id tiebreaker).
    const ws = await createWorkspace();
    const key = String(ws.id);
    const now = Date.now();
    await createMonitor(ws.id, { createdAt: new Date(now - 1000) });
    await createMonitor(ws.id, { createdAt: new Date(now) });

    try {
      const res1 = await connectRequest(
        "ListMonitors",
        { limit: 1 },
        { "x-openstatus-key": key },
      );

      expect(res1.status).toBe(200);
      const data1 = await res1.json();
      expect(data1.totalSize).toBe(2);

      const res2 = await connectRequest(
        "ListMonitors",
        { limit: 1, offset: 1 },
        { "x-openstatus-key": key },
      );

      expect(res2.status).toBe(200);
      const data2 = await res2.json();

      // Proto3 may omit empty repeated fields from JSON output
      // The monitors from second page should be different from first page
      const firstPageIds = [
        ...(data1.httpMonitors || []).map((m: { id: string }) => m.id),
        ...(data1.tcpMonitors || []).map((m: { id: string }) => m.id),
        ...(data1.dnsMonitors || []).map((m: { id: string }) => m.id),
      ];
      const secondPageIds = [
        ...(data2.httpMonitors || []).map((m: { id: string }) => m.id),
        ...(data2.tcpMonitors || []).map((m: { id: string }) => m.id),
        ...(data2.dnsMonitors || []).map((m: { id: string }) => m.id),
      ];

      expect(firstPageIds).toHaveLength(1);
      expect(secondPageIds).toHaveLength(1);
      expect(firstPageIds[0]).not.toBe(secondPageIds[0]);
    } finally {
      await db.delete(monitor).where(eq(monitor.workspaceId, ws.id));
      await db.delete(workspace).where(eq(workspace.id, ws.id));
    }
  });

  test("only returns monitors for the authenticated workspace", async () => {
    // Create a monitor for workspace 2
    const otherWorkspaceMon = await db
      .insert(monitor)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        name: `${TEST_PREFIX}-other-workspace`,
        url: "https://other-workspace.example.com",
        periodicity: "1m",
        active: true,
        regions: "ams",
        jobType: "http",
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "ListMonitors",
        { limit: 100 },
        {
          "x-openstatus-key": "1",
        },
      );

      expect(res.status).toBe(200);

      const data = await res.json();
      // Proto3 may omit empty arrays
      const allMonitorIds = [
        ...(data.httpMonitors || []).map((m: { id: string }) => m.id),
        ...(data.tcpMonitors || []).map((m: { id: string }) => m.id),
        ...(data.dnsMonitors || []).map((m: { id: string }) => m.id),
      ];

      // Should not contain the other workspace's monitor
      expect(allMonitorIds).not.toContain(String(otherWorkspaceMon.id));
    } finally {
      await db.delete(monitor).where(eq(monitor.id, otherWorkspaceMon.id));
    }
  });
});

describe("MonitorService.DeleteMonitor", () => {
  test("successfully deletes existing monitor", async () => {
    const res = await connectRequest(
      "DeleteMonitor",
      { id: String(testMonitorToDeleteId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.success).toBe(true);

    // Verify the monitor was soft-deleted
    const deletedMon = await db
      .select()
      .from(monitor)
      .where(eq(monitor.id, testMonitorToDeleteId))
      .get();

    expect(deletedMon).toBeDefined();
    expect(deletedMon?.deletedAt).not.toBeNull();
    expect(deletedMon?.active).toBe(false);
  });

  test("returns 404 for non-existent monitor", async () => {
    const res = await connectRequest(
      "DeleteMonitor",
      { id: "99999" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("DeleteMonitor", { id: "1" });

    expect(res.status).toBe(401);
  });

  test("cannot delete monitor from another workspace", async () => {
    // Isolated workspace (fresh, unique id) so this never collides with seed
    // data or another suite mutating workspace 2 in parallel.
    const otherWorkspace = await createWorkspace();
    const otherWorkspaceMon = await createMonitor(otherWorkspace.id, {
      name: `${TEST_PREFIX}-delete-other-ws`,
      url: "https://other-ws-delete.example.com",
      periodicity: "1m",
      active: true,
      regions: "ams",
      jobType: "http",
    });

    try {
      // Try to delete with workspace 1's key
      const res = await connectRequest(
        "DeleteMonitor",
        { id: String(otherWorkspaceMon.id) },
        { "x-openstatus-key": "1" },
      );

      // Should return 404 (not found in this workspace)
      expect(res.status).toBe(404);

      // Verify the monitor still exists
      const stillExists = await db
        .select()
        .from(monitor)
        .where(eq(monitor.id, otherWorkspaceMon.id))
        .get();

      expect(stillExists).toBeDefined();
      expect(stillExists?.deletedAt).toBeNull();
    } finally {
      await db.delete(monitor).where(eq(monitor.id, otherWorkspaceMon.id));
      await db.delete(workspace).where(eq(workspace.id, otherWorkspace.id));
    }
  });

  test("clears privateLocationToMonitors join row", async () => {
    // Insert a private location and join it to a fresh monitor. The pre-
    // service implementation only stripped tag/notification/component
    // joins, leaving this row pointing at a tombstoned monitor — the
    // service-routed delete must clear it as well.
    const mon = await db
      .insert(monitor)
      .values({
        workspaceId: 1,
        name: `${TEST_PREFIX}-delete-with-private-location`,
        url: "https://pl.example.com",
        periodicity: "1m",
        active: true,
        regions: "ams",
        jobType: "http",
      })
      .returning()
      .get();

    const pl = await db
      .insert(privateLocation)
      .values({
        workspaceId: 1,
        name: `${TEST_PREFIX}-pl`,
        token: `${TEST_PREFIX}-pl-token-${mon.id}`,
      })
      .returning()
      .get();

    await db
      .insert(privateLocationToMonitors)
      .values({ privateLocationId: pl.id, monitorId: mon.id });

    try {
      const res = await connectRequest(
        "DeleteMonitor",
        { id: String(mon.id) },
        { "x-openstatus-key": "1" },
      );
      expect(res.status).toBe(200);

      const join = await db
        .select()
        .from(privateLocationToMonitors)
        .where(eq(privateLocationToMonitors.monitorId, mon.id))
        .get();
      expect(join).toBeUndefined();
    } finally {
      await db
        .delete(privateLocationToMonitors)
        .where(eq(privateLocationToMonitors.privateLocationId, pl.id));
      await db.delete(privateLocation).where(eq(privateLocation.id, pl.id));
      await db.delete(monitor).where(eq(monitor.id, mon.id));
    }
  });

  test("emits a monitor.delete audit row", async () => {
    const mon = await db
      .insert(monitor)
      .values({
        workspaceId: 1,
        name: `${TEST_PREFIX}-delete-audit`,
        url: "https://audit.example.com",
        periodicity: "1m",
        active: true,
        regions: "ams",
        jobType: "http",
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "DeleteMonitor",
        { id: String(mon.id) },
        { "x-openstatus-key": "1" },
      );
      expect(res.status).toBe(200);

      const row = await db
        .select()
        .from(auditLog)
        .where(
          and(
            eq(auditLog.workspaceId, 1),
            eq(auditLog.entityType, "monitor"),
            eq(auditLog.entityId, String(mon.id)),
            eq(auditLog.action, "monitor.delete"),
          ),
        )
        .get();
      expect(row).toBeDefined();
    } finally {
      await db
        .delete(auditLog)
        .where(
          and(
            eq(auditLog.entityType, "monitor"),
            eq(auditLog.entityId, String(mon.id)),
          ),
        );
      await db.delete(monitor).where(eq(monitor.id, mon.id));
    }
  });

  test("deleting a monitor removes its page components", async () => {
    // Create a monitor
    const mon = await db
      .insert(monitor)
      .values({
        workspaceId: 1,
        name: `${TEST_PREFIX}-delete-with-component`,
        url: "https://delete-component.example.com",
        periodicity: "1m",
        active: true,
        regions: "ams",
        jobType: "http",
      })
      .returning()
      .get();

    // Create a pageComponent referencing that monitor
    const component = await db
      .insert(pageComponent)
      .values({
        workspaceId: 1,
        pageId: 1,
        type: "monitor",
        monitorId: mon.id,
        name: `${TEST_PREFIX}-component`,
        order: 0,
      })
      .returning()
      .get();

    // Verify the component exists
    const beforeDelete = await db
      .select()
      .from(pageComponent)
      .where(eq(pageComponent.id, component.id))
      .get();
    expect(beforeDelete).toBeDefined();

    // Delete the monitor
    const res = await connectRequest(
      "DeleteMonitor",
      { id: String(mon.id) },
      { "x-openstatus-key": "1" },
    );
    expect(res.status).toBe(200);

    // Looked up by the monitor, not by the component's own id: the component
    // row is gone, so SQLite can hand its id to another suite's insert, while
    // the monitor is only soft-deleted and keeps its id.
    const afterDelete = await db
      .select()
      .from(pageComponent)
      .where(eq(pageComponent.monitorId, mon.id))
      .all();
    expect(afterDelete).toEqual([]);
  });
});

describe("MonitorService.CreateHTTPMonitor", () => {
  test("successfully creates HTTP monitor", async () => {
    const res = await connectRequest(
      "CreateHTTPMonitor",
      {
        monitor: {
          name: "test-create-http",
          url: "https://create-test.example.com",
          periodicity: "PERIODICITY_5M",
          method: "HTTP_METHOD_POST",
          timeout: "30000",
          followRedirects: true,
          headers: [{ key: "X-Custom", value: "test" }],
          statusCodeAssertions: [{ target: "200", comparator: 1 }],
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.monitor).toBeDefined();
    expect(data.monitor.url).toBe("https://create-test.example.com");
    expect(data.monitor.periodicity).toBe("PERIODICITY_5M");
    expect(data.monitor.method).toBe("HTTP_METHOD_POST");

    // Clean up
    if (data.monitor.id) {
      await db.delete(monitor).where(eq(monitor.id, Number(data.monitor.id)));
    }
  });

  test("returns error when monitor is missing", async () => {
    const res = await connectRequest(
      "CreateHTTPMonitor",
      {},
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("CreateHTTPMonitor", {
      monitor: { url: "https://test.example.com" },
    });

    expect(res.status).toBe(401);
  });
});

describe("MonitorService - templated HTTP url", () => {
  test("creates and updates a monitor whose url holds a placeholder", async () => {
    const res = await connectRequest(
      "CreateHTTPMonitor",
      {
        monitor: {
          name: `${TEST_PREFIX}-templated`,
          url: "https://{{HOST}}/x",
          periodicity: "PERIODICITY_10M",
          method: "HTTP_METHOD_GET",
        },
      },
      { "x-openstatus-key": "1" },
    );
    const data = await res.json();
    const id = data.monitor?.id ? Number(data.monitor.id) : undefined;

    try {
      expect(res.status).toBe(200);
      expect(data.monitor.url).toBe("https://{{HOST}}/x");

      const updated = await connectRequest(
        "UpdateHTTPMonitor",
        { id: String(id), monitor: { url: "{{BASE_URL}}/health?t={{T}}" } },
        { "x-openstatus-key": "1" },
      );
      expect(updated.status).toBe(200);
      const [stored] = await db
        .select({ url: monitor.url })
        .from(monitor)
        .where(eq(monitor.id, id ?? -1));
      expect(stored?.url).toBe("{{BASE_URL}}/health?t={{T}}");

      const garbage = await connectRequest(
        "UpdateHTTPMonitor",
        { id: String(id), monitor: { url: "{{ not a url" } },
        { "x-openstatus-key": "1" },
      );
      expect(garbage.status).toBe(400);
    } finally {
      if (id) await db.delete(monitor).where(eq(monitor.id, id));
    }
  });
});

describe("MonitorService.CreateTCPMonitor", () => {
  test("successfully creates TCP monitor", async () => {
    const res = await connectRequest(
      "CreateTCPMonitor",
      {
        monitor: {
          name: "test-create-tcp",
          uri: "tcp://create-tcp-test.example.com:8080",
          periodicity: "PERIODICITY_10M",
          timeout: "15000",
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.monitor).toBeDefined();
    expect(data.monitor.uri).toBe("tcp://create-tcp-test.example.com:8080");
    expect(data.monitor.periodicity).toBe("PERIODICITY_10M");

    // Clean up
    if (data.monitor.id) {
      await db.delete(monitor).where(eq(monitor.id, Number(data.monitor.id)));
    }
  });

  test("returns error when monitor is missing", async () => {
    const res = await connectRequest(
      "CreateTCPMonitor",
      {},
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });
});

describe("MonitorService.CreateDNSMonitor", () => {
  test("successfully creates DNS monitor", async () => {
    const res = await connectRequest(
      "CreateDNSMonitor",
      {
        monitor: {
          name: "test-create-dns",
          uri: "create-dns-test.example.com",
          periodicity: "PERIODICITY_30M",
          timeout: "5000",
          recordAssertions: [{ record: "A", target: "1.2.3.4", comparator: 1 }],
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.monitor).toBeDefined();
    expect(data.monitor.uri).toBe("create-dns-test.example.com");
    expect(data.monitor.periodicity).toBe("PERIODICITY_30M");

    // Clean up
    if (data.monitor.id) {
      await db.delete(monitor).where(eq(monitor.id, Number(data.monitor.id)));
    }
  });

  test("returns error when monitor is missing", async () => {
    const res = await connectRequest(
      "CreateDNSMonitor",
      {},
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });
});

describe("MonitorService.CreateICMPMonitor", () => {
  test("successfully creates ICMP monitor", async () => {
    const res = await connectRequest(
      "CreateICMPMonitor",
      {
        monitor: {
          name: "test-create-icmp",
          uri: "8.8.8.8",
          periodicity: "PERIODICITY_5M",
          timeout: "5000",
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.monitor).toBeDefined();
    expect(data.monitor.uri).toBe("8.8.8.8");
    expect(data.monitor.periodicity).toBe("PERIODICITY_5M");

    // The row must carry the icmp job type so the cron dispatches a ping.
    const row = await db
      .select()
      .from(monitor)
      .where(eq(monitor.id, Number(data.monitor.id)))
      .get();
    expect(row?.jobType).toBe("icmp");

    // Clean up
    if (data.monitor.id) {
      await db.delete(monitor).where(eq(monitor.id, Number(data.monitor.id)));
    }
  });

  test("returns error when monitor is missing", async () => {
    const res = await connectRequest(
      "CreateICMPMonitor",
      {},
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });
});

describe("MonitorService.CreateGRPCMonitor", () => {
  test("successfully creates gRPC monitor", async () => {
    const res = await connectRequest(
      "CreateGRPCMonitor",
      {
        monitor: {
          name: "test-create-grpc",
          uri: "api.example.com:443",
          periodicity: "PERIODICITY_5M",
          timeout: "5000",
          service: "checkout.v1.CheckoutService",
          tlsMode: "GRPC_TLS_MODE_TLS_INSECURE",
          metadata: [{ key: "authorization", value: "Bearer token" }],
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.monitor).toBeDefined();
    expect(data.monitor.uri).toBe("api.example.com:443");
    expect(data.monitor.service).toBe("checkout.v1.CheckoutService");
    expect(data.monitor.tlsMode).toBe("GRPC_TLS_MODE_TLS_INSECURE");

    const row = await db
      .select()
      .from(monitor)
      .where(eq(monitor.id, Number(data.monitor.id)))
      .get();
    expect(row?.jobType).toBe("grpc");
    expect(row?.grpcService).toBe("checkout.v1.CheckoutService");
    expect(row?.grpcTls).toBe("tls_insecure");

    if (data.monitor.id) {
      await db.delete(monitor).where(eq(monitor.id, Number(data.monitor.id)));
    }
  });

  // The column default only applies on insert, and an omitted enum arrives as
  // UNSPECIFIED — it must resolve to verified TLS, not to plaintext.
  test("defaults the TLS mode to tls when omitted", async () => {
    const res = await connectRequest(
      "CreateGRPCMonitor",
      {
        monitor: {
          name: "test-create-grpc-default-tls",
          uri: "api.example.com:443",
          periodicity: "PERIODICITY_5M",
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    const row = await db
      .select()
      .from(monitor)
      .where(eq(monitor.id, Number(data.monitor.id)))
      .get();
    expect(row?.grpcTls).toBe("tls");

    if (data.monitor.id) {
      await db.delete(monitor).where(eq(monitor.id, Number(data.monitor.id)));
    }
  });

  test("rejects a target that is not host:port", async () => {
    const res = await connectRequest(
      "CreateGRPCMonitor",
      {
        monitor: {
          name: "test-create-grpc-bad-target",
          uri: "api.example.com",
          periodicity: "PERIODICITY_5M",
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });

  test("returns error when monitor is missing", async () => {
    const res = await connectRequest(
      "CreateGRPCMonitor",
      {},
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });
});

describe("MonitorService.UpdateHTTPMonitor", () => {
  test("successfully updates HTTP monitor with partial data", async () => {
    const res = await connectRequest(
      "UpdateHTTPMonitor",
      {
        id: String(testHttpMonitorId),
        monitor: {
          name: "updated-http-name",
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.monitor).toBeDefined();
    expect(data.monitor.name).toBe("updated-http-name");
    // Original URL should be preserved
    expect(data.monitor.url).toBe("https://example.com");

    // Restore original name
    await connectRequest(
      "UpdateHTTPMonitor",
      {
        id: String(testHttpMonitorId),
        monitor: {
          name: `${TEST_PREFIX}-http`,
        },
      },
      { "x-openstatus-key": "1" },
    );
  });

  test("successfully updates HTTP monitor URL", async () => {
    const res = await connectRequest(
      "UpdateHTTPMonitor",
      {
        id: String(testHttpMonitorId),
        monitor: {
          url: "https://updated-example.com",
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.monitor.url).toBe("https://updated-example.com");

    // Restore original URL
    await connectRequest(
      "UpdateHTTPMonitor",
      {
        id: String(testHttpMonitorId),
        monitor: {
          url: "https://example.com",
        },
      },
      { "x-openstatus-key": "1" },
    );
  });

  test("successfully updates HTTP method", async () => {
    const res = await connectRequest(
      "UpdateHTTPMonitor",
      {
        id: String(testHttpMonitorId),
        monitor: {
          method: "HTTP_METHOD_POST",
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.monitor.method).toBe("HTTP_METHOD_POST");

    // Restore original method
    await connectRequest(
      "UpdateHTTPMonitor",
      {
        id: String(testHttpMonitorId),
        monitor: {
          method: "HTTP_METHOD_GET",
        },
      },
      { "x-openstatus-key": "1" },
    );
  });

  test("returns current monitor when no monitor data provided", async () => {
    const res = await connectRequest(
      "UpdateHTTPMonitor",
      {
        id: String(testHttpMonitorId),
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.monitor).toBeDefined();
    expect(data.monitor.id).toBe(String(testHttpMonitorId));
  });

  test("returns 404 for non-existent monitor", async () => {
    const res = await connectRequest(
      "UpdateHTTPMonitor",
      {
        id: "99999",
        monitor: { name: "test" },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("returns error when trying to update TCP monitor as HTTP", async () => {
    const res = await connectRequest(
      "UpdateHTTPMonitor",
      {
        id: String(testTcpMonitorId),
        monitor: { name: "test" },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain("type mismatch");
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("UpdateHTTPMonitor", {
      id: String(testHttpMonitorId),
      monitor: { name: "test" },
    });

    expect(res.status).toBe(401);
  });

  test("partial update preserves active, public and description", async () => {
    const mon = await db
      .insert(monitor)
      .values({
        workspaceId: 1,
        name: `${TEST_PREFIX}-preserve`,
        url: "https://preserve.example.com",
        periodicity: "1m",
        active: true,
        public: true,
        description: "keep me",
        regions: "ams",
        jobType: "http",
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "UpdateHTTPMonitor",
        {
          id: String(mon.id),
          monitor: { name: `${TEST_PREFIX}-preserve-renamed` },
        },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.monitor.name).toBe(`${TEST_PREFIX}-preserve-renamed`);
      expect(data.monitor.active).toBe(true);
      expect(data.monitor.public).toBe(true);
      expect(data.monitor.description).toBe("keep me");
    } finally {
      await db.delete(monitor).where(eq(monitor.id, mon.id));
    }
  });

  test("update applies explicit false for active and public", async () => {
    const mon = await db
      .insert(monitor)
      .values({
        workspaceId: 1,
        name: `${TEST_PREFIX}-explicit-false`,
        url: "https://explicit-false.example.com",
        periodicity: "1m",
        active: true,
        public: true,
        description: "clear me",
        regions: "ams",
        jobType: "http",
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "UpdateHTTPMonitor",
        {
          id: String(mon.id),
          monitor: { active: false, public: false, description: "" },
        },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(200);

      const updated = await db
        .select()
        .from(monitor)
        .where(eq(monitor.id, mon.id))
        .get();

      expect(updated?.active).toBe(false);
      expect(updated?.public).toBe(false);
      expect(updated?.description).toBe("");
    } finally {
      await db.delete(monitor).where(eq(monitor.id, mon.id));
    }
  });
});

describe("MonitorService.UpdateTCPMonitor", () => {
  test("successfully updates TCP monitor with partial data", async () => {
    const res = await connectRequest(
      "UpdateTCPMonitor",
      {
        id: String(testTcpMonitorId),
        monitor: {
          name: "updated-tcp-name",
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.monitor).toBeDefined();
    expect(data.monitor.name).toBe("updated-tcp-name");
    // Original URI should be preserved
    expect(data.monitor.uri).toBe("tcp://example.com:443");

    // Restore original name
    await connectRequest(
      "UpdateTCPMonitor",
      {
        id: String(testTcpMonitorId),
        monitor: {
          name: `${TEST_PREFIX}-tcp`,
        },
      },
      { "x-openstatus-key": "1" },
    );
  });

  test("successfully updates TCP monitor URI", async () => {
    const res = await connectRequest(
      "UpdateTCPMonitor",
      {
        id: String(testTcpMonitorId),
        monitor: {
          uri: "tcp://updated-example.com:8080",
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.monitor.uri).toBe("tcp://updated-example.com:8080");

    // Restore original URI
    await connectRequest(
      "UpdateTCPMonitor",
      {
        id: String(testTcpMonitorId),
        monitor: {
          uri: "tcp://example.com:443",
        },
      },
      { "x-openstatus-key": "1" },
    );
  });

  test("returns current monitor when no monitor data provided", async () => {
    const res = await connectRequest(
      "UpdateTCPMonitor",
      {
        id: String(testTcpMonitorId),
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.monitor).toBeDefined();
    expect(data.monitor.id).toBe(String(testTcpMonitorId));
  });

  test("returns 404 for non-existent monitor", async () => {
    const res = await connectRequest(
      "UpdateTCPMonitor",
      {
        id: "99999",
        monitor: { name: "test" },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("returns error when trying to update HTTP monitor as TCP", async () => {
    const res = await connectRequest(
      "UpdateTCPMonitor",
      {
        id: String(testHttpMonitorId),
        monitor: { name: "test" },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain("type mismatch");
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("UpdateTCPMonitor", {
      id: String(testTcpMonitorId),
      monitor: { name: "test" },
    });

    expect(res.status).toBe(401);
  });
});

describe("MonitorService.UpdateDNSMonitor", () => {
  test("successfully updates DNS monitor with partial data", async () => {
    const res = await connectRequest(
      "UpdateDNSMonitor",
      {
        id: String(testDnsMonitorId),
        monitor: {
          name: "updated-dns-name",
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.monitor).toBeDefined();
    expect(data.monitor.name).toBe("updated-dns-name");
    // Original URI should be preserved
    expect(data.monitor.uri).toBe("example.com");

    // Restore original name
    await connectRequest(
      "UpdateDNSMonitor",
      {
        id: String(testDnsMonitorId),
        monitor: {
          name: `${TEST_PREFIX}-dns`,
        },
      },
      { "x-openstatus-key": "1" },
    );
  });

  test("successfully updates DNS monitor URI", async () => {
    const res = await connectRequest(
      "UpdateDNSMonitor",
      {
        id: String(testDnsMonitorId),
        monitor: {
          uri: "updated-example.com",
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.monitor.uri).toBe("updated-example.com");

    // Restore original URI
    await connectRequest(
      "UpdateDNSMonitor",
      {
        id: String(testDnsMonitorId),
        monitor: {
          uri: "example.com",
        },
      },
      { "x-openstatus-key": "1" },
    );
  });

  test("successfully updates DNS record assertions", async () => {
    const res = await connectRequest(
      "UpdateDNSMonitor",
      {
        id: String(testDnsMonitorId),
        monitor: {
          recordAssertions: [
            { record: "A", target: "1.2.3.4", comparator: 1 },
            { record: "AAAA", target: "2001:db8::1", comparator: 1 },
          ],
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.monitor.recordAssertions).toHaveLength(2);

    // Restore original assertions
    await connectRequest(
      "UpdateDNSMonitor",
      {
        id: String(testDnsMonitorId),
        monitor: {
          recordAssertions: [
            { record: "A", target: "93.184.216.34", comparator: 1 },
          ],
        },
      },
      { "x-openstatus-key": "1" },
    );
  });

  test("returns current monitor when no monitor data provided", async () => {
    const res = await connectRequest(
      "UpdateDNSMonitor",
      {
        id: String(testDnsMonitorId),
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.monitor).toBeDefined();
    expect(data.monitor.id).toBe(String(testDnsMonitorId));
  });

  test("returns 404 for non-existent monitor", async () => {
    const res = await connectRequest(
      "UpdateDNSMonitor",
      {
        id: "99999",
        monitor: { name: "test" },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("returns error when trying to update HTTP monitor as DNS", async () => {
    const res = await connectRequest(
      "UpdateDNSMonitor",
      {
        id: String(testHttpMonitorId),
        monitor: { name: "test" },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain("type mismatch");
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("UpdateDNSMonitor", {
      id: String(testDnsMonitorId),
      monitor: { name: "test" },
    });

    expect(res.status).toBe(401);
  });
});

describe("MonitorService.UpdateICMPMonitor", () => {
  test("successfully updates ICMP monitor with partial data", async () => {
    const res = await connectRequest(
      "UpdateICMPMonitor",
      {
        id: String(testIcmpMonitorId),
        monitor: {
          name: "updated-icmp-name",
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.monitor).toBeDefined();
    expect(data.monitor.name).toBe("updated-icmp-name");
    // Original URI should be preserved
    expect(data.monitor.uri).toBe("1.1.1.1");

    // Restore original name
    await connectRequest(
      "UpdateICMPMonitor",
      {
        id: String(testIcmpMonitorId),
        monitor: {
          name: `${TEST_PREFIX}-icmp`,
        },
      },
      { "x-openstatus-key": "1" },
    );
  });

  test("successfully updates ICMP monitor URI", async () => {
    const res = await connectRequest(
      "UpdateICMPMonitor",
      {
        id: String(testIcmpMonitorId),
        monitor: {
          uri: "9.9.9.9",
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.monitor.uri).toBe("9.9.9.9");

    // Restore original URI
    await connectRequest(
      "UpdateICMPMonitor",
      {
        id: String(testIcmpMonitorId),
        monitor: {
          uri: "1.1.1.1",
        },
      },
      { "x-openstatus-key": "1" },
    );
  });

  test("leaves active untouched when the patch omits it", async () => {
    const res = await connectRequest(
      "UpdateICMPMonitor",
      {
        id: String(testIcmpMonitorId),
        monitor: { name: `${TEST_PREFIX}-icmp` },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.monitor.active).toBe(true);
  });

  test("returns current monitor when no monitor data provided", async () => {
    const res = await connectRequest(
      "UpdateICMPMonitor",
      {
        id: String(testIcmpMonitorId),
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.monitor).toBeDefined();
    expect(data.monitor.id).toBe(String(testIcmpMonitorId));
  });

  test("returns 404 for non-existent monitor", async () => {
    const res = await connectRequest(
      "UpdateICMPMonitor",
      {
        id: "99999",
        monitor: { name: "test" },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("returns error when trying to update HTTP monitor as ICMP", async () => {
    const res = await connectRequest(
      "UpdateICMPMonitor",
      {
        id: String(testHttpMonitorId),
        monitor: { name: "test" },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain("type mismatch");
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("UpdateICMPMonitor", {
      id: String(testIcmpMonitorId),
      monitor: { name: "test" },
    });

    expect(res.status).toBe(401);
  });

  // This method is in SKIP_VALIDATION_METHODS, so protovalidate never sees the
  // patch — the bounds it would have applied are enforced in the handler, and
  // nothing downstream re-checks them.
  test("enforces the proto bounds the validation interceptor skips", async () => {
    for (const [field, monitor] of [
      ["retry above max", { retry: "11" }],
      ["negative retry", { retry: "-1" }],
      ["timeout above max", { timeout: "300001" }],
      ["degradedAt above max", { degradedAt: "300001" }],
      ["over-long description", { description: "d".repeat(1025) }],
      ["over-long name", { name: "n".repeat(257) }],
      ["over-long uri", { uri: "u".repeat(2049) }],
    ] as const) {
      const res = await connectRequest(
        "UpdateICMPMonitor",
        { id: String(testIcmpMonitorId), monitor },
        { "x-openstatus-key": "1" },
      );

      expect(res.status, field).toBe(400);
    }
  });

  test("leaves the stored monitor untouched when a patch is rejected", async () => {
    const before = await db
      .select()
      .from(monitor)
      .where(eq(monitor.id, testIcmpMonitorId))
      .get();

    const res = await connectRequest(
      "UpdateICMPMonitor",
      {
        id: String(testIcmpMonitorId),
        // A valid name alongside an out-of-range retry: the whole patch must be
        // refused, not partially applied.
        monitor: { name: "should-not-be-written", retry: "99" },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);

    const after = await db
      .select()
      .from(monitor)
      .where(eq(monitor.id, testIcmpMonitorId))
      .get();
    expect(after?.name).toBe(before?.name);
    expect(after?.retry).toBe(before?.retry);
  });

  test("still accepts values at the documented limits", async () => {
    const res = await connectRequest(
      "UpdateICMPMonitor",
      {
        id: String(testIcmpMonitorId),
        monitor: { retry: "10", timeout: "300000" },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    // Restore
    await connectRequest(
      "UpdateICMPMonitor",
      { id: String(testIcmpMonitorId), monitor: { timeout: "5000" } },
      { "x-openstatus-key": "1" },
    );
  });
});

describe("MonitorService.UpdateGRPCMonitor", () => {
  test("successfully updates gRPC monitor with partial data", async () => {
    const res = await connectRequest(
      "UpdateGRPCMonitor",
      {
        id: String(testGrpcMonitorId),
        monitor: { name: "updated-grpc-name" },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.monitor.name).toBe("updated-grpc-name");
    expect(data.monitor.uri).toBe("api.example.com:443");

    await connectRequest(
      "UpdateGRPCMonitor",
      {
        id: String(testGrpcMonitorId),
        monitor: { name: `${TEST_PREFIX}-grpc` },
      },
      { "x-openstatus-key": "1" },
    );
  });

  // `tlsMode` has explicit presence, so an omitted one means "leave as-is".
  // Resolving UNSPECIFIED to TLS here would silently break a plaintext monitor.
  test("leaves the TLS mode untouched when the patch omits it", async () => {
    await connectRequest(
      "UpdateGRPCMonitor",
      {
        id: String(testGrpcMonitorId),
        monitor: { tlsMode: "GRPC_TLS_MODE_PLAINTEXT" },
      },
      { "x-openstatus-key": "1" },
    );

    await connectRequest(
      "UpdateGRPCMonitor",
      {
        id: String(testGrpcMonitorId),
        monitor: { name: `${TEST_PREFIX}-grpc` },
      },
      { "x-openstatus-key": "1" },
    );

    const row = await db
      .select()
      .from(monitor)
      .where(eq(monitor.id, testGrpcMonitorId))
      .get();
    expect(row?.grpcTls).toBe("plaintext");

    await db
      .update(monitor)
      .set({ grpcTls: "tls" })
      .where(eq(monitor.id, testGrpcMonitorId));
  });

  // An empty service is a real value: it means "check overall server health".
  test("clears the service name when the patch sends an empty string", async () => {
    const res = await connectRequest(
      "UpdateGRPCMonitor",
      {
        id: String(testGrpcMonitorId),
        monitor: { service: "" },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const row = await db
      .select()
      .from(monitor)
      .where(eq(monitor.id, testGrpcMonitorId))
      .get();
    expect(row?.grpcService).toBe("");

    await db
      .update(monitor)
      .set({ grpcService: "checkout.v1.CheckoutService" })
      .where(eq(monitor.id, testGrpcMonitorId));
  });

  test("rejects a target that is not host:port", async () => {
    const res = await connectRequest(
      "UpdateGRPCMonitor",
      {
        id: String(testGrpcMonitorId),
        monitor: { uri: "api.example.com" },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });

  test("returns error for a monitor of another job type", async () => {
    const res = await connectRequest(
      "UpdateGRPCMonitor",
      {
        id: String(testIcmpMonitorId),
        monitor: { name: "nope" },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });
});

describe("MonitorService - private and internal URLs", () => {
  // Valid URIs, so protovalidate passes them through to the service guard.
  const BLOCKED = [
    "http://localhost:3000",
    "http://127.0.0.1/health",
    "http://192.168.1.10/",
    "http://169.254.169.254/latest/meta-data/",
  ];

  for (const url of BLOCKED) {
    test(`CreateHTTPMonitor rejects ${url}`, async () => {
      const res = await connectRequest(
        "CreateHTTPMonitor",
        {
          monitor: {
            name: `${TEST_PREFIX}-ssrf`,
            url,
            periodicity: "PERIODICITY_5M",
            method: "HTTP_METHOD_GET",
          },
        },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(400);

      const data = await res.json();
      expect(data.message).toContain("private or internal");

      const leaked = await db
        .select()
        .from(monitor)
        .where(and(eq(monitor.workspaceId, 1), eq(monitor.url, url)))
        .get();
      expect(leaked).toBeUndefined();
    });
  }

  test("UpdateHTTPMonitor rejects a private URL and leaves the stored one intact", async () => {
    const before = await db
      .select()
      .from(monitor)
      .where(eq(monitor.id, testHttpMonitorId))
      .get();

    const res = await connectRequest(
      "UpdateHTTPMonitor",
      {
        id: String(testHttpMonitorId),
        monitor: { url: "http://127.0.0.1:8080" },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);

    const data = await res.json();
    expect(data.message).toContain("private or internal");

    const after = await db
      .select()
      .from(monitor)
      .where(eq(monitor.id, testHttpMonitorId))
      .get();
    expect(after?.url).toBe(before?.url);
  });

  test("CreateTCPMonitor accepts a private target", async () => {
    const res = await connectRequest(
      "CreateTCPMonitor",
      {
        monitor: {
          name: `${TEST_PREFIX}-ssrf-tcp`,
          uri: "192.168.1.10:8080",
          periodicity: "PERIODICITY_10M",
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.monitor.uri).toBe("192.168.1.10:8080");

    if (data.monitor.id) {
      await db.delete(monitor).where(eq(monitor.id, Number(data.monitor.id)));
    }
  });
});

describe("MonitorService.TriggerMonitor", () => {
  test("returns 404 for non-existent monitor", async () => {
    const res = await connectRequest(
      "TriggerMonitor",
      { id: "99999" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("TriggerMonitor", { id: "1" });

    expect(res.status).toBe(401);
  });

  test("dispatches an ICMP monitor to the icmp checker endpoint", async () => {
    // A throwaway monitor: triggering records a monitorRun that references it,
    // and the suite's afterAll deletes monitors without clearing runs.
    const icmpMon = await createMonitor(1, {
      name: `${TEST_PREFIX}-icmp-trigger`,
      url: "1.1.1.1",
      jobType: "icmp",
      periodicity: "10m",
      active: true,
      regions: "ams",
    });

    // Scoped to this test so the surrounding suite keeps the real fetch.
    const realFetch = globalThis.fetch;
    const calls: { url: string; body: string }[] = [];
    globalThis.fetch = ((url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), body: String(init?.body ?? "") });
      return Promise.resolve(new Response(null, { status: 200 }));
    }) as typeof fetch;

    try {
      const res = await connectRequest(
        "TriggerMonitor",
        { id: String(icmpMon.id) },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(200);
      expect(calls.length).toBeGreaterThan(0);
      expect(calls[0].url).toContain("/checker/icmp?");
      expect(JSON.parse(calls[0].body)).toMatchObject({
        uri: "1.1.1.1",
        monitorId: String(icmpMon.id),
      });
    } finally {
      globalThis.fetch = realFetch;
      await db.delete(monitorRun).where(eq(monitorRun.monitorId, icmpMon.id));
      await db.delete(monitor).where(eq(monitor.id, icmpMon.id));
    }
  });
  test("succeeds when only some regions fail to dispatch", async () => {
    const mon = await createMonitor(1, {
      name: `${TEST_PREFIX}-partial-trigger`,
      url: "https://example.com",
      periodicity: "10m",
      active: true,
      regions: "ams,fra",
    });

    const realFetch = globalThis.fetch;
    const regions: string[] = [];
    globalThis.fetch = ((_url: string | URL | Request, init?: RequestInit) => {
      const region = new Headers(init?.headers).get("fly-prefer-region") ?? "";
      regions.push(region);
      return region === "fra"
        ? Promise.reject(new TypeError("network error"))
        : Promise.resolve(new Response(null, { status: 200 }));
    }) as typeof fetch;

    try {
      const res = await connectRequest(
        "TriggerMonitor",
        { id: String(mon.id) },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(200);
      expect(regions.sort()).toEqual(["ams", "fra"]);
    } finally {
      globalThis.fetch = realFetch;
      await db.delete(monitorRun).where(eq(monitorRun.monitorId, mon.id));
      await db.delete(monitor).where(eq(monitor.id, mon.id));
    }
  });

  test("returns Unavailable when no region could be reached", async () => {
    const mon = await createMonitor(1, {
      name: `${TEST_PREFIX}-failed-trigger`,
      url: "https://example.com",
      periodicity: "10m",
      active: true,
      regions: "ams,fra",
    });

    const realFetch = globalThis.fetch;
    globalThis.fetch = (() =>
      Promise.reject(new TypeError("network error"))) as typeof fetch;

    try {
      const res = await connectRequest(
        "TriggerMonitor",
        { id: String(mon.id) },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(503);
      expect(res.headers.get("error-reason")).toBe("MONITOR_TRIGGER_FAILED");
    } finally {
      globalThis.fetch = realFetch;
      await db.delete(monitorRun).where(eq(monitorRun.monitorId, mon.id));
      await db.delete(monitor).where(eq(monitor.id, mon.id));
    }
  });

  test("returns Unavailable when proxy/checker returns non-2xx for all regions", async () => {
    const mon = await createMonitor(1, {
      name: `${TEST_PREFIX}-502-trigger`,
      url: "https://example.com",
      periodicity: "10m",
      active: true,
      regions: "gcp_me-central1",
    });

    const realFetch = globalThis.fetch;
    const headersSeen: string[] = [];
    globalThis.fetch = ((_url: string | URL | Request, init?: RequestInit) => {
      headersSeen.push(new Headers(init?.headers).get("gcp-region") ?? "");
      return Promise.resolve(
        new Response(JSON.stringify({ error: "unknown region" }), {
          status: 502,
          headers: { "Content-Type": "application/json" },
        }),
      );
    }) as typeof fetch;

    try {
      const res = await connectRequest(
        "TriggerMonitor",
        { id: String(mon.id) },
        { "x-openstatus-key": "1" },
      );

      expect(headersSeen).toEqual(["me-central1"]);
      expect(res.status).toBe(503);
      expect(res.headers.get("error-reason")).toBe("MONITOR_TRIGGER_FAILED");
    } finally {
      globalThis.fetch = realFetch;
      await db.delete(monitorRun).where(eq(monitorRun.monitorId, mon.id));
      await db.delete(monitor).where(eq(monitor.id, mon.id));
    }
  });
});

describe("MonitorService.TriggerMonitor with environment variables", () => {
  const KEY_PREFIX = "RPC_TRIGGER_TEST_";

  afterAll(async () => {
    await db
      .delete(environmentVariable)
      .where(
        and(
          eq(environmentVariable.workspaceId, 1),
          inArray(environmentVariable.key, [
            `${KEY_PREFIX}HOST`,
            `${KEY_PREFIX}TOKEN`,
            `${KEY_PREFIX}PRIVATE`,
          ]),
        ),
      );
  });

  test("dispatches the url, header values and body resolved", async () => {
    await db.insert(environmentVariable).values([
      { workspaceId: 1, key: `${KEY_PREFIX}HOST`, value: "api.example.com" },
      { workspaceId: 1, key: `${KEY_PREFIX}TOKEN`, value: "t0ken" },
    ]);
    const mon = await createMonitor(1, {
      name: `${TEST_PREFIX}-variables-trigger`,
      url: `https://{{${KEY_PREFIX}HOST}}/health`,
      method: "POST",
      headers: JSON.stringify([
        { key: "Authorization", value: `Bearer {{${KEY_PREFIX}TOKEN}}` },
      ]),
      body: `{"token":"{{${KEY_PREFIX}TOKEN}}","x":"{{${KEY_PREFIX}MISSING}}"}`,
      periodicity: "10m",
      active: true,
      regions: "ams",
    });

    const realFetch = globalThis.fetch;
    const bodies: string[] = [];
    globalThis.fetch = ((_url: string | URL | Request, init?: RequestInit) => {
      bodies.push(String(init?.body ?? ""));
      return Promise.resolve(new Response(null, { status: 200 }));
    }) as typeof fetch;

    try {
      const res = await connectRequest(
        "TriggerMonitor",
        { id: String(mon.id) },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(200);
      expect(bodies).toHaveLength(1);
      expect(JSON.parse(bodies[0])).toMatchObject({
        url: "https://api.example.com/health",
        headers: [{ key: "Authorization", value: "Bearer t0ken" }],
        body: `{"token":"t0ken","x":"{{${KEY_PREFIX}MISSING}}"}`,
      });
      const [stored] = await db
        .select({ url: monitor.url })
        .from(monitor)
        .where(eq(monitor.id, mon.id));
      expect(stored?.url).toBe(`https://{{${KEY_PREFIX}HOST}}/health`);
    } finally {
      globalThis.fetch = realFetch;
      await db.delete(monitorRun).where(eq(monitorRun.monitorId, mon.id));
      await db.delete(monitor).where(eq(monitor.id, mon.id));
    }
  });

  test("dispatches a url whose value points at a private address as written", async () => {
    await db
      .insert(environmentVariable)
      .values([
        { workspaceId: 1, key: `${KEY_PREFIX}PRIVATE`, value: "127.0.0.1" },
      ]);
    const mon = await createMonitor(1, {
      name: `${TEST_PREFIX}-variables-trigger-private`,
      url: `http://{{${KEY_PREFIX}PRIVATE}}/admin`,
      body: `{{${KEY_PREFIX}PRIVATE}}`,
      periodicity: "10m",
      active: true,
      regions: "ams",
    });

    const realFetch = globalThis.fetch;
    const bodies: string[] = [];
    globalThis.fetch = ((_url: string | URL | Request, init?: RequestInit) => {
      bodies.push(String(init?.body ?? ""));
      return Promise.resolve(new Response(null, { status: 200 }));
    }) as typeof fetch;

    try {
      const res = await connectRequest(
        "TriggerMonitor",
        { id: String(mon.id) },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(200);
      expect(bodies).toHaveLength(1);
      expect(JSON.parse(bodies[0])).toMatchObject({
        url: `http://{{${KEY_PREFIX}PRIVATE}}/admin`,
        body: "127.0.0.1",
      });
    } finally {
      globalThis.fetch = realFetch;
      await db.delete(monitorRun).where(eq(monitorRun.monitorId, mon.id));
      await db.delete(monitor).where(eq(monitor.id, mon.id));
    }
  });
});

// HTTP, TCP and DNS updates skip the validation interceptor like ICMP and gRPC,
// so the same bounds must be enforced in their handlers.
describe("MonitorService - update bounds (HTTP, TCP, DNS)", () => {
  const cases = [
    {
      method: "UpdateHTTPMonitor",
      id: () => testHttpMonitorId,
      target: "url",
    },
    {
      method: "UpdateTCPMonitor",
      id: () => testTcpMonitorId,
      target: "uri",
    },
    {
      method: "UpdateDNSMonitor",
      id: () => testDnsMonitorId,
      target: "uri",
    },
  ] as const;

  for (const { method, id, target } of cases) {
    test(`${method} rejects out-of-bounds patches`, async () => {
      for (const monitor of [
        { retry: "1000000" },
        { retry: "11" },
        { name: "n".repeat(257) },
        { description: "d".repeat(1025) },
        { [target]: "u".repeat(2049) },
      ]) {
        const res = await connectRequest(
          method,
          { id: String(id()), monitor },
          { "x-openstatus-key": "1" },
        );

        expect(res.status).toBe(400);
      }
    });

    test(`${method} leaves the stored monitor untouched on rejection`, async () => {
      const before = await db
        .select()
        .from(monitor)
        .where(eq(monitor.id, id()))
        .get();

      const res = await connectRequest(
        method,
        {
          id: String(id()),
          monitor: { name: "should-not-be-written", retry: "1000000" },
        },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(400);

      const after = await db
        .select()
        .from(monitor)
        .where(eq(monitor.id, id()))
        .get();
      expect(after?.name).toBe(before?.name);
      expect(after?.retry).toBe(before?.retry);
    });
  }
});

// `Number("0x10")` is 16 and `Number("1e3")` is 1000: a loosely parsed id
// silently targets another row instead of failing.
describe("MonitorService - strict id parsing", () => {
  const looseIds = (id: number) => [
    `0x${id.toString(16)}`,
    `${id}.0`,
    `${id}abc`,
    `+${id}`,
    "",
  ];

  test("DeleteMonitor rejects non-decimal ids without deleting", async () => {
    const mon = await createMonitor(1, {
      name: `${TEST_PREFIX}-strict-id`,
      url: "https://example.com",
      periodicity: "10m",
      active: true,
      regions: "ams",
    });

    try {
      for (const id of looseIds(mon.id)) {
        const res = await connectRequest(
          "DeleteMonitor",
          { id },
          { "x-openstatus-key": "1" },
        );
        expect(res.status).toBe(400);
      }

      const row = await db
        .select()
        .from(monitor)
        .where(eq(monitor.id, mon.id))
        .get();
      expect(row?.deletedAt).toBeNull();
    } finally {
      await db.delete(monitor).where(eq(monitor.id, mon.id));
    }
  });

  test("GetMonitor and UpdateHTTPMonitor reject non-decimal ids", async () => {
    for (const id of looseIds(testHttpMonitorId).filter((id) => id !== "")) {
      const get = await connectRequest(
        "GetMonitor",
        { id },
        { "x-openstatus-key": "1" },
      );
      expect(get.status).toBe(400);
      expect(get.headers.get("error-reason")).toBe("MONITOR_ID_INVALID");

      const update = await connectRequest(
        "UpdateHTTPMonitor",
        { id, monitor: { name: "should-not-be-written" } },
        { "x-openstatus-key": "1" },
      );
      expect(update.status).toBe(400);
    }
  });

  test("an id with CR/LF is InvalidArgument, not Internal", async () => {
    const res = await connectRequest(
      "GetMonitor",
      { id: `${testHttpMonitorId}\r\nx-injected: 1` },
      { "x-openstatus-key": "1" },
    );
    expect(res.status).toBe(400);
    expect(res.headers.get("error-reason")).toBe("MONITOR_ID_INVALID");
  });

  test("still accepts a plain decimal id", async () => {
    const res = await connectRequest(
      "GetMonitor",
      { id: String(testHttpMonitorId) },
      { "x-openstatus-key": "1" },
    );
    expect(res.status).toBe(200);
  });
});

describe("MonitorService - Authentication", () => {
  test("invalid API key returns 401", async () => {
    const res = await connectRequest(
      "ListMonitors",
      {},
      {
        "x-openstatus-key": "invalid-key",
      },
    );

    expect(res.status).toBe(401);
  });
});

describe("MonitorService - Validation", () => {
  test("returns error when name is missing for HTTP monitor", async () => {
    const res = await connectRequest(
      "CreateHTTPMonitor",
      {
        monitor: {
          url: "https://test.example.com",
          periodicity: "PERIODICITY_5M",
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain("name");
  });

  test("returns error when name is empty for HTTP monitor", async () => {
    const res = await connectRequest(
      "CreateHTTPMonitor",
      {
        monitor: {
          name: "",
          url: "https://test.example.com",
          periodicity: "PERIODICITY_5M",
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain("name");
  });

  test("returns error when URL is missing for HTTP monitor", async () => {
    const res = await connectRequest(
      "CreateHTTPMonitor",
      {
        monitor: {
          name: "test-monitor",
          periodicity: "PERIODICITY_5M",
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    // protovalidate uses lowercase "url" in the error message
    expect(data.message.toLowerCase()).toContain("url");
  });

  test("returns error when URI is missing for TCP monitor", async () => {
    const res = await connectRequest(
      "CreateTCPMonitor",
      {
        monitor: {
          name: "test-tcp-monitor",
          periodicity: "PERIODICITY_5M",
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    // protovalidate uses lowercase "uri" in the error message
    expect(data.message.toLowerCase()).toContain("uri");
  });

  test("returns error when URI is missing for DNS monitor", async () => {
    const res = await connectRequest(
      "CreateDNSMonitor",
      {
        monitor: {
          name: "test-dns-monitor",
          periodicity: "PERIODICITY_5M",
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    // protovalidate uses lowercase "uri" in the error message
    expect(data.message.toLowerCase()).toContain("uri");
  });

  test("invalid region strings are filtered out", async () => {
    const res = await connectRequest(
      "CreateHTTPMonitor",
      {
        monitor: {
          name: "test-invalid-regions",
          url: "https://test.example.com",
          periodicity: "PERIODICITY_5M",
          method: "HTTP_METHOD_GET",
          regions: ["invalid-region", "another-invalid"],
        },
      },
      { "x-openstatus-key": "1" },
    );

    // Invalid region strings are parsed as UNSPECIFIED and filtered out
    // Monitor is created with empty regions
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.monitor).toBeDefined();
    // Proto3 may omit empty arrays
    expect(data.monitor.regions || []).toEqual([]);

    // Clean up
    if (data.monitor.id) {
      await db.delete(monitor).where(eq(monitor.id, Number(data.monitor.id)));
    }
  });

  test("accepts valid regions", async () => {
    const res = await connectRequest(
      "CreateHTTPMonitor",
      {
        monitor: {
          name: "test-valid-regions",
          url: "https://test-valid-regions.example.com",
          periodicity: "PERIODICITY_5M",
          method: "HTTP_METHOD_GET",
          regions: ["REGION_FLY_AMS", "REGION_FLY_IAD", "REGION_FLY_SIN"],
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.monitor).toBeDefined();
    expect(data.monitor.regions).toEqual([
      "REGION_FLY_AMS",
      "REGION_FLY_IAD",
      "REGION_FLY_SIN",
    ]);

    // Clean up
    if (data.monitor.id) {
      await db.delete(monitor).where(eq(monitor.id, Number(data.monitor.id)));
    }
  });
});

describe("MonitorService - Assertions Round-trip", () => {
  test("HTTP assertions are correctly stored and retrieved", async () => {
    const createRes = await connectRequest(
      "CreateHTTPMonitor",
      {
        monitor: {
          name: "test-assertions-roundtrip",
          url: "https://test-assertions.example.com",
          periodicity: "PERIODICITY_5M",
          method: "HTTP_METHOD_GET",
          statusCodeAssertions: [
            { target: "200", comparator: 1 },
            { target: "201", comparator: 1 },
          ],
          bodyAssertions: [{ target: "success", comparator: 3 }],
          headerAssertions: [
            { key: "content-type", target: "application/json", comparator: 1 },
          ],
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(createRes.status).toBe(200);
    const createData = await createRes.json();
    const monitorId = createData.monitor.id;

    try {
      // List monitors to verify assertions are retrieved correctly
      const listRes = await connectRequest(
        "ListMonitors",
        { limit: 100 },
        { "x-openstatus-key": "1" },
      );

      expect(listRes.status).toBe(200);
      const listData = await listRes.json();

      // Proto3 may omit empty arrays
      const httpMonitors = listData.httpMonitors || [];
      const foundMonitor = httpMonitors.find(
        (m: { id: string }) => m.id === monitorId,
      );

      expect(foundMonitor).toBeDefined();
      expect(foundMonitor.statusCodeAssertions).toHaveLength(2);
      expect(foundMonitor.bodyAssertions).toHaveLength(1);
      expect(foundMonitor.headerAssertions).toHaveLength(1);
      expect(foundMonitor.headerAssertions[0].key).toBe("content-type");
    } finally {
      // Clean up
      await db.delete(monitor).where(eq(monitor.id, Number(monitorId)));
    }
  });

  test("DNS record assertions are correctly stored and retrieved", async () => {
    const createRes = await connectRequest(
      "CreateDNSMonitor",
      {
        monitor: {
          name: "test-dns-assertions",
          uri: "test-dns-assertions.example.com",
          periodicity: "PERIODICITY_5M",
          recordAssertions: [
            { record: "A", target: "93.184.216.34", comparator: 1 },
            { record: "AAAA", target: "2606:2800:220:1::", comparator: 1 },
          ],
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(createRes.status).toBe(200);
    const createData = await createRes.json();
    const monitorId = createData.monitor.id;

    try {
      const listRes = await connectRequest(
        "ListMonitors",
        { limit: 100 },
        { "x-openstatus-key": "1" },
      );

      expect(listRes.status).toBe(200);
      const listData = await listRes.json();

      // Proto3 may omit empty arrays
      const dnsMonitors = listData.dnsMonitors || [];
      const foundMonitor = dnsMonitors.find(
        (m: { id: string }) => m.id === monitorId,
      );

      expect(foundMonitor).toBeDefined();
      expect(foundMonitor.recordAssertions).toHaveLength(2);
      expect(foundMonitor.recordAssertions[0].record).toBe("A");
      expect(foundMonitor.recordAssertions[1].record).toBe("AAAA");
    } finally {
      await db.delete(monitor).where(eq(monitor.id, Number(monitorId)));
    }
  });
});

describe("MonitorService - OpenTelemetry Configuration", () => {
  test("OpenTelemetry config is correctly stored and retrieved", async () => {
    const createRes = await connectRequest(
      "CreateHTTPMonitor",
      {
        monitor: {
          name: "test-otel-config",
          url: "https://test-otel.example.com",
          periodicity: "PERIODICITY_5M",
          method: "HTTP_METHOD_GET",
          openTelemetry: {
            endpoint: "https://otel-collector.example.com/v1/traces",
            headers: [
              { key: "Authorization", value: "Bearer test-token" },
              { key: "X-Custom-Header", value: "custom-value" },
            ],
          },
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(createRes.status).toBe(200);
    const createData = await createRes.json();
    const monitorId = createData.monitor.id;

    try {
      const listRes = await connectRequest(
        "ListMonitors",
        { limit: 100 },
        { "x-openstatus-key": "1" },
      );

      expect(listRes.status).toBe(200);
      const listData = await listRes.json();

      // Proto3 may omit empty arrays
      const httpMonitors = listData.httpMonitors || [];
      const foundMonitor = httpMonitors.find(
        (m: { id: string }) => m.id === monitorId,
      );

      expect(foundMonitor).toBeDefined();
      expect(foundMonitor.openTelemetry).toBeDefined();
      expect(foundMonitor.openTelemetry.endpoint).toBe(
        "https://otel-collector.example.com/v1/traces",
      );
      expect(foundMonitor.openTelemetry.headers).toHaveLength(2);
      expect(foundMonitor.openTelemetry.headers[0].key).toBe("Authorization");
    } finally {
      await db.delete(monitor).where(eq(monitor.id, Number(monitorId)));
    }
  });

  test("Monitor without OpenTelemetry config works correctly", async () => {
    const createRes = await connectRequest(
      "CreateHTTPMonitor",
      {
        monitor: {
          name: "test-no-otel",
          url: "https://test-no-otel.example.com",
          periodicity: "PERIODICITY_5M",
          method: "HTTP_METHOD_GET",
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(createRes.status).toBe(200);
    const createData = await createRes.json();
    const monitorId = createData.monitor.id;

    try {
      const listRes = await connectRequest(
        "ListMonitors",
        { limit: 100 },
        { "x-openstatus-key": "1" },
      );

      const listData = await listRes.json();
      // Proto3 may omit empty arrays
      const httpMonitors = listData.httpMonitors || [];
      const foundMonitor = httpMonitors.find(
        (m: { id: string }) => m.id === monitorId,
      );

      expect(foundMonitor).toBeDefined();
      // OpenTelemetry should be undefined when not configured
      expect(foundMonitor.openTelemetry).toBeUndefined();
    } finally {
      await db.delete(monitor).where(eq(monitor.id, Number(monitorId)));
    }
  });
});

describe("MonitorService - Default Values", () => {
  test("HTTP monitor uses default values when not specified", async () => {
    const createRes = await connectRequest(
      "CreateHTTPMonitor",
      {
        monitor: {
          name: "test-defaults",
          url: "https://test-defaults.example.com",
          periodicity: "PERIODICITY_5M",
          method: "HTTP_METHOD_GET",
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(createRes.status).toBe(200);
    const createData = await createRes.json();
    const monitorId = createData.monitor.id;

    try {
      expect(createData.monitor.timeout).toBe("45000");
      expect(createData.monitor.retry).toBe("3");
      // Server applies business defaults when proto fields are omitted
      // followRedirects defaults to true (as documented in the proto)
      expect(createData.monitor.followRedirects).toBe(true);
      expect(createData.monitor.active ?? false).toBe(false);
      expect(createData.monitor.public ?? false).toBe(false);
      expect(createData.monitor.method).toBe("HTTP_METHOD_GET");
    } finally {
      await db.delete(monitor).where(eq(monitor.id, Number(monitorId)));
    }
  });
});

describe("MonitorService - Limits", () => {
  test("returns error when periodicity is not allowed by plan", async () => {
    // Free plan only allows 10m, 30m, 1h - PERIODICITY_30S is not allowed
    const res = await connectRequest(
      "CreateHTTPMonitor",
      {
        monitor: {
          name: "test-periodicity-limit",
          url: "https://test-periodicity.example.com",
          periodicity: "PERIODICITY_30S",
          method: "HTTP_METHOD_GET",
        },
      },
      { "x-openstatus-key": FREE_PLAN_KEY },
    );

    // Should return 403 (PermissionDenied maps to 403 in Connect)
    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.message).toContain("periodicity");
  });

  test("returns error when too many regions specified", async () => {
    // Free plan has max-regions: 6, try to use 8 regions
    const res = await connectRequest(
      "CreateHTTPMonitor",
      {
        monitor: {
          name: "test-region-limit",
          url: "https://test-region-limit.example.com",
          periodicity: "PERIODICITY_10M",
          method: "HTTP_METHOD_GET",
          regions: [
            "REGION_FLY_AMS",
            "REGION_FLY_IAD",
            "REGION_FLY_SIN",
            "REGION_FLY_LHR",
            "REGION_FLY_SYD",
            "REGION_FLY_NRT",
            "REGION_FLY_FRA",
            "REGION_FLY_GRU",
          ],
        },
      },
      { "x-openstatus-key": FREE_PLAN_KEY },
    );

    // Should return 403 (PermissionDenied maps to 403 in Connect)
    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.message).toContain("region");
  });

  test("allows valid periodicity for plan", async () => {
    // PERIODICITY_10M is allowed on free plan
    const res = await connectRequest(
      "CreateHTTPMonitor",
      {
        monitor: {
          name: "test-valid-periodicity",
          url: "https://test-valid-periodicity.example.com",
          periodicity: "PERIODICITY_10M",
          method: "HTTP_METHOD_GET",
        },
      },
      { "x-openstatus-key": FREE_PLAN_KEY },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.monitor).toBeDefined();

    // Clean up
    if (data.monitor.id) {
      await db.delete(monitor).where(eq(monitor.id, Number(data.monitor.id)));
    }
  });

  test("TCP monitor respects periodicity limits", async () => {
    const res = await connectRequest(
      "CreateTCPMonitor",
      {
        monitor: {
          name: "test-tcp-periodicity-limit",
          uri: "tcp://test-periodicity.example.com:443",
          periodicity: "PERIODICITY_30S",
        },
      },
      { "x-openstatus-key": FREE_PLAN_KEY },
    );

    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.message).toContain("periodicity");
  });

  test("DNS monitor respects periodicity limits", async () => {
    const res = await connectRequest(
      "CreateDNSMonitor",
      {
        monitor: {
          name: "test-dns-periodicity-limit",
          uri: "test-periodicity.example.com",
          periodicity: "PERIODICITY_30S",
        },
      },
      { "x-openstatus-key": FREE_PLAN_KEY },
    );

    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.message).toContain("periodicity");
  });

  // The free plan allows a single monitor, so one row puts workspace 2 at its
  // cap — which is the normal state for any workspace on its plan limit.
  async function seedFreePlanMonitorAtCap(suffix: string) {
    return db
      .insert(monitor)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        name: `${TEST_PREFIX}-at-cap-${suffix}`,
        url: `https://at-cap-${suffix}.example.com`,
        periodicity: "10m",
        active: true,
        regions: "ams",
        jobType: "http",
      })
      .returning()
      .get();
  }

  // Regression: the row-count cap is a create-time check. A workspace sitting
  // at its monitor limit must still be able to edit the monitors it has.
  test("workspace at its monitor cap can still update an existing monitor", async () => {
    const mon = await seedFreePlanMonitorAtCap("update");

    try {
      const res = await connectRequest(
        "UpdateHTTPMonitor",
        {
          id: String(mon.id),
          monitor: { periodicity: "PERIODICITY_30M" },
        },
        { "x-openstatus-key": FREE_PLAN_KEY },
      );

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.monitor.periodicity).toBe("PERIODICITY_30M");
    } finally {
      await db.delete(monitor).where(eq(monitor.id, mon.id));
    }
  });

  test("update still enforces the plan's periodicity limit", async () => {
    const mon = await seedFreePlanMonitorAtCap("periodicity");

    try {
      const res = await connectRequest(
        "UpdateHTTPMonitor",
        {
          id: String(mon.id),
          monitor: { periodicity: "PERIODICITY_30S" },
        },
        { "x-openstatus-key": FREE_PLAN_KEY },
      );

      expect(res.status).toBe(403);
      const data = await res.json();
      expect(data.message).toContain("periodicity");
    } finally {
      await db.delete(monitor).where(eq(monitor.id, mon.id));
    }
  });

  test("update still enforces the plan's max-regions limit", async () => {
    const mon = await seedFreePlanMonitorAtCap("regions");

    try {
      const res = await connectRequest(
        "UpdateHTTPMonitor",
        {
          id: String(mon.id),
          monitor: {
            regions: [
              "REGION_FLY_AMS",
              "REGION_FLY_IAD",
              "REGION_FLY_SIN",
              "REGION_FLY_LHR",
              "REGION_FLY_SYD",
              "REGION_FLY_NRT",
              "REGION_FLY_FRA",
              "REGION_FLY_GRU",
            ],
          },
        },
        { "x-openstatus-key": FREE_PLAN_KEY },
      );

      expect(res.status).toBe(403);
      const data = await res.json();
      expect(data.message).toContain("region");
    } finally {
      await db.delete(monitor).where(eq(monitor.id, mon.id));
    }
  });
});

describe("MonitorService - Status Field", () => {
  test("HTTP monitor includes status field in response", async () => {
    const res = await connectRequest(
      "ListMonitors",
      { limit: 100 },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    const httpMonitors = data.httpMonitors || [];
    const httpMon = httpMonitors.find(
      (m: { id: string }) => m.id === String(testHttpMonitorId),
    );

    expect(httpMon).toBeDefined();
    // Status should be present and be a valid MonitorStatus enum value
    expect(httpMon.status).toBeDefined();
    expect([
      "MONITOR_STATUS_ACTIVE",
      "MONITOR_STATUS_DEGRADED",
      "MONITOR_STATUS_ERROR",
      "MONITOR_STATUS_UNSPECIFIED",
    ]).toContain(httpMon.status);
  });

  test("TCP monitor includes status field in response", async () => {
    const res = await connectRequest(
      "ListMonitors",
      { limit: 100 },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    const tcpMonitors = data.tcpMonitors || [];
    const tcpMon = tcpMonitors.find(
      (m: { id: string }) => m.id === String(testTcpMonitorId),
    );

    expect(tcpMon).toBeDefined();
    // Status should be present and be a valid MonitorStatus enum value
    expect(tcpMon.status).toBeDefined();
    expect([
      "MONITOR_STATUS_ACTIVE",
      "MONITOR_STATUS_DEGRADED",
      "MONITOR_STATUS_ERROR",
      "MONITOR_STATUS_UNSPECIFIED",
    ]).toContain(tcpMon.status);
  });

  test("DNS monitor includes status field in response", async () => {
    const res = await connectRequest(
      "ListMonitors",
      { limit: 100 },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    const dnsMonitors = data.dnsMonitors || [];
    const dnsMon = dnsMonitors.find(
      (m: { id: string }) => m.id === String(testDnsMonitorId),
    );

    expect(dnsMon).toBeDefined();
    // Status should be present and be a valid MonitorStatus enum value
    expect(dnsMon.status).toBeDefined();
    expect([
      "MONITOR_STATUS_ACTIVE",
      "MONITOR_STATUS_DEGRADED",
      "MONITOR_STATUS_ERROR",
      "MONITOR_STATUS_UNSPECIFIED",
    ]).toContain(dnsMon.status);
  });

  test("newly created HTTP monitor has active status by default", async () => {
    const res = await connectRequest(
      "CreateHTTPMonitor",
      {
        monitor: {
          name: "test-status-default",
          url: "https://test-status.example.com",
          periodicity: "PERIODICITY_5M",
          method: "HTTP_METHOD_GET",
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();

    expect(data.monitor).toBeDefined();
    // New monitors default to active status
    expect(data.monitor.status).toBe("MONITOR_STATUS_ACTIVE");

    // Clean up
    if (data.monitor.id) {
      await db.delete(monitor).where(eq(monitor.id, Number(data.monitor.id)));
    }
  });

  test("newly created TCP monitor has active status by default", async () => {
    const res = await connectRequest(
      "CreateTCPMonitor",
      {
        monitor: {
          name: "test-tcp-status-default",
          uri: "tcp://test-status.example.com:443",
          periodicity: "PERIODICITY_5M",
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();

    expect(data.monitor).toBeDefined();
    // New monitors default to active status
    expect(data.monitor.status).toBe("MONITOR_STATUS_ACTIVE");

    // Clean up
    if (data.monitor.id) {
      await db.delete(monitor).where(eq(monitor.id, Number(data.monitor.id)));
    }
  });

  test("newly created DNS monitor has active status by default", async () => {
    const res = await connectRequest(
      "CreateDNSMonitor",
      {
        monitor: {
          name: "test-dns-status-default",
          uri: "test-status.example.com",
          periodicity: "PERIODICITY_5M",
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();

    expect(data.monitor).toBeDefined();
    // New monitors default to active status
    expect(data.monitor.status).toBe("MONITOR_STATUS_ACTIVE");

    // Clean up
    if (data.monitor.id) {
      await db.delete(monitor).where(eq(monitor.id, Number(data.monitor.id)));
    }
  });
});

describe("MonitorService.GetMonitorStatus", () => {
  test("returns status for all configured regions", async () => {
    const res = await connectRequest(
      "GetMonitorStatus",
      { id: String(testMonitorWithStatusId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.id).toBe(String(testMonitorWithStatusId));
    expect(data.regions).toBeDefined();
    expect(Array.isArray(data.regions)).toBe(true);
    // Should have 3 regions (ams, iad, fra) - not lhr which is stale
    expect(data.regions).toHaveLength(3);
  });

  test("returns correct status values for each region", async () => {
    const res = await connectRequest(
      "GetMonitorStatus",
      { id: String(testMonitorWithStatusId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    const regions = data.regions || [];

    // Find each region and verify status
    const amsRegion = regions.find(
      (r: { region: string }) => r.region === "REGION_FLY_AMS",
    );
    const iadRegion = regions.find(
      (r: { region: string }) => r.region === "REGION_FLY_IAD",
    );
    const fraRegion = regions.find(
      (r: { region: string }) => r.region === "REGION_FLY_FRA",
    );

    expect(amsRegion).toBeDefined();
    expect(amsRegion.status).toBe("MONITOR_STATUS_ACTIVE");

    expect(iadRegion).toBeDefined();
    expect(iadRegion.status).toBe("MONITOR_STATUS_ERROR");

    expect(fraRegion).toBeDefined();
    expect(fraRegion.status).toBe("MONITOR_STATUS_DEGRADED");
  });

  test("does not return stale regions not in monitor configuration", async () => {
    const res = await connectRequest(
      "GetMonitorStatus",
      { id: String(testMonitorWithStatusId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    const regions = data.regions || [];

    // lhr has a status entry but is not in the monitor's configured regions
    const lhrRegion = regions.find(
      (r: { region: string }) => r.region === "REGION_FLY_LHR",
    );
    expect(lhrRegion).toBeUndefined();
  });

  test("returns 404 for non-existent monitor", async () => {
    const res = await connectRequest(
      "GetMonitorStatus",
      { id: "99999" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("GetMonitorStatus", {
      id: String(testMonitorWithStatusId),
    });

    expect(res.status).toBe(401);
  });

  test("cannot get status from another workspace", async () => {
    // Create a monitor for workspace 2
    const otherWorkspaceMon = await db
      .insert(monitor)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        name: `${TEST_PREFIX}-status-other-ws`,
        url: "https://other-ws-status.example.com",
        periodicity: "1m",
        active: true,
        regions: "ams",
        jobType: "http",
      })
      .returning()
      .get();

    try {
      // Try to get status with workspace 1's key
      const res = await connectRequest(
        "GetMonitorStatus",
        { id: String(otherWorkspaceMon.id) },
        { "x-openstatus-key": "1" },
      );

      // Should return 404 (not found in this workspace)
      expect(res.status).toBe(404);
    } finally {
      await db.delete(monitor).where(eq(monitor.id, otherWorkspaceMon.id));
    }
  });

  test("reports configured regions without status entries as active", async () => {
    // Create a monitor without status entries
    const noStatusMon = await db
      .insert(monitor)
      .values({
        workspaceId: 1,
        name: `${TEST_PREFIX}-no-status`,
        url: "https://no-status.example.com",
        periodicity: "1m",
        active: true,
        regions: "ams,iad",
        jobType: "http",
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "GetMonitorStatus",
        { id: String(noStatusMon.id) },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.id).toBe(String(noStatusMon.id));
      expect(data.regions).toEqual([
        { region: "REGION_FLY_AMS", status: "MONITOR_STATUS_ACTIVE" },
        { region: "REGION_FLY_IAD", status: "MONITOR_STATUS_ACTIVE" },
      ]);
    } finally {
      await db.delete(monitor).where(eq(monitor.id, noStatusMon.id));
    }
  });
});

describe("MonitorService.GetMonitor", () => {
  test("returns HTTP monitor with correct structure", async () => {
    const res = await connectRequest(
      "GetMonitor",
      { id: String(testHttpMonitorId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.monitor).toBeDefined();
    expect(data.monitor.http).toBeDefined();
    expect(data.monitor.http.id).toBe(String(testHttpMonitorId));
    expect(data.monitor.http.url).toBe("https://example.com");
    expect(data.monitor.http.method).toBe("HTTP_METHOD_GET");
    expect(data.monitor.http.periodicity).toBe("PERIODICITY_1M");
    // Should not have tcp or dns
    expect(data.monitor.tcp).toBeUndefined();
    expect(data.monitor.dns).toBeUndefined();
  });

  test("returns TCP monitor with correct structure", async () => {
    const res = await connectRequest(
      "GetMonitor",
      { id: String(testTcpMonitorId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.monitor).toBeDefined();
    expect(data.monitor.tcp).toBeDefined();
    expect(data.monitor.tcp.id).toBe(String(testTcpMonitorId));
    expect(data.monitor.tcp.uri).toBe("tcp://example.com:443");
    expect(data.monitor.tcp.periodicity).toBe("PERIODICITY_5M");
    // Should not have http or dns
    expect(data.monitor.http).toBeUndefined();
    expect(data.monitor.dns).toBeUndefined();
  });

  test("returns DNS monitor with correct structure", async () => {
    const res = await connectRequest(
      "GetMonitor",
      { id: String(testDnsMonitorId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.monitor).toBeDefined();
    expect(data.monitor.dns).toBeDefined();
    expect(data.monitor.dns.id).toBe(String(testDnsMonitorId));
    expect(data.monitor.dns.uri).toBe("example.com");
    expect(data.monitor.dns.periodicity).toBe("PERIODICITY_10M");
    // Should not have http or tcp
    expect(data.monitor.http).toBeUndefined();
    expect(data.monitor.tcp).toBeUndefined();
  });

  test("returns 404 for non-existent monitor", async () => {
    const res = await connectRequest(
      "GetMonitor",
      { id: "99999" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("GetMonitor", {
      id: String(testHttpMonitorId),
    });

    expect(res.status).toBe(401);
  });

  test("cannot get monitor from another workspace", async () => {
    // Create a monitor for workspace 2
    const otherWorkspaceMon = await db
      .insert(monitor)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        name: `${TEST_PREFIX}-get-other-ws`,
        url: "https://other-ws-get.example.com",
        periodicity: "1m",
        active: true,
        regions: "ams",
        jobType: "http",
      })
      .returning()
      .get();

    try {
      // Try to get with workspace 1's key
      const res = await connectRequest(
        "GetMonitor",
        { id: String(otherWorkspaceMon.id) },
        { "x-openstatus-key": "1" },
      );

      // Should return 404 (not found in this workspace)
      expect(res.status).toBe(404);
    } finally {
      await db.delete(monitor).where(eq(monitor.id, otherWorkspaceMon.id));
    }
  });

  test("invalid API key returns 401", async () => {
    const res = await connectRequest(
      "GetMonitor",
      { id: String(testHttpMonitorId) },
      { "x-openstatus-key": "invalid-key" },
    );

    expect(res.status).toBe(401);
  });

  test("returns 500 when monitor data fails schema parsing", async () => {
    // Insert a monitor with invalid data that will fail selectMonitorSchema parsing
    const corruptedMon = await db
      .insert(monitor)
      .values({
        workspaceId: 1,
        name: `${TEST_PREFIX}-corrupted-data`,
        url: "https://corrupted.example.com",
        // intentionally invalid periodicity to test parse failure
        periodicity: "invalid-periodicity",
        active: true,
        regions: "ams",
        jobType: "http",
      } as unknown as typeof monitor.$inferInsert)
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "GetMonitor",
        { id: String(corruptedMon.id) },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(500);
    } finally {
      await db.delete(monitor).where(eq(monitor.id, corruptedMon.id));
    }
  });
});

describe("MonitorService - Private Locations", () => {
  async function seedMonitorWithPrivateLocation(
    suffix: string,
    jobType: "http" | "icmp" = "http",
  ) {
    const mon = await db
      .insert(monitor)
      .values({
        workspaceId: 1,
        name: `${TEST_PREFIX}-pl-${suffix}`,
        url:
          jobType === "icmp" ? "1.1.1.1" : `https://pl-${suffix}.example.com`,
        periodicity: "1m",
        active: true,
        regions: "ams",
        jobType,
      })
      .returning()
      .get();
    const pl = await db
      .insert(privateLocation)
      .values({
        workspaceId: 1,
        name: `${TEST_PREFIX}-pl-loc-${suffix}`,
        token: `${TEST_PREFIX}-pl-token-${suffix}-${mon.id}`,
      })
      .returning()
      .get();
    await db
      .insert(privateLocationToMonitors)
      .values({ privateLocationId: pl.id, monitorId: mon.id });
    return { mon, pl };
  }

  async function cleanupMonitorWithPrivateLocation(
    monitorId: number,
    privateLocationId: number,
  ) {
    await db
      .delete(privateLocationToMonitors)
      .where(
        eq(privateLocationToMonitors.privateLocationId, privateLocationId),
      );
    await db
      .delete(privateLocation)
      .where(eq(privateLocation.id, privateLocationId));
    await db.delete(monitor).where(eq(monitor.id, monitorId));
  }

  test("GetMonitor returns the attached private location id", async () => {
    const { mon, pl } = await seedMonitorWithPrivateLocation("get");
    try {
      const res = await connectRequest(
        "GetMonitor",
        { id: String(mon.id) },
        { "x-openstatus-key": "1" },
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.monitor.http.privateLocationIds).toEqual([String(pl.id)]);
    } finally {
      await cleanupMonitorWithPrivateLocation(mon.id, pl.id);
    }
  });

  test("GetMonitor omits private_location_ids when none attached", async () => {
    const res = await connectRequest(
      "GetMonitor",
      { id: String(testHttpMonitorId) },
      { "x-openstatus-key": "1" },
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    // proto3 JSON omits empty repeated fields
    expect(data.monitor.http.privateLocationIds ?? []).toEqual([]);
  });

  test("ListMonitors returns private_location_ids per monitor", async () => {
    const { mon, pl } = await seedMonitorWithPrivateLocation("list");
    try {
      const res = await connectRequest(
        "ListMonitors",
        { limit: 100 },
        { "x-openstatus-key": "1" },
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      const httpMonitors = (data.httpMonitors ?? []) as Array<{
        id: string;
        privateLocationIds?: string[];
      }>;

      const attached = httpMonitors.find((m) => m.id === String(mon.id));
      expect(attached?.privateLocationIds).toEqual([String(pl.id)]);

      const unattached = httpMonitors.find(
        (m) => m.id === String(testHttpMonitorId),
      );
      expect(unattached?.privateLocationIds ?? []).toEqual([]);
    } finally {
      await cleanupMonitorWithPrivateLocation(mon.id, pl.id);
    }
  });

  test("GetMonitor returns the attached private location id for ICMP", async () => {
    const { mon, pl } = await seedMonitorWithPrivateLocation(
      "get-icmp",
      "icmp",
    );
    try {
      const res = await connectRequest(
        "GetMonitor",
        { id: String(mon.id) },
        { "x-openstatus-key": "1" },
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.monitor.icmp.privateLocationIds).toEqual([String(pl.id)]);
    } finally {
      await cleanupMonitorWithPrivateLocation(mon.id, pl.id);
    }
  });

  test("ListMonitors returns private_location_ids for ICMP monitors", async () => {
    const { mon, pl } = await seedMonitorWithPrivateLocation(
      "list-icmp",
      "icmp",
    );
    try {
      const res = await connectRequest(
        "ListMonitors",
        { limit: 100 },
        { "x-openstatus-key": "1" },
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      const icmpMonitors = (data.icmpMonitors ?? []) as Array<{
        id: string;
        privateLocationIds?: string[];
      }>;

      const attached = icmpMonitors.find((m) => m.id === String(mon.id));
      expect(attached?.privateLocationIds).toEqual([String(pl.id)]);
    } finally {
      await cleanupMonitorWithPrivateLocation(mon.id, pl.id);
    }
  });

  test("UpdateHTTPMonitor keeps the attached private location id", async () => {
    const { mon, pl } = await seedMonitorWithPrivateLocation("update");
    try {
      const res = await connectRequest(
        "UpdateHTTPMonitor",
        {
          id: String(mon.id),
          monitor: { name: `${TEST_PREFIX}-pl-update-renamed` },
        },
        { "x-openstatus-key": "1" },
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.monitor.privateLocationIds).toEqual([String(pl.id)]);
    } finally {
      await cleanupMonitorWithPrivateLocation(mon.id, pl.id);
    }
  });
});

describe("MonitorService.GetMonitorSummary", () => {
  test("returns summary for HTTP monitor with correct structure", async () => {
    const res = await connectRequest(
      "GetMonitorSummary",
      { id: String(testHttpMonitorId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.id).toBe(String(testHttpMonitorId));
    // Proto3 JSON omits default values, so we check with defaults
    // lastPingAt is empty string when no data, may be omitted
    expect(data.lastPingAt ?? "").toBe("");
    // Numeric values default to "0" but may be omitted in proto3 JSON
    expect(data.totalSuccessful ?? "0").toBe("0");
    expect(data.totalDegraded ?? "0").toBe("0");
    expect(data.totalFailed ?? "0").toBe("0");
    expect(data.p50 ?? "0").toBe("0");
    expect(data.p75 ?? "0").toBe("0");
    expect(data.p90 ?? "0").toBe("0");
    expect(data.p95 ?? "0").toBe("0");
    expect(data.p99 ?? "0").toBe("0");
    expect(data.timeRange).toBe("TIME_RANGE_1D");
    // regions array - check it exists (may be empty or omitted)
    expect(Array.isArray(data.regions ?? [])).toBe(true);
  });

  test("returns summary for TCP monitor", async () => {
    const res = await connectRequest(
      "GetMonitorSummary",
      { id: String(testTcpMonitorId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.id).toBe(String(testTcpMonitorId));
    expect(data).toHaveProperty("timeRange");
  });

  test("returns summary for DNS monitor", async () => {
    const res = await connectRequest(
      "GetMonitorSummary",
      { id: String(testDnsMonitorId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.id).toBe(String(testDnsMonitorId));
    expect(data).toHaveProperty("timeRange");
  });

  test("defaults to TIME_RANGE_1D when time range not specified", async () => {
    const res = await connectRequest(
      "GetMonitorSummary",
      { id: String(testHttpMonitorId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.timeRange).toBe("TIME_RANGE_1D");
  });

  test("accepts TIME_RANGE_7D parameter", async () => {
    const res = await connectRequest(
      "GetMonitorSummary",
      { id: String(testHttpMonitorId), timeRange: "TIME_RANGE_7D" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.timeRange).toBe("TIME_RANGE_7D");
  });

  test("accepts TIME_RANGE_14D parameter", async () => {
    const res = await connectRequest(
      "GetMonitorSummary",
      { id: String(testHttpMonitorId), timeRange: "TIME_RANGE_14D" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.timeRange).toBe("TIME_RANGE_14D");
  });

  test("accepts regions filter parameter", async () => {
    const res = await connectRequest(
      "GetMonitorSummary",
      {
        id: String(testMonitorWithStatusId),
        regions: ["REGION_FLY_AMS", "REGION_FLY_IAD"],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.regions).toBeDefined();
    expect(Array.isArray(data.regions)).toBe(true);
    // Should return the requested regions
    expect(data.regions).toContain("REGION_FLY_AMS");
    expect(data.regions).toContain("REGION_FLY_IAD");
    expect(data.regions).toHaveLength(2);
  });

  test("uses monitor configured regions when no regions filter provided", async () => {
    const res = await connectRequest(
      "GetMonitorSummary",
      { id: String(testMonitorWithStatusId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.regions).toBeDefined();
    // Monitor has regions: "ams,iad,fra"
    expect(data.regions).toContain("REGION_FLY_AMS");
    expect(data.regions).toContain("REGION_FLY_IAD");
    expect(data.regions).toContain("REGION_FLY_FRA");
  });

  test("returns 404 for non-existent monitor", async () => {
    const res = await connectRequest(
      "GetMonitorSummary",
      { id: "99999" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("GetMonitorSummary", {
      id: String(testHttpMonitorId),
    });

    expect(res.status).toBe(401);
  });

  test("cannot get summary from another workspace", async () => {
    // Create a monitor for workspace 2
    const otherWorkspaceMon = await db
      .insert(monitor)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        name: `${TEST_PREFIX}-summary-other-ws`,
        url: "https://other-ws-summary.example.com",
        periodicity: "1m",
        active: true,
        regions: "ams",
        jobType: "http",
      })
      .returning()
      .get();

    try {
      // Try to get summary with workspace 1's key
      const res = await connectRequest(
        "GetMonitorSummary",
        { id: String(otherWorkspaceMon.id) },
        { "x-openstatus-key": "1" },
      );

      // Should return 404 (not found in this workspace)
      expect(res.status).toBe(404);
    } finally {
      await db.delete(monitor).where(eq(monitor.id, otherWorkspaceMon.id));
    }
  });

  test("returns zero values when no metrics data available", async () => {
    // In test environment, Tinybird returns empty data (NoopTinybird)
    const res = await connectRequest(
      "GetMonitorSummary",
      { id: String(testHttpMonitorId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    // Proto3 JSON omits default values, so we check with defaults
    expect(data.totalSuccessful ?? "0").toBe("0");
    expect(data.totalDegraded ?? "0").toBe("0");
    expect(data.totalFailed ?? "0").toBe("0");
    expect(data.p50 ?? "0").toBe("0");
    expect(data.p75 ?? "0").toBe("0");
    expect(data.p90 ?? "0").toBe("0");
    expect(data.p95 ?? "0").toBe("0");
    expect(data.p99 ?? "0").toBe("0");
    expect(data.lastPingAt ?? "").toBe("");
  });

  test("invalid API key returns 401", async () => {
    const res = await connectRequest(
      "GetMonitorSummary",
      { id: String(testHttpMonitorId) },
      { "x-openstatus-key": "invalid-key" },
    );

    expect(res.status).toBe(401);
  });
});

describe("MonitorService.ListMonitorHTTPResponseLogs", () => {
  test("returns paginated response logs for an HTTP monitor", async () => {
    const { data: mockData, calls } = getTinybirdMocks();
    mockData.httpListBiweekly = [
      responseLog({ id: "log_1", statusCode: 200, requestStatus: "success" }),
      responseLog({ id: "log_2", statusCode: 503, requestStatus: "error" }),
      responseLog({ id: "log_3", statusCode: 200, requestStatus: "success" }),
    ];

    const res = await connectRequest(
      "ListMonitorHTTPResponseLogs",
      {
        id: String(testHttpMonitorId),
        limit: 2,
        offset: 20,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const result = await res.json();
    expect(result.logs).toHaveLength(2);
    expect(result.logs[0]).toMatchObject({
      id: "log_1",
      statusCode: 200,
      monitorId: String(testHttpMonitorId),
      requestStatus: "HTTP_RESPONSE_LOG_REQUEST_STATUS_SUCCESS",
      region: "REGION_FLY_IAD",
      trigger: "HTTP_RESPONSE_LOG_TRIGGER_API",
      timestamp: "1777667323740",
      timing: { dns: 1, connect: 2, tls: 3, ttfb: 4, transfer: 5 },
    });
    expect(result.pagination.limit).toBe(2);
    expect(result.pagination.offset).toBe(20);
    expect(result.pagination.hasMore).toBe(true);
    expect(result.pagination.nextOffset).toBe(22);
    expect(calls.httpListBiweekly).toEqual([
      {
        monitorId: String(testHttpMonitorId),
        fromDate: undefined,
        toDate: undefined,
        limit: 3,
        offset: 20,
      },
    ]);
  });

  test("returns not found for a monitor in another workspace", async () => {
    const { calls } = getTinybirdMocks();
    const otherWorkspaceMon = await db
      .insert(monitor)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        name: `${TEST_PREFIX}-response-logs-other-ws`,
        url: "https://other-ws-response-logs.example.com",
        periodicity: "1m",
        active: true,
        regions: "ams",
        jobType: "http",
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "ListMonitorHTTPResponseLogs",
        { id: String(otherWorkspaceMon.id) },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(404);
      expect(calls.httpListBiweekly).toEqual([]);
    } finally {
      await db.delete(monitor).where(eq(monitor.id, otherWorkspaceMon.id));
    }
  });

  test("requires the response logs entitlement", async () => {
    const { calls } = getTinybirdMocks();
    const res = await connectRequest(
      "ListMonitorHTTPResponseLogs",
      { id: String(testHttpMonitorId) },
      { "x-openstatus-key": FREE_PLAN_KEY },
    );

    expect(res.status).toBe(403);
    expect(calls.httpListBiweekly).toEqual([]);
  });

  test("rejects non-HTTP monitors", async () => {
    const res = await connectRequest(
      "ListMonitorHTTPResponseLogs",
      { id: String(testTcpMonitorId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });
});

describe("MonitorService.GetMonitorHTTPResponseLog", () => {
  test("returns response log details without exposing the response body", async () => {
    const { data } = getTinybirdMocks();
    data.httpGetBiweekly = [
      responseLog({
        id: "log_error",
        url: "https://example.com/fail",
        error: true,
        message: "status assertion failed",
        headers: {
          "Content-Type": "text/plain",
          "X-Trace-Id": "trace_123",
          Authorization: "Bearer secret",
          "X-Session-Id": "session_123",
        },
        assertions: '[{"type":"status","compare":"eq","target":200}]',
        body: "sensitive body",
      }),
    ];

    const res = await connectRequest(
      "GetMonitorHTTPResponseLog",
      { id: String(testHttpMonitorId), logId: "log_error" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const result = await res.json();
    expect(result.log).toMatchObject({
      url: "https://example.com/fail",
      error: true,
      message: "status assertion failed",
      headers: {
        "Content-Type": "text/plain",
        "X-Trace-Id": "trace_123",
        Authorization: "[redacted]",
        "X-Session-Id": "[redacted]",
      },
      assertions: '[{"type":"status","compare":"eq","target":200}]',
    });
    expect(result.log.body).toBeUndefined();
  });

  test("requires the response logs entitlement", async () => {
    const { calls } = getTinybirdMocks();
    const res = await connectRequest(
      "GetMonitorHTTPResponseLog",
      { id: String(testHttpMonitorId), logId: "log_error" },
      { "x-openstatus-key": FREE_PLAN_KEY },
    );

    expect(res.status).toBe(403);
    expect(calls.httpGetBiweekly).toEqual([]);
  });

  test("returns not found for a monitor in another workspace", async () => {
    const { calls } = getTinybirdMocks();
    const otherWorkspaceMon = await db
      .insert(monitor)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        name: `${TEST_PREFIX}-response-log-detail-other-ws`,
        url: "https://other-ws-response-log-detail.example.com",
        periodicity: "1m",
        active: true,
        regions: "ams",
        jobType: "http",
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "GetMonitorHTTPResponseLog",
        { id: String(otherWorkspaceMon.id), logId: "log_error" },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(404);
      expect(calls.httpGetBiweekly).toEqual([]);
    } finally {
      await db.delete(monitor).where(eq(monitor.id, otherWorkspaceMon.id));
    }
  });

  test("returns not found when the response log does not exist", async () => {
    const res = await connectRequest(
      "GetMonitorHTTPResponseLog",
      { id: String(testHttpMonitorId), logId: "missing-log-id" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("requires a log id", async () => {
    const res = await connectRequest(
      "GetMonitorHTTPResponseLog",
      { id: String(testHttpMonitorId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });
});
