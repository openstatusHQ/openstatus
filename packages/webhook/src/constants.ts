/** A flat cap for v1; plan limits do not apply. */
export const MAX_ENDPOINTS_PER_WORKSPACE = 10;

/** Events are deleted after this; their deliveries cascade. */
export const EVENT_RETENTION_DAYS = 90;

/** One attempt's request, response body included. */
export const DELIVERY_TIMEOUT_MS = 15_000;

/** From the first attempt: past it the outbox dead-letters the delivery. */
export const DELIVERY_DEADLINE_SECONDS = 24 * 60 * 60;

/**
 * The outbox kind's backoff: `min(60 s × 2^attempt, 4 h)`, jittered over its
 * upper half, so about a dozen attempts fit in the deadline.
 */
export const DELIVERY_BACKOFF = Object.freeze({
  baseSeconds: 60,
  capSeconds: 4 * 60 * 60,
});

/** `webhook_delivery.response_body` keeps at most this many characters. */
export const RESPONSE_BODY_MAX_CHARS = 1024;

/** After a rotation, deliveries are also signed with the old secret this long. */
export const SECRET_ROTATION_GRACE_SECONDS = 24 * 60 * 60;

/** How far `webhook-timestamp` may be from the receiver's clock. */
export const TIMESTAMP_TOLERANCE_SECONDS = 5 * 60;

/** The same agent the subscriber webhook channel sends. */
export const WEBHOOK_USER_AGENT = "OpenStatus-Webhooks/1.0";

export const SECRET_PREFIX = "whsec_";

export const webhookEndpointStatus = ["active", "disabled"] as const;
export type WebhookEndpointStatus = (typeof webhookEndpointStatus)[number];

/** Why an endpoint is `disabled`: by a user, by repeated failure, or by a 410. */
export const webhookEndpointDisabledReason = [
  "manual",
  "failing",
  "gone",
] as const;
export type WebhookEndpointDisabledReason =
  (typeof webhookEndpointDisabledReason)[number];

/** What created a delivery: the event's fan-out, a replay, or "send test event". */
export const webhookDeliveryTrigger = ["event", "replay", "test"] as const;
export type WebhookDeliveryTrigger = (typeof webhookDeliveryTrigger)[number];

export const webhookDeliveryStatus = ["pending", "success", "failed"] as const;
export type WebhookDeliveryStatus = (typeof webhookDeliveryStatus)[number];
