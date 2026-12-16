import { sql } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { z } from "zod";

import { limitsSchema } from "../plan/schema";
import { workspacePlans } from "./constants";
import { workspace } from "./workspace";

/**
 * What a downgrade switched off. A new field needs a `.default()` instead of a
 * migration, as rows written before it are still read during the grace period.
 */
export const downgradeGraceConfigSchema = z.object({
  previousPlan: z.enum(workspacePlans),
  pausedMonitorIds: z.array(z.number().int()).default([]),
  customDomains: z
    .array(z.object({ pageId: z.number().int(), domain: z.string() }))
    .default([]),
  ssoEnabled: z.boolean().default(false),
  /** Hand-set limits of a custom deal live nowhere else once free ones apply. */
  limits: limitsSchema.nullable().default(null),
});
export type DowngradeGraceConfig = z.infer<typeof downgradeGraceConfigSchema>;

/** One row while a workspace that lost its plan can still get everything back. */
export const workspaceDowngradeGrace = sqliteTable(
  "workspace_downgrade_grace",
  {
    workspaceId: integer("workspace_id")
      .primaryKey()
      .references(() => workspace.id, { onDelete: "cascade" }),
    /** When the workspace is trimmed to the free plan for good. */
    trimAt: integer("trim_at", { mode: "timestamp" }).notNull(),
    /** Parse with `downgradeGraceConfigSchema`. */
    config: text("config", { mode: "json" }).$type<unknown>().notNull(),
    createdAt: integer("created_at", { mode: "timestamp" }).default(
      sql`(strftime('%s', 'now'))`,
    ),
  },
);
