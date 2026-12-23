import { and, eq, inArray } from "@openstatus/db";
import { notification } from "@openstatus/db/src/schema";
import {
  type EscalationDescribeLabels,
  describeEscalationPath,
  extractChannelNotificationIds,
} from "@openstatus/escalation";

import { requireScope } from "../auth";
import { type ServiceContext, getReadDb } from "../context";
import { requireFeature } from "../features";
import type { EscalationPath } from "../types";
import { getEscalationPathInWorkspace } from "./internal";
import { getEscalationPathInputSchema } from "./schemas";

export type EscalationPathWithDescription = EscalationPath & {
  descriptionMarkdown: string;
};

export async function getEscalationPath(args: {
  ctx: ServiceContext;
  input: { id: number };
}): Promise<EscalationPathWithDescription> {
  const { ctx } = args;
  requireScope(ctx, "incidents:read");
  requireFeature(ctx, "oncall");

  const parsed = getEscalationPathInputSchema.parse(args.input);
  const db = getReadDb(ctx);

  const row = await getEscalationPathInWorkspace(
    db,
    ctx.workspace.id,
    parsed.id,
  );

  const channelIds = extractChannelNotificationIds(row.definition);
  const channels: NonNullable<EscalationDescribeLabels["channels"]> = {};
  if (channelIds.length > 0) {
    const channelRows = await db
      .select({
        id: notification.id,
        name: notification.name,
        provider: notification.provider,
      })
      .from(notification)
      .where(
        and(
          eq(notification.workspaceId, ctx.workspace.id),
          inArray(notification.id, channelIds),
        ),
      )
      .all();
    for (const ch of channelRows) {
      channels[ch.id] = { name: ch.name, provider: ch.provider };
    }
  }

  return {
    ...row,
    descriptionMarkdown: describeEscalationPath(row.definition, {
      title: row.name,
      channels,
    }),
  };
}
