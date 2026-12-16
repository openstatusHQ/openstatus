import type { Locale } from "@openstatus/locales";
import type { CustomTheme } from "@openstatus/theme-store";
import { relations, sql } from "drizzle-orm";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { maintenance } from "../maintenances";
import { pageComponentGroup } from "../page_component_groups";
import { pageComponent } from "../page_components";
import { pageSubscriber } from "../page_subscribers";
import { statusReport } from "../status_reports";
import { workspace } from "../workspaces";
import {
  pageAccessTypes,
  senderDomainStatuses,
  type SubscriptionChannel,
  subscriptionChannels,
} from "./constants";

export const page = sqliteTable(
  "page",
  {
    id: integer("id").primaryKey(),

    workspaceId: integer("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),

    title: text("title").notNull(), // title of the page
    description: text("description").notNull(), // description of the page
    icon: text("icon", { length: 256 }).default(""), // icon of the page
    slug: text("slug", { length: 256 }).notNull().unique(), // which is used for https://slug.openstatus.dev
    customDomain: text("custom_domain", { length: 256 }).notNull(),
    // Domain subscriber emails are sent from, once Resend has verified it.
    senderDomain: text("sender_domain", { length: 256 }),
    senderDomainResendId: text("sender_domain_resend_id"),
    senderDomainStatus: text("sender_domain_status", {
      enum: senderDomainStatuses,
    }),
    published: integer("published", { mode: "boolean" }).default(false),

    forceTheme: text("force_theme", { enum: ["dark", "light", "system"] })
      .notNull()
      .default("system"),

    // Per-mode CSS variable overrides ({ light, dark }) merged over the
    // configured theme vars. Gated by the "custom-theme" plan limit.
    customTheme: text("custom_theme", { mode: "json" }).$type<CustomTheme>(),

    // Password protecting the status page - no specific restriction on password
    password: text("password", { length: 256 }),
    // @deprecated: instead, use accessType
    passwordProtected: integer("password_protected", {
      mode: "boolean",
    }).default(false),
    accessType: text("access_type", { enum: pageAccessTypes }).default(
      "public",
    ),
    authEmailDomains: text("auth_email_domains", { mode: "text" }), // TODO: change to json
    allowedIpRanges: text("allowed_ip_ranges", { mode: "text" }),

    // links and urls
    homepageUrl: text("homepage_url", { length: 256 }),
    contactUrl: text("contact_url", { length: 256 }),

    defaultLocale: text("default_locale")
      .notNull()
      .default("en")
      .$type<Locale>(),
    locales: text("locales", { mode: "json" }).$type<Locale[]>(),
    // IANA zone the public page renders its bars and timestamps in
    defaultTimezone: text("default_timezone").notNull().default("UTC"),

    legacyPage: integer("legacy_page", { mode: "boolean" })
      .notNull()
      .default(true),
    configuration: text("configuration", { mode: "json" }),

    allowIndex: integer("allow_index", { mode: "boolean" })
      .notNull()
      .default(true),

    subscriptionChannels: text("subscription_channels", { mode: "json" })
      .$type<SubscriptionChannel[]>()
      .notNull()
      .default([...subscriptionChannels]),

    /**
     * Displays the total and failed request numbers for each monitor
     * TODO: remove this column - we moved into configuration
     */
    showMonitorValues: integer("show_monitor_values", {
      mode: "boolean",
    }).default(true),

    createdAt: integer("created_at", { mode: "timestamp" }).default(
      sql`(strftime('%s', 'now'))`,
    ),
    updatedAt: integer("updated_at", { mode: "timestamp" }).default(
      sql`(strftime('%s', 'now'))`,
    ),
  },
  (t) => [
    index("page_lower_slug_idx").on(sql`LOWER(${t.slug})`),
    index("page_lower_custom_domain_idx").on(sql`LOWER(${t.customDomain})`),
    index("page_lower_sender_domain_idx").on(sql`LOWER(${t.senderDomain})`),
    index("page_workspace_id_idx").on(t.workspaceId),
  ],
);

export const pageRelations = relations(page, ({ many, one }) => ({
  maintenances: many(maintenance),
  statusReports: many(statusReport),
  workspace: one(workspace, {
    fields: [page.workspaceId],
    references: [workspace.id],
  }),
  pageSubscribers: many(pageSubscriber),
  pageComponents: many(pageComponent),
  pageComponentGroups: many(pageComponentGroup),
}));
