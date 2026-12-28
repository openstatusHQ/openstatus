import type { RouterOutputs } from "@openstatus/api";
import { describe, expect, test } from "vitest";

import { matchV2Endpoint, toStatuspageV2 } from "./statuspage-v2";

type Page = NonNullable<RouterOutputs["statusPage"]["get"]>;

const BASE = "https://status.acme.com";
const NOW = new Date("2026-06-19T12:00:00.000Z").getTime();
const d = (iso: string) => new Date(iso);

const api = {
  id: 11,
  name: "API",
  description: "REST API",
  groupId: null,
  createdAt: d("2026-01-01T00:00:00.000Z"),
  updatedAt: d("2026-01-02T00:00:00.000Z"),
};
const cdn = {
  id: 12,
  name: "CDN",
  description: "",
  groupId: 7,
  createdAt: d("2026-01-01T00:00:00.000Z"),
  updatedAt: d("2026-01-01T00:00:00.000Z"),
};

const page = {
  id: 3,
  title: "Acme Status",
  status: "degraded",
  slug: "acme",
  customDomain: "status.acme.com",
  defaultTimezone: "Europe/Berlin",
  updatedAt: d("2026-06-19T11:00:00.000Z"),
  pageComponentGroups: [
    {
      id: 7,
      name: "Edge",
      createdAt: d("2026-01-01T00:00:00.000Z"),
      updatedAt: d("2026-01-03T00:00:00.000Z"),
    },
  ],
  trackers: [
    { type: "component", component: { ...api, status: "error" }, order: 0 },
    {
      type: "group",
      groupId: 7,
      groupName: "Edge",
      components: [{ ...cdn, status: "success" }],
      status: "success",
      order: 1,
    },
  ],
  statusReports: [
    {
      id: 1,
      title: "API latency",
      status: "monitoring",
      createdAt: d("2026-06-19T10:00:00.000Z"),
      updatedAt: d("2026-06-19T10:45:00.000Z"),
      statusReportsToPageComponents: [{ pageComponent: api }],
      // Stored order is not relied on: the mapper sorts.
      statusReportUpdates: [
        {
          id: 101,
          status: "investigating",
          message: "Looking into it.",
          date: d("2026-06-19T10:05:00.000Z"),
          statusReportUpdateToPageComponents: [
            { pageComponentId: 11, impact: "major_outage" },
          ],
        },
        {
          id: 102,
          status: "monitoring",
          message: "A fix is out.",
          date: d("2026-06-19T10:45:00.000Z"),
          statusReportUpdateToPageComponents: [
            { pageComponentId: 11, impact: "degraded_performance" },
          ],
        },
      ],
    },
    {
      id: 2,
      title: "Old outage",
      status: "resolved",
      createdAt: d("2026-06-01T10:00:00.000Z"),
      updatedAt: d("2026-06-01T11:00:00.000Z"),
      statusReportsToPageComponents: [],
      statusReportUpdates: [
        {
          id: 90,
          status: "investigating",
          message: "Down.",
          date: d("2026-06-01T10:00:00.000Z"),
          statusReportUpdateToPageComponents: [],
        },
        {
          id: 91,
          status: "resolved",
          message: "Back.",
          date: d("2026-06-01T11:00:00.000Z"),
          statusReportUpdateToPageComponents: [],
        },
      ],
    },
  ],
  maintenances: [
    {
      id: 5,
      title: "DB upgrade",
      message: "We will upgrade the database.",
      from: d("2026-06-20T00:00:00.000Z"),
      to: d("2026-06-20T01:00:00.000Z"),
      createdAt: d("2026-06-18T09:00:00.000Z"),
      updatedAt: d("2026-06-18T09:00:00.000Z"),
      maintenancesToPageComponents: [{ pageComponent: cdn }],
      maintenanceUpdates: [],
    },
    {
      id: 6,
      title: "Cache flush",
      message: "",
      from: d("2026-06-19T11:30:00.000Z"),
      to: d("2026-06-19T12:30:00.000Z"),
      createdAt: d("2026-06-18T09:00:00.000Z"),
      updatedAt: d("2026-06-18T09:00:00.000Z"),
      maintenancesToPageComponents: [],
      maintenanceUpdates: [
        {
          id: 61,
          message: "Starting soon.",
          date: d("2026-06-19T11:00:00.000Z"),
        },
        {
          id: 62,
          message: "Under way.",
          date: d("2026-06-19T11:40:00.000Z"),
        },
      ],
    },
    {
      id: 4,
      title: "Last month",
      message: "Done.",
      from: d("2026-05-20T00:00:00.000Z"),
      to: d("2026-05-20T01:00:00.000Z"),
      createdAt: d("2026-05-18T09:00:00.000Z"),
      updatedAt: d("2026-05-18T09:00:00.000Z"),
      maintenancesToPageComponents: [],
      maintenanceUpdates: [],
    },
  ],
} as unknown as Page;

const PAGE_BLOCK = {
  id: "3",
  name: "Acme Status",
  url: BASE,
  time_zone: "Europe/Berlin",
  updated_at: "2026-06-19T11:00:00.000Z",
};

// Keys of the objects Statuspage returns, read from a live v2 response.
const COMPONENT_KEYS = [
  "created_at",
  "description",
  "group",
  "group_id",
  "id",
  "name",
  "only_show_if_degraded",
  "page_id",
  "position",
  "showcase",
  "start_date",
  "status",
  "updated_at",
];
const INCIDENT_KEYS = [
  "components",
  "created_at",
  "id",
  "impact",
  "incident_updates",
  "monitoring_at",
  "name",
  "page_id",
  "resolved_at",
  "shortlink",
  "started_at",
  "status",
  "updated_at",
];
const UPDATE_KEYS = [
  "affected_components",
  "body",
  "created_at",
  "custom_tweet",
  "deliver_notifications",
  "display_at",
  "id",
  "incident_id",
  "status",
  "tweet_id",
  "updated_at",
];

function get<T = Record<string, unknown>[]>(
  endpoint: Parameters<typeof toStatuspageV2>[0],
  key: string,
) {
  const payload = toStatuspageV2(endpoint, page, BASE, NOW) as Record<
    string,
    unknown
  >;
  return payload[key] as T;
}

describe("matchV2Endpoint", () => {
  test("every Statuspage v2 path", () => {
    const cases: [string[], string][] = [
      [["summary.json"], "summary"],
      [["status.json"], "status"],
      [["components.json"], "components"],
      [["incidents.json"], "incidents"],
      [["incidents", "unresolved.json"], "incidents-unresolved"],
      [["scheduled-maintenances.json"], "maintenances"],
      [["scheduled-maintenances", "upcoming.json"], "maintenances-upcoming"],
      [["scheduled-maintenances", "active.json"], "maintenances-active"],
    ];
    for (const [path, endpoint] of cases) {
      expect(matchV2Endpoint(path)).toEqual({ endpoint, slug: null });
    }
  });

  test("path-based slug prefix", () => {
    expect(matchV2Endpoint(["acme", "summary.json"])).toEqual({
      endpoint: "summary",
      slug: "acme",
    });
    expect(matchV2Endpoint(["acme", "incidents", "unresolved.json"])).toEqual({
      endpoint: "incidents-unresolved",
      slug: "acme",
    });
  });

  test("a slug named like a path segment still resolves", () => {
    expect(matchV2Endpoint(["incidents", "summary.json"])).toEqual({
      endpoint: "summary",
      slug: "incidents",
    });
  });

  test("unknown shapes → null", () => {
    expect(matchV2Endpoint([])).toBeNull();
    expect(matchV2Endpoint(["summary"])).toBeNull();
    expect(matchV2Endpoint(["current.json"])).toBeNull();
    expect(matchV2Endpoint(["a", "b", "summary.json"])).toBeNull();
    // Inherited object keys are not endpoints.
    expect(matchV2Endpoint(["constructor"])).toBeNull();
    expect(matchV2Endpoint(["acme", "toString"])).toBeNull();
    expect(matchV2Endpoint(["__proto__"])).toBeNull();
    expect(matchV2Endpoint(["a", "b", "incidents", "unresolved.json"])).toBe(
      null,
    );
  });
});

describe("status.json", () => {
  test("page block and indicator", () => {
    expect(toStatuspageV2("status", page, BASE, NOW)).toEqual({
      page: PAGE_BLOCK,
      status: { indicator: "minor", description: "Degraded Performance" },
    });
  });
});

describe("components.json", () => {
  const components = get("components", "components");

  test("groups are entries of their own, children point back", () => {
    expect(components.map((c) => [c.id, c.group, c.group_id])).toEqual([
      ["11", false, null],
      ["group-7", true, null],
      ["12", false, "group-7"],
    ]);
    expect(components[1].components).toEqual(["12"]);
  });

  test("components carry every Statuspage key", () => {
    expect(Object.keys(components[0]).sort()).toEqual(COMPONENT_KEYS);
    expect(components[0]).toMatchObject({
      name: "API",
      status: "major_outage",
      description: "REST API",
      page_id: "3",
      position: 1,
      created_at: "2026-01-01T00:00:00.000Z",
    });
    // an empty description is null, as on Statuspage
    expect(components[2].description).toBeNull();
  });
});

describe("incidents", () => {
  test("incidents.json lists resolved incidents too, newest first", () => {
    const incidents = get("incidents", "incidents");
    expect(incidents.map((i) => i.id)).toEqual(["1", "2"]);
    expect(Object.keys(incidents[0]).sort()).toEqual(
      [...INCIDENT_KEYS, "reminder_intervals"].sort(),
    );
  });

  test("incidents/unresolved.json drops resolved ones", () => {
    expect(get("incidents-unresolved", "incidents").map((i) => i.id)).toEqual([
      "1",
    ]);
  });

  test("timestamps, impact and shortlink", () => {
    const [open, old] = get("incidents", "incidents");
    expect(open).toMatchObject({
      name: "API latency",
      status: "monitoring",
      // worst impact any update recorded
      impact: "critical",
      started_at: "2026-06-19T10:05:00.000Z",
      updated_at: "2026-06-19T10:45:00.000Z",
      monitoring_at: "2026-06-19T10:45:00.000Z",
      resolved_at: null,
      shortlink: `${BASE}/events/report/1`,
      page_id: "3",
    });
    expect(old).toMatchObject({
      // no impact rows: the page shows such a report as degraded
      impact: "minor",
      resolved_at: "2026-06-01T11:00:00.000Z",
    });
  });

  test("updates are newest first and track each component's status", () => {
    const [open] = get("incidents", "incidents");
    const updates = open.incident_updates as Record<string, unknown>[];
    expect(updates.map((u) => u.id)).toEqual(["102", "101"]);
    expect(Object.keys(updates[0]).sort()).toEqual(UPDATE_KEYS);
    expect(updates[0]).toMatchObject({
      incident_id: "1",
      status: "monitoring",
      body: "A fix is out.",
      display_at: "2026-06-19T10:45:00.000Z",
      affected_components: [
        {
          code: "11",
          name: "API",
          old_status: "major_outage",
          new_status: "degraded_performance",
        },
      ],
    });
    expect(updates[1].affected_components).toEqual([
      {
        code: "11",
        name: "API",
        old_status: "operational",
        new_status: "major_outage",
      },
    ]);
  });

  test("affected components carry the live status", () => {
    const [open, old] = get("incidents", "incidents");
    expect(open.components).toMatchObject([
      { id: "11", name: "API", status: "major_outage" },
    ]);
    expect(old.components).toEqual([]);
    expect(
      (old.incident_updates as Record<string, unknown>[])[0]
        .affected_components,
    ).toBeNull();
  });
});

describe("scheduled maintenances", () => {
  test("scheduled-maintenances.json lists past windows too", () => {
    const all = get("maintenances", "scheduled_maintenances");
    expect(all.map((m) => [m.id, m.status])).toEqual([
      ["5", "scheduled"],
      ["6", "in_progress"],
      ["4", "completed"],
    ]);
    expect(all[2].resolved_at).toBe("2026-05-20T01:00:00.000Z");
    expect(all[0].resolved_at).toBeNull();
  });

  test("upcoming.json and active.json split by window", () => {
    expect(
      get("maintenances-upcoming", "scheduled_maintenances").map((m) => m.id),
    ).toEqual(["5"]);
    expect(
      get("maintenances-active", "scheduled_maintenances").map((m) => m.id),
    ).toEqual(["6"]);
  });

  test("a maintenance has the incident keys plus its window", () => {
    const [upcoming] = get("maintenances-upcoming", "scheduled_maintenances");
    expect(Object.keys(upcoming).sort()).toEqual(
      [...INCIDENT_KEYS, "scheduled_for", "scheduled_until"].sort(),
    );
    expect(upcoming).toMatchObject({
      impact: "maintenance",
      scheduled_for: "2026-06-20T00:00:00.000Z",
      scheduled_until: "2026-06-20T01:00:00.000Z",
      shortlink: `${BASE}/events/maintenance/5`,
    });
    expect(upcoming.components).toMatchObject([
      { id: "12", group_id: "group-7", status: "operational" },
    ]);
  });

  test("the message stands in when a window has no updates", () => {
    const [upcoming] = get("maintenances-upcoming", "scheduled_maintenances");
    expect(upcoming.incident_updates).toMatchObject([
      {
        id: "5-announcement",
        status: "scheduled",
        body: "We will upgrade the database.",
        incident_id: "5",
      },
    ]);
  });

  test("updates are newest first, stamped with the window's phase", () => {
    const [active] = get("maintenances-active", "scheduled_maintenances");
    const updates = active.incident_updates as Record<string, unknown>[];
    expect(updates.map((u) => [u.id, u.status])).toEqual([
      ["62", "in_progress"],
      ["61", "scheduled"],
    ]);
    expect(Object.keys(updates[0]).sort()).toEqual(UPDATE_KEYS);
  });
});

describe("summary.json", () => {
  const summary = toStatuspageV2("summary", page, BASE, NOW) as unknown as {
    page: unknown;
    components: Record<string, unknown>[];
    incidents: Record<string, unknown>[];
    scheduled_maintenances: Record<string, unknown>[];
  };

  test("has Statuspage's five top-level keys", () => {
    expect(Object.keys(summary).sort()).toEqual([
      "components",
      "incidents",
      "page",
      "scheduled_maintenances",
      "status",
    ]);
    expect(summary.page).toEqual(PAGE_BLOCK);
  });

  test("only unresolved incidents and upcoming or active maintenance", () => {
    expect(summary.incidents.map((i) => i.id)).toEqual(["1"]);
    expect(summary.scheduled_maintenances.map((m) => m.id)).toEqual(["5", "6"]);
    expect(summary.components).toHaveLength(3);
  });

  test("survives a page with nothing on it", () => {
    const empty = {
      ...page,
      trackers: [],
      statusReports: [],
      maintenances: [],
      pageComponentGroups: [],
      status: "success",
    } as unknown as Page;
    expect(toStatuspageV2("summary", empty, BASE, NOW)).toEqual({
      page: PAGE_BLOCK,
      components: [],
      incidents: [],
      scheduled_maintenances: [],
      status: { indicator: "none", description: "All Systems Operational" },
    });
  });
});
