import { and, eq, inArray, isNull } from "@openstatus/db";
import { slaReport, user, usersToWorkspaces } from "@openstatus/db/src/schema";
import type { SlaReportSnapshot } from "@openstatus/db/src/schema/sla_reports/validation";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import {
  type ServiceContext,
  tryGetActorUserId,
  withTransaction,
} from "../context";
import { ValidationError } from "../errors";
import { requireFeature } from "../features";
import { computeSlaReport } from "./compute";
import { getDraftInWorkspace, parseReport, publishedOf } from "./internal";
import { PublishSlaReportInput } from "./schemas";

/**
 * Freezes the period's figures into the draft and marks it published. Sending
 * the mail to `snapshot.sentTo` is the caller's job, after this returns.
 */
export async function publishSlaReport(args: {
  ctx: ServiceContext;
  input: PublishSlaReportInput;
  now?: Date;
}) {
  const { ctx } = args;
  requireScope(ctx, "pages:write");
  requireFeature(ctx, "sla-policy");
  const input = PublishSlaReportInput.parse(args.input);
  const now = args.now ?? new Date();

  return withTransaction(ctx, async (tx) => {
    const draft = await getDraftInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });
    const { closed, ...figures } = await computeSlaReport({
      db: tx,
      workspaceId: draft.workspaceId,
      type: draft.type,
      entityId: draft.entityId,
      period: draft.period,
      now,
    });
    if (!closed) {
      throw new ValidationError(
        "The period has not ended yet. A report can be published once it has.",
      );
    }
    if (!figures.met && !draft.notes?.trim()) {
      throw new ValidationError(
        "The target was missed. Add notes with the cause and the corrective actions before publishing.",
      );
    }

    const recipientIds = [...new Set(input.recipientUserIds)];
    const members =
      recipientIds.length === 0
        ? []
        : await tx
            .select({ userId: user.id, email: user.email })
            .from(usersToWorkspaces)
            .innerJoin(user, eq(user.id, usersToWorkspaces.userId))
            .where(
              and(
                eq(usersToWorkspaces.workspaceId, ctx.workspace.id),
                inArray(usersToWorkspaces.userId, recipientIds),
                isNull(user.deletedAt),
              ),
            )
            .all();
    const sentTo = members.flatMap((m) =>
      m.email ? [{ userId: m.userId, email: m.email }] : [],
    );
    if (sentTo.length !== recipientIds.length) {
      throw new ValidationError(
        "Every recipient must be a member of this workspace with an email address.",
      );
    }

    const earlier = await publishedOf(tx, draft);
    const snapshot: SlaReportSnapshot = {
      ...figures,
      version: earlier.length + 1,
      sentTo,
    };
    const actorUserId = tryGetActorUserId(ctx.actor);
    const published = await tx
      .update(slaReport)
      .set({
        // dates are stored as ISO strings and parsed back on read
        snapshot: JSON.parse(JSON.stringify(snapshot)),
        publishedAt: now,
        publishedBy: actorUserId,
        updatedBy: actorUserId,
        updatedAt: now,
      })
      .where(eq(slaReport.id, draft.id))
      .returning()
      .get();
    await emitAudit(tx, ctx, {
      action: "sla_report.publish",
      entityType: "sla_report",
      entityId: published.id,
      before: draft,
      after: published,
    });
    return parseReport(published);
  });
}
