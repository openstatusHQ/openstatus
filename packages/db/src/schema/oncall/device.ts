import { relations, sql } from "drizzle-orm";
import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import { oauthGrant } from "../oauth/oauth_grant";
import { user } from "../users/user";
import { workspace } from "../workspaces/workspace";
import type { DeviceConfiguration } from "./validation";

export const oncallDevice = sqliteTable(
  "oncall_device",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    workspaceId: integer("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    grantId: integer("grant_id")
      .notNull()
      .references(() => oauthGrant.id, { onDelete: "cascade" }),
    installationId: text("installation_id").notNull(),
    expoPushToken: text("expo_push_token"),
    tokenInvalidatedAt: integer("token_invalidated_at", { mode: "timestamp" }),
    deviceConfiguration: text("device_configuration", {
      mode: "json",
    }).$type<DeviceConfiguration>(),
    testNonce: text("test_nonce"),
    testSentAt: integer("test_sent_at", { mode: "timestamp" }),
    testAckedAt: integer("test_acked_at", { mode: "timestamp" }),
    lastReportedAt: integer("last_reported_at", { mode: "timestamp" }),
    lastDeliveredAt: integer("last_delivered_at", { mode: "timestamp" }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(strftime('%s', 'now'))`),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(strftime('%s', 'now'))`),
  },
  (t) => [
    uniqueIndex("oncall_device_installation_id_idx").on(t.installationId),
    uniqueIndex("oncall_device_expo_push_token_idx")
      .on(t.expoPushToken)
      .where(sql`${t.expoPushToken} IS NOT NULL`),
    index("oncall_device_workspace_id_user_id_idx").on(t.workspaceId, t.userId),
    index("oncall_device_grant_id_idx").on(t.grantId),
  ],
);

export const oncallDeviceRelations = relations(oncallDevice, ({ one }) => ({
  workspace: one(workspace, {
    fields: [oncallDevice.workspaceId],
    references: [workspace.id],
  }),
  user: one(user, {
    fields: [oncallDevice.userId],
    references: [user.id],
  }),
  grant: one(oauthGrant, {
    fields: [oncallDevice.grantId],
    references: [oauthGrant.id],
  }),
}));
