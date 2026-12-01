import { and, eq, isNull } from "@openstatus/db";
import { slaReport } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import {
  type ServiceContext,
  tryGetActorUserId,
  withTransaction,
} from "../context";
import { ConflictError } from "../errors";
import { requireFeature } from "../features";
import { computeSlaReport } from "./compute";
import { parseReport, publishedOf } from "./internal";
import { CreateSlaReportInput } from "./schemas";

export async function createSlaReport(args: {
  ctx: ServiceContext;
  input: CreateSlaReportInput;
  now?: Date;
}) {
  const { ctx } = args;
  requireScope(ctx, "pages:write");
  requireFeature(ctx, "sla-policy");
  const input = CreateSlaReportInput.parse(args.input);
  const actorUserId = tryGetActorUserId(ctx.actor);
  const subject = {
    workspaceId: ctx.workspace.id,
    type: input.type,
    entityId: input.entityId,
    period: input.period,
  };

  return withTransaction(ctx, async (tx) => {
    // refuses a page of another workspace, one without a policy, an empty period
    await computeSlaReport({ db: tx, ...subject, now: args.now });
    const draft = await tx
      .select({ id: slaReport.id })
      .from(slaReport)
      .where(
        and(
          eq(slaReport.workspaceId, subject.workspaceId),
          eq(slaReport.type, subject.type),
          eq(slaReport.entityId, subject.entityId),
          eq(slaReport.period, subject.period),
          isNull(slaReport.publishedAt),
        ),
      )
      .get();
    if (draft) {
      throw new ConflictError("This period already has a draft.");
    }
    const [latest] = await publishedOf(tx, subject);
    const row = await tx
      .insert(slaReport)
      .values({
        ...subject,
        notes: input.notes ?? latest?.notes ?? null,
        createdBy: actorUserId,
        updatedBy: actorUserId,
      })
      .returning()
      .get();
    await emitAudit(tx, ctx, {
      action: "sla_report.create",
      entityType: "sla_report",
      entityId: row.id,
      after: row,
    });
    return parseReport(row);
  });
}
