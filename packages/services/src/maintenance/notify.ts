import { db as defaultDb, eq } from "@openstatus/db";
import { maintenance, maintenanceUpdate } from "@openstatus/db/src/schema";

import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { ForbiddenError, NotFoundError } from "../errors";
import { enqueuePageUpdateFanoutIfCurrent } from "../page-update/enqueue";
import { NotifyMaintenanceInput } from "./schemas";

/**
 * Queues subscriber notifications for one update; a no-op if the mutation's
 * `notify` already did. False when the plan or a missing page rules it out.
 */
// oxlint-disable-next-line openstatus/services-mutation-guards -- the only write is the outbox row for an update audited when it was created
export async function notifyMaintenance(args: {
  ctx: ServiceContext;
  input: NotifyMaintenanceInput;
}): Promise<boolean> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
  const input = NotifyMaintenanceInput.parse(args.input);
  const db = ctx.db ?? defaultDb;

  const row = await db
    .select({
      workspaceId: maintenance.workspaceId,
      pageId: maintenance.pageId,
      createdAt: maintenanceUpdate.createdAt,
    })
    .from(maintenanceUpdate)
    .innerJoin(maintenance, eq(maintenanceUpdate.maintenanceId, maintenance.id))
    .where(eq(maintenanceUpdate.id, input.maintenanceUpdateId))
    .get();

  if (!row) {
    throw new NotFoundError("maintenance_update", input.maintenanceUpdateId);
  }
  if (row.workspaceId !== ctx.workspace.id) {
    throw new ForbiddenError(
      "Maintenance update does not belong to this workspace.",
    );
  }

  if (!ctx.workspace.limits["status-subscribers"]) {
    return false;
  }

  const pageId = row.pageId;
  if (pageId === null) return false;

  return withTransaction(ctx, (tx) =>
    enqueuePageUpdateFanoutIfCurrent({
      tx,
      ctx,
      type: "maintenance_update",
      update: { id: input.maintenanceUpdateId, createdAt: row.createdAt },
      pageId,
    }),
  );
}
