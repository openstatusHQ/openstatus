import { db as defaultDb, eq } from "@openstatus/db";
import { maintenance, maintenanceUpdate } from "@openstatus/db/src/schema";
import { dispatchMaintenanceUpdate } from "@openstatus/subscriptions";

import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { ForbiddenError, NotFoundError } from "../errors";
import {
  enqueuePageUpdateFanoutIfCurrent,
  isSubscriberOutboxEnabled,
} from "../page-update/enqueue";
import { NotifyMaintenanceInput } from "./schemas";

/**
 * Dispatch subscriber notifications for one timeline entry (the announcement
 * is the first update). Separate from the mutations because the dashboard
 * runs on Edge and cannot fire-and-forget — callers invoke this as a second
 * awaited call, mirroring `notifyStatusReport`.
 *
 * Enforces:
 *   - Workspace owns the target update (via join to the parent maintenance).
 *   - Plan has `status-subscribers` enabled — otherwise no-op.
 *
 * With the `subscriber-outbox` flag on it enqueues the update's fan-out row
 * instead, under the same dedup key the mutation's `notify` writes, so calling
 * it for an update that was already enqueued is a no-op.
 *
 * Returns true only when a dispatch actually ran or the row was enqueued.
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

  if (isSubscriberOutboxEnabled(ctx.workspace)) {
    // the inline dispatcher drops a maintenance without a page the same way
    const pageId = row.pageId;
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

  await dispatchMaintenanceUpdate(input.maintenanceUpdateId);
  return true;
}
