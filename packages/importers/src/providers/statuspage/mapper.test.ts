import { describe, expect, it } from "vitest";

import {
  MOCK_COMPONENTS,
  MOCK_COMPONENT_GROUPS,
  MOCK_INCIDENTS,
  MOCK_PAGES,
  MOCK_SUBSCRIBERS,
} from "./fixtures";
import {
  isScheduledIncident,
  mapComponent,
  mapComponentGroup,
  mapIncidentToMaintenance,
  mapIncidentToStatusReport,
  mapIncidentUpdateStatus,
  mapPage,
  mapSubscriber,
} from "./mapper";

describe("mapPage", () => {
  it("maps a page with all fields", () => {
    const result = mapPage(MOCK_PAGES[0], 1);
    expect(result).toEqual({
      workspaceId: 1,
      title: "Acme Corp Status",
      description: "Current status and incidents for Acme Corp services",
      slug: "acmecorp",
      customDomain: "status.acmecorp.com",
      published: true,
      icon: "",
    });
  });

  it("handles null domain", () => {
    const page = { ...MOCK_PAGES[0], domain: null };
    const result = mapPage(page, 1);
    expect(result.customDomain).toBe("");
  });
});

describe("mapComponent", () => {
  it("maps a component with all fields", () => {
    const result = mapComponent(MOCK_COMPONENTS[0], 1, 10);
    expect(result).toEqual({
      workspaceId: 1,
      pageId: 10,
      type: "static",
      monitorId: null,
      name: "API Gateway",
      description: "Main API gateway for all services",
      order: 1,
    });
  });

  it("maps position to order", () => {
    const result = mapComponent(MOCK_COMPONENTS[2], 1, 10);
    expect(result.order).toBe(3);
  });
});

describe("mapComponentGroup", () => {
  it("maps a component group", () => {
    const result = mapComponentGroup(MOCK_COMPONENT_GROUPS[0], 1, 10);
    expect(result).toEqual({
      workspaceId: 1,
      pageId: 10,
      name: "Core Services",
    });
  });
});

describe("isScheduledIncident", () => {
  it("returns true for scheduled incidents", () => {
    expect(isScheduledIncident(MOCK_INCIDENTS[2])).toBe(true);
  });

  it("returns false for realtime incidents", () => {
    expect(isScheduledIncident(MOCK_INCIDENTS[0])).toBe(false);
    expect(isScheduledIncident(MOCK_INCIDENTS[1])).toBe(false);
  });
});

describe("mapIncidentToStatusReport", () => {
  it("maps a resolved incident with 4 updates", () => {
    const result = mapIncidentToStatusReport(MOCK_INCIDENTS[0], 1, 10);
    expect(result.report.title).toBe("API Gateway Elevated Error Rates");
    expect(result.report.status).toBe("resolved");
    expect(result.report.workspaceId).toBe(1);
    expect(result.report.pageId).toBe(10);
    expect(result.updates).toHaveLength(4);
    expect(result.updates[0].status).toBe("investigating");
    expect(result.updates[1].status).toBe("identified");
    expect(result.updates[2].status).toBe("monitoring");
    expect(result.updates[3].status).toBe("resolved");
    expect(result.sourceComponentIds).toEqual(["sp_comp_001"]);
  });

  it.each([
    ["2024-06-10T08:00:00.000Z", "2024-06-10T08:00:00.000Z"],
    ["2024-06-12T10:00:00.000Z", "2024-06-12T10:00:00.000Z"],
    [null, "2024-06-12T10:00:00.000Z"],
    [undefined, "2024-06-12T10:00:00.000Z"],
  ])(
    "uses display_at %s with creation-time fallback",
    (display_at, expected) => {
      const result = mapIncidentToStatusReport(
        {
          ...MOCK_INCIDENTS[0],
          incident_updates: [
            {
              ...(MOCK_INCIDENTS[0].incident_updates ?? [])[0],
              created_at: "2024-06-12T10:00:00.000Z",
              display_at,
            },
          ],
        },
        1,
      );
      expect(result.updates[0].date.toISOString()).toBe(expected);
    },
  );

  it("orders backdated updates by display time without mutating the source", () => {
    const updates = MOCK_INCIDENTS[0].incident_updates ?? [];
    const incident = {
      ...MOCK_INCIDENTS[0],
      incident_updates: [
        {
          ...updates[3],
          created_at: "2024-06-12T10:00:00Z",
          display_at: "2024-06-10T09:00:00Z",
        },
        {
          ...updates[0],
          created_at: "2024-06-12T11:00:00Z",
          display_at: "2024-06-10T08:00:00Z",
        },
      ],
    };
    const result = mapIncidentToStatusReport(incident, 1);
    expect(result.updates.map((u) => u.status)).toEqual([
      "investigating",
      "resolved",
    ]);
    expect(result.report.status).toBe("resolved");
    expect(result.updates[1].message).toContain("**Postmortem**");
    expect(incident.incident_updates.map((u) => u.status)).toEqual([
      "resolved",
      "investigating",
    ]);
  });

  it("maps an ongoing incident", () => {
    const result = mapIncidentToStatusReport(MOCK_INCIDENTS[1], 1, 10);
    expect(result.report.status).toBe("identified");
    expect(result.updates).toHaveLength(2);
    expect(result.sourceComponentIds).toEqual(["sp_comp_003"]);
  });

  it("appends postmortem to last update", () => {
    const result = mapIncidentToStatusReport(MOCK_INCIDENTS[0], 1, 10);
    const lastUpdate = result.updates[result.updates.length - 1];
    expect(lastUpdate.message).toContain("---\n\n**Postmortem**\n\n");
    expect(lastUpdate.message).toContain("## Summary");
  });

  it("does not duplicate the postmortem when a postmortem update exists", () => {
    const incident = MOCK_INCIDENTS[0];
    const updates = incident.incident_updates ?? [];
    const postmortemUpdate = {
      ...updates[updates.length - 1],
      id: "sp_upd_postmortem",
      status: "postmortem" as const,
      body: incident.postmortem_body,
      affected_components: null,
      created_at: "2099-01-01T00:00:00.000Z",
    };
    const result = mapIncidentToStatusReport(
      {
        ...incident,
        status: "postmortem",
        incident_updates: [...updates, postmortemUpdate],
      },
      1,
      10,
    );
    expect(result.report.status).toBe("resolved");
    const lastUpdate = result.updates[result.updates.length - 1];
    expect(lastUpdate.status).toBe("resolved");
    expect(lastUpdate.message).toBe(incident.postmortem_body);
  });

  it("maps per-update component impacts from affected_components", () => {
    const result = mapIncidentToStatusReport(MOCK_INCIDENTS[0], 1, 10);
    expect(result.updates[0].componentImpacts).toEqual([
      { sourceComponentId: "sp_comp_001", impact: "major_outage" },
    ]);
    expect(result.updates[2].componentImpacts).toEqual([
      { sourceComponentId: "sp_comp_001", impact: "degraded_performance" },
    ]);
    expect(result.updates[3].componentImpacts).toEqual([
      { sourceComponentId: "sp_comp_001", impact: "operational" },
    ]);
  });
});

describe("mapIncidentUpdateStatus", () => {
  for (const [input, expected] of [
    ["investigating", "investigating"],
    ["identified", "identified"],
    ["monitoring", "monitoring"],
    ["resolved", "resolved"],
    ["postmortem", "resolved"],
    ["scheduled", "investigating"],
    ["in_progress", "investigating"],
    ["verifying", "monitoring"],
    ["completed", "resolved"],
    ["unknown", "investigating"],
  ] as const) {
    it(`maps ${input} to ${expected}`, () => {
      expect(mapIncidentUpdateStatus(input)).toBe(expected);
    });
  }
});

describe("mapIncidentToMaintenance", () => {
  it("maps a scheduled incident to maintenance", () => {
    const result = mapIncidentToMaintenance(MOCK_INCIDENTS[2], 1, 10);
    expect(result.title).toBe("Scheduled Database Maintenance");
    expect(result.workspaceId).toBe(1);
    expect(result.pageId).toBe(10);
    expect(result.from).toEqual(new Date("2024-06-20T02:00:00.000Z"));
    expect(result.to).toEqual(new Date("2024-06-20T06:00:00.000Z"));
    expect(result.message).toContain("scheduled database maintenance");
  });

  it("puts the updates oldest first, each in its own paragraph", () => {
    const update = (body: string | null, date: string) => ({
      id: date,
      incident_id: MOCK_INCIDENTS[2].id,
      status: "scheduled" as const,
      body,
      display_at: date,
      created_at: date,
      updated_at: date,
    });
    const result = mapIncidentToMaintenance(
      {
        ...MOCK_INCIDENTS[2],
        incident_updates: [
          update("Maintenance is done.", "2024-06-20T06:00:00.000Z"),
          update(null, "2024-06-20T04:00:00.000Z"),
          update("Maintenance is planned.", "2024-06-12T10:00:00.000Z"),
        ],
      },
      1,
      10,
    );
    expect(result.message).toBe(
      "Maintenance is planned.\n\nMaintenance is done.",
    );
  });
});

describe("mapSubscriber", () => {
  it("maps email subscriber", () => {
    const result = mapSubscriber(MOCK_SUBSCRIBERS[0], 10);
    expect(result).toEqual({
      email: "alice@acmecorp.com",
      pageId: 10,
      confirmed: true,
      sourceComponentIds: [],
    });
  });

  it("maps email subscriber with component subscriptions", () => {
    const result = mapSubscriber(MOCK_SUBSCRIBERS[1], 10);
    expect(result).toEqual({
      email: "bob@acmecorp.com",
      pageId: 10,
      confirmed: true,
      sourceComponentIds: ["sp_comp_001", "sp_comp_003"],
    });
  });

  it("returns null for webhook subscriber", () => {
    expect(mapSubscriber(MOCK_SUBSCRIBERS[2], 10)).toBeNull();
  });

  it("returns null for sms subscriber", () => {
    expect(mapSubscriber(MOCK_SUBSCRIBERS[3], 10)).toBeNull();
  });

  it("returns null for slack subscriber", () => {
    expect(mapSubscriber(MOCK_SUBSCRIBERS[4], 10)).toBeNull();
  });

  it("returns null for subscriber with unknown mode", () => {
    const subscriber = { ...MOCK_SUBSCRIBERS[0], mode: "unknown" as const };
    expect(mapSubscriber(subscriber, 10)).toBeNull();
  });
});
