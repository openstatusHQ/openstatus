import { eq } from "@openstatus/db";
import { maintenance, page, statusReport } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { forgetCascadedPageUpdates } from "../page-update/enqueue";
import { emitEvents } from "../webhook/emit";
import { getPageInWorkspace } from "./internal";
import { DeletePageInput } from "./schemas";

/** Delete a page. FK cascade clears pageComponents / statusReports / … */
export async function deletePage(args: {
  ctx: ServiceContext;
  input: DeletePageInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "pages:write");
  const input = DeletePageInput.parse(args.input);

  await withTransaction(ctx, async (tx) => {
    const existing = await getPageInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });

    // the cascade removes its reports, maintenances and their updates
    await forgetCascadedPageUpdates({ tx, scope: { pageId: existing.id } });
    const [reports, maintenances] = await Promise.all([
      tx
        .select({ id: statusReport.id })
        .from(statusReport)
        .where(eq(statusReport.pageId, existing.id))
        .all(),
      tx
        .select({ id: maintenance.id })
        .from(maintenance)
        .where(eq(maintenance.pageId, existing.id))
        .all(),
    ]);
    await tx.delete(page).where(eq(page.id, existing.id));

    await emitAudit(tx, ctx, {
      action: "page.delete",
      entityType: "page",
      entityId: existing.id,
      before: existing,
    });

    // one `*.deleted` per cascaded row, as their own deletes would send
    await emitEvents(tx, ctx, [
      ...reports.map(({ id }) => ({
        type: "status_report.deleted" as const,
        data: { status_report: String(id) },
      })),
      ...maintenances.map(({ id }) => ({
        type: "maintenance.deleted" as const,
        data: { maintenance: String(id) },
      })),
    ]);
  });
}
