import { defineKind } from "@openstatus/outbox/kind";
import { z } from "zod";

// Outbox kinds for subscriber notifications of a status report or maintenance
// update. Imported by the enqueue side (the mutations here) and the delivery
// side (apps/workflows), so it imports nothing that cannot run on Edge.

const DEADLINE_SECONDS = 6 * 60 * 60;

export const pageUpdateTypes = [
  "status_report_update",
  "maintenance_update",
] as const;
export type PageUpdateType = (typeof pageUpdateTypes)[number];

const fanoutPayload = z.object({
  type: z.enum(pageUpdateTypes),
  updateId: z.number().int(),
});
export type PageUpdateFanoutPayload = z.infer<typeof fanoutPayload>;

const deliveryPayload = fanoutPayload.extend({
  subscriberId: z.number().int(),
});
export type PageUpdateDeliveryPayload = z.infer<typeof deliveryPayload>;

/**
 * One per update; expanded into a delivery row per matching subscriber. On a
 * lane of its own, the only one that polls: these rows are written by
 * mutations outside workflows.
 */
export const pageUpdateFanout = defineKind({
  kind: "page_update.fanout",
  lane: "fanout",
  payload: fanoutPayload,
  deadlineSeconds: DEADLINE_SECONDS,
  retentionDays: 45,
});

export const pageUpdateEmail = defineKind({
  kind: "page_update.email",
  lane: "subscribers",
  payload: deliveryPayload,
  deadlineSeconds: DEADLINE_SECONDS,
  retentionDays: 7,
});

export const pageUpdateWebhook = defineKind({
  kind: "page_update.webhook",
  lane: "hooks",
  payload: deliveryPayload,
  deadlineSeconds: DEADLINE_SECONDS,
  retentionDays: 7,
});

export const pageUpdateSlack = defineKind({
  kind: "page_update.slack",
  lane: "hooks",
  payload: deliveryPayload,
  deadlineSeconds: DEADLINE_SECONDS,
  retentionDays: 7,
});

/**
 * Ids are reused (no AUTOINCREMENT); `createdAt` has second precision, so a
 * same-second delete-and-recreate reuses the key. Safe only because the delete
 * paths forget the old rows in the same transaction.
 */
export function pageUpdateSubjectKey(
  type: PageUpdateType,
  updateId: number,
  createdAt: Date | null,
): string {
  const seconds = createdAt ? Math.floor(createdAt.getTime() / 1000) : 0;
  return `${type}:${updateId}:${seconds}`;
}

/** Fan-out rows of one page are claimed in the order they were written. */
export function pageOrderingKey(pageId: number): string {
  return `page:${pageId}`;
}

/** Dedup key of a delivery row: `{subject}:sub:{subscriberId}`. */
export function subscriberDedupKey(
  subjectKey: string,
  subscriberId: number,
): string {
  return `${subjectKey}:sub:${subscriberId}`;
}

/** Deliveries to one subscriber are claimed in the order they were written. */
export function subscriberOrderingKey(subscriberId: number): string {
  return `sub:${subscriberId}`;
}
