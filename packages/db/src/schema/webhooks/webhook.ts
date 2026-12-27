import { relations, sql } from "drizzle-orm";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { workspace } from "../workspaces/workspace";
import {
  webhookDeliveryStatus,
  webhookDeliveryTrigger,
  webhookEndpointDisabledReason,
  webhookEndpointStatus,
} from "./constants";

/**
 * Something that happened in a workspace, recorded thin: a type and the ids
 * it is about, never a snapshot. `type` is a catalog type from
 * `@openstatus/webhook`, kept as plain text so adding one needs no migration.
 */
export const event = sqliteTable(
  "event",
  {
    // AUTOINCREMENT: receivers dedupe on this id, so it must never be reused.
    id: integer("id").primaryKey({ autoIncrement: true }),
    workspaceId: integer("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    /** Resource name to id as a decimal string. */
    data: text("data", { mode: "json" })
      .$type<Record<string, string>>()
      .notNull(),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(strftime('%s', 'now'))`),
  },
  (t) => [index("event_workspace_id_id_idx").on(t.workspaceId, t.id)],
);

/**
 * A URL a workspace subscribes to some event types with. While
 * `previous_secret_expires_at` is in the future, deliveries are signed with
 * both `secret` and `previous_secret`.
 */
export const webhookEndpoint = sqliteTable(
  "webhook_endpoint",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    workspaceId: integer("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    description: text("description"),
    eventTypes: text("event_types", { mode: "json" })
      .$type<string[]>()
      .notNull(),
    secret: text("secret").notNull(),
    previousSecret: text("previous_secret"),
    previousSecretExpiresAt: integer("previous_secret_expires_at", {
      mode: "timestamp",
    }),
    status: text("status", { enum: webhookEndpointStatus })
      .notNull()
      .default("active"),
    /** Set with `disabled_at` whenever `status` is `disabled`. */
    disabledReason: text("disabled_reason", {
      enum: webhookEndpointDisabledReason,
    }),
    disabledAt: integer("disabled_at", { mode: "timestamp" }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(strftime('%s', 'now'))`),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(strftime('%s', 'now'))`),
  },
  (t) => [index("webhook_endpoint_workspace_id_idx").on(t.workspaceId)],
);

/**
 * One event sent to one endpoint, with the outcome of its latest attempt.
 * A replay is a new row, so the id (the `webhook-id` header) is stable
 * across the retries of one delivery only.
 */
export const webhookDelivery = sqliteTable(
  "webhook_delivery",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    workspaceId: integer("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    eventId: integer("event_id")
      .notNull()
      .references(() => event.id, { onDelete: "cascade" }),
    endpointId: integer("endpoint_id")
      .notNull()
      .references(() => webhookEndpoint.id, { onDelete: "cascade" }),
    trigger: text("trigger", { enum: webhookDeliveryTrigger }).notNull(),
    status: text("status", { enum: webhookDeliveryStatus })
      .notNull()
      .default("pending"),
    attempts: integer("attempts").notNull().default(0),
    responseStatus: integer("response_status"),
    /** Truncated to `RESPONSE_BODY_MAX_CHARS` of `@openstatus/webhook`. */
    responseBody: text("response_body"),
    lastError: text("last_error"),
    lastAttemptAt: integer("last_attempt_at", { mode: "timestamp" }),
    completedAt: integer("completed_at", { mode: "timestamp" }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(strftime('%s', 'now'))`),
  },
  (t) => [
    index("webhook_delivery_endpoint_id_id_idx").on(t.endpointId, t.id),
    index("webhook_delivery_event_id_idx").on(t.eventId),
    index("webhook_delivery_workspace_id_id_idx").on(t.workspaceId, t.id),
    index("webhook_delivery_status_created_at_idx").on(t.status, t.createdAt),
  ],
);

export const eventRelations = relations(event, ({ one, many }) => ({
  workspace: one(workspace, {
    fields: [event.workspaceId],
    references: [workspace.id],
  }),
  deliveries: many(webhookDelivery),
}));

export const webhookEndpointRelations = relations(
  webhookEndpoint,
  ({ one, many }) => ({
    workspace: one(workspace, {
      fields: [webhookEndpoint.workspaceId],
      references: [workspace.id],
    }),
    deliveries: many(webhookDelivery),
  }),
);

export const webhookDeliveryRelations = relations(
  webhookDelivery,
  ({ one }) => ({
    workspace: one(workspace, {
      fields: [webhookDelivery.workspaceId],
      references: [workspace.id],
    }),
    event: one(event, {
      fields: [webhookDelivery.eventId],
      references: [event.id],
    }),
    endpoint: one(webhookEndpoint, {
      fields: [webhookDelivery.endpointId],
      references: [webhookEndpoint.id],
    }),
  }),
);
