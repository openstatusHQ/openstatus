import { z } from "zod";

import { ALERT_TEMPLATE_MAX_CHARS } from "./constants";

// Pure zod, no tables: the dashboard validates a mapping in the browser.

const ALERT_MAPPING_PATH = /^(body|headers|item)(\.[^.]+)*$/;

const mappingPathSchema = z
  .string()
  .regex(
    ALERT_MAPPING_PATH,
    "A path is a dot path rooted at body, headers or item.",
  );

const alertSourceMappingFieldSchema = z.object({
  path: mappingPathSchema.optional(),
  map: z.record(z.string(), z.string()).optional(),
  default: z.string().optional(),
  template: z.string().max(ALERT_TEMPLATE_MAX_CHARS).optional(),
  value: z.string().optional(),
});

export type AlertSourceMappingField = z.infer<
  typeof alertSourceMappingFieldSchema
>;

export const alertSourceMappingSchema = z.object({
  iterate: mappingPathSchema.optional(),
  only: z.object({ path: mappingPathSchema, equals: z.string() }).optional(),
  fields: z.object({
    dedupKey: alertSourceMappingFieldSchema,
    action: alertSourceMappingFieldSchema,
    title: alertSourceMappingFieldSchema,
    severity: alertSourceMappingFieldSchema.optional(),
    description: alertSourceMappingFieldSchema.optional(),
    sourceUrl: alertSourceMappingFieldSchema.optional(),
    labels: alertSourceMappingFieldSchema.optional(),
  }),
});

export type AlertSourceMapping = z.infer<typeof alertSourceMappingSchema>;
