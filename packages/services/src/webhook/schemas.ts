import {
  webhookEndpointDisabledReason,
  webhookEndpointStatus,
} from "@openstatus/db/src/schema";
import { safeUrlSchema } from "@openstatus/utils";
import {
  subscribableEventTypeSchema,
  webhookEventTypeSchema,
} from "@openstatus/webhook";
import { z } from "zod";

// Names only a private resolver answers: mDNS, loopback, cloud-internal DNS,
// Kubernetes services and Fly's private network, plus single-label names a
// search domain completes. Monitors may target these through a private
// location, so the rule lives here and not in `safeUrlSchema`.
const INTERNAL_HOSTNAME_SUFFIXES = [
  ".local",
  ".localhost",
  ".internal",
  ".svc",
  ".flycast",
];

function isInternalHostname(hostname: string): boolean {
  const name = hostname.toLowerCase().replace(/\.$/, "");
  if (name.startsWith("[")) return false;
  if (!name.includes(".")) return true;
  return INTERNAL_HOSTNAME_SUFFIXES.some((suffix) => name.endsWith(suffix));
}

function parseUrl(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/** `safeUrlSchema`, narrowed to https on a public name: a receiver gets a signed body only over TLS. */
export const webhookEndpointUrlSchema = safeUrlSchema
  .refine((url) => parseUrl(url)?.protocol === "https:", {
    message: "Webhook endpoint URL must use https",
  })
  .refine(
    (url) => {
      const parsed = parseUrl(url);
      return parsed !== null && !isInternalHostname(parsed.hostname);
    },
    { message: "Webhook endpoint URL must not point at an internal hostname" },
  );

/** At least one subscribable type; duplicates collapse. */
export const webhookEndpointEventTypesSchema = z
  .array(subscribableEventTypeSchema)
  .min(1, "Subscribe to at least one event type")
  .transform((types) => [...new Set(types)]);

const id = z.number().int().positive();

/** A blank description is stored as `null`; `undefined` stays (keep on update). */
const descriptionSchema = z
  .string()
  .trim()
  .max(256)
  .nullish()
  .transform((value) => (value === "" ? null : value));

export const CreateWebhookEndpointInput = z.object({
  url: webhookEndpointUrlSchema,
  description: descriptionSchema,
  eventTypes: webhookEndpointEventTypesSchema,
});
export type CreateWebhookEndpointInput = z.input<
  typeof CreateWebhookEndpointInput
>;

export const ListWebhookEndpointsInput = z.object({}).strict();
export type ListWebhookEndpointsInput = z.infer<
  typeof ListWebhookEndpointsInput
>;

export const WebhookEndpointIdInput = z.object({ id });
export type WebhookEndpointIdInput = z.infer<typeof WebhookEndpointIdInput>;

/**
 * Omitted fields stay as they are. `status: "disabled"` records the reason
 * `manual`; `status: "active"` clears the reason.
 */
export const UpdateWebhookEndpointInput = z.object({
  id,
  url: webhookEndpointUrlSchema.optional(),
  description: descriptionSchema,
  eventTypes: webhookEndpointEventTypesSchema.optional(),
  status: z.enum(webhookEndpointStatus).optional(),
});
export type UpdateWebhookEndpointInput = z.input<
  typeof UpdateWebhookEndpointInput
>;

export const DisableWebhookEndpointInput = z.object({
  id,
  reason: z.enum(webhookEndpointDisabledReason),
  /** The delivery that made the delivery side disable it, kept in the audit row. */
  deliveryId: id.optional(),
});
export type DisableWebhookEndpointInput = z.infer<
  typeof DisableWebhookEndpointInput
>;

/** `cursor` is the last id of the previous page; pages run newest first. */
const cursorPage = {
  cursor: id.optional(),
  limit: z.number().int().min(1).max(100).default(50),
};

export const ListWebhookDeliveriesInput = z.object({
  endpointId: id,
  ...cursorPage,
});
export type ListWebhookDeliveriesInput = z.input<
  typeof ListWebhookDeliveriesInput
>;

export const WebhookDeliveryIdInput = z.object({ id });
export type WebhookDeliveryIdInput = z.infer<typeof WebhookDeliveryIdInput>;

export const ListEventsInput = z.object({
  type: webhookEventTypeSchema.optional(),
  ...cursorPage,
});
export type ListEventsInput = z.input<typeof ListEventsInput>;

export const EventIdInput = z.object({ id });
export type EventIdInput = z.infer<typeof EventIdInput>;
