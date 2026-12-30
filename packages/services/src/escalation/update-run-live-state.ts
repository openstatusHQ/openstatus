import { and, eq } from "@openstatus/db";
import { escalationRun, escalationRunEvent } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { ConflictError } from "../errors";
import { requireFeature } from "../features";
import type { EscalationRun } from "../types";
import { getEscalationRunInWorkspace } from "./internal";
import {
  type UpdateEscalationRunLiveStateInput,
  updateEscalationRunLiveStateInputSchema,
} from "./schemas";

export async function updateEscalationRunLiveState(args: {
  ctx: ServiceContext;
  input: UpdateEscalationRunLiveStateInput;
}): Promise<EscalationRun> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
  requireFeature(ctx, "alerts");

  const parsed = updateEscalationRunLiveStateInputSchema.parse(args.input);
  const now = new Date();

  return withTransaction(ctx, async (tx) => {
    const existing = await getEscalationRunInWorkspace(
      tx,
      ctx.workspace.id,
      parsed.runId,
    );

    const mergedLiveAttributes: Record<string, unknown> = {
      ...existing.liveAttributes,
      ...parsed.liveAttributes,
    };
    const nextSeverity = parsed.severity ?? existing.severity;

    const updated = await tx
      .update(escalationRun)
      .set({
        severity: nextSeverity,
        liveAttributes: mergedLiveAttributes,
        updatedAt: now,
      })
      .where(
        and(
          eq(escalationRun.id, existing.id),
          eq(escalationRun.workspaceId, ctx.workspace.id),
          eq(escalationRun.status, "running"),
        ),
      )
      .returning()
      .get();

    if (!updated) {
      throw new ConflictError(
        `Cannot update live state of escalation run ${existing.id} in status "${existing.status}"`,
      );
    }

    await tx.insert(escalationRunEvent).values({
      runId: updated.id,
      workspaceId: ctx.workspace.id,
      stepSeq: null,
      nodeId: null,
      type: "live_state_updated",
      summary: parsed.note ?? "Live run state updated",
      metadata: {
        ...(parsed.severity !== undefined ? { severity: parsed.severity } : {}),
        ...(parsed.liveAttributes !== undefined
          ? { liveAttributes: parsed.liveAttributes }
          : {}),
      },
      createdAt: now,
    });

    await emitAudit(tx, ctx, {
      action: "escalation_run.update",
      entityType: "escalation_run",
      entityId: updated.id,
      before: existing,
      after: updated,
    });

    return updated;
  });
}
