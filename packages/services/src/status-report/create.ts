import { and, eq } from "@openstatus/db";
import {
  page,
  statusReport,
  statusReportUpdate,
} from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import {
  type ServiceContext,
  tryGetActorUserId,
  withTransaction,
} from "../context";
import { ConflictError, NotFoundError } from "../errors";
import { linkIncidentStatusReport } from "../incident/link-status-report";
import { enqueuePageUpdateOnNotify } from "../page-update/enqueue";
import type { StatusReport, StatusReportUpdate } from "../types";
import { emitEvent } from "../webhook/emit";
import {
  insertUpdateComponentImpacts,
  updatePageComponentAssociations,
  validatePageComponentIds,
  withComponentImpacts,
  withPageComponentIds,
} from "./internal";
import { CreateStatusReportInput } from "./schemas";

export type CreateStatusReportResult = {
  statusReport: StatusReport;
  initialUpdate: StatusReportUpdate;
};

export async function createStatusReport(args: {
  ctx: ServiceContext;
  input: CreateStatusReportInput;
}): Promise<CreateStatusReportResult> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
  const input = CreateStatusReportInput.parse(args.input);
  const actorUserId = tryGetActorUserId(ctx.actor);

  return withTransaction(ctx, async (tx) => {
    const page_ = await tx
      .select({ id: page.id })
      .from(page)
      .where(
        and(eq(page.id, input.pageId), eq(page.workspaceId, ctx.workspace.id)),
      )
      .get();
    if (!page_) throw new NotFoundError("page", input.pageId);

    const componentImpacts = input.componentImpacts ?? [];
    // membership = union of the explicit set and the impact-named components
    const validated = await validatePageComponentIds({
      tx,
      workspaceId: ctx.workspace.id,
      pageComponentIds: [
        ...input.pageComponentIds,
        ...componentImpacts.map((ci) => ci.pageComponentId),
      ],
    });

    if (validated.pageId !== null && validated.pageId !== input.pageId) {
      throw new ConflictError(
        `pageId ${input.pageId} does not match the page (${validated.pageId}) of the selected components.`,
      );
    }

    const newReport = await tx
      .insert(statusReport)
      .values({
        workspaceId: ctx.workspace.id,
        pageId: input.pageId,
        title: input.title,
        status: input.status,
        createdBy: actorUserId,
        updatedBy: actorUserId,
      })
      .returning()
      .get();

    await updatePageComponentAssociations({
      tx,
      statusReportId: newReport.id,
      componentIds: validated.componentIds,
    });

    const initialUpdate = await tx
      .insert(statusReportUpdate)
      .values({
        statusReportId: newReport.id,
        status: input.status,
        date: input.date,
        message: input.message,
        createdBy: actorUserId,
        updatedBy: actorUserId,
      })
      .returning()
      .get();

    await insertUpdateComponentImpacts({
      tx,
      statusReportUpdateId: initialUpdate.id,
      componentImpacts,
    });

    await enqueuePageUpdateOnNotify({
      tx,
      ctx,
      notify: input.notify,
      type: "status_report_update",
      update: initialUpdate,
      pageId: newReport.pageId,
    });

    // membership + impacts live in join tables — surface them in the
    // snapshots so the audit diff/UI sees them alongside the entity fields
    await emitAudit(tx, ctx, {
      action: "status_report.create",
      entityType: "status_report",
      entityId: newReport.id,
      after: withPageComponentIds(newReport, validated.componentIds),
    });

    await emitAudit(tx, ctx, {
      action: "status_report_update.create",
      entityType: "status_report_update",
      entityId: initialUpdate.id,
      after: withComponentImpacts(initialUpdate, componentImpacts),
      metadata: { statusReportId: newReport.id },
    });

    await emitEvent(tx, ctx, {
      type: "status_report.created",
      data: { status_report: String(newReport.id) },
    });
    await emitEvent(tx, ctx, {
      type: "status_report_update.created",
      data: {
        status_report_update: String(initialUpdate.id),
        status_report: String(newReport.id),
      },
    });

    if (input.incidentId !== undefined) {
      await linkIncidentStatusReport({
        ctx: { ...ctx, db: tx },
        input: { id: input.incidentId, statusReportId: newReport.id },
      });
    }

    return { statusReport: newReport, initialUpdate };
  });
}
