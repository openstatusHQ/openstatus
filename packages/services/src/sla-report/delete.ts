import { eq } from "@openstatus/db";
import { slaReport } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { requireFeature } from "../features";
import { getDraftInWorkspace } from "./internal";
import { DeleteSlaReportInput } from "./schemas";

/** Discards a draft; a published report cannot be deleted. */
export async function deleteSlaReport(args: {
  ctx: ServiceContext;
  input: DeleteSlaReportInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "pages:write");
  requireFeature(ctx, "sla-policy");
  const input = DeleteSlaReportInput.parse(args.input);

  await withTransaction(ctx, async (tx) => {
    const existing = await getDraftInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });
    await tx.delete(slaReport).where(eq(slaReport.id, existing.id));
    await emitAudit(tx, ctx, {
      action: "sla_report.delete",
      entityType: "sla_report",
      entityId: existing.id,
      before: existing,
    });
  });
}
