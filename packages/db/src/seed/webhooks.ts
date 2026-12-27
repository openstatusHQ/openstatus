import { randomBytes } from "node:crypto";

import type { event, webhookDelivery, webhookEndpoint } from "../schema";

type InsertEvent = typeof event.$inferInsert;
type InsertEndpoint = typeof webhookEndpoint.$inferInsert;
type InsertDelivery = typeof webhookDelivery.$inferInsert;

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** `DELIVERY_DEADLINE_SECONDS` in `@openstatus/webhook`, which db cannot import. */
const DEADLINE = 24 * HOUR;

/**
 * The attempts a delivery that keeps failing has made `age` after its first
 * one, on the delivery backoff (`min(60 s x 2^attempt, 4 h)`), and when the
 * last of them ran.
 */
function failingRound(age: number): { attempts: number; lastAt: number } {
  let attempts = 1;
  let lastAt = 0;
  for (;;) {
    const next = lastAt + Math.min(MIN * 2 ** (attempts - 1), 4 * HOUR);
    if (next > Math.min(age, DEADLINE)) return { attempts, lastAt };
    lastAt = next;
    attempts += 1;
  }
}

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

/**
 * Every way an attempt round ends, cycled over the story. A failed one has no
 * `attempts`: `deliver` works them out from its age, and leaves it pending
 * while it is still inside the deadline.
 */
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
  { status: "failed", lastError: "Request timed out after 15s" },
];

/**
 * Workspace 1's webhooks: three endpoints (everything, a subset, one disabled
 * for failing), a few days of events, and their deliveries in every state the
 * dashboard draws: delivered, retried, still retrying, failed, replayed, a
 * test, one not yet sent.
 */
export function webhooksSeed(): {
  endpoints: InsertEndpoint[];
  events: InsertEvent[];
  deliveries: InsertDelivery[];
} {
  const now = Date.now();
  const firstAt = now - 3 * DAY;
  const step = (3 * DAY - 20 * MIN) / (STORY.length - 1);

  const events: InsertEvent[] = STORY.map(([type, data], i) => ({
    id: i + 1,
    workspaceId: 1,
    type,
    data,
    createdAt: new Date(firstAt + i * step),
  }));

  // the legacy receiver was disabled when the first delivery it was sent
  // ran out its deadline
  const firstLegacy = events.find((e) => e.type === "monitor.updated");
  const legacyDisabledAt = new Date(
    ((firstLegacy?.createdAt as Date | undefined)?.getTime() ?? firstAt) +
      DEADLINE,
  );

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
      disabledAt: legacyDisabledAt,
      createdAt: new Date(now - 90 * DAY),
      updatedAt: legacyDisabledAt,
    },
  ];

  const deliveries: InsertDelivery[] = [];
  const deliver = (
    e: InsertEvent,
    endpointId: number,
    rest: Partial<InsertDelivery>,
  ) => {
    const createdAt = e.createdAt as Date;
    const base = {
      id: deliveries.length + 1,
      workspaceId: 1,
      eventId: e.id as number,
      endpointId,
      trigger: "event" as const,
      createdAt,
    };
    if (rest.status === "failed" && rest.attempts === undefined) {
      // it fails until the deadline, and is still retrying before that
      const age = now - createdAt.getTime();
      const { attempts, lastAt } = failingRound(age);
      const expired = age >= DEADLINE;
      deliveries.push({
        ...base,
        ...rest,
        status: expired ? "failed" : "pending",
        attempts,
        lastAttemptAt: new Date(createdAt.getTime() + lastAt),
        completedAt: expired ? new Date(createdAt.getTime() + DEADLINE) : null,
      });
      return;
    }
    const unsent = rest.status === "pending";
    const done = new Date(
      Math.min(createdAt.getTime() + (rest.attempts ?? 1) * 4000, now),
    );
    deliveries.push({
      ...base,
      lastAttemptAt: unsent ? null : done,
      completedAt: unsent ? null : done,
      ...rest,
    });
  };

  events.forEach((e, i) => {
    const last = i === events.length - 1;
    for (const endpoint of endpoints) {
      if (!endpoint.eventTypes.includes(e.type)) continue;
      const createdAt = e.createdAt as Date;
      if (endpoint.status === "disabled") {
        // only what it was sent before it was disabled, all failed: the
        // first by its deadline, the rest abandoned when the endpoint went
        const disabledAt = endpoint.disabledAt as Date;
        if (createdAt < disabledAt) {
          const age = disabledAt.getTime() - createdAt.getTime();
          const { attempts, lastAt } = failingRound(age);
          deliver(e, endpoint.id as number, {
            status: "failed",
            attempts,
            responseStatus: 500,
            responseBody: '{"error":"upstream timeout"}',
            lastError: age >= DEADLINE ? "HTTP 500" : "Endpoint disabled",
            lastAttemptAt: new Date(createdAt.getTime() + lastAt),
            completedAt: disabledAt,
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
      const replayAt = createdAt.getTime() + DEADLINE + HOUR;
      if (outcome.status === "failed" && endpoint.id === 1 && replayAt < now) {
        const at = new Date(replayAt);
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
