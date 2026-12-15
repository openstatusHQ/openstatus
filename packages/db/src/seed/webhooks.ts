import { randomBytes } from "node:crypto";

import type { event, webhookDelivery, webhookEndpoint } from "../schema";

type InsertEvent = typeof event.$inferInsert;
type InsertEndpoint = typeof webhookEndpoint.$inferInsert;
type InsertDelivery = typeof webhookDelivery.$inferInsert;

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** A fresh signing secret per seed run, so no secret lives in the repo. */
const secret = () => `whsec_${randomBytes(24).toString("base64")}`;

const ALL = [
  "status_report",
  "status_report_update",
  "maintenance",
  "maintenance_update",
  "incident",
  "monitor",
  "status_page",
  "page_component",
  "notification",
  "private_location",
].flatMap((family) =>
  ["created", "updated", "deleted"].map((verb) => `${family}.${verb}`),
);

/** What the seeded workspace did, oldest first; ids are seeded rows. */
const STORY: [type: string, data: Record<string, string>][] = [
  ["monitor.created", { monitor: "1" }],
  ["status_page.created", { status_page: "1" }],
  ["page_component.created", { page_component: "1" }],
  ["notification.created", { notification: "1" }],
  ["monitor.updated", { monitor: "1" }],
  ["maintenance.created", { maintenance: "1" }],
  ["maintenance_update.created", { maintenance_update: "1", maintenance: "1" }],
  ["maintenance.updated", { maintenance: "1" }],
  ["status_report.created", { status_report: "1" }],
  [
    "status_report_update.created",
    { status_report_update: "1", status_report: "1" },
  ],
  [
    "status_report_update.created",
    { status_report_update: "2", status_report: "1" },
  ],
  ["status_report.updated", { status_report: "1" }],
  ["page_component.updated", { page_component: "2" }],
  ["monitor.updated", { monitor: "3" }],
  ["notification.updated", { notification: "1" }],
  ["status_page.updated", { status_page: "1" }],
  ["incident.created", { incident: "1" }],
  ["incident.updated", { incident: "1" }],
  ["status_report.created", { status_report: "2" }],
  [
    "status_report_update.created",
    { status_report_update: "5", status_report: "2" },
  ],
  ["incident.updated", { incident: "1" }],
  [
    "status_report_update.updated",
    { status_report_update: "5", status_report: "2" },
  ],
  ["status_report.updated", { status_report: "2" }],
  ["monitor.updated", { monitor: "4" }],
  ["maintenance.created", { maintenance: "2" }],
  ["page_component.updated", { page_component: "1" }],
  ["incident.updated", { incident: "1" }],
  ["monitor.updated", { monitor: "1" }],
  ["status_page.updated", { status_page: "2" }],
  ["incident.created", { incident: "2" }],
  ["notification.updated", { notification: "1" }],
  ["monitor.updated", { monitor: "2" }],
];

/** Every way a finished attempt round looks, cycled over the story. */
const OUTCOMES: Pick<
  InsertDelivery,
  "status" | "attempts" | "responseStatus" | "responseBody" | "lastError"
>[] = [
  {
    status: "success",
    attempts: 1,
    responseStatus: 200,
    responseBody: '{"ok":true}',
  },
  { status: "success", attempts: 1, responseStatus: 204, responseBody: "" },
  {
    status: "success",
    attempts: 1,
    responseStatus: 200,
    responseBody: '{"ok":true}',
  },
  {
    status: "success",
    attempts: 3,
    responseStatus: 200,
    responseBody: '{"ok":true}',
  },
  {
    status: "failed",
    attempts: 6,
    responseStatus: 503,
    responseBody: '{"error":"service unavailable"}',
    lastError: "HTTP 503",
  },
  {
    status: "success",
    attempts: 1,
    responseStatus: 202,
    responseBody: "accepted",
  },
  {
    status: "success",
    attempts: 2,
    responseStatus: 200,
    responseBody: '{"ok":true}',
  },
  { status: "failed", attempts: 6, lastError: "Request timed out after 15s" },
];

/**
 * Workspace 1's webhooks: three endpoints (everything, a subset, one disabled
 * for failing), a few days of events, and their deliveries in every state the
 * dashboard draws: delivered, retried, failed, replayed, a test, one pending.
 */
export function webhooksSeed(): {
  endpoints: InsertEndpoint[];
  events: InsertEvent[];
  deliveries: InsertDelivery[];
} {
  const now = Date.now();
  const firstAt = now - 3 * DAY;
  const step = (3 * DAY - 20 * MIN) / (STORY.length - 1);

  const endpoints: InsertEndpoint[] = [
    {
      id: 1,
      workspaceId: 1,
      url: "https://hooks.acme.dev/openstatus",
      description: "Everything, for the ops bus",
      eventTypes: ALL,
      secret: secret(),
      createdAt: new Date(now - 30 * DAY),
      updatedAt: new Date(now - 30 * DAY),
    },
    {
      id: 2,
      workspaceId: 1,
      url: "https://api.example.com/webhooks/incidents",
      description: "Incident and status report sync",
      eventTypes: [
        "status_report.created",
        "status_report.updated",
        "status_report.deleted",
        "incident.created",
        "incident.updated",
        "maintenance.created",
      ],
      secret: secret(),
      createdAt: new Date(now - 12 * DAY),
      updatedAt: new Date(now - 12 * DAY),
    },
    {
      id: 3,
      workspaceId: 1,
      url: "https://old.example.org/hook",
      description: "Legacy receiver",
      eventTypes: ["monitor.updated"],
      secret: secret(),
      status: "disabled",
      disabledReason: "failing",
      disabledAt: new Date(firstAt + 12 * HOUR),
      createdAt: new Date(now - 90 * DAY),
      updatedAt: new Date(firstAt + 12 * HOUR),
    },
  ];

  const events: InsertEvent[] = STORY.map(([type, data], i) => ({
    id: i + 1,
    workspaceId: 1,
    type,
    data,
    createdAt: new Date(firstAt + i * step),
  }));

  const deliveries: InsertDelivery[] = [];
  const deliver = (
    e: InsertEvent,
    endpointId: number,
    rest: Partial<InsertDelivery>,
  ) => {
    const createdAt = e.createdAt as Date;
    const pending = rest.status === "pending";
    // a failed round ran its whole backoff; a delivered one took seconds
    const took =
      rest.status === "failed" ? 8 * HOUR : (rest.attempts ?? 1) * 4000;
    const done = new Date(Math.min(createdAt.getTime() + took, now));
    deliveries.push({
      id: deliveries.length + 1,
      workspaceId: 1,
      eventId: e.id as number,
      endpointId,
      trigger: "event",
      createdAt,
      lastAttemptAt: pending ? null : done,
      completedAt: pending ? null : done,
      ...rest,
    });
  };

  events.forEach((e, i) => {
    const last = i === events.length - 1;
    for (const endpoint of endpoints) {
      if (!endpoint.eventTypes.includes(e.type)) continue;
      const createdAt = e.createdAt as Date;
      if (endpoint.status === "disabled") {
        // only what it was sent before it was disabled, all failed
        if (createdAt < (endpoint.disabledAt as Date)) {
          deliver(e, endpoint.id as number, {
            status: "failed",
            attempts: 6,
            responseStatus: 500,
            responseBody: '{"error":"upstream timeout"}',
            lastError: "HTTP 500",
          });
        }
        continue;
      }
      // the newest event is still on its way to the first endpoint
      if (last && endpoint.id === 1) {
        deliver(e, 1, { status: "pending", attempts: 0 });
        continue;
      }
      const outcome = OUTCOMES[(i + (endpoint.id as number)) % OUTCOMES.length];
      if (!outcome) continue;
      deliver(e, endpoint.id as number, outcome);
      // a failed delivery someone replayed once the receiver was back
      if (outcome.status === "failed" && endpoint.id === 1 && i % 2 === 0) {
        const at = new Date(Math.min(createdAt.getTime() + 9 * HOUR, now));
        deliver(e, 1, {
          trigger: "replay",
          status: "success",
          attempts: 1,
          responseStatus: 200,
          responseBody: '{"ok":true}',
          createdAt: at,
          lastAttemptAt: at,
          completedAt: at,
        });
      }
    }
  });

  // "Send test": its own event, sent to the one endpoint it was asked for
  const testAt = new Date(now - 6 * MIN);
  const test: InsertEvent = {
    id: events.length + 1,
    workspaceId: 1,
    type: "webhook.test",
    data: {},
    createdAt: testAt,
  };
  events.push(test);
  deliver(test, 1, {
    trigger: "test",
    status: "success",
    attempts: 1,
    responseStatus: 200,
    responseBody: '{"ok":true}',
  });

  // ids follow creation, as they would had the rows been written live
  deliveries.sort(
    (a, b) => (a.createdAt as Date).getTime() - (b.createdAt as Date).getTime(),
  );
  deliveries.forEach((delivery, i) => {
    delivery.id = i + 1;
  });

  return { endpoints, events, deliveries };
}
