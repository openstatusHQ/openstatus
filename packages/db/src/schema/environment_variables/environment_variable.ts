import { relations, sql } from "drizzle-orm";
import {
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import { user } from "../users";
import { workspace } from "../workspaces";

// Autoincrement: audit rows are the history of a deleted variable, so its id must never be reused.
// Secrets come later as an additive `secret: boolean` column (default false,
// value encrypted at rest when true). Existing rows stay plain: no breaking
// change, no data migration.
export const environmentVariable = sqliteTable(
  "environment_variable",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    workspaceId: integer("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    value: text("value").notNull(),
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
    uniqueIndex("environment_variable_workspace_id_key_idx").on(
      t.workspaceId,
      t.key,
    ),
  ],
);

export const environmentVariableRelations = relations(
  environmentVariable,
  ({ one }) => ({
    workspace: one(workspace, {
      fields: [environmentVariable.workspaceId],
      references: [workspace.id],
    }),
    createdByUser: one(user, {
      fields: [environmentVariable.createdBy],
      references: [user.id],
      relationName: "environmentVariableCreatedBy",
    }),
    updatedByUser: one(user, {
      fields: [environmentVariable.updatedBy],
      references: [user.id],
      relationName: "environmentVariableUpdatedBy",
    }),
  }),
);
