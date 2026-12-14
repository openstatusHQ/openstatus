import { parseEventData, type WebhookEvent } from "./events";

/**
 * The body of every delivery, in this key order: `id` is the event's id, which
 * receivers dedupe on; `timestamp` is when the event was recorded, not when
 * this attempt was sent.
 */
export type WebhookPayload = {
  [T in WebhookEvent["type"]]: {
    id: string;
    type: T;
    timestamp: string;
    data: Extract<WebhookEvent, { type: T }>["data"];
  };
}[WebhookEvent["type"]];

/** A stored event, as the delivery side reads it. */
export type PayloadEvent = {
  id: number;
  type: string;
  data: unknown;
  createdAt: Date;
};

/**
 * The exact body of a delivery: serialized once, and these bytes are both
 * signed and sent. Throws when the stored type or data is not in the catalog.
 */
export function buildPayload(event: PayloadEvent): string {
  const { type, data } = parseEventData(event.type, event.data);
  // safe because parseEventData checked `data` against `type`'s schema
  const payload = {
    id: String(event.id),
    type,
    timestamp: event.createdAt.toISOString(),
    data,
  } as WebhookPayload;
  return JSON.stringify(payload);
}
