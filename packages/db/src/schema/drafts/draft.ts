import { relations, sql } from "drizzle-orm";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { user } from "../users";
import { workspace } from "../workspaces";
import { draftAuthor, draftEntityType, draftStatus } from "./constants";

/**
 * A stored request: the name of a service verb and its input. Nothing is
 * written to the entity tables until the draft is published, which runs the
 * verb. Only `packages/services/src/draft` reads or writes this table.
 *
 * Autoincrement: audit rows and links name a draft by id, so it is never reused.
 */
export const draft = sqliteTable(
  "draft",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    workspaceId: integer("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    /** Registered verb name, e.g. `statusReport.create`. */
    verb: text("verb").notNull(),
    /** The verb's input, valid against its schema when saved. */
    input: text("input", { mode: "json" })
      .$type<Record<string, unknown>>()
      .notNull(),
    /** The existing row the draft acts on; empty for a create or a child. */
    subjectType: text("subject_type", { enum: draftEntityType }),
    subjectId: integer("subject_id"),
    /** The subject's version when the draft was saved, for the stale check. */
    subjectUpdatedAt: integer("subject_updated_at", { mode: "timestamp" }),
    status: text("status", { enum: draftStatus }).notNull().default("pending"),
    draftedBy: text("drafted_by", { enum: draftAuthor }).notNull(),
    createdBy: integer("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    updatedBy: integer("updated_by").references(() => user.id, {
      onDelete: "set null",
    }),
    publishedBy: integer("published_by").references(() => user.id, {
      onDelete: "set null",
    }),
    publishedAt: integer("published_at", { mode: "timestamp" }),
    /** Until when the draft may be published. */
    expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
    /** The row the verb created at publish. */
    resultType: text("result_type", { enum: draftEntityType }),
    resultId: integer("result_id"),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(strftime('%s', 'now'))`),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(strftime('%s', 'now'))`),
  },
  (t) => [
    index("draft_workspace_status_idx").on(t.workspaceId, t.status),
    index("draft_subject_idx").on(t.workspaceId, t.subjectType, t.subjectId),
    index("draft_status_expires_idx").on(t.status, t.expiresAt),
  ],
);

export const draftRelations = relations(draft, ({ one }) => ({
  workspace: one(workspace, {
    fields: [draft.workspaceId],
    references: [workspace.id],
  }),
  createdByUser: one(user, {
    fields: [draft.createdBy],
    references: [user.id],
    relationName: "draftCreatedBy",
  }),
  publishedByUser: one(user, {
    fields: [draft.publishedBy],
    references: [user.id],
    relationName: "draftPublishedBy",
  }),
}));

export type Draft = typeof draft.$inferSelect;
export type NewDraft = typeof draft.$inferInsert;
