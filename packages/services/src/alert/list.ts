import { asc, eq } from "@openstatus/db";
import { type AlertSource, alertSource } from "@openstatus/db/src/schema";

import { requireScope } from "../auth";
import { type ServiceContext, getReadDb } from "../context";
import { requireFeature } from "../features";
import {
  type PublicAlertSource,
  getAlertSourceInWorkspace,
  toPublicAlertSource,
} from "./internal";
import { GetAlertSourceInput } from "./schemas";

/** The workspace's sources, oldest first, without their token and secret. */
export async function listAlertSources(args: {
  ctx: ServiceContext;
}): Promise<PublicAlertSource[]> {
  const { ctx } = args;
  requireScope(ctx, "incidents:read");
  requireFeature(ctx, "alerts");
  const rows = await getReadDb(ctx)
    .select()
    .from(alertSource)
    .where(eq(alertSource.workspaceId, ctx.workspace.id))
    .orderBy(asc(alertSource.id))
    .all();
  return rows.map(toPublicAlertSource);
}

/** One source with its token and signing secret, for the setup page. */
// oxlint-disable-next-line openstatus/services-verbs-require-scope -- returns the ingest token and signing secret, credentials: reading them takes the write scope that can rotate them
export async function getAlertSource(args: {
  ctx: ServiceContext;
  input: GetAlertSourceInput;
}): Promise<AlertSource> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
  requireFeature(ctx, "alerts");
  const input = GetAlertSourceInput.parse(args.input);
  return getAlertSourceInWorkspace({
    tx: getReadDb(ctx),
    id: input.id,
    workspaceId: ctx.workspace.id,
  });
}
