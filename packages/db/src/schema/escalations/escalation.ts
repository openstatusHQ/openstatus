import type {
  ExecutionState,
  NormalizedEscalationPathDefinition,
} from "@openstatus/escalation";
import { relations, sql } from "drizzle-orm";
import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import { alert } from "../alerts";
import { user } from "../users/user";
import { workspace } from "../workspaces/workspace";
import { escalationRunEventType, escalationRunStatus } from "./constants";

export const escalationPath = sqliteTable(
  "escalation_path",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    workspaceId: integer("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    name: text("name", { length: 256 }).notNull(),
    slug: text("slug", { length: 128 }).notNull(),
    description: text("description"),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    hasAlertTriggers: integer("has_alert_triggers", { mode: "boolean" })
      .notNull()
      .default(false),
    definition: text("definition", { mode: "json" })
      .$type<NormalizedEscalationPathDefinition>()
      .notNull(),
    version: integer("version").notNull().default(1),
    createdBy: integer("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    updatedBy: integer("updated_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(strftime('%s', 'now'))`),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(strftime('%s', 'now'))`),
    deletedAt: integer("deleted_at", { mode: "timestamp" }),
  },
  (t) => [
    uniqueIndex("escalation_path_workspace_slug_idx")
      .on(t.workspaceId, t.slug)
      .where(sql`${t.deletedAt} IS NULL`),
    index("escalation_path_workspace_id_idx")
      .on(t.workspaceId)
      .where(sql`${t.deletedAt} IS NULL`),
    index("escalation_path_workspace_alert_triggers_idx")
      .on(t.workspaceId)
      .where(
        sql`${t.deletedAt} IS NULL AND ${t.enabled} = 1 AND ${t.hasAlertTriggers} = 1`,
      ),
  ],
);

export const escalationRun = sqliteTable(
  "escalation_run",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    workspaceId: integer("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    pathId: integer("path_id")
      .notNull()
      .references(() => escalationPath.id, { onDelete: "cascade" }),
    alertId: integer("alert_id").references(() => alert.id, {
      onDelete: "set null",
    }),
    pathVersion: integer("path_version").notNull(),
    definitionSnapshot: text("definition_snapshot", { mode: "json" })
      .$type<NormalizedEscalationPathDefinition>()
      .notNull(),
    idempotencyKey: text("idempotency_key"),
    title: text("title", { length: 512 }).notNull(),
    summary: text("summary"),
    severity: text("severity", { length: 64 }).notNull(),
    triggerPayload: text("trigger_payload", { mode: "json" })
      .$type<Record<string, unknown>>()
      .notNull(),
    liveAttributes: text("live_attributes", { mode: "json" })
      .$type<Record<string, unknown>>()
      .notNull(),
    status: text("status", { enum: escalationRunStatus })
      .notNull()
      .default("running"),
    state: text("state", { mode: "json" }).$type<ExecutionState>().notNull(),
    stepSeq: integer("step_seq").notNull().default(0),
    nextStepAt: integer("next_step_at", { mode: "timestamp" }),
    acknowledgedAt: integer("acknowledged_at", { mode: "timestamp" }),
    resolvedAt: integer("resolved_at", { mode: "timestamp" }),
    canceledAt: integer("canceled_at", { mode: "timestamp" }),
    completedAt: integer("completed_at", { mode: "timestamp" }),
    acknowledgedBy: integer("acknowledged_by").references(() => user.id, {
      onDelete: "set null",
    }),
    resolvedBy: integer("resolved_by").references(() => user.id, {
      onDelete: "set null",
    }),
    canceledBy: integer("canceled_by").references(() => user.id, {
      onDelete: "set null",
    }),
    lastError: text("last_error"),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(strftime('%s', 'now'))`),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(strftime('%s', 'now'))`),
  },
  (t) => [
    uniqueIndex("escalation_run_workspace_idempotency_idx")
      .on(t.workspaceId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} IS NOT NULL`),
    index("escalation_run_workspace_status_idx").on(
      t.workspaceId,
      t.status,
      t.createdAt,
    ),
    index("escalation_run_path_id_idx").on(t.pathId),
    index("escalation_run_workspace_alert_id_idx").on(t.workspaceId, t.alertId),
  ],
);

export const escalationRunEvent = sqliteTable(
  "escalation_run_event",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    runId: integer("run_id")
      .notNull()
      .references(() => escalationRun.id, { onDelete: "cascade" }),
    workspaceId: integer("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    stepSeq: integer("step_seq"),
    nodeId: text("node_id"),
    type: text("type", { enum: escalationRunEventType }).notNull(),
    summary: text("summary").notNull(),
    metadata: text("metadata", { mode: "json" }).$type<
      Record<string, unknown>
    >(),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(strftime('%s', 'now'))`),
  },
  (t) => [index("escalation_run_event_run_id_id_idx").on(t.runId, t.id)],
);

export const escalationPathRelations = relations(
  escalationPath,
  ({ one, many }) => ({
    workspace: one(workspace, {
      fields: [escalationPath.workspaceId],
      references: [workspace.id],
    }),
    createdByUser: one(user, {
      fields: [escalationPath.createdBy],
      references: [user.id],
      relationName: "escalationPathCreatedBy",
    }),
    updatedByUser: one(user, {
      fields: [escalationPath.updatedBy],
      references: [user.id],
      relationName: "escalationPathUpdatedBy",
    }),
    runs: many(escalationRun),
  }),
);

export const escalationRunRelations = relations(
  escalationRun,
  ({ one, many }) => ({
    workspace: one(workspace, {
      fields: [escalationRun.workspaceId],
      references: [workspace.id],
    }),
    path: one(escalationPath, {
      fields: [escalationRun.pathId],
      references: [escalationPath.id],
    }),
    alert: one(alert, {
      fields: [escalationRun.alertId],
      references: [alert.id],
    }),
    acknowledgedByUser: one(user, {
      fields: [escalationRun.acknowledgedBy],
      references: [user.id],
      relationName: "escalationRunAcknowledgedBy",
    }),
    resolvedByUser: one(user, {
      fields: [escalationRun.resolvedBy],
      references: [user.id],
      relationName: "escalationRunResolvedBy",
    }),
    canceledByUser: one(user, {
      fields: [escalationRun.canceledBy],
      references: [user.id],
      relationName: "escalationRunCanceledBy",
    }),
    events: many(escalationRunEvent),
  }),
);

export const escalationRunEventRelations = relations(
  escalationRunEvent,
  ({ one }) => ({
    run: one(escalationRun, {
      fields: [escalationRunEvent.runId],
      references: [escalationRun.id],
    }),
    workspace: one(workspace, {
      fields: [escalationRunEvent.workspaceId],
      references: [workspace.id],
    }),
  }),
);
