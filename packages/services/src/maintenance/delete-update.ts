import { eq, sql } from "@openstatus/db";
import { maintenanceUpdate } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import {
  type ServiceContext,
  tryGetActorUserId,
  withTransaction,
} from "../context";
import { ConflictError } from "../errors";
import { forgetPageUpdateDeliveries } from "../page-update/enqueue";
import { emitEvent } from "../webhook/emit";
import { touchMaintenance } from "./add-update";
import { getMaintenanceUpdateInWorkspace } from "./internal";
import { DeleteMaintenanceUpdateInput } from "./schemas";

export async function deleteMaintenanceUpdate(args: {
  ctx: ServiceContext;
  input: DeleteMaintenanceUpdateInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
  const input = DeleteMaintenanceUpdateInput.parse(args.input);
  const actorUserId = tryGetActorUserId(ctx.actor);

  await withTransaction(ctx, async (tx) => {
    const existing = await getMaintenanceUpdateInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });

    // the newest update is the maintenance's public message
    const remaining = await tx
      .select({ count: sql<number>`count(*)` })
      .from(maintenanceUpdate)
      .where(eq(maintenanceUpdate.maintenanceId, existing.maintenanceId))
      .get();
    if ((remaining?.count ?? 0) <= 1) {
      throw new ConflictError(
        "A maintenance needs at least one update. Delete the maintenance instead.",
      );
    }

    await tx
      .delete(maintenanceUpdate)
      .where(eq(maintenanceUpdate.id, existing.id));
    await forgetPageUpdateDeliveries({
      tx,
      type: "maintenance_update",
      updates: [existing],
    });
    await touchMaintenance(tx, existing.maintenanceId, actorUserId);

    await emitAudit(tx, ctx, {
      action: "maintenance_update.delete",
      entityType: "maintenance_update",
      entityId: existing.id,
      before: existing,
      metadata: { maintenanceId: existing.maintenanceId },
    });

    await emitEvent(tx, ctx, {
      type: "maintenance_update.deleted",
      data: {
        maintenance_update: String(existing.id),
        maintenance: String(existing.maintenanceId),
      },
    });
    await emitEvent(tx, ctx, {
      type: "maintenance.updated",
      data: { maintenance: String(existing.maintenanceId) },
    });
  });
}
