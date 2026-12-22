import { insertPageSchema, timeZoneSchema } from "@openstatus/db/src/schema";
import {
  pageAccessTypes,
  senderDomainStatuses,
  subscriptionChannels,
} from "@openstatus/db/src/schema/pages/constants";
import {
  customDomainSchema,
  customThemeWriteSchema,
  pageConfigurationSchema,
  senderDomainSchema,
  slugSchema,
} from "@openstatus/db/src/schema/pages/validation";
import { locales } from "@openstatus/locales";
import { THEME_KEYS, type ThemeKey } from "@openstatus/theme-store";
import { z } from "zod";

export { pageAccessTypes };

/**
 * Full-form create — matches the legacy `pageRouter.create` input shape
 * (the drizzle insert schema). We type it explicitly because the inferred
 * `z.infer<typeof insertPageSchema>` references drizzle-zod internals that
 * aren't cleanly portable across the workspace boundary.
 */
export const CreatePageInput = insertPageSchema;
export type CreatePageInput = {
  id?: number;
  workspaceId?: number;
  title: string;
  description?: string;
  slug: string;
  customDomain?: string;
  icon?: string | null;
  legacyPage?: boolean;
  passwordProtected?: boolean | null;
  password?: string | null;
  accessType?: (typeof pageAccessTypes)[number];
  authEmailDomains?: string[];
  allowedIpRanges?: string[];
  allowIndex?: boolean;
  forceTheme?: "light" | "dark" | "system";
  defaultLocale?: (typeof locales)[number];
  locales?: (typeof locales)[number][] | null;
  defaultTimezone?: string;
  homepageUrl?: string | null;
  contactUrl?: string | null;
  configuration?: Record<string, unknown> | null;
  monitors?: Array<{ monitorId: number }>;
  customTheme?: {
    light?: Record<string, string>;
    dark?: Record<string, string>;
  } | null;
};

/** Minimal create — the onboarding / `new` path with no monitors. */
export const NewPageInput = z.object({
  title: z.string().trim().min(1),
  // Canonical `slugSchema` from db validation — regex + min(3).
  // Plain `z.string().toLowerCase()` here let malformed slugs through
  // that `insertPageSchema` would reject, so `create` and `new` had
  // diverging contracts.
  slug: slugSchema,
  icon: z.string().nullish(),
  description: z.string().nullish(),
});
export type NewPageInput = z.infer<typeof NewPageInput>;

export const DeletePageInput = z.object({ id: z.number().int() });
export type DeletePageInput = z.infer<typeof DeletePageInput>;

export const GetPageInput = z.object({ id: z.number().int() });
export type GetPageInput = z.infer<typeof GetPageInput>;

export const ListPagesInput = z.object({
  order: z.enum(["asc", "desc"]).default("desc"),
});
export type ListPagesInput = z.infer<typeof ListPagesInput>;

export const GetSlugAvailableInput = z.object({
  // Same canonical `slugSchema` — don't want `getSlugAvailable` to
  // return a confident "available" answer for strings that `createPage`
  // would reject at insert time.
  slug: slugSchema,
});
export type GetSlugAvailableInput = z.infer<typeof GetSlugAvailableInput>;

export const UpdatePageGeneralInput = z.object({
  id: z.number().int(),
  title: z.string().trim().min(1),
  slug: slugSchema,
  description: z.string().nullish(),
  icon: z.string().nullish(),
});
export type UpdatePageGeneralInput = z.infer<typeof UpdatePageGeneralInput>;

/**
 * Only persists the `customDomain` change to the DB. Vercel domain
 * operations live at the transport layer — services don't touch external
 * integrations.
 */
export const UpdatePageCustomDomainInput = z.object({
  id: z.number().int(),
  // Canonical `customDomainSchema` enforces the same `no http://`,
  // `no https://`, `no www.` rules as `insertPageSchema`; empty string
  // ("" branch of the `.or(...)`) is still allowed so callers can
  // clear the domain.
  customDomain: customDomainSchema,
});
export type UpdatePageCustomDomainInput = z.infer<
  typeof UpdatePageCustomDomainInput
>;

export const SetPageSenderDomainInput = z.object({
  id: z.number().int(),
  senderDomain: senderDomainSchema,
});
export type SetPageSenderDomainInput = z.infer<typeof SetPageSenderDomainInput>;

/**
 * Persists the sender domain and its Resend state. The Resend calls happen at
 * the transport layer, like the Vercel ones for `customDomain`.
 */
export const UpdatePageSenderDomainInput = z.object({
  id: z.number().int(),
  senderDomain: senderDomainSchema,
  resendId: z.string().nullable(),
  status: z.enum(senderDomainStatuses).nullable(),
});
export type UpdatePageSenderDomainInput = z.infer<
  typeof UpdatePageSenderDomainInput
>;

/**
 * `resendId` is the domain the status was read for; the write is skipped when
 * the page has moved on to another one. `null` means Resend no longer has it.
 */
export const UpdatePageSenderDomainStatusInput = z.object({
  id: z.number().int(),
  resendId: z.string(),
  status: z.enum(senderDomainStatuses).nullable(),
});
export type UpdatePageSenderDomainStatusInput = z.infer<
  typeof UpdatePageSenderDomainStatusInput
>;

export const UpdatePagePasswordProtectionInput = z.object({
  id: z.number().int(),
  accessType: z.enum(pageAccessTypes),
  authEmailDomains: z.array(z.string()).nullish(),
  password: z.string().nullish(),
  // Mirror the CIDR validation applied on insert (`insertPageSchema`): bare
  // IPs get `/32` appended, everything must be a valid IPv4 CIDR. Without
  // this the update path would happily persist malformed ranges.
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
  allowIndex: z.boolean().optional(),
});
export type UpdatePagePasswordProtectionInput = z.infer<
  typeof UpdatePagePasswordProtectionInput
>;

export const UpdatePageAppearanceInput = z.object({
  id: z.number().int(),
  forceTheme: z.enum(["light", "dark", "system"]),
  // `theme` must be a known THEME_KEYS member — the status-page read
  // path parses `configuration` through `pageConfigurationSchema` which
  // uses the same enum. An arbitrary string here persists fine but
  // fails the read-side parse with an opaque zod error.
  configuration: z.object({
    theme: z.enum(THEME_KEYS as [ThemeKey, ...ThemeKey[]]),
  }),
});
export type UpdatePageAppearanceInput = z.infer<
  typeof UpdatePageAppearanceInput
>;

export const UpdatePageCustomThemeInput = z.object({
  id: z.number().int(),
  customTheme: customThemeWriteSchema,
});
export type UpdatePageCustomThemeInput = z.input<
  typeof UpdatePageCustomThemeInput
>;

export const UpdatePageLinksInput = z.object({
  id: z.number().int(),
  homepageUrl: z.string().nullish(),
  contactUrl: z.string().nullish(),
});
export type UpdatePageLinksInput = z.infer<typeof UpdatePageLinksInput>;

export const UpdatePageLocalesInput = z
  .object({
    id: z.number().int(),
    defaultLocale: z.enum(locales),
    locales: z.array(z.enum(locales)).nullable(),
  })
  .refine(
    (data) => (data.locales ? data.locales.includes(data.defaultLocale) : true),
    {
      message: "Default locale must be included in the locales list",
      path: ["defaultLocale"],
    },
  );
export type UpdatePageLocalesInput = z.infer<typeof UpdatePageLocalesInput>;

export const UpdatePageTimezoneInput = z.object({
  id: z.number().int(),
  defaultTimezone: timeZoneSchema,
});
export type UpdatePageTimezoneInput = z.input<typeof UpdatePageTimezoneInput>;

export const UpdatePageSubscriptionChannelsInput = z.object({
  id: z.number().int(),
  subscriptionChannels: z.array(z.enum(subscriptionChannels)),
});
export type UpdatePageSubscriptionChannelsInput = z.infer<
  typeof UpdatePageSubscriptionChannelsInput
>;

// Match undefined before the read validators can fill in defaults.
export const UpdatePageConfigurationInput = z.object({
  id: z.number().int(),
  configuration: z
    .object({
      value: z.undefined().or(pageConfigurationSchema.shape.value),
      type: z.undefined().or(pageConfigurationSchema.shape.type),
      uptime: z.undefined().or(pageConfigurationSchema.shape.uptime),
      theme: z.undefined().or(pageConfigurationSchema.shape.theme),
      days: z.undefined().or(pageConfigurationSchema.shape.days),
    })
    .nullish(),
});
export type UpdatePageConfigurationInput = z.infer<
  typeof UpdatePageConfigurationInput
>;

/** Legacy rows may hold an invalid configuration; they read as the defaults. */
export function parsePageConfiguration(value: unknown) {
  const parsed = pageConfigurationSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : pageConfigurationSchema.parse({});
}
