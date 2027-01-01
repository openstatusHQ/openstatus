import { db } from "@openstatus/db";
import {
  event,
  pageSubscriber,
  privateLocation,
  statusReport,
} from "@openstatus/db/src/schema";
import { getLimits } from "@openstatus/db/src/schema/plan/utils";
import {
  createIncident,
  createMonitor,
  createNotification,
  createPage,
  createPageMaintenance,
  createTestWorkspace,
} from "@openstatus/db/src/test/factories";
import { describe, expect, test } from "vitest";

import { app } from "../../../../index";
import { routes } from "../../router";

/**
 * `check:rpc` holds every `List*` method to one request and response shape.
 * This holds them to one behaviour: pages do not overlap, together they are
 * the whole list, and `total_size` is the same on every page.
 *
 * The methods come from the router, so a new paged list fails here until it
 * has a case.
 */

const ROWS = 3;

type Seed = (workspaceId: number) => Promise<Record<string, unknown>>;

/** Seeds `ROWS` rows and returns the request fields that select them. */
const CASES: Record<string, Seed> = {
  ListNotifications: async (ws) => {
    for (let i = 0; i < ROWS; i++) await createNotification(ws);
    return {};
  },
  ListMonitors: async (ws) => {
    for (let i = 0; i < ROWS; i++) await createMonitor(ws);
    return {};
  },
  ListStatusPages: async (ws) => {
    for (let i = 0; i < ROWS; i++) await createPage(ws);
    return {};
  },
  ListIncidents: async (ws) => {
    for (let i = 0; i < ROWS; i++) await createIncident(ws);
    return {};
  },
  ListMaintenances: async (ws) => {
    const page = await createPage(ws);
    for (let i = 0; i < ROWS; i++) {
      // A page shows a monitor once, so each maintenance gets its own.
      const monitor = await createMonitor(ws);
      await createPageMaintenance(ws, page.id, {
        monitorId: monitor.id,
        from: new Date(Date.now() + i * 3_600_000),
        to: new Date(Date.now() + (i + 1) * 3_600_000),
      });
    }
    return { pageId: String(page.id) };
  },
  ListStatusReports: async (ws) => {
    const page = await createPage(ws);
    for (let i = 0; i < ROWS; i++) {
      await db.insert(statusReport).values({
        workspaceId: ws,
        pageId: page.id,
        title: `list-pagination-${i}`,
        status: "investigating",
      });
    }
    return {};
  },
  ListSubscribers: async (ws) => {
    const page = await createPage(ws);
    for (let i = 0; i < ROWS; i++) {
      await db.insert(pageSubscriber).values({
        pageId: page.id,
        email: `list-pagination-${ws}-${i}@example.com`,
        token: `list-pagination-${ws}-${i}`,
        acceptedAt: new Date(),
      });
    }
    return { pageId: String(page.id) };
  },
  ListPrivateLocations: async (ws) => {
    for (let i = 0; i < ROWS; i++) {
      await db.insert(privateLocation).values({
        workspaceId: ws,
        name: `list-pagination-${i}`,
        token: `list-pagination-${ws}-${i}`,
      });
    }
    return {};
  },
  ListEvents: async (ws) => {
    for (let i = 0; i < ROWS; i++) {
      await db.insert(event).values({
        workspaceId: ws,
        type: "incident.created",
        data: { incident: String(i) },
      });
    }
    return {};
  },
  ListDrafts: async (ws) => {
    const page = await createPage(ws);
    for (let i = 0; i < ROWS; i++) {
      await call(
        "openstatus.status_report.v1.StatusReportService",
        "CreateStatusReport",
        ws,
        {
          title: `list-pagination-${i}`,
          status: "STATUS_REPORT_STATUS_INVESTIGATING",
          message: "We are looking into it.",
          date: new Date().toISOString(),
          pageId: String(page.id),
          pageComponentIds: [],
          draft: true,
        },
      );
    }
    return {};
  },
  ListWebhookDeliveries: async (ws) => {
    const service = "openstatus.webhook.v1.WebhookService";
    const created = await call(service, "CreateWebhookEndpoint", ws, {
      url: "https://hooks.example.com/list-pagination",
      eventTypes: ["incident.created"],
    });
    const id = created.json.endpoint.id;
    for (let i = 0; i < ROWS; i++) {
      await call(service, "SendWebhookTestEvent", ws, { id });
    }
    return { endpointId: id };
  },
};

/**
 * Paged lists that read Tinybird, so their rows are scripted per test in the
 * suite that owns the double: `monitor/__tests__/heartbeat.test.ts` and
 * `monitor/__tests__/monitor.test.ts` page through them. Here they only get
 * the out-of-range requests, which need no rows.
 */
const NOT_SEEDED = new Set([
  "ListMonitorHTTPResponseLogs",
  "ListMonitorHeartbeatPings",
]);

async function call(
  service: string,
  method: string,
  workspaceId: number,
  body: Record<string, unknown>,
) {
  const res = await app.request(`/rpc/${service}/${method}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      // In dev and test the key is the workspace id.
      "x-openstatus-key": String(workspaceId),
    },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: await res.json() };
}

/** The ids of a list response's items, whichever repeated fields hold them. */
function ids(json: Record<string, unknown>): string[] {
  return Object.values(json)
    .filter(Array.isArray)
    .flat()
    .map((item: { id: string }) => item.id);
}

// A paged list is a `List*` method whose request has a `limit`.
const pagedLists = routes.handlers
  .filter(
    ({ method }) =>
      method.name.startsWith("List") &&
      method.input.fields.some((field) => field.name === "limit"),
  )
  .map(({ service, method }) => ({
    service: service.typeName,
    method: method.name,
  }));

/**
 * A workspace of the case's own. Sibling suites insert into the seeded ones,
 * and another case's rows (its pages, the events its calls record) would
 * count towards this one's list.
 */
async function ownWorkspace() {
  const fixture = await createTestWorkspace({
    limits: JSON.stringify({ ...getLimits("team"), "private-locations": true }),
  });
  return fixture.workspace.id;
}

describe("every paged List* method", () => {
  test("has a case here", () => {
    const known = new Set([...Object.keys(CASES), ...NOT_SEEDED]);
    expect(
      pagedLists.map((l) => l.method).filter((m) => !known.has(m)),
    ).toEqual([]);
    const paged = new Set(pagedLists.map((l) => l.method));
    expect([...known].filter((m) => !paged.has(m))).toEqual([]);
  });

  test.each(pagedLists.filter((l) => l.method in CASES))(
    "$method pages without overlap and keeps total_size",
    async ({ service, method }) => {
      const workspaceId = await ownWorkspace();
      const selector = await CASES[method](workspaceId);
      const list = async (page: Record<string, unknown>) => {
        const res = await call(service, method, workspaceId, {
          ...selector,
          ...page,
        });
        expect(res.status, JSON.stringify(res.json)).toBe(200);
        return { ids: ids(res.json), totalSize: res.json.totalSize };
      };

      const all = await list({});
      expect(all.ids).toHaveLength(ROWS);
      expect(new Set(all.ids).size).toBe(ROWS);
      expect(all.totalSize).toBe(ROWS);

      const first = await list({ limit: 2 });
      const second = await list({ limit: 2, offset: 2 });
      const past = await list({ limit: 2, offset: ROWS + 1 });
      expect(first.ids).toHaveLength(2);
      expect(second.ids).toHaveLength(ROWS - 2);
      expect(past.ids).toEqual([]);
      expect([...first.ids, ...second.ids]).toEqual(all.ids);
      for (const page of [first, second, past]) {
        expect(page.totalSize).toBe(ROWS);
      }
    },
  );

  // The handlers do not clamp, so the interceptor has to turn these away,
  // before the handler looks anything up.
  test.each(pagedLists)(
    "$method rejects a limit or offset out of range",
    async ({ service, method }) => {
      const workspaceId = await ownWorkspace();
      const selector = { id: "1", pageId: "1", endpointId: "1" };
      for (const page of [{ limit: 0 }, { limit: 101 }, { offset: -1 }]) {
        const res = await call(service, method, workspaceId, {
          ...selector,
          ...page,
        });
        expect(res.json.code, JSON.stringify(page)).toBe("invalid_argument");
      }
    },
  );
});
