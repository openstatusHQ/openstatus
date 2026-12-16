import { locales } from "@openstatus/locales";
import type { ThemeKey } from "@openstatus/theme-store";
import {
  hasCustomTheme,
  sanitizeCustomTheme,
  THEME_KEYS,
  validateCustomTheme,
} from "@openstatus/theme-store";
import { isKnownTimeZone } from "@openstatus/utils";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod";

import {
  pageAccessTypes,
  pageCardValues,
  SENDER_DOMAIN_MESSAGE,
  SENDER_DOMAIN_REGEX,
  subscriptionChannels,
} from "./constants";
import { page } from "./page";

// Exported so `@openstatus/services` can reuse the canonical rules in
// its own `NewPageInput` / `UpdatePage*Input` schemas without
// duplicating the regex. Keep these as the single source of truth for
// slug and custom-domain shape validation.
export const slugSchema = z
  .string()
  .regex(
    /^[A-Za-z0-9-]+$/,
    "Only use digits (0-9), hyphen (-) or characters (A-Z, a-z).",
  )
  .min(3)
  .toLowerCase();

export const customDomainSchema = z
  .string()
  .regex(
    /^(?!https?:\/\/|www.)([a-zA-Z0-9]+(.[a-zA-Z0-9]+)+.*)$/,
    "Should not start with http://, https:// or www.",
  )
  .or(z.enum([""]));

export const senderDomainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(SENDER_DOMAIN_REGEX, SENDER_DOMAIN_MESSAGE)
  .or(z.enum([""]));

// ClickHouse rejects offsets like "+09:00" that Intl accepts.
export const timeZoneSchema = z
  .string()
  .refine(
    (value) => /^[A-Za-z]/.test(value) && isKnownTimeZone(value),
    "Unknown IANA time zone",
  );

const stringToArray = z.preprocess((val) => {
  if (val && String(val).length > 0) {
    return String(val).split(",");
  }
  return [];
}, z.array(z.string()));

// Loose { light, dark } var maps — write paths enforce the supported var
// names / safe values; `.catch(null)` degrades corrupt stored json to "no
// overrides" instead of tanking every page read.
const themeVarsSchema = z.record(z.string(), z.string());
export const customThemeSchema = z.object({
  light: themeVarsSchema.optional(),
  dark: themeVarsSchema.optional(),
});

// Strict write-side counterpart: only supported var names and values that
// can't break out of the inline <style> tag the status page renders them
// into. Empty / nullish input clears the column.
export const customThemeWriteSchema = customThemeSchema
  .superRefine((value, ctx) => {
    const result = validateCustomTheme(value);
    if (!result.valid) {
      for (const message of result.errors) {
        ctx.addIssue({ code: "custom", message });
      }
    }
  })
  .nullish()
  .transform((v) => {
    if (v == null || !hasCustomTheme(v)) return null;
    return sanitizeCustomTheme(v);
  });

export const insertPageSchema = createInsertSchema(page, {
  title: z.string().trim().min(1, "Title must be at least 1 character long"),
  customDomain: customDomainSchema.prefault(""),
  accessType: z.enum(pageAccessTypes).prefault("public"),
  icon: z.string().optional(),
  slug: slugSchema,
  // The column's zod type is any json; a stored non-array breaks every read.
  subscriptionChannels: z.array(z.enum(subscriptionChannels)).optional(),
})
  .extend({
    password: z.string().nullable().prefault(""),
    monitors: z
      .array(
        z.object({
          // REMINDER: has to be different from `id` in as the prop is already used by react-hook-form
          monitorId: z.number(),
          order: z.number().prefault(0).optional(),
        }),
      )

      .prefault([]),
    authEmailDomains: z.array(z.string()).nullish(),
    allowedIpRanges: z
      .array(
        z
          .string()
          .transform((s) => {
            const trimmed = s.trim();
            return trimmed.includes("/") ? trimmed : `${trimmed}/32`;
          })
          .pipe(z.cidrv4()),
      )
      .nullish(),
    defaultLocale: z.enum(locales).prefault("en"),
    locales: z.array(z.enum(locales)).nullable().optional(),
    defaultTimezone: timeZoneSchema.prefault("UTC"),
    customTheme: customThemeWriteSchema,
  })
  .refine(
    (data) => {
      if (data.locales && data.defaultLocale) {
        return data.locales.includes(data.defaultLocale);
      }
      return true;
    },
    {
      message: "Default locale must be included in the locales list",
      path: ["defaultLocale"],
    },
  );

// NOTE: every field uses `.nullish().transform(v => v ?? <default>)` so the
// OUTPUT is always a concrete enum value — never `null`/`undefined`. `.prefault`
// alone only handles `undefined`; without the transform a stored `null` (which
// the write path permits) leaks through and tanks downstream consumers that
// expect a strict enum (e.g. the status-page layout falling back to "absolute"
// barType and rendering manual-mode bars as empty).
export const pageConfigurationSchema = z.object({
  value: z
    .enum(pageCardValues)
    .nullish()
    .transform((v) => v ?? "requests"),
  type: z
    .enum(["absolute", "manual"])
    .nullish()
    .transform((v) => v ?? "absolute"),
  uptime: z.coerce
    .boolean()
    .nullish()
    .transform((v) => v ?? true),
  theme: z
    .enum(THEME_KEYS as [ThemeKey, ...ThemeKey[]])
    .nullish()
    .transform((v) => v ?? "default"),
  // number of uptime bars rendered on the status page; only 30 or 45 supported
  days: z
    .union([z.literal(30), z.literal(45)])
    .nullish()
    .transform((v) => v ?? 45),
});
export type PageConfiguration = z.infer<typeof pageConfigurationSchema>;

export const selectPageSchema = createSelectSchema(page).extend({
  password: z.string().nullable().prefault(""),
  customTheme: customThemeSchema.nullish().catch(null),
  configuration: pageConfigurationSchema.nullish().prefault({}),
  accessType: z.enum(pageAccessTypes).prefault("public"),
  authEmailDomains: stringToArray.prefault([]),
  allowedIpRanges: stringToArray.prefault([]),
  defaultLocale: z.enum(locales).prefault("en"),
  locales: z.array(z.enum(locales)).nullable().prefault(null),
  // A channel from a newer or rolled-back release must not take the page down.
  subscriptionChannels: z
    .array(z.string())
    .transform((stored) =>
      subscriptionChannels.filter((channel) => stored.includes(channel)),
    ),
  // A zone the runtime cannot resolve must not take the whole page down.
  defaultTimezone: timeZoneSchema.catch("UTC"),
});

export type InsertPage = z.infer<typeof insertPageSchema>;
export type Page = z.infer<typeof selectPageSchema>;
