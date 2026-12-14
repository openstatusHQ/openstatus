import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod";

import { event, webhookDelivery, webhookEndpoint } from "./webhook";

const eventDataSchema = z.record(z.string(), z.string());
const eventTypesSchema = z.array(z.string().min(1)).min(1);

export const insertEventSchema = createInsertSchema(event, {
  type: z.string().min(1),
  data: eventDataSchema,
});

export const selectEventSchema = createSelectSchema(event, {
  data: eventDataSchema,
});

export const insertWebhookEndpointSchema = createInsertSchema(webhookEndpoint, {
  eventTypes: eventTypesSchema,
});

export const selectWebhookEndpointSchema = createSelectSchema(webhookEndpoint, {
  eventTypes: eventTypesSchema,
});

export const insertWebhookDeliverySchema = createInsertSchema(webhookDelivery);

export const selectWebhookDeliverySchema = createSelectSchema(webhookDelivery);

export type InsertEvent = z.infer<typeof insertEventSchema>;
export type Event = z.infer<typeof selectEventSchema>;
export type InsertWebhookEndpoint = z.infer<typeof insertWebhookEndpointSchema>;
export type WebhookEndpoint = z.infer<typeof selectWebhookEndpointSchema>;
export type InsertWebhookDelivery = z.infer<typeof insertWebhookDeliverySchema>;
export type WebhookDelivery = z.infer<typeof selectWebhookDeliverySchema>;
