import { db as defaultDb, eq } from "@openstatus/db";
import { statusReport, statusReportUpdate } from "@openstatus/db/src/schema";
import { dispatchStatusReportUpdate } from "@openstatus/subscriptions";

import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { ForbiddenError, NotFoundError } from "../errors";
import {
  enqueuePageUpdateFanoutIfCurrent,
  isSubscriberOutboxEnabled,
} from "../page-update/enqueue";
import { NotifyStatusReportInput } from "./schemas";

/**
 * Dispatch subscriber notifications for a specific status-report update.
 * Separate from the mutation services because the dashboard runs on the Edge
 * runtime and cannot fire-and-forget — callers invoke this as a second,
 * awaited call after the mutation (see service-layer-plan.md §Notifications).
 *
 * Enforces:
 *   - Workspace owns the target update (via join to the parent report).
 *   - Plan has `status-subscribers` enabled — otherwise no-op.
 *
 * With the `subscriber-outbox` flag on it enqueues the update's fan-out row
 * instead, under the same dedup key the mutation's `notify` writes, so calling
 * it for an update that was already enqueued is a no-op.
 *
 * Returns `true` when the update was dispatched or enqueued, `false` when it
 * was skipped (plan without subscribers, or a report not attached to a page).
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
  // The dispatcher silently drops reports without a page.
  if (!row.reportPageId) return false;

  if (isSubscriberOutboxEnabled(ctx.workspace)) {
    const pageId = row.reportPageId;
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

  await dispatchStatusReportUpdate(input.statusReportUpdateId);
  return true;
}
