import { and, asc, desc, eq, inArray, isNull } from "@openstatus/db";
import {
  type EscalationRunStatus,
  escalationPath,
  escalationRun,
  escalationRunEvent,
} from "@openstatus/db/src/schema";
import { createInitialState } from "@openstatus/escalation";
import { cancel, enqueue } from "@openstatus/outbox";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, getReadDb, withTransaction } from "../context";
import {
  ConflictError,
  NotFoundError,
  PreconditionFailedError,
} from "../errors";
import { requireFeature } from "../features";
import type { EscalationRun, EscalationRunEvent } from "../types";
import {
  escalationRunSubjectKey,
  escalationStep,
  escalationStepDedupKey,
} from "./kinds";
import {
  type TriggerEscalationInput,
  type TransitionEscalationRunInput,
  type UpdateEscalationRunLiveStateInput,
  actorUserId,
  getEscalationRunInputSchema,
  isUniqueConstraintError,
  listEscalationRunEventsInputSchema,
  listEscalationRunsInputSchema,
  transitionEscalationRunInputSchema,
  triggerEscalationInputSchema,
  updateEscalationRunLiveStateInputSchema,
} from "./schemas";

export type TriggerEscalationResult = {
  run: EscalationRun;
  deduped: boolean;
};

export async function triggerEscalation(args: {
  ctx: ServiceContext;
  input: TriggerEscalationInput;
}): Promise<TriggerEscalationResult> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
  requireFeature(ctx, "oncall");

  const parsed = triggerEscalationInputSchema.parse(args.input);
  const now = new Date();
  const triggeredAt = parsed.triggeredAt ?? now.toISOString();

  return withTransaction(ctx, async (tx) => {
    const path = await tx
      .select()
      .from(escalationPath)
      .where(
        and(
          eq(escalationPath.id, parsed.pathId),
          eq(escalationPath.workspaceId, ctx.workspace.id),
          isNull(escalationPath.deletedAt),
        ),
      )
      .get();

    if (!path) {
      throw new NotFoundError("escalation_path", parsed.pathId);
    }
    if (!path.enabled) {
      throw new PreconditionFailedError(
        `Escalation path ${path.id} is disabled`,
      );
    }

    if (parsed.idempotencyKey) {
      const existing = await tx
        .select()
        .from(escalationRun)
        .where(
          and(
            eq(escalationRun.workspaceId, ctx.workspace.id),
            eq(escalationRun.idempotencyKey, parsed.idempotencyKey),
          ),
        )
        .get();
      if (existing) {
        return { run: existing, deduped: true };
      }
    }

    const triggerPayload: Record<string, unknown> = {
      title: parsed.title,
      summary: parsed.summary ?? null,
      severity: parsed.severity,
      attributes: parsed.attributes ?? {},
      triggeredAt,
    };

    let created: EscalationRun | undefined;
    try {
      created = await tx
        .insert(escalationRun)
        .values({
          workspaceId: ctx.workspace.id,
          pathId: path.id,
          pathVersion: path.version,
          definitionSnapshot: path.definition,
          idempotencyKey: parsed.idempotencyKey ?? null,
          title: parsed.title,
          summary: parsed.summary ?? null,
          severity: parsed.severity,
          triggerPayload,
          liveAttributes: {},
          status: "running",
          state: createInitialState(),
          stepSeq: 0,
          nextStepAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
    } catch (err) {
      if (parsed.idempotencyKey && isUniqueConstraintError(err)) {
        const raced = await tx
          .select()
          .from(escalationRun)
          .where(
            and(
              eq(escalationRun.workspaceId, ctx.workspace.id),
              eq(escalationRun.idempotencyKey, parsed.idempotencyKey),
            ),
          )
          .get();
        if (raced) {
          return { run: raced, deduped: true };
        }
      }
      throw err;
    }

    if (!created) {
      throw new Error("Failed to insert escalation run");
    }

    await tx.insert(escalationRunEvent).values({
      runId: created.id,
      workspaceId: ctx.workspace.id,
      stepSeq: null,
      nodeId: null,
      type: "triggered",
      summary: `Triggered escalation path "${path.name}" (${parsed.severity})`,
      metadata: {
        pathId: path.id,
        pathVersion: path.version,
        severity: parsed.severity,
        ...(parsed.idempotencyKey
          ? { idempotencyKey: parsed.idempotencyKey }
          : {}),
      },
      createdAt: now,
    });

    const subjectKey = escalationRunSubjectKey(created.id);
    await enqueue(tx, escalationStep, {
      dedupKey: escalationStepDedupKey(created.id, 0),
      subjectKey,
      orderingKey: subjectKey,
      workspaceId: ctx.workspace.id,
      delaySeconds: 0,
      payload: {
        runId: created.id,
        expectedStepSeq: 0,
      },
    });

    await emitAudit(tx, ctx, {
      action: "escalation_run.create",
      entityType: "escalation_run",
      entityId: created.id,
      after: created,
    });

    return { run: created, deduped: false };
  });
}

export async function acknowledgeEscalationRun(args: {
  ctx: ServiceContext;
  input: TransitionEscalationRunInput;
}): Promise<EscalationRun> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
  requireFeature(ctx, "oncall");

  const parsed = transitionEscalationRunInputSchema.parse(args.input);
  const userId = actorUserId(ctx.actor);
  const now = new Date();

  return withTransaction(ctx, async (tx) => {
    const existing = await tx
      .select()
      .from(escalationRun)
      .where(
        and(
          eq(escalationRun.id, parsed.runId),
          eq(escalationRun.workspaceId, ctx.workspace.id),
        ),
      )
      .get();

    if (!existing) {
      throw new NotFoundError("escalation_run", parsed.runId);
    }

    const updated = await tx
      .update(escalationRun)
      .set({
        status: "acknowledged",
        acknowledgedAt: now,
        acknowledgedBy: userId,
        nextStepAt: null,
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
        `Cannot acknowledge escalation run ${existing.id} in status "${existing.status}"`,
      );
    }

    await tx.insert(escalationRunEvent).values({
      runId: updated.id,
      workspaceId: ctx.workspace.id,
      stepSeq: null,
      nodeId: null,
      type: "acknowledged",
      summary: parsed.note ?? "Escalation acknowledged",
      metadata: userId !== null ? { userId } : undefined,
      createdAt: now,
    });

    await cancel(tx, { subjectKey: escalationRunSubjectKey(updated.id) });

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

async function haltEscalationRun(args: {
  ctx: ServiceContext;
  input: TransitionEscalationRunInput;
  targetStatus: "resolved" | "canceled";
}): Promise<EscalationRun> {
  const { ctx, targetStatus } = args;
  requireScope(ctx, "incidents:write");
  requireFeature(ctx, "oncall");
  const parsed = transitionEscalationRunInputSchema.parse(args.input);
  const userId = actorUserId(ctx.actor);
  const now = new Date();

  return withTransaction(ctx, async (tx) => {
    const existing = await tx
      .select()
      .from(escalationRun)
      .where(
        and(
          eq(escalationRun.id, parsed.runId),
          eq(escalationRun.workspaceId, ctx.workspace.id),
        ),
      )
      .get();

    if (!existing) {
      throw new NotFoundError("escalation_run", parsed.runId);
    }

    const updated = await tx
      .update(escalationRun)
      .set({
        status: targetStatus,
        ...(targetStatus === "resolved"
          ? { resolvedAt: now, resolvedBy: userId }
          : { canceledAt: now, canceledBy: userId }),
        nextStepAt: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(escalationRun.id, existing.id),
          eq(escalationRun.workspaceId, ctx.workspace.id),
          inArray(escalationRun.status, ["running", "acknowledged"]),
        ),
      )
      .returning()
      .get();

    if (!updated) {
      throw new ConflictError(
        `Cannot transition escalation run ${existing.id} from "${existing.status}" to "${targetStatus}"`,
      );
    }

    await tx.insert(escalationRunEvent).values({
      runId: updated.id,
      workspaceId: ctx.workspace.id,
      stepSeq: null,
      nodeId: null,
      type: targetStatus,
      summary:
        parsed.note ??
        (targetStatus === "resolved"
          ? "Escalation resolved"
          : "Escalation canceled"),
      metadata: userId !== null ? { userId } : undefined,
      createdAt: now,
    });

    await cancel(tx, { subjectKey: escalationRunSubjectKey(updated.id) });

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

export async function resolveEscalationRun(args: {
  ctx: ServiceContext;
  input: TransitionEscalationRunInput;
}): Promise<EscalationRun> {
  requireScope(args.ctx, "incidents:write");
  requireFeature(args.ctx, "oncall");
  return haltEscalationRun({ ...args, targetStatus: "resolved" });
}

export async function cancelEscalationRun(args: {
  ctx: ServiceContext;
  input: TransitionEscalationRunInput;
}): Promise<EscalationRun> {
  requireScope(args.ctx, "incidents:write");
  requireFeature(args.ctx, "oncall");
  return haltEscalationRun({ ...args, targetStatus: "canceled" });
}

export async function updateEscalationRunLiveState(args: {
  ctx: ServiceContext;
  input: UpdateEscalationRunLiveStateInput;
}): Promise<EscalationRun> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
  requireFeature(ctx, "oncall");

  const parsed = updateEscalationRunLiveStateInputSchema.parse(args.input);
  const now = new Date();

  return withTransaction(ctx, async (tx) => {
    const existing = await tx
      .select()
      .from(escalationRun)
      .where(
        and(
          eq(escalationRun.id, parsed.runId),
          eq(escalationRun.workspaceId, ctx.workspace.id),
        ),
      )
      .get();

    if (!existing) {
      throw new NotFoundError("escalation_run", parsed.runId);
    }

    const mergedLiveAttributes: Record<string, unknown> = {
      ...existing.liveAttributes,
      ...(parsed.liveAttributes ?? {}),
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

export async function getEscalationRun(args: {
  ctx: ServiceContext;
  input: { runId: number };
}): Promise<EscalationRun> {
  const { ctx } = args;
  requireScope(ctx, "incidents:read");
  requireFeature(ctx, "oncall");

  const parsed = getEscalationRunInputSchema.parse(args.input);
  const db = getReadDb(ctx);

  const row = await db
    .select()
    .from(escalationRun)
    .where(
      and(
        eq(escalationRun.id, parsed.runId),
        eq(escalationRun.workspaceId, ctx.workspace.id),
      ),
    )
    .get();

  if (!row) {
    throw new NotFoundError("escalation_run", parsed.runId);
  }
  return row;
}

export async function listEscalationRuns(args: {
  ctx: ServiceContext;
  input?: { pathId?: number; status?: EscalationRunStatus; limit?: number };
}): Promise<EscalationRun[]> {
  const { ctx } = args;
  requireScope(ctx, "incidents:read");
  requireFeature(ctx, "oncall");

  const parsed = listEscalationRunsInputSchema.parse(args.input);
  const db = getReadDb(ctx);

  const conditions = [eq(escalationRun.workspaceId, ctx.workspace.id)];
  if (parsed?.pathId !== undefined) {
    conditions.push(eq(escalationRun.pathId, parsed.pathId));
  }
  if (parsed?.status !== undefined) {
    conditions.push(eq(escalationRun.status, parsed.status));
  }

  return db
    .select()
    .from(escalationRun)
    .where(and(...conditions))
    .orderBy(desc(escalationRun.id))
    .limit(parsed?.limit ?? 50)
    .all();
}

export async function listEscalationRunEvents(args: {
  ctx: ServiceContext;
  input: { runId: number };
}): Promise<EscalationRunEvent[]> {
  const { ctx } = args;
  requireScope(ctx, "incidents:read");
  requireFeature(ctx, "oncall");

  const parsed = listEscalationRunEventsInputSchema.parse(args.input);
  const db = getReadDb(ctx);

  const run = await db
    .select({ id: escalationRun.id })
    .from(escalationRun)
    .where(
      and(
        eq(escalationRun.id, parsed.runId),
        eq(escalationRun.workspaceId, ctx.workspace.id),
      ),
    )
    .get();
  if (!run) {
    throw new NotFoundError("escalation_run", parsed.runId);
  }

  return db
    .select()
    .from(escalationRunEvent)
    .where(
      and(
        eq(escalationRunEvent.runId, parsed.runId),
        eq(escalationRunEvent.workspaceId, ctx.workspace.id),
      ),
    )
    .orderBy(asc(escalationRunEvent.id))
    .all();
}
