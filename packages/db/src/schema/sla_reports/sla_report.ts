import { relations, sql } from "drizzle-orm";
import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import { slaPolicyTypes } from "../sla_policies/constants";
import { user } from "../users";
import { workspace } from "../workspaces/workspace";

/**
 * The figures of one closed period for a page or a monitor, with the team's
 * notes. A draft until `published_at` is set; a published row never changes.
 */
export const slaReport = sqliteTable(
  "sla_report",
  {
    id: integer("id").primaryKey(),
    workspaceId: integer("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    type: text("type", { enum: slaPolicyTypes }).notNull(),
    // a page or monitor id by `type`; no foreign key, a report outlives both
    entityId: integer("entity_id").notNull(),
    period: text("period", { length: 16 }).notNull(),
    notes: text("notes"),
    // null while draft; see slaReportSnapshotSchema
    snapshot: text("snapshot", { mode: "json" }).$type<
      Record<string, unknown>
    >(),
    publishedAt: integer("published_at", { mode: "timestamp" }),
    publishedBy: integer("published_by").references(() => user.id, {
      onDelete: "set null",
    }),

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
  },
  (t) => [
    index("sla_report_entity_idx").on(
      t.workspaceId,
      t.type,
      t.entityId,
      t.period,
      t.publishedAt,
    ),
    // one draft per period
    uniqueIndex("sla_report_draft_idx")
      .on(t.type, t.entityId, t.period)
      .where(sql`${t.publishedAt} IS NULL`),
  ],
);

export const slaReportRelations = relations(slaReport, ({ one }) => ({
  workspace: one(workspace, {
    fields: [slaReport.workspaceId],
    references: [workspace.id],
  }),
}));
