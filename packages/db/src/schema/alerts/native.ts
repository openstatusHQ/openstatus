import { z } from "zod";

import {
  ALERT_DEDUP_KEY_MAX_CHARS,
  ALERT_DESCRIPTION_MAX_CHARS,
  ALERT_LABEL_KEY_MAX_CHARS,
  ALERT_LABEL_VALUE_MAX_CHARS,
  ALERT_LABELS_MAX_ENTRIES,
  ALERT_SOURCE_URL_MAX_CHARS,
  ALERT_TITLE_MAX_CHARS,
  alertSeverity,
  alertSourceVerifyEncoding,
  alertSourceVerifyMode,
} from "./constants";

// Pure zod, no tables, like `mapping.ts`: the alert adapter imports it.

const titleSchema = z.string().trim().min(1).max(ALERT_TITLE_MAX_CHARS);

export const alertSourceUrlSchema = z
  .url({ protocol: /^https?$/ })
  .max(ALERT_SOURCE_URL_MAX_CHARS);

const nativeAlertFields = {
  dedupKey: z.string().min(1).max(ALERT_DEDUP_KEY_MAX_CHARS),
  severity: z.enum(alertSeverity).optional(),
  description: z.string().max(ALERT_DESCRIPTION_MAX_CHARS).optional(),
  sourceUrl: alertSourceUrlSchema.optional(),
  // strings only: coercing `null` or a unix-seconds number yields 1970
  occurredAt: z.string().pipe(z.coerce.date()).optional(),
  labels: z
    .record(
      z.string().max(ALERT_LABEL_KEY_MAX_CHARS),
      z.string().max(ALERT_LABEL_VALUE_MAX_CHARS),
    )
    .refine(
      (labels) => Object.keys(labels).length <= ALERT_LABELS_MAX_ENTRIES,
      {
        message: `At most ${ALERT_LABELS_MAX_ENTRIES} labels.`,
      },
    )
    .optional(),
};

/** The contract every source maps to. */
export const nativeAlertSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("trigger"),
    title: titleSchema,
    ...nativeAlertFields,
  }),
  z.object({
    action: z.literal("resolve"),
    title: titleSchema.optional(),
    ...nativeAlertFields,
  }),
]);

export type NativeAlert = z.infer<typeof nativeAlertSchema>;

/**
 * `token`: the URL token only. `header`: `header` must equal the source's
 * `signing_secret`. `hmac`: `header` carries an HMAC-SHA256 of the raw body
 * keyed with `signing_secret`.
 */
export const alertSourceVerifySchema = z.object({
  mode: z.enum(alertSourceVerifyMode),
  header: z
    .string()
    .regex(/^[A-Za-z0-9-]{1,64}$/, "A header name is letters, digits and -.")
    .optional(),
  encoding: z.enum(alertSourceVerifyEncoding).optional(),
  // the setup page's cURL snippet puts it inside a double-quoted string
  prefix: z
    .string()
    .max(32)
    .regex(/^[^"$`\\]*$/, 'A prefix cannot contain ", $, ` or \\.')
    .optional(),
});

export type AlertSourceVerify = z.infer<typeof alertSourceVerifySchema>;
