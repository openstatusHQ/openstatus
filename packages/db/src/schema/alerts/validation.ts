import { createSelectSchema } from "drizzle-zod";
import { z } from "zod";

import { alert, alertEvent, alertSource } from "./alert";
import { alertSourceMappingSchema } from "./mapping";
import { alertSourceVerifySchema } from "./native";

export * from "./mapping";
export * from "./native";

const labelsSchema = z.record(z.string(), z.string());
const alertEventHeadersSchema = z.record(z.string(), z.string());

export type AlertEventHeaders = z.infer<typeof alertEventHeadersSchema>;

const alertEventResultSchema = z.object({
  opened: z.number().int(),
  updated: z.number().int(),
  resolved: z.number().int(),
  ignored: z.number().int(),
});

export type AlertEventResult = z.infer<typeof alertEventResultSchema>;

const selectAlertSourceSchema = createSelectSchema(alertSource, {
  verify: alertSourceVerifySchema,
  mapping: alertSourceMappingSchema.nullable(),
});

export type AlertSource = z.infer<typeof selectAlertSourceSchema>;

const selectAlertEventSchema = createSelectSchema(alertEvent, {
  headers: alertEventHeadersSchema.nullable(),
  result: alertEventResultSchema.nullable(),
});

export type AlertEvent = z.infer<typeof selectAlertEventSchema>;

const selectAlertSchema = createSelectSchema(alert, {
  labels: labelsSchema.nullable(),
});

export type Alert = z.infer<typeof selectAlertSchema>;
