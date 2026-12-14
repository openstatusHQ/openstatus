export const webhookEndpointStatus = ["active", "disabled"] as const;

/** Why an endpoint is `disabled`: by a user, by repeated failure, or by a 410. */
export const webhookEndpointDisabledReason = [
  "manual",
  "failing",
  "gone",
] as const;

/** What created a delivery: the event's fan-out, a replay, or "send test event". */
export const webhookDeliveryTrigger = ["event", "replay", "test"] as const;

export const webhookDeliveryStatus = ["pending", "success", "failed"] as const;

export type WebhookEndpointStatus = (typeof webhookEndpointStatus)[number];
export type WebhookEndpointDisabledReason =
  (typeof webhookEndpointDisabledReason)[number];
export type WebhookDeliveryTrigger = (typeof webhookDeliveryTrigger)[number];
export type WebhookDeliveryStatus = (typeof webhookDeliveryStatus)[number];
