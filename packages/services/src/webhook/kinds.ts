import { defineKind } from "@openstatus/outbox/kind";
import { z } from "zod";

// Outbox kinds for webhook events. Imported by the enqueue side (the
// mutations here) and the delivery side (apps/workflows), so it imports
// nothing that cannot run on Edge.

const FANOUT_DEADLINE_SECONDS = 6 * 60 * 60;

// The same values as `DELIVERY_DEADLINE_SECONDS` and `DELIVERY_BACKOFF` in
// `@openstatus/webhook`.
const DELIVERY_DEADLINE_SECONDS = 24 * 60 * 60;
const DELIVERY_BACKOFF = { baseSeconds: 60, capSeconds: 4 * 60 * 60 };

const fanoutPayload = z.object({ eventId: z.number().int() });
export type WebhookFanoutPayload = z.infer<typeof fanoutPayload>;

const deliveryPayload = z.object({ deliveryId: z.number().int() });
export type WebhookDeliveryPayload = z.infer<typeof deliveryPayload>;

/**
 * One per event; expanded into a `webhook_delivery` row and a delivery row
 * per subscribed endpoint. The `webhooks` lane polls: these rows are written
 * by mutations outside workflows. `webhook_delivery` is the log, so settled
 * rows are kept briefly.
 */
export const webhookFanout = defineKind({
  kind: "webhook.fanout",
  lane: "webhooks",
  payload: fanoutPayload,
  deadlineSeconds: FANOUT_DEADLINE_SECONDS,
  retentionDays: 7,
});

/**
 * One POST of one event to one endpoint, retried with a backoff slow enough
 * for an endpoint that is down for hours. Unordered by design.
 */
export const webhookDelivery = defineKind({
  kind: "webhook.delivery",
  lane: "webhooks",
  payload: deliveryPayload,
  deadlineSeconds: DELIVERY_DEADLINE_SECONDS,
  retentionDays: 7,
  backoff: DELIVERY_BACKOFF,
});

/** Dedup and subject key of a fan-out row. */
export function eventSubjectKey(eventId: number): string {
  return `event:${eventId}`;
}

export function webhookDeliveryDedupKey(deliveryId: number): string {
  return `webhook_delivery:${deliveryId}`;
}

/** Deliveries of one endpoint share it, so disabling one cancels them all. */
export function webhookEndpointSubjectKey(endpointId: number): string {
  return `webhook_endpoint:${endpointId}`;
}
