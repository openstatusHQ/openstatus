import { regionDict } from "@openstatus/regions";
import { describe, expect, test } from "vitest";

import type { BetterstackMonitor } from "./api-types";
import {
  MOCK_INCIDENTS,
  MOCK_KEYWORD_ABSENCE_MONITOR,
  MOCK_MONITORS,
  MOCK_MONITOR_GROUPS,
  MOCK_STATUS_PAGES,
  MOCK_STATUS_PAGE_RESOURCES,
  MOCK_STATUS_PAGE_SECTIONS,
  MOCK_STATUS_REPORTS,
  MOCK_STATUS_UPDATES_REPORT_001,
  MOCK_STATUS_UPDATES_REPORT_002,
  MOCK_STATUS_UPDATES_REPORT_003,
  MOCK_TCP_MONITOR,
} from "./fixtures";
import {
  mapFrequency,
  mapIncidentStatus,
  mapIncidentToStatusReport,
  mapMethod,
  mapMonitor,
  mapMonitorGroup,
  mapMonitorType,
  mapRegions,
  mapReportAggregateState,
  mapReportToMaintenance,
  mapReportToStatusReport,
  mapResource,
  mapSection,
  mapStatusPage,
  mapTimeout,
  mapUrl,
  REGION_MAP,
} from "./mapper";

function withAttributes(
  attrs: Partial<BetterstackMonitor["attributes"]>,
): BetterstackMonitor {
  return {
    ...MOCK_MONITORS[0],
    attributes: { ...MOCK_MONITORS[0].attributes, ...attrs },
  };
}

describe("mapFrequency", () => {
  test("maps known values", () => {
    expect(mapFrequency(30)).toBe("30s");
    expect(mapFrequency(60)).toBe("1m");
    expect(mapFrequency(300)).toBe("5m");
    expect(mapFrequency(600)).toBe("10m");
    expect(mapFrequency(1800)).toBe("30m");
    expect(mapFrequency(3600)).toBe("1h");
  });

  test("snaps to nearest supported value", () => {
    expect(mapFrequency(45)).toBe("30s");
    expect(mapFrequency(90)).toBe("1m");
    expect(mapFrequency(400)).toBe("5m");
    expect(mapFrequency(900)).toBe("10m");
    expect(mapFrequency(2400)).toBe("30m");
  });
});

describe("mapRegions", () => {
  test("maps known regions", () => {
    expect(mapRegions(["us"])).toBe("iad");
    expect(mapRegions(["eu"])).toBe("fra");
    expect(mapRegions(["as"])).toBe("sin");
    expect(mapRegions(["au"])).toBe("syd");
  });

  test("maps multiple regions", () => {
    expect(mapRegions(["us", "eu"])).toBe("iad,fra");
    expect(mapRegions(["us", "eu", "as", "au"])).toBe("iad,fra,sin,syd");
  });

  test("only targets regions that are still available", () => {
    for (const [location, region] of Object.entries(REGION_MAP)) {
      const info = regionDict[region as keyof typeof regionDict];
      expect({ location, region, deprecated: info?.deprecated }).toEqual({
        location,
        region,
        deprecated: false,
      });
    }
  });

  test("returns default for unknown regions", () => {
    expect(mapRegions([])).toBe("iad");
    expect(mapRegions(["unknown"])).toBe("iad");
  });
});

describe("mapMonitorType", () => {
  test("maps known types", () => {
    expect(mapMonitorType("status")).toBe("http");
    expect(mapMonitorType("keyword")).toBe("http");
    expect(mapMonitorType("keyword_absence")).toBe("http");
    expect(mapMonitorType("expected_status_code")).toBe("http");
    expect(mapMonitorType("tcp")).toBe("tcp");
    expect(mapMonitorType("udp")).toBe("udp");
    expect(mapMonitorType("dns")).toBe("dns");
    expect(mapMonitorType("ping")).toBe("icmp");
    expect(mapMonitorType("ping_icmp")).toBe("icmp");
  });

  test("defaults to http for unknown types", () => {
    expect(mapMonitorType("unknown")).toBe("http");
  });
});

describe("mapMethod", () => {
  test("uppercases method", () => {
    expect(mapMethod("get")).toBe("GET");
    expect(mapMethod("post")).toBe("POST");
    expect(mapMethod("head")).toBe("HEAD");
  });
});

describe("mapMonitor", () => {
  test("maps a full monitor", () => {
    const result = mapMonitor(MOCK_MONITORS[0], 42);
    expect(result.workspaceId).toBe(42);
    expect(result.url).toBe("https://api.acmecorp.com/health");
    expect(result.name).toBe("API Health Check");
    expect(result.jobType).toBe("http");
    expect(result.method).toBe("GET");
    expect(result.periodicity).toBe("1m");
    expect(result.timeout).toBe(15000);
    expect(result.active).toBe(true);
    expect(result.regions).toBe("iad,fra");
    expect(result.headers).toContain("X-Custom-Header");
  });

  test("maps a paused monitor", () => {
    const result = mapMonitor(MOCK_MONITORS[2], 42);
    expect(result.active).toBe(false);
    expect(result.method).toBe("HEAD");
  });

  test("maps monitor with empty headers", () => {
    const result = mapMonitor(MOCK_MONITORS[1], 42);
    expect(result.headers).toBe("");
  });

  test("carries over the monitor's follow_redirects setting", () => {
    expect(mapMonitor(MOCK_MONITORS[0], 42).followRedirects).toBe(true);
    expect(mapMonitor(MOCK_MONITORS[2], 42).followRedirects).toBe(false);
  });

  test("carries over the monitor's keyword assertion", () => {
    expect(
      JSON.parse(mapMonitor(MOCK_MONITORS[1], 42).assertions ?? ""),
    ).toEqual([
      {
        version: "v1",
        type: "textBody",
        compare: "contains",
        target: "Welcome",
      },
    ]);
    expect(mapMonitor(MOCK_MONITORS[0], 42).assertions).toBeNull();
  });

  test("maps a tcp monitor to host:port with its millisecond timeout", () => {
    const result = mapMonitor(MOCK_TCP_MONITOR, 42);
    expect(result.jobType).toBe("tcp");
    expect(result.url).toBe("db.acmecorp.com:5432");
    expect(result.timeout).toBe(5000);
    expect(result.assertions).toBeNull();
  });

  test("maps a keyword_absence monitor to http with its assertion", () => {
    const result = mapMonitor(MOCK_KEYWORD_ABSENCE_MONITOR, 42);
    expect(result.jobType).toBe("http");
    expect(JSON.parse(result.assertions ?? "")).toEqual([
      {
        version: "v1",
        type: "textBody",
        compare: "not_contains",
        target: "error",
      },
    ]);
  });
});

describe("mapUrl", () => {
  test("appends the separate port for tcp and udp monitors", () => {
    expect(mapUrl(MOCK_TCP_MONITOR)).toBe("db.acmecorp.com:5432");
    expect(
      mapUrl(
        withAttributes({
          monitor_type: "udp",
          url: "dns.acmecorp.com",
          port: "53",
        }),
      ),
    ).toBe("dns.acmecorp.com:53");
  });

  test("does not duplicate a port the url already carries", () => {
    expect(
      mapUrl(
        withAttributes({
          monitor_type: "tcp",
          url: "db.acmecorp.com:5432",
          port: "5432",
        }),
      ),
    ).toBe("db.acmecorp.com:5432");
    expect(
      mapUrl(
        withAttributes({
          monitor_type: "tcp",
          url: "db.acmecorp.com:443",
          port: "5432",
        }),
      ),
    ).toBe("db.acmecorp.com:443");
  });

  test("brackets a bare IPv6 host before appending the port", () => {
    expect(
      mapUrl(withAttributes({ monitor_type: "tcp", url: "::1", port: "5432" })),
    ).toBe("[::1]:5432");
    expect(
      mapUrl(
        withAttributes({
          monitor_type: "tcp",
          url: "[::1]:5432",
          port: "5432",
        }),
      ),
    ).toBe("[::1]:5432");
  });

  test("keeps the host when there is no usable port", () => {
    expect(
      mapUrl(withAttributes({ monitor_type: "tcp", url: "db.acmecorp.com" })),
    ).toBe("db.acmecorp.com");
    expect(
      mapUrl(
        withAttributes({
          monitor_type: "tcp",
          url: "db.acmecorp.com",
          port: "",
        }),
      ),
    ).toBe("db.acmecorp.com");
  });

  test("only appends the port for tcp/udp, not for smtp/pop/imap", () => {
    for (const monitor_type of ["smtp", "pop", "imap", "status"]) {
      expect(
        mapUrl(
          withAttributes({
            monitor_type,
            url: "mail.acmecorp.com",
            port: "587",
          }),
        ),
      ).toBe("mail.acmecorp.com");
    }
  });
});

describe("mapTimeout", () => {
  test("converts seconds to milliseconds for HTTP monitor types", () => {
    for (const monitor_type of [
      "status",
      "keyword",
      "keyword_absence",
      "expected_status_code",
    ]) {
      expect(
        mapTimeout(withAttributes({ monitor_type, request_timeout: 15 })),
      ).toBe(15000);
    }
    expect(mapMonitor(MOCK_MONITORS[1], 42).timeout).toBe(30000);
  });

  test("keeps milliseconds for non-HTTP monitor types", () => {
    for (const monitor_type of [
      "ping",
      "tcp",
      "udp",
      "smtp",
      "pop",
      "imap",
      "dns",
    ]) {
      expect(
        mapTimeout(withAttributes({ monitor_type, request_timeout: 5000 })),
      ).toBe(5000);
    }
  });

  test("keeps the historical seconds conversion for unknown types", () => {
    expect(
      mapTimeout(
        withAttributes({ monitor_type: "playwright", request_timeout: 30 }),
      ),
    ).toBe(30000);
  });
});

describe("mapMonitorGroup", () => {
  test("maps a monitor group", () => {
    const result = mapMonitorGroup(MOCK_MONITOR_GROUPS[0], 42, 1);
    expect(result.workspaceId).toBe(42);
    expect(result.pageId).toBe(1);
    expect(result.name).toBe("Core Services");
  });
});

describe("mapStatusPage", () => {
  test("maps a status page", () => {
    const result = mapStatusPage(MOCK_STATUS_PAGES[0], 42);
    expect(result.workspaceId).toBe(42);
    expect(result.title).toBe("Acme Corp");
    expect(result.slug).toBe("acmecorp");
    expect(result.customDomain).toBe("status.acmecorp.com");
    expect(result.published).toBe(true);
  });
});

describe("mapSection", () => {
  test("maps a section", () => {
    const result = mapSection(MOCK_STATUS_PAGE_SECTIONS[0], 42, 1);
    expect(result.workspaceId).toBe(42);
    expect(result.pageId).toBe(1);
    expect(result.name).toBe("API Services");
  });

  test("section id matches resource sourceGroupId", () => {
    // Section id (string) must match String(resource.status_page_section_id)
    const sectionId = MOCK_STATUS_PAGE_SECTIONS[0].id;
    const resourceSectionId = String(
      MOCK_STATUS_PAGE_RESOURCES[0].attributes.status_page_section_id,
    );
    expect(sectionId).toBe(resourceSectionId);
  });
});

describe("mapResource", () => {
  const monitorMap = new Map([
    ["1001", "1001"],
    ["1002", "1002"],
    ["1003", "1003"],
  ]);

  test("maps a monitor resource with section", () => {
    const result = mapResource(
      MOCK_STATUS_PAGE_RESOURCES[0],
      42,
      1,
      monitorMap,
    );
    expect(result.workspaceId).toBe(42);
    expect(result.pageId).toBe(1);
    expect(result.type).toBe("monitor");
    expect(result.monitorId).toBeNull();
    expect(result.sourceMonitorId).toBe("1001");
    expect(result.name).toBe("API Gateway");
    expect(result.description).toBe("Main API endpoint health");
    expect(result.order).toBe(0);
    expect(result.sourceGroupId).toBe("100001");
  });

  test("maps a resource without section", () => {
    const result = mapResource(
      MOCK_STATUS_PAGE_RESOURCES[2],
      42,
      1,
      monitorMap,
    );
    expect(result.name).toBe("CDN");
    expect(result.description).toBeNull();
    expect(result.sourceGroupId).toBeNull();
  });

  test("maps a resource without pageId", () => {
    const result = mapResource(
      MOCK_STATUS_PAGE_RESOURCES[0],
      42,
      undefined,
      monitorMap,
    );
    expect(result.pageId).toBeUndefined();
  });

  test("sourceMonitorId is null without lookup map", () => {
    const result = mapResource(MOCK_STATUS_PAGE_RESOURCES[0], 42, 1);
    expect(result.type).toBe("monitor");
    expect(result.sourceMonitorId).toBeNull();
  });

  test("sourceMonitorId is null when resource_id not in lookup map", () => {
    const emptyMap = new Map<string, string>();
    const result = mapResource(MOCK_STATUS_PAGE_RESOURCES[0], 42, 1, emptyMap);
    expect(result.type).toBe("monitor");
    expect(result.sourceMonitorId).toBeNull();
  });
});

describe("mapReportAggregateState", () => {
  test("maps known states", () => {
    expect(mapReportAggregateState("Operational")).toBe("resolved");
    expect(mapReportAggregateState("Downtime")).toBe("investigating");
    expect(mapReportAggregateState("Degraded")).toBe("identified");
    expect(mapReportAggregateState("Maintenance")).toBe("monitoring");
  });

  test("maps lowercase states", () => {
    expect(mapReportAggregateState("resolved")).toBe("resolved");
    expect(mapReportAggregateState("downtime")).toBe("investigating");
    expect(mapReportAggregateState("degraded")).toBe("identified");
  });

  test("defaults to investigating for null/unknown", () => {
    expect(mapReportAggregateState(null)).toBe("investigating");
    expect(mapReportAggregateState("unknown")).toBe("investigating");
  });
});

describe("mapReportToStatusReport", () => {
  test.each([
    { states: [], expected: "investigating" },
    { states: ["resolved"], expected: "resolved" },
    { states: ["operational"], expected: "resolved" },
    { states: ["downtime"], expected: "investigating" },
    { states: ["degraded"], expected: "identified" },
    { states: ["maintenance"], expected: "monitoring" },
    { states: ["unknown"], expected: "investigating" },
    { states: ["resolved", "resolved"], expected: "resolved" },
    { states: ["resolved", "operational"], expected: "resolved" },
    { states: ["resolved", "downtime"], expected: "investigating" },
    { states: ["resolved", "degraded"], expected: "identified" },
    { states: ["resolved", "maintenance"], expected: "monitoring" },
    { states: ["maintenance", "degraded"], expected: "identified" },
    { states: ["maintenance", "downtime"], expected: "investigating" },
    { states: ["resolved", "unknown"], expected: "investigating" },
    { states: ["degraded", "unknown"], expected: "investigating" },
    { states: ["Resolved", "Downtime"], expected: "investigating" },
    { states: ["resolved", "degraded", "downtime"], expected: "investigating" },
    { states: ["resolved", "downtime", "degraded"], expected: "investigating" },
    { states: ["degraded", "resolved", "downtime"], expected: "investigating" },
    { states: ["degraded", "downtime", "resolved"], expected: "investigating" },
    { states: ["downtime", "resolved", "degraded"], expected: "investigating" },
    { states: ["downtime", "degraded", "resolved"], expected: "investigating" },
  ])(
    "aggregates $states as $expected regardless of resource order",
    ({ states, expected }) => {
      const affectedResources = states.map((status, index) => ({
        status_page_resource_id: `resource-${index}`,
        status,
      }));
      for (const resources of [
        affectedResources,
        [...affectedResources].reverse(),
      ]) {
        const result = mapReportToStatusReport(
          MOCK_STATUS_REPORTS[0],
          [
            {
              ...MOCK_STATUS_UPDATES_REPORT_001[0],
              attributes: {
                ...MOCK_STATUS_UPDATES_REPORT_001[0].attributes,
                affected_resources: resources,
              },
            },
          ],
          42,
        );
        expect(result.updates[0].status).toBe(expected);
        expect(result.report.status).toBe(expected);
      }
    },
  );

  test("aggregates every historical update before selecting the latest report status", () => {
    const updates = [
      {
        published_at: "2024-06-01T10:00:00Z",
        states: ["resolved", "downtime"],
      },
      {
        published_at: "2024-06-01T11:00:00Z",
        states: ["resolved", "degraded"],
      },
      {
        published_at: "2024-06-01T12:00:00Z",
        states: ["resolved", "resolved"],
      },
    ].map(({ published_at, states }, index) => ({
      ...MOCK_STATUS_UPDATES_REPORT_001[index],
      attributes: {
        ...MOCK_STATUS_UPDATES_REPORT_001[index].attributes,
        published_at,
        affected_resources: states.map((status, resourceIndex) => ({
          status_page_resource_id: `resource-${resourceIndex}`,
          status,
        })),
      },
    }));
    const result = mapReportToStatusReport(
      MOCK_STATUS_REPORTS[0],
      [...updates].reverse(),
      42,
    );
    expect(result.updates.map((update) => update.status)).toEqual([
      "investigating",
      "identified",
      "resolved",
    ]);
    expect(result.report.status).toBe("resolved");
    expect(
      mapReportToStatusReport(
        MOCK_STATUS_REPORTS[0],
        updates.slice(0, 2).reverse(),
        42,
      ).report.status,
    ).toBe("identified");
    expect(result.updates[0].componentImpacts).toEqual([
      { sourceComponentId: "resource-0", impact: "operational" },
      { sourceComponentId: "resource-1", impact: "major_outage" },
    ]);
    expect(result.updates[1].componentImpacts).toEqual([
      { sourceComponentId: "resource-0", impact: "operational" },
      { sourceComponentId: "resource-1", impact: "degraded_performance" },
    ]);
  });

  test.each([false, true])(
    "retains omitted resources across updates (reverse initial order: %s)",
    (reverse) => {
      const initial = [
        { status_page_resource_id: "api", status: "downtime" },
        { status_page_resource_id: "db", status: "downtime" },
      ];
      const updates = [
        reverse ? [...initial].reverse() : initial,
        [{ status_page_resource_id: "api", status: "resolved" }],
        [{ status_page_resource_id: "db", status: "degraded" }],
        [],
        [{ status_page_resource_id: "db", status: "resolved" }],
      ].map((affected_resources, index) => ({
        ...MOCK_STATUS_UPDATES_REPORT_001[0],
        id: `update-${index}`,
        attributes: {
          ...MOCK_STATUS_UPDATES_REPORT_001[0].attributes,
          published_at: `2024-06-01T1${index}:00:00Z`,
          affected_resources,
        },
      }));
      const result = mapReportToStatusReport(
        MOCK_STATUS_REPORTS[0],
        [...updates].reverse(),
        42,
      );
      expect(result.updates.map((update) => update.status)).toEqual([
        "investigating",
        "investigating",
        "identified",
        "identified",
        "resolved",
      ]);
      expect(result.report.status).toBe("resolved");
      expect(
        mapReportToStatusReport(MOCK_STATUS_REPORTS[0], updates.slice(0, 4), 42)
          .report.status,
      ).toBe("identified");
      expect(result.updates[1].componentImpacts).toEqual([
        { sourceComponentId: "api", impact: "operational" },
      ]);
      expect(result.updates[3].componentImpacts).toEqual([]);
    },
  );

  test("uses the report state when no update names a resource", () => {
    const updates = MOCK_STATUS_UPDATES_REPORT_001.map((update) => ({
      ...update,
      attributes: { ...update.attributes, affected_resources: [] },
    }));
    const map = (aggregate_state: string | null) =>
      mapReportToStatusReport(
        {
          ...MOCK_STATUS_REPORTS[0],
          attributes: { ...MOCK_STATUS_REPORTS[0].attributes, aggregate_state },
        },
        updates,
        42,
      );

    const resolved = map("resolved");
    expect(resolved.report.status).toBe("resolved");
    expect(resolved.updates.map((update) => update.status)).toEqual([
      "investigating",
      "investigating",
      "resolved",
    ]);
    expect(map("degraded").report.status).toBe("identified");
    expect(map(null).report.status).toBe("investigating");
  });

  test("maps a resolved report with 3 updates", () => {
    const result = mapReportToStatusReport(
      MOCK_STATUS_REPORTS[0],
      MOCK_STATUS_UPDATES_REPORT_001,
      42,
      1,
    );
    expect(result.report.title).toBe("API Gateway Elevated Error Rates");
    expect(result.report.workspaceId).toBe(42);
    expect(result.report.pageId).toBe(1);
    expect(result.updates).toHaveLength(3);
    // Updates sorted by published_at
    expect(result.updates[0].message).toContain("investigating");
    expect(result.updates[2].message).toContain("resolved");
    // Last update determines report status
    expect(result.report.status).toBe("resolved");
    // sourceComponentIds from affected_resources
    expect(result.sourceComponentIds).toEqual(["bs_res_001"]);
  });

  test("maps an ongoing report with 1 update", () => {
    const result = mapReportToStatusReport(
      MOCK_STATUS_REPORTS[1],
      MOCK_STATUS_UPDATES_REPORT_002,
      42,
      1,
    );
    expect(result.report.title).toBe("Dashboard Slow Responses");
    expect(result.updates).toHaveLength(1);
    expect(result.report.status).toBe("identified");
    expect(result.sourceComponentIds).toEqual(["bs_res_002"]);
  });

  test("creates synthetic update when no updates exist", () => {
    const result = mapReportToStatusReport(MOCK_STATUS_REPORTS[0], [], 42);
    expect(result.updates).toHaveLength(1);
    expect(result.updates[0].message).toBe("API Gateway Elevated Error Rates");
    expect(result.report.pageId).toBeUndefined();
    // synthetic update inherits the report-level affected resources
    expect(result.updates[0].componentImpacts).toEqual([
      { sourceComponentId: "bs_res_001", impact: "major_outage" },
    ]);
  });

  test("maps per-update component impacts from affected_resources", () => {
    const result = mapReportToStatusReport(
      MOCK_STATUS_REPORTS[0],
      MOCK_STATUS_UPDATES_REPORT_001,
      42,
      1,
    );
    expect(result.updates[0].componentImpacts).toEqual([
      { sourceComponentId: "bs_res_001", impact: "major_outage" },
    ]);
    // resolving update clears to operational
    expect(result.updates[2].componentImpacts).toEqual([
      { sourceComponentId: "bs_res_001", impact: "operational" },
    ]);
  });
});

describe("mapReportToMaintenance", () => {
  test("maps a maintenance report with dates", () => {
    const result = mapReportToMaintenance(
      MOCK_STATUS_REPORTS[2],
      MOCK_STATUS_UPDATES_REPORT_003,
      42,
      1,
    );
    expect(result.title).toBe("Scheduled Database Maintenance");
    expect(result.workspaceId).toBe(42);
    expect(result.pageId).toBe(1);
    expect(result.from).toEqual(new Date("2024-06-15T02:00:00.000Z"));
    expect(result.to).toEqual(new Date("2024-06-15T06:00:00.000Z"));
    expect(result.sourceComponentIds).toEqual(["bs_res_001", "bs_res_002"]);
    // Message is joined from update messages
    expect(result.message).toContain("begin shortly");
    expect(result.message).toContain("completed successfully");
  });

  test("uses title as message when no updates", () => {
    const result = mapReportToMaintenance(MOCK_STATUS_REPORTS[2], [], 42);
    expect(result.message).toBe("Scheduled Database Maintenance");
  });
});

describe("mapIncidentStatus", () => {
  test("maps known statuses", () => {
    expect(mapIncidentStatus("started")).toBe("investigating");
    expect(mapIncidentStatus("acknowledged")).toBe("identified");
    expect(mapIncidentStatus("resolved")).toBe("resolved");
  });

  test("defaults to investigating", () => {
    expect(mapIncidentStatus("unknown")).toBe("investigating");
  });
});

describe("mapIncidentToStatusReport", () => {
  test("maps a fully resolved incident with 3 updates", () => {
    const result = mapIncidentToStatusReport(MOCK_INCIDENTS[0], 42, 1);
    expect(result.report.title).toBe("API Gateway Outage");
    expect(result.report.status).toBe("resolved");
    expect(result.report.workspaceId).toBe(42);
    expect(result.report.pageId).toBe(1);
    expect(result.updates).toHaveLength(3);
    expect(result.updates[0].status).toBe("investigating");
    expect(result.updates[1].status).toBe("identified");
    expect(result.updates[2].status).toBe("resolved");
    expect(result.sourceComponentIds).toEqual([]);
  });

  test("maps an acknowledged (unresolved) incident", () => {
    const result = mapIncidentToStatusReport(MOCK_INCIDENTS[1], 42, 1);
    expect(result.report.status).toBe("identified");
    expect(result.updates).toHaveLength(2);
    expect(result.sourceComponentIds).toEqual([]);
  });

  test("maps an incident with null name", () => {
    const result = mapIncidentToStatusReport(MOCK_INCIDENTS[2], 42, 1);
    expect(result.report.title).toBe("Incident on https://cdn.acmecorp.com");
    expect(result.report.status).toBe("resolved");
    expect(result.updates).toHaveLength(2);
  });

  test("maps incident with null cause", () => {
    const result = mapIncidentToStatusReport(MOCK_INCIDENTS[2], 42);
    expect(result.updates[0].message).toBe(
      "Incident detected on https://cdn.acmecorp.com",
    );
    expect(result.report.pageId).toBeUndefined();
  });
});
