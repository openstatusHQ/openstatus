import { z } from "zod";

import {
  decimalIdSchema,
  parseEventData,
  webhookEventTypeSchema,
} from "./events";

/** The body of every delivery, in this key order. */
export const webhookPayloadSchema = z.object({
  /** The event's id: receivers dedupe on it. */
  id: decimalIdSchema,
  type: webhookEventTypeSchema,
  /** When the event was recorded, not when this attempt was sent. */
  timestamp: z.iso.datetime(),
  data: z.record(z.string(), decimalIdSchema),
});
export type WebhookPayload = z.infer<typeof webhookPayloadSchema>;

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
  const payload: WebhookPayload = {
    id: String(event.id),
    type,
    timestamp: event.createdAt.toISOString(),
    data,
  };
  return JSON.stringify(payload);
}
