import { db as defaultDb, eq } from "@openstatus/db";
import { maintenance, maintenanceUpdate } from "@openstatus/db/src/schema";

import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { ForbiddenError, NotFoundError } from "../errors";
import { enqueuePageUpdateFanoutIfCurrent } from "../page-update/enqueue";
import { NotifyMaintenanceInput } from "./schemas";

/**
 * Queue subscriber notifications for one timeline entry (the announcement is
 * the first update), mirroring `notifyStatusReport`.
 *
 * Enforces:
 *   - Workspace owns the target update (via join to the parent maintenance).
 *   - Plan has `status-subscribers` enabled — otherwise no-op.
 *
 * It enqueues the update's fan-out row under the same dedup key the mutation's
 * `notify` writes, so calling it for an update that was already enqueued is a
 * no-op.
 *
 * Returns `true` when the update is queued, `false` when it was skipped (plan
 * without subscribers, or a maintenance not attached to a page).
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

  return withTransaction(ctx, (tx) =>
    enqueuePageUpdateFanoutIfCurrent({
      tx,
      ctx,
      type: "maintenance_update",
      update: { id: input.maintenanceUpdateId, createdAt: row.createdAt },
      pageId: row.pageId,
    }),
  );
}
