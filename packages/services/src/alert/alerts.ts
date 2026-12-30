import { and, desc, eq } from "@openstatus/db";
import { type Alert, alert } from "@openstatus/db/src/schema";

import { requireScope } from "../auth";
import { type ServiceContext, getReadDb } from "../context";
import { requireFeature } from "../features";
import { ListAlertsInput } from "./schemas";

const RECENT_ALERTS = 20;

/** The workspace's alerts, the one seen last first; one source's when `sourceId` is given. */
export async function listAlerts(args: {
  ctx: ServiceContext;
  input?: ListAlertsInput;
}): Promise<Alert[]> {
  const { ctx } = args;
  requireScope(ctx, "incidents:read");
  requireFeature(ctx, "alerts");
  const input = ListAlertsInput.parse(args.input);
  return getReadDb(ctx)
    .select()
    .from(alert)
    .where(
      and(
        eq(alert.workspaceId, ctx.workspace.id),
        input?.sourceId === undefined
          ? undefined
          : eq(alert.sourceId, input.sourceId),
      ),
    )
    .orderBy(desc(alert.lastSeenAt), desc(alert.id))
    .limit(input?.limit ?? RECENT_ALERTS)
    .all();
}
