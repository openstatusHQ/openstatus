import { eq } from "@openstatus/db";
import { maintenance } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { forgetCascadedPageUpdates } from "../page-update/enqueue";
import { emitEvent } from "../webhook/emit";
import { getMaintenanceInWorkspace } from "./internal";
import { DeleteMaintenanceInput } from "./schemas";

/**
 * Delete a maintenance row. Cascade removes its updates and
 * `maintenances_to_page_components`.
 */
export async function deleteMaintenance(args: {
  ctx: ServiceContext;
  input: DeleteMaintenanceInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
  const input = DeleteMaintenanceInput.parse(args.input);

  await withTransaction(ctx, async (tx) => {
    const existing = await getMaintenanceInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });

    // the cascade removes the updates; nothing may be sent for them after
    await forgetCascadedPageUpdates({
      tx,
      scope: { maintenanceId: existing.id },
    });
    await tx.delete(maintenance).where(eq(maintenance.id, existing.id));

    await emitAudit(tx, ctx, {
      action: "maintenance.delete",
      entityType: "maintenance",
      entityId: existing.id,
      before: existing,
    });

    await emitEvent(tx, ctx, {
      type: "maintenance.deleted",
      data: { maintenance: String(existing.id) },
    });
  });
}
