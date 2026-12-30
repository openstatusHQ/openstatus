import { createInitialState } from "@openstatus/escalation";

import type {
  alert,
  alertEvent,
  alertSource,
  escalationRun,
  escalationRunEvent,
} from "../schema";
import { escalationPathsSeed } from "./escalation-paths";

type Source = typeof alertSource.$inferInsert;
type Event = typeof alertEvent.$inferInsert;
type Alert = typeof alert.$inferInsert;
type Run = typeof escalationRun.$inferInsert;
type RunEvent = typeof escalationRunEvent.$inferInsert;

const MINUTE = 60_000;

/**
 * What the on-call pages show once alerts have come in: two sources, the
 * alerts they opened and the runs those started, dated back from `now`.
 *
 * Every run has ended. A running one would be picked up by the local
 * scheduler and notify the seeded channel.
 */
export function onCallSeed(now = new Date()): {
  sources: Source[];
  events: Event[];
  alerts: Alert[];
  runs: Run[];
  runEvents: RunEvent[];
} {
  const ago = (minutes: number) => new Date(now.getTime() - minutes * MINUTE);
  const [production, followTheSun] = escalationPathsSeed();
  if (!production?.id || !followTheSun?.id) {
    throw new Error("the on-call seed needs the first two seeded paths");
  }

  const sources: Source[] = [
    {
      id: 1,
      workspaceId: 1,
      name: "Alertmanager",
      kind: "alertmanager",
      // local only: a real source gets random ones from the service
      token: "seed-alertmanager-token-0000000001",
      verify: { mode: "header", header: "authorization", prefix: "Bearer " },
      signingSecret: "seed-alertmanager-secret-000000001",
      decode: "json",
      createdBy: 1,
      updatedBy: 1,
      lastReceivedAt: ago(4),
      createdAt: ago(60 * 24 * 14),
    },
    {
      id: 2,
      workspaceId: 1,
      name: "Sentry",
      kind: "sentry",
      token: "seed-sentry-token-000000000000002",
      verify: {
        mode: "hmac",
        header: "sentry-hook-signature",
        encoding: "hex",
      },
      signingSecret: "seed-sentry-secret-00000000000002",
      decode: "json",
      createdBy: 1,
      updatedBy: 1,
      lastReceivedAt: ago(60 * 26),
      createdAt: ago(60 * 24 * 9),
    },
  ];

  // title, severity, source, first seen and resolved (minutes ago), requests,
  // and how its run ended
  const incidents = [
    {
      title: "API p99 latency above 2s",
      severity: "critical",
      sourceId: 1,
      first: 12,
      resolved: null,
      count: 3,
      path: production,
      end: { status: "acknowledged", at: 9 },
    },
    {
      title: "Checkout: payment provider timeouts",
      severity: "major",
      sourceId: 1,
      first: 95,
      resolved: 61,
      count: 6,
      path: followTheSun,
      end: { status: "resolved", at: 61 },
    },
    {
      title: "TypeError: cannot read properties of undefined",
      severity: "minor",
      sourceId: 2,
      first: 60 * 26,
      resolved: null,
      count: 14,
      path: followTheSun,
      end: { status: "completed", at: 60 * 25 },
    },
    {
      title: "Disk usage above 85% on db-replica-2",
      severity: "major",
      sourceId: 1,
      first: 60 * 30,
      resolved: 60 * 28,
      count: 2,
      path: production,
      end: { status: "canceled", at: 60 * 29 },
    },
    {
      title: "Queue depth growing on worker-eu",
      severity: "info",
      sourceId: 1,
      first: 60 * 50,
      resolved: 60 * 49,
      count: 1,
      path: production,
      end: { status: "failed", at: 60 * 50 },
    },
  ] as const;

  const events: Event[] = [];
  const alerts: Alert[] = [];
  const runs: Run[] = [];
  const runEvents: RunEvent[] = [];

  // oldest first: a list of runs is read newest id first
  for (const [index, incident] of [...incidents].reverse().entries()) {
    const id = index + 1;
    const last = incident.resolved ?? Math.max(incident.first - 8, 1);
    events.push({
      id,
      workspaceId: 1,
      sourceId: incident.sourceId,
      deliveryId: `seed-${id}`,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: incident.title }),
      status: "processed",
      result: { opened: 1, updated: 0, resolved: 0, ignored: 0 },
      receivedAt: ago(incident.first),
      processedAt: ago(incident.first),
    });
    alerts.push({
      id,
      workspaceId: 1,
      sourceId: incident.sourceId,
      dedupKey: `seed-${id}`,
      status: incident.resolved === null ? "firing" : "resolved",
      severity: incident.severity,
      title: incident.title,
      eventCount: incident.count,
      firstSeenAt: ago(incident.first),
      lastSeenAt: ago(last),
      resolvedAt: incident.resolved === null ? null : ago(incident.resolved),
      firstEventId: id,
      lastEventId: id,
      createdAt: ago(incident.first),
      updatedAt: ago(last),
    });
    const ended = ago(incident.end.at);
    runs.push({
      id,
      workspaceId: 1,
      pathId: incident.path.id as number,
      alertId: id,
      pathVersion: 1,
      definitionSnapshot: incident.path.definition,
      idempotencyKey: `seed-${id}`,
      title: incident.title,
      severity: incident.severity,
      triggerPayload: { severity: incident.severity },
      liveAttributes: {},
      status: incident.end.status,
      state: createInitialState(),
      stepSeq: 1,
      nextStepAt: null,
      acknowledgedAt: incident.end.status === "acknowledged" ? ended : null,
      acknowledgedBy: incident.end.status === "acknowledged" ? 1 : null,
      resolvedAt: incident.end.status === "resolved" ? ended : null,
      canceledAt: incident.end.status === "canceled" ? ended : null,
      canceledBy: incident.end.status === "canceled" ? 1 : null,
      completedAt: incident.end.status === "completed" ? ended : null,
      lastError:
        incident.end.status === "failed"
          ? "Delivery to On-call email failed: mailbox unavailable"
          : null,
      createdAt: ago(incident.first),
      updatedAt: ended,
    });
    runEvents.push(
      {
        runId: id,
        workspaceId: 1,
        stepSeq: 0,
        type: "triggered",
        summary: `Started by ${sources[incident.sourceId - 1]?.name}`,
        createdAt: ago(incident.first),
      },
      {
        runId: id,
        workspaceId: 1,
        stepSeq: 1,
        type: incident.end.status,
        summary: `Run ${incident.end.status}`,
        createdAt: ended,
      },
    );
  }

  return { sources, events, alerts, runs, runEvents };
}
