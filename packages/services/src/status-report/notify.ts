import { db as defaultDb, eq } from "@openstatus/db";
import { statusReport, statusReportUpdate } from "@openstatus/db/src/schema";

import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { ForbiddenError, NotFoundError } from "../errors";
import { enqueuePageUpdateFanoutIfCurrent } from "../page-update/enqueue";
import { NotifyStatusReportInput } from "./schemas";

/**
 * Queues subscriber notifications for one update; a no-op if the mutation's
 * `notify` already did. False when the plan or a missing page rules it out.
 */
// oxlint-disable-next-line openstatus/services-mutation-guards -- the only write is the outbox row for an update audited when it was created
export async function notifyStatusReport(args: {
  ctx: ServiceContext;
  input: NotifyStatusReportInput;
}): Promise<boolean> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
  const input = NotifyStatusReportInput.parse(args.input);
  const db = ctx.db ?? defaultDb;

  const row = await db
    .select({
      updateId: statusReportUpdate.id,
      createdAt: statusReportUpdate.createdAt,
      reportWorkspaceId: statusReport.workspaceId,
      reportPageId: statusReport.pageId,
    })
    .from(statusReportUpdate)
    .innerJoin(
      statusReport,
      eq(statusReportUpdate.statusReportId, statusReport.id),
    )
    .where(eq(statusReportUpdate.id, input.statusReportUpdateId))
    .get();

  if (!row) {
    throw new NotFoundError("status_report_update", input.statusReportUpdateId);
  }
  if (row.reportWorkspaceId !== ctx.workspace.id) {
    throw new ForbiddenError(
      "Status report update does not belong to this workspace.",
    );
  }

  if (!ctx.workspace.limits["status-subscribers"]) {
    // Plan does not enable subscribers — silently skip, matching existing
    // `emailRouter.sendStatusReport` behaviour.
    return false;
  }

  const pageId = row.reportPageId;
  if (pageId === null) return false;

  return withTransaction(ctx, (tx) =>
    enqueuePageUpdateFanoutIfCurrent({
      tx,
      ctx,
      type: "status_report_update",
      update: { id: input.statusReportUpdateId, createdAt: row.createdAt },
      pageId,
    }),
  );
}
