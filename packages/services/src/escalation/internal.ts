import { and, asc, eq, inArray, isNull } from "@openstatus/db";
import {
  type Alert,
  type AlertSource,
  type EscalationRunStatus,
  alertSource,
  escalationPath,
  escalationRun,
  escalationRunEvent,
  notification,
  usersToWorkspaces,
} from "@openstatus/db/src/schema";
import {
  type TriggerMatchResult,
  buildAlertSourceContext,
  createInitialState,
  hasAlertSourceTriggers,
} from "@openstatus/escalation";
import { cancel, enqueue } from "@openstatus/outbox";

import { deepEqual, emitAudit } from "../audit/emit";
import {
  type DB,
  type ServiceContext,
  tryGetActorUserId,
  withTransaction,
} from "../context";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import type { EscalationPath, EscalationRun } from "../types";
import {
  escalationRunSubjectKey,
  escalationStep,
  escalationStepDedupKey,
} from "./kinds";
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

export async function assertUsersInWorkspace(
  db: DB,
  workspaceId: number,
  userIds: readonly number[],
): Promise<void> {
  if (userIds.length === 0) return;
  const uniqueIds = [...new Set(userIds)];
  const rows = await db
    .select({ userId: usersToWorkspaces.userId })
    .from(usersToWorkspaces)
    .where(
      and(
        eq(usersToWorkspaces.workspaceId, workspaceId),
        inArray(usersToWorkspaces.userId, uniqueIds),
      ),
    )
    .all();
  const found = new Set(rows.map((row) => row.userId));
  const missing = uniqueIds.filter((id) => !found.has(id));
  if (missing.length > 0) {
    throw new ValidationError(
      `User(s) not found in workspace: ${missing.join(", ")}`,
    );
  }
}

export async function assertAlertSourcesInWorkspace(
  db: DB,
  workspaceId: number,
  sourceIds: readonly number[],
): Promise<void> {
  if (sourceIds.length === 0) return;
  const uniqueIds = [...new Set(sourceIds)];
  const rows = await db
    .select({ id: alertSource.id })
    .from(alertSource)
    .where(
      and(
        eq(alertSource.workspaceId, workspaceId),
        inArray(alertSource.id, uniqueIds),
      ),
    )
    .all();
  const found = new Set(rows.map((r) => r.id));
  const missing = uniqueIds.filter((id) => !found.has(id));
  if (missing.length > 0) {
    throw new ValidationError(
      `Alert source(s) not found in workspace: ${missing.join(", ")}`,
    );
  }
}

export async function loadAlertTriggeredEscalationPaths(
  db: DB,
  workspaceId: number,
): Promise<EscalationPath[]> {
  const rows = await db
    .select()
    .from(escalationPath)
    .where(
      and(
        eq(escalationPath.workspaceId, workspaceId),
        isNull(escalationPath.deletedAt),
        eq(escalationPath.enabled, true),
      ),
    )
    .orderBy(asc(escalationPath.id))
    .all();
  return rows.filter((row) => hasAlertSourceTriggers(row.definition));
}

export async function startEscalationForAlert(args: {
  tx: DB;
  ctx: ServiceContext;
  path: EscalationPath;
  alert: Alert;
  source: AlertSource;
  match: Extract<TriggerMatchResult, { matched: true }>;
  now?: Date;
}): Promise<{ started: boolean; run?: EscalationRun }> {
  const { tx, ctx, path, alert: alertRow, source, match } = args;
  if (!path.enabled || path.deletedAt !== null) {
    console.warn("escalation path skipped during alert trigger", {
      pathId: path.id,
      alertId: alertRow.id,
      enabled: path.enabled,
      deleted: path.deletedAt !== null,
    });
    return { started: false };
  }

  const idempotencyKey = `alert:${alertRow.id}:path:${path.id}`;
  const existing = await findEscalationRunByIdempotencyKey(
    tx,
    alertRow.workspaceId,
    idempotencyKey,
  );
  if (existing) {
    return { started: false, run: existing };
  }

  const now = args.now ?? new Date();
  const triggeredAt = alertRow.firstSeenAt.toISOString();
  const triggerPayload: Record<string, unknown> = {
    title: alertRow.title,
    summary: alertRow.description ?? null,
    severity: alertRow.severity,
    attributes: alertRow.labels ?? {},
    source: buildAlertSourceContext(
      {
        sourceId: source.id,
        sourceKind: source.kind,
        sourceName: source.name,
        dedupKey: alertRow.dedupKey,
        title: alertRow.title,
        summary: alertRow.description,
        severity: alertRow.severity,
        sourceUrl: alertRow.sourceUrl,
        labels: alertRow.labels ?? {},
        triggeredAt,
        now,
      },
      match.triggerId,
    ),
    triggeredAt,
  };

  let created: EscalationRun | undefined;
  try {
    created = await tx
      .insert(escalationRun)
      .values({
        workspaceId: alertRow.workspaceId,
        pathId: path.id,
        alertId: alertRow.id,
        pathVersion: path.version,
        definitionSnapshot: path.definition,
        idempotencyKey,
        title: alertRow.title,
        summary: alertRow.description ?? null,
        severity: alertRow.severity,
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
    if (isUniqueConstraintError(err)) {
      const raced = await findEscalationRunByIdempotencyKey(
        tx,
        alertRow.workspaceId,
        idempotencyKey,
      );
      if (raced) {
        return { started: false, run: raced };
      }
    }
    throw err;
  }

  if (!created) {
    throw new Error("Failed to insert escalation run for alert");
  }

  await tx.insert(escalationRunEvent).values({
    runId: created.id,
    workspaceId: alertRow.workspaceId,
    stepSeq: null,
    nodeId: null,
    type: "triggered",
    summary: `Triggered escalation path "${path.name}" from ${source.kind} alert (${alertRow.severity})`,
    metadata: {
      pathId: path.id,
      pathVersion: path.version,
      alertId: alertRow.id,
      sourceId: source.id,
      matchedTriggerId: match.triggerId,
      severity: alertRow.severity,
    },
    createdAt: now,
  });

  const subjectKey = escalationRunSubjectKey(created.id);
  await enqueue(tx, escalationStep, {
    dedupKey: escalationStepDedupKey(created.id, 0),
    subjectKey,
    orderingKey: subjectKey,
    workspaceId: alertRow.workspaceId,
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

  return { started: true, run: created };
}

export async function syncEscalationLiveStateForAlert(args: {
  tx: DB;
  ctx: ServiceContext;
  alert: Alert;
  now?: Date;
}): Promise<number> {
  const { tx, ctx, alert: alertRow } = args;
  const now = args.now ?? new Date();
  const runningRuns = await tx
    .select()
    .from(escalationRun)
    .where(
      and(
        eq(escalationRun.workspaceId, alertRow.workspaceId),
        eq(escalationRun.alertId, alertRow.id),
        eq(escalationRun.status, "running"),
      ),
    )
    .all();

  const nextLabels = alertRow.labels ?? {};
  let updatedCount = 0;

  for (const existing of runningRuns) {
    const rawTriggerAttrs = existing.triggerPayload.attributes;
    const triggerAttrs =
      rawTriggerAttrs &&
      typeof rawTriggerAttrs === "object" &&
      !Array.isArray(rawTriggerAttrs)
        ? (rawTriggerAttrs as Record<string, unknown>)
        : {};
    const nextLiveAttributes: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(nextLabels)) {
      if (!deepEqual(triggerAttrs[key], value)) {
        nextLiveAttributes[key] = value;
      }
    }
    for (const key of Object.keys(triggerAttrs)) {
      if (!Object.hasOwn(nextLabels, key)) {
        nextLiveAttributes[key] = null;
      }
    }

    const severityChanged = existing.severity !== alertRow.severity;
    const attrsChanged = !deepEqual(
      existing.liveAttributes,
      nextLiveAttributes,
    );
    if (!severityChanged && !attrsChanged) continue;

    const updated = await tx
      .update(escalationRun)
      .set({
        severity: alertRow.severity,
        liveAttributes: nextLiveAttributes,
        updatedAt: now,
      })
      .where(
        and(
          eq(escalationRun.id, existing.id),
          eq(escalationRun.workspaceId, alertRow.workspaceId),
          eq(escalationRun.status, "running"),
        ),
      )
      .returning()
      .get();

    if (!updated) continue;

    await tx.insert(escalationRunEvent).values({
      runId: updated.id,
      workspaceId: alertRow.workspaceId,
      stepSeq: null,
      nodeId: null,
      type: "live_state_updated",
      summary: `Alert updated (${alertRow.severity})`,
      metadata: {
        alertId: alertRow.id,
        ...(severityChanged ? { severity: alertRow.severity } : {}),
        ...(attrsChanged ? { liveAttributes: nextLiveAttributes } : {}),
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

    updatedCount += 1;
  }

  return updatedCount;
}

export async function resolveEscalationForAlert(args: {
  tx: DB;
  ctx: ServiceContext;
  alert: Alert;
  expired: boolean;
  now?: Date;
}): Promise<number> {
  const { tx, ctx, alert: alertRow, expired } = args;
  const now = args.now ?? new Date();
  const activeRuns = await tx
    .select()
    .from(escalationRun)
    .where(
      and(
        eq(escalationRun.workspaceId, alertRow.workspaceId),
        eq(escalationRun.alertId, alertRow.id),
        inArray(escalationRun.status, ["running", "acknowledged"]),
      ),
    )
    .all();

  let resolvedCount = 0;
  const summary = expired ? "Alert expired" : "Alert resolved by source";

  for (const existing of activeRuns) {
    const updated = await tx
      .update(escalationRun)
      .set({
        status: "resolved",
        resolvedAt: now,
        resolvedBy: null,
        nextStepAt: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(escalationRun.id, existing.id),
          eq(escalationRun.workspaceId, alertRow.workspaceId),
          inArray(escalationRun.status, ["running", "acknowledged"]),
        ),
      )
      .returning()
      .get();

    if (!updated) continue;

    await tx.insert(escalationRunEvent).values({
      runId: updated.id,
      workspaceId: alertRow.workspaceId,
      stepSeq: null,
      nodeId: null,
      type: "resolved",
      summary,
      metadata: { alertId: alertRow.id, expired },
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

    resolvedCount += 1;
  }

  return resolvedCount;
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
      metadata:
        userId !== null || parsed.surface !== undefined
          ? {
              ...(userId !== null ? { userId } : {}),
              ...(parsed.surface !== undefined
                ? { surface: parsed.surface }
                : {}),
            }
          : undefined,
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
