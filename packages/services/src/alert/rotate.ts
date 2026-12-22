import { and, eq } from "@openstatus/db";
import { type AlertSource, alertSource } from "@openstatus/db/src/schema";
import { SECRET_ROTATION_GRACE_SECONDS } from "@openstatus/webhook";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import {
  type ServiceContext,
  tryGetActorUserId,
  withTransaction,
} from "../context";
import { requireFeature } from "../features";
import {
  generateAlertSourceSecret,
  getAlertSourceInWorkspace,
} from "./internal";
import { RotateAlertSourceTokenInput } from "./schemas";

/**
 * A new ingest token. The old one keeps working for 24 h; a second rotation
 * inside that window drops the token before it.
 */
export async function rotateAlertSourceToken(args: {
  ctx: ServiceContext;
  input: RotateAlertSourceTokenInput;
}): Promise<AlertSource> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
  requireFeature(ctx, "alerts");
  const input = RotateAlertSourceTokenInput.parse(args.input);

  return withTransaction(ctx, async (tx) => {
    const existing = await getAlertSourceInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });
    const now = new Date();
    const updated = await tx
      .update(alertSource)
      .set({
        token: generateAlertSourceSecret(),
        previousToken: existing.token,
        previousTokenExpiresAt: new Date(
          now.getTime() + SECRET_ROTATION_GRACE_SECONDS * 1000,
        ),
        updatedBy: tryGetActorUserId(ctx.actor),
        updatedAt: now,
      })
      .where(
        and(
          eq(alertSource.id, existing.id),
          eq(alertSource.workspaceId, ctx.workspace.id),
        ),
      )
      .returning()
      .get();
    await emitAudit(tx, ctx, {
      action: "alert_source.update",
      entityType: "alert_source",
      entityId: updated.id,
      before: existing,
      after: updated,
    });
    return updated;
  });
}
