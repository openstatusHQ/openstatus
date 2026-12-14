import { defineKind } from "@openstatus/outbox/kind";
import { z } from "zod";

// Outbox kind for monitor alerts. Imported by the side that enqueues (the
// status transition in apps/workflows) and the side that delivers, so it
// imports nothing that cannot run on Edge.

const monitorStatuses = ["active", "degraded", "error"] as const;

/**
 * The one payload that carries a snapshot: a monitor row is overwritten on
 * every change, so the facts of a transition exist in no row an id could point
 * to. Written by SQL `json_object`, hence `null` rather than a missing key.
 */
const payload = z.object({
  monitorId: z.number().int(),
  notificationId: z.number().int(),
  incidentId: z.number().int().nullable(),
  /** For logs and ad hoc queries; delivery reads the notification row. */
  provider: z.string(),
  eventType: z.enum(["alert", "recovery", "degraded"]),
  fromStatus: z.enum(monitorStatuses),
  toStatus: z.enum(monitorStatuses),
  cronTimestamp: z.number().int(),
  regions: z.array(z.string()),
  statusCode: z.number().int().nullish(),
  message: z.string().nullish(),
  latency: z.number().nullish(),
});
export type MonitorNotificationPayload = z.infer<typeof payload>;

/**
 * `deadlineSeconds` is the default only: the transition writes `deadline_at`
 * from `OUTBOX_DEADLINE_MS`. A late page is worse than none past that point.
 */
export const monitorNotification = defineKind({
  kind: "monitor.notification",
  lane: "alerts",
  payload,
  deadlineSeconds: 5 * 60,
  retentionDays: 45,
});

export function monitorSubjectKey(monitorId: number): string {
  return `monitor:${monitorId}`;
}

/** An alert and the recovery behind it reach one channel in order. */
export function monitorNotificationOrderingKey(
  monitorId: number,
  notificationId: number,
): string {
  return `monitor:${monitorId}:notification:${notificationId}`;
}
