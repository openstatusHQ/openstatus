import { and, eq, inArray, isNull } from "@openstatus/db";
import {
  type EscalationRunStatus,
  escalationPath,
  escalationRun,
  escalationRunEvent,
  notification,
} from "@openstatus/db/src/schema";
import { cancel } from "@openstatus/outbox";

import { emitAudit } from "../audit";
import {
  type DB,
  type ServiceContext,
  tryGetActorUserId,
  withTransaction,
} from "../context";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import type { EscalationPath, EscalationRun } from "../types";
import { escalationRunSubjectKey } from "./kinds";
import {
  type TransitionEscalationRunInput,
  transitionEscalationRunInputSchema,
} from "./schemas";

export function formatValidationErrors(
  errors: readonly { code: string; message: string }[],
): string {
  return errors.map((e) => `[${e.code}] ${e.message}`).join("; ");
}

export async function getEscalationPathInWorkspace(
  db: DB,
  workspaceId: number,
  id: number,
): Promise<EscalationPath> {
  const row = await db
    .select()
    .from(escalationPath)
    .where(
      and(
        eq(escalationPath.id, id),
        eq(escalationPath.workspaceId, workspaceId),
        isNull(escalationPath.deletedAt),
      ),
    )
    .get();
  if (!row) {
    throw new NotFoundError("escalation_path", id);
  }
  return row;
}

export async function getEscalationRunInWorkspace(
  db: DB,
  workspaceId: number,
  runId: number,
): Promise<EscalationRun> {
  const row = await db
    .select()
    .from(escalationRun)
    .where(
      and(
        eq(escalationRun.id, runId),
        eq(escalationRun.workspaceId, workspaceId),
      ),
    )
    .get();
  if (!row) {
    throw new NotFoundError("escalation_run", runId);
  }
  return row;
}

export async function findEscalationRunByIdempotencyKey(
  db: DB,
  workspaceId: number,
  idempotencyKey: string,
): Promise<EscalationRun | undefined> {
  return db
    .select()
    .from(escalationRun)
    .where(
      and(
        eq(escalationRun.workspaceId, workspaceId),
        eq(escalationRun.idempotencyKey, idempotencyKey),
      ),
    )
    .get();
}

export async function assertNotificationsInWorkspace(
  db: DB,
  workspaceId: number,
  notificationIds: readonly number[],
): Promise<void> {
  if (notificationIds.length === 0) return;
  const uniqueIds = [...new Set(notificationIds)];
  const rows = await db
    .select({ id: notification.id })
    .from(notification)
    .where(
      and(
        eq(notification.workspaceId, workspaceId),
        inArray(notification.id, uniqueIds),
      ),
    )
    .all();
  const found = new Set(rows.map((r) => r.id));
  const missing = uniqueIds.filter((id) => !found.has(id));
  if (missing.length > 0) {
    throw new ValidationError(
      `Notification channel(s) not found in workspace: ${missing.join(", ")}`,
    );
  }
}

export function isUniqueConstraintError(err: unknown): boolean {
  let current: unknown = err;
  for (let depth = 0; depth < 8; depth += 1) {
    if (!current || typeof current !== "object") return false;
    const msg = "message" in current ? String(current.message) : "";
    if (msg.includes("UNIQUE constraint failed")) return true;
    if (!("cause" in current) || current.cause === current) return false;
    current = current.cause;
  }
  return false;
}

// oxlint-disable-next-line openstatus/services-mutation-guards -- internal helper; exported callers enforce requireScope and requireFeature
export async function transitionEscalationRun(args: {
  ctx: ServiceContext;
  input: TransitionEscalationRunInput;
  targetStatus: "acknowledged" | "resolved" | "canceled";
  allowedStatuses: readonly EscalationRunStatus[];
  defaultSummary: string;
}): Promise<EscalationRun> {
  const { ctx, targetStatus, allowedStatuses, defaultSummary } = args;
  const parsed = transitionEscalationRunInputSchema.parse(args.input);
  const userId = tryGetActorUserId(ctx.actor);
  const now = new Date();

  const statusFields =
    targetStatus === "acknowledged"
      ? { acknowledgedAt: now, acknowledgedBy: userId }
      : targetStatus === "resolved"
        ? { resolvedAt: now, resolvedBy: userId }
        : { canceledAt: now, canceledBy: userId };

  return withTransaction(ctx, async (tx) => {
    const existing = await getEscalationRunInWorkspace(
      tx,
      ctx.workspace.id,
      parsed.runId,
    );

    const updated = await tx
      .update(escalationRun)
      .set({
        status: targetStatus,
        ...statusFields,
        nextStepAt: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(escalationRun.id, existing.id),
          eq(escalationRun.workspaceId, ctx.workspace.id),
          inArray(escalationRun.status, [...allowedStatuses]),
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
      summary: parsed.note ?? defaultSummary,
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
