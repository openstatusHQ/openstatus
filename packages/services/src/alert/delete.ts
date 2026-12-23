import { and, eq } from "@openstatus/db";
import { alertSource } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { requireFeature } from "../features";
import { getAlertSourceInWorkspace } from "./internal";
import { DeleteAlertSourceInput } from "./schemas";

/** Its events and alerts are deleted with it. */
export async function deleteAlertSource(args: {
  ctx: ServiceContext;
  input: DeleteAlertSourceInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
  requireFeature(ctx, "alerts");
  const input = DeleteAlertSourceInput.parse(args.input);

  await withTransaction(ctx, async (tx) => {
    const source = await getAlertSourceInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });
    await tx
      .delete(alertSource)
      .where(
        and(
          eq(alertSource.id, source.id),
          eq(alertSource.workspaceId, ctx.workspace.id),
        ),
      );
    await emitAudit(tx, ctx, {
      action: "alert_source.delete",
      entityType: "alert_source",
      entityId: source.id,
      before: source,
    });
  });
}
