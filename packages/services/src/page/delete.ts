import { eq } from "@openstatus/db";
import {
  maintenance,
  maintenanceUpdate,
  page,
  pageComponent,
  statusReport,
  statusReportUpdate,
} from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { unlinkIncidentFromStatusReport } from "../incident/link-status-report";
import { forgetCascadedPageUpdates } from "../page-update/enqueue";
import { emitEvents, isWebhookEventsEnabled } from "../webhook/emit";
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

    // the cascade removes its components, reports, maintenances and updates
    await forgetCascadedPageUpdates({ tx, scope: { pageId: existing.id } });
    const reports = await tx
      .select({ id: statusReport.id })
      .from(statusReport)
      .where(eq(statusReport.pageId, existing.id))
      .all();
    // the report cascade set-nulls `incident.status_report_id`; never silently
    for (const report of reports) {
      await unlinkIncidentFromStatusReport({
        tx,
        ctx,
        statusReportId: report.id,
      });
    }
    // read only to name the cascaded rows in their webhook events
    const [components, maintenances, reportUpdates, maintenanceUpdates] =
      isWebhookEventsEnabled(ctx.workspace)
        ? await Promise.all([
            tx
              .select({ id: pageComponent.id })
              .from(pageComponent)
              .where(eq(pageComponent.pageId, existing.id))
              .all(),
            tx
              .select({ id: maintenance.id })
              .from(maintenance)
              .where(eq(maintenance.pageId, existing.id))
              .all(),
            tx
              .select({
                id: statusReportUpdate.id,
                statusReportId: statusReportUpdate.statusReportId,
              })
              .from(statusReportUpdate)
              .innerJoin(
                statusReport,
                eq(statusReportUpdate.statusReportId, statusReport.id),
              )
              .where(eq(statusReport.pageId, existing.id))
              .all(),
            tx
              .select({
                id: maintenanceUpdate.id,
                maintenanceId: maintenanceUpdate.maintenanceId,
              })
              .from(maintenanceUpdate)
              .innerJoin(
                maintenance,
                eq(maintenanceUpdate.maintenanceId, maintenance.id),
              )
              .where(eq(maintenance.pageId, existing.id))
              .all(),
          ])
        : [[], [], [], []];
    await tx.delete(page).where(eq(page.id, existing.id));

    await emitAudit(tx, ctx, {
      action: "page.delete",
      entityType: "page",
      entityId: existing.id,
      before: existing,
    });

    // its `deleted`, then one per cascaded row, as their own deletes would send
    await emitEvents(tx, ctx, [
      {
        type: "status_page.deleted",
        data: { status_page: String(existing.id) },
      },
      ...components.map(({ id }) => ({
        type: "page_component.deleted" as const,
        data: { page_component: String(id) },
      })),
      ...reports.map(({ id }) => ({
        type: "status_report.deleted" as const,
        data: { status_report: String(id) },
      })),
      ...maintenances.map(({ id }) => ({
        type: "maintenance.deleted" as const,
        data: { maintenance: String(id) },
      })),
      ...reportUpdates.map(({ id, statusReportId }) => ({
        type: "status_report_update.deleted" as const,
        data: {
          status_report_update: String(id),
          status_report: String(statusReportId),
        },
      })),
      ...maintenanceUpdates.map(({ id, maintenanceId }) => ({
        type: "maintenance_update.deleted" as const,
        data: {
          maintenance_update: String(id),
          maintenance: String(maintenanceId),
        },
      })),
    ]);
  });
}
