import { and, eq, inArray } from "@openstatus/db";
import { alertSource, notification } from "@openstatus/db/src/schema";
import {
  type EscalationDescribeLabels,
  describeEscalationPath,
  extractAlertSourceIds,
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
  requireFeature(ctx, "alerts");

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

  const sourceIds = extractAlertSourceIds(row.definition);
  const alertSources: NonNullable<EscalationDescribeLabels["alertSources"]> =
    {};
  if (sourceIds.length > 0) {
    const sourceRows = await db
      .select({
        id: alertSource.id,
        name: alertSource.name,
        kind: alertSource.kind,
      })
      .from(alertSource)
      .where(
        and(
          eq(alertSource.workspaceId, ctx.workspace.id),
          inArray(alertSource.id, sourceIds),
        ),
      )
      .all();
    for (const src of sourceRows) {
      alertSources[src.id] = { name: src.name, kind: src.kind };
    }
  }

  return {
    ...row,
    descriptionMarkdown: describeEscalationPath(row.definition, {
      title: row.name,
      channels,
      alertSources,
    }),
  };
}
