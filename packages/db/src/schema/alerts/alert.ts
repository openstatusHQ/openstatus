import { sql } from "drizzle-orm";
import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import { user } from "../users";
import { workspace } from "../workspaces";
import {
  alertEventStatus,
  alertSeverity,
  alertSourceDecode,
  alertSourceStatus,
  alertStatus,
} from "./constants";
import type {
  AlertEventHeaders,
  AlertEventResult,
  AlertSourceMapping,
  AlertSourceVerify,
} from "./validation";

/** One per connected provider. `kind` is a preset name, fixed at creation. */
export const alertSource = sqliteTable(
  "alert_source",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    workspaceId: integer("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    kind: text("kind").notNull(),
    status: text("status", { enum: alertSourceStatus })
      .notNull()
      .default("active"),
    token: text("token").notNull(),
    previousToken: text("previous_token"),
    previousTokenExpiresAt: integer("previous_token_expires_at", {
      mode: "timestamp",
    }),
    verify: text("verify", { mode: "json" })
      .$type<AlertSourceVerify>()
      .notNull()
      .default({ mode: "token" }),
    signingSecret: text("signing_secret"),
    decode: text("decode", { enum: alertSourceDecode })
      .notNull()
      .default("json"),
    /** Overrides of the kind's preset; null uses the preset as is. */
    mapping: text("mapping", { mode: "json" }).$type<AlertSourceMapping>(),
    expireAfterMinutes: integer("expire_after_minutes"),
    createdBy: integer("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    updatedBy: integer("updated_by").references(() => user.id, {
      onDelete: "set null",
    }),
    lastReceivedAt: integer("last_received_at", { mode: "timestamp" }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(strftime('%s', 'now'))`),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(strftime('%s', 'now'))`),
  },
  (t) => [
    uniqueIndex("alert_source_token_idx").on(t.token),
    uniqueIndex("alert_source_previous_token_idx")
      .on(t.previousToken)
      .where(sql`${t.previousToken} IS NOT NULL`),
    index("alert_source_workspace_id_idx").on(t.workspaceId),
  ],
);

/** One signal as received: the delivery log and the replay input. */
export const alertEvent = sqliteTable(
  "alert_event",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    workspaceId: integer("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    sourceId: integer("source_id")
      .notNull()
      .references(() => alertSource.id, { onDelete: "cascade" }),
    deliveryId: text("delivery_id"),
    headers: text("headers", { mode: "json" }).$type<AlertEventHeaders>(),
    body: text("body"),
    status: text("status", { enum: alertEventStatus })
      .notNull()
      .default("accepted"),
    error: text("error"),
    result: text("result", { mode: "json" }).$type<AlertEventResult>(),
    receivedAt: integer("received_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(strftime('%s', 'now'))`),
    processedAt: integer("processed_at", { mode: "timestamp" }),
  },
  (t) => [
    uniqueIndex("alert_event_source_id_delivery_id_idx")
      .on(t.sourceId, t.deliveryId)
      .where(sql`${t.deliveryId} IS NOT NULL`),
    index("alert_event_source_id_id_idx").on(t.sourceId, t.id),
    index("alert_event_received_at_idx").on(t.receivedAt),
  ],
);

/** The deduplicated record: mapped fields only, never the provider payload. */
export const alert = sqliteTable(
  "alert",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    workspaceId: integer("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    sourceId: integer("source_id")
      .notNull()
      .references(() => alertSource.id, { onDelete: "cascade" }),
    dedupKey: text("dedup_key").notNull(),
    status: text("status", { enum: alertStatus }).notNull().default("firing"),
    severity: text("severity", { enum: alertSeverity }).notNull(),
    title: text("title").notNull(),
    description: text("description"),
    sourceUrl: text("source_url"),
    labels: text("labels", { mode: "json" }).$type<Record<string, string>>(),
    eventCount: integer("event_count").notNull().default(1),
    firstSeenAt: integer("first_seen_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(strftime('%s', 'now'))`),
    lastSeenAt: integer("last_seen_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(strftime('%s', 'now'))`),
    resolvedAt: integer("resolved_at", { mode: "timestamp" }),
    /** Closed by `expire_after_minutes`, not by the sender. */
    expired: integer("expired", { mode: "boolean" }).notNull().default(false),
    firstEventId: integer("first_event_id").references(() => alertEvent.id, {
      onDelete: "set null",
    }),
    lastEventId: integer("last_event_id").references(() => alertEvent.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(strftime('%s', 'now'))`),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(strftime('%s', 'now'))`),
  },
  (t) => [
    uniqueIndex("alert_source_id_dedup_key_firing_idx")
      .on(t.sourceId, t.dedupKey)
      .where(sql`${t.status} = 'firing'`),
    index("alert_status_last_seen_at_idx").on(t.status, t.lastSeenAt),
  ],
);
