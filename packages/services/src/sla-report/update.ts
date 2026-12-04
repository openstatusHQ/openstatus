import { eq } from "@openstatus/db";
import { slaReport } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import {
  type ServiceContext,
  tryGetActorUserId,
  withTransaction,
} from "../context";
import { requireFeature } from "../features";
import { getDraftInWorkspace, parseReport } from "./internal";
import { UpdateSlaReportInput } from "./schemas";

/** Changes a draft's notes. */
export async function updateSlaReport(args: {
  ctx: ServiceContext;
  input: UpdateSlaReportInput;
}) {
  const { ctx } = args;
  requireScope(ctx, "pages:write");
  requireFeature(ctx, "sla-policy");
  const input = UpdateSlaReportInput.parse(args.input);

  return withTransaction(ctx, async (tx) => {
    const existing = await getDraftInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });
    const updated = await tx
      .update(slaReport)
      .set({
        notes: input.notes,
        updatedBy: tryGetActorUserId(ctx.actor),
        updatedAt: new Date(),
      })
      .where(eq(slaReport.id, existing.id))
      .returning()
      .get();
    await emitAudit(tx, ctx, {
      action: "sla_report.update",
      entityType: "sla_report",
      entityId: updated.id,
      before: existing,
      after: updated,
    });
    return parseReport(updated);
  });
}
