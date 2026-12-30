import { and, eq, isNull } from "@openstatus/db";
import { escalationPath } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import {
  type ServiceContext,
  tryGetActorUserId,
  withTransaction,
} from "../context";
import { NotFoundError } from "../errors";
import { requireFeature } from "../features";
import type { EscalationPath } from "../types";
import { getEscalationPathInWorkspace } from "./internal";
import { deleteEscalationPathInputSchema } from "./schemas";

export async function deleteEscalationPath(args: {
  ctx: ServiceContext;
  input: { id: number };
}): Promise<EscalationPath> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
  requireFeature(ctx, "alerts");

  const parsed = deleteEscalationPathInputSchema.parse(args.input);
  const userId = tryGetActorUserId(ctx.actor);

  return withTransaction(ctx, async (tx) => {
    const existing = await getEscalationPathInWorkspace(
      tx,
      ctx.workspace.id,
      parsed.id,
    );

    const now = new Date();
    const deleted = await tx
      .update(escalationPath)
      .set({
        deletedAt: now,
        updatedBy: userId,
        updatedAt: now,
      })
      .where(
        and(
          eq(escalationPath.id, existing.id),
          eq(escalationPath.workspaceId, ctx.workspace.id),
          isNull(escalationPath.deletedAt),
        ),
      )
      .returning()
      .get();

    if (!deleted) {
      throw new NotFoundError("escalation_path", parsed.id);
    }

    await emitAudit(tx, ctx, {
      action: "escalation_path.delete",
      entityType: "escalation_path",
      entityId: existing.id,
      before: existing,
    });

    return deleted;
  });
}
