import { relations, sql } from "drizzle-orm";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { user } from "../users";
import { workspace } from "../workspaces/workspace";
import { policyTypes } from "./constants";

/** Reusable availability terms a status page or a monitor points at. */
export const policy = sqliteTable(
  "policy",
  {
    id: integer("id").primaryKey(),
    workspaceId: integer("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    name: text("name", { length: 256 }).notNull(),
    type: text("type", { enum: policyTypes }).notNull(),
    // applies to everything of its type that has no policy of its own
    isDefault: integer("is_default", { mode: "boolean" })
      .notNull()
      .default(false),
    // thousandths of a percent: 99500 is 99.5%
    target: integer("target").notNull(),
    // shape depends on `type`, see policies/validation.ts
    configuration: text("configuration", { mode: "json" })
      .$type<Record<string, unknown>>()
      .notNull(),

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
  (t) => [index("policy_workspace_id_idx").on(t.workspaceId)],
);

export const policyRelations = relations(policy, ({ one }) => ({
  workspace: one(workspace, {
    fields: [policy.workspaceId],
    references: [workspace.id],
  }),
}));
