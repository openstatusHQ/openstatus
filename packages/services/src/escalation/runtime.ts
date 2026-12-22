import {
  and,
  asc,
  db as defaultDb,
  eq,
  inArray,
  lt,
  notExists,
  sql,
} from "@openstatus/db";
import {
  escalationPath,
  escalationRun,
  escalationRunEvent,
  notification,
  outbox,
  selectNotificationSchema,
} from "@openstatus/db/src/schema";
import type { AdvanceResult } from "@openstatus/escalation";
import { cancel, enqueue } from "@openstatus/outbox";

import { type DB, dbOnlyContext, withTransaction } from "../context";
import { loadSmsQuotaBlocked } from "../notification";
import type { EscalationRun, Notification } from "../types";
import {
  ESCALATION_STALE_RUN_GRACE_SECONDS,
  ESCALATION_STEP_DEADLINE_SECONDS,
  escalationDelivery,
  escalationDeliveryDedupKey,
  escalationRunSubjectKey,
  escalationStep,
  escalationStepDedupKey,
} from "./kinds";

export type EscalationRunForStep = EscalationRun & {
  pathName: string;
};

export async function loadEscalationRunForStep(args: {
  runId: number;
  db?: DB;
}): Promise<EscalationRunForStep | null> {
  const db = args.db ?? defaultDb;
  const row = await db
    .select({
      run: escalationRun,
      pathName: escalationPath.name,
    })
    .from(escalationRun)
    .innerJoin(escalationPath, eq(escalationPath.id, escalationRun.pathId))
    .where(eq(escalationRun.id, args.runId))
    .get();
  if (!row) return null;
  return { ...row.run, pathName: row.pathName };
}

export type CommitStepTransitionResult = {
  applied: boolean;
  enqueuedDeliveries: number;
  scheduledNextStep: boolean;
};

// oxlint-disable-next-line openstatus/services-mutation-guards -- worker/drainer bookkeeping with no actor to scope or audit
export async function commitEscalationStepTransition(args: {
  runId: number;
  workspaceId: number;
  pathName: string;
  expectedStepSeq: number;
  runTitle: string;
  runSummary: string | null;
  runSeverity: string;
  triggeredAt: string;
  result: AdvanceResult;
  now?: Date;
  db?: DB;
}): Promise<CommitStepTransitionResult> {
  const now = args.now ?? new Date();
  const { result, expectedStepSeq } = args;
  const nextStepSeq = expectedStepSeq + 1;
  const subjectKey = escalationRunSubjectKey(args.runId);

  return withTransaction(dbOnlyContext(args.db), async (tx) => {
    const nextStatus =
      result.outcome === "waiting"
        ? "running"
        : result.outcome === "completed"
          ? "completed"
          : "failed";
    const nextStepAt =
      result.outcome === "waiting"
        ? new Date(now.getTime() + result.waitSeconds * 1000)
        : null;
    const completedAt = result.outcome === "completed" ? now : null;
    const lastError = result.outcome === "failed" ? result.error : null;

    const updated = await tx
      .update(escalationRun)
      .set({
        state: result.nextState,
        stepSeq: nextStepSeq,
        status: nextStatus,
        nextStepAt,
        ...(completedAt !== null ? { completedAt } : {}),
        ...(lastError !== null ? { lastError } : {}),
        updatedAt: now,
      })
      .where(
        and(
          eq(escalationRun.id, args.runId),
          eq(escalationRun.status, "running"),
          eq(escalationRun.stepSeq, expectedStepSeq),
        ),
      )
      .returning({ id: escalationRun.id })
      .get();

    if (!updated) {
      return {
        applied: false,
        enqueuedDeliveries: 0,
        scheduledNextStep: false,
      };
    }

    if (result.trace.length > 0) {
      await tx.insert(escalationRunEvent).values(
        result.trace.map((entry) => ({
          runId: args.runId,
          workspaceId: args.workspaceId,
          stepSeq: expectedStepSeq,
          nodeId: entry.nodeId,
          type: entry.type,
          summary: entry.summary,
          metadata: entry.metadata ?? null,
          createdAt: now,
        })),
      );
    }

    let enqueuedDeliveries = 0;
    let scheduledNextStep = false;

    if (result.outcome === "waiting" || result.outcome === "completed") {
      const deliveryInputs = result.intents.flatMap((intent, intentIndex) =>
        intent.targets.map((target, targetIndex) => ({
          dedupKey: escalationDeliveryDedupKey(
            args.runId,
            expectedStepSeq,
            intentIndex,
            targetIndex,
          ),
          subjectKey,
          orderingKey: null,
          workspaceId: args.workspaceId,
          delaySeconds: 0,
          payload: {
            runId: args.runId,
            workspaceId: args.workspaceId,
            stepSeq: expectedStepSeq,
            intentIndex,
            nodeId: intent.nodeId,
            targetIndex,
            target,
            urgency: intent.urgency,
            title: intent.renderedTitle || args.runTitle,
            summary: args.runSummary,
            message: intent.renderedMessage,
            severity: args.runSeverity,
            pathName: args.pathName,
            stepLabel: intent.stepLabel ?? null,
            triggeredAt: args.triggeredAt,
          },
        })),
      );

      if (deliveryInputs.length > 0) {
        const ids = await enqueue(tx, escalationDelivery, deliveryInputs);
        enqueuedDeliveries = ids.length;
      }

      if (result.outcome === "waiting") {
        await enqueue(tx, escalationStep, {
          dedupKey: escalationStepDedupKey(args.runId, nextStepSeq),
          subjectKey,
          orderingKey: subjectKey,
          workspaceId: args.workspaceId,
          delaySeconds: result.waitSeconds,
          payload: {
            runId: args.runId,
            expectedStepSeq: nextStepSeq,
          },
        });
        scheduledNextStep = true;
      }
    } else {
      // Failed outcome: do NOT enqueue deliveries and cancel any stray pending rows.
      await cancel(tx, { subjectKey });
    }

    return {
      applied: true,
      enqueuedDeliveries,
      scheduledNextStep,
    };
  });
}

export type EscalationDeliveryBatch = {
  runs: Map<number, EscalationRun>;
  notifications: Map<number, Notification>;
  smsBlocked: Map<number, boolean>;
};

export async function loadEscalationDeliveryBatch(args: {
  runIds: number[];
  notificationIds: number[];
  workspaceIds: number[];
  db?: DB;
}): Promise<EscalationDeliveryBatch> {
  const db = args.db ?? defaultDb;
  const runIds = [...new Set(args.runIds)];
  const notificationIds = [...new Set(args.notificationIds)];
  const workspaceIds = [...new Set(args.workspaceIds)];

  const [runRows, notificationRows, smsBlocked] = await Promise.all([
    runIds.length === 0
      ? Promise.resolve([])
      : db
          .select()
          .from(escalationRun)
          .where(inArray(escalationRun.id, runIds))
          .all(),
    notificationIds.length === 0
      ? Promise.resolve([])
      : db
          .select()
          .from(notification)
          .where(inArray(notification.id, notificationIds))
          .all(),
    workspaceIds.length === 0
      ? Promise.resolve(new Map<number, boolean>())
      : loadSmsQuotaBlocked({ workspaceIds }),
  ]);

  const notifications = new Map<number, Notification>();
  for (const row of notificationRows) {
    const parsed = selectNotificationSchema.safeParse(row);
    if (parsed.success) {
      notifications.set(row.id, parsed.data);
    }
  }

  return {
    runs: new Map(runRows.map((row) => [row.id, row])),
    notifications,
    smsBlocked,
  };
}

export async function findExistingEscalationRunIds(args: {
  runIds: number[];
  db?: DB;
}): Promise<Set<number>> {
  const unique = [...new Set(args.runIds)];
  if (unique.length === 0) return new Set();
  const db = args.db ?? defaultDb;
  const rows = await db
    .select({ id: escalationRun.id })
    .from(escalationRun)
    .where(inArray(escalationRun.id, unique))
    .all();
  return new Set(rows.map((r) => r.id));
}

// oxlint-disable-next-line openstatus/services-mutation-guards -- worker/drainer bookkeeping with no actor to scope or audit
export async function recordEscalationDeliveryOutcome(args: {
  runId: number;
  workspaceId: number;
  stepSeq: number | null;
  nodeId: string | null;
  type: "delivery_succeeded" | "delivery_failed" | "delivery_skipped";
  summary: string;
  metadata?: Record<string, unknown>;
  now?: Date;
  db?: DB;
}): Promise<void> {
  const db = args.db ?? defaultDb;
  await db.insert(escalationRunEvent).values({
    runId: args.runId,
    workspaceId: args.workspaceId,
    stepSeq: args.stepSeq,
    nodeId: args.nodeId,
    type: args.type,
    summary: args.summary,
    metadata: args.metadata ?? null,
    createdAt: args.now ?? new Date(),
  });
}

// oxlint-disable-next-line openstatus/services-mutation-guards -- worker/drainer bookkeeping with no actor to scope or audit
export async function markEscalationRunFailed(args: {
  runId: number;
  error: string;
  now?: Date;
  db?: DB;
}): Promise<boolean> {
  const now = args.now ?? new Date();
  return withTransaction(dbOnlyContext(args.db), async (tx) => {
    const updated = await tx
      .update(escalationRun)
      .set({
        status: "failed",
        lastError: args.error,
        nextStepAt: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(escalationRun.id, args.runId),
          eq(escalationRun.status, "running"),
        ),
      )
      .returning({
        id: escalationRun.id,
        workspaceId: escalationRun.workspaceId,
      })
      .get();

    if (!updated) return false;

    await tx.insert(escalationRunEvent).values({
      runId: updated.id,
      workspaceId: updated.workspaceId,
      stepSeq: null,
      nodeId: null,
      type: "failed",
      summary: args.error,
      metadata: null,
      createdAt: now,
    });

    await cancel(tx, { subjectKey: escalationRunSubjectKey(updated.id) });
    return true;
  });
}

// oxlint-disable-next-line openstatus/services-mutation-guards -- worker/drainer bookkeeping with no actor to scope or audit
export async function failStaleEscalationRuns(args?: {
  now?: Date;
  batchSize?: number;
  db?: DB;
}): Promise<{ failed: number }> {
  const db = args?.db ?? defaultDb;
  const now = args?.now ?? new Date();
  const batchSize = args?.batchSize ?? 100;
  if (!Number.isInteger(batchSize) || batchSize < 1) {
    throw new Error(`batchSize must be a positive integer, got ${batchSize}`);
  }

  const cutoff = new Date(
    now.getTime() -
      (ESCALATION_STEP_DEADLINE_SECONDS + ESCALATION_STALE_RUN_GRACE_SECONDS) *
        1000,
  );

  const stalePredicate = and(
    eq(escalationRun.status, "running"),
    lt(
      sql`coalesce(${escalationRun.nextStepAt}, ${escalationRun.createdAt})`,
      Math.floor(cutoff.getTime() / 1000),
    ),
    notExists(
      db
        .select({ id: outbox.id })
        .from(outbox)
        .where(
          and(
            eq(outbox.kind, escalationStep.kind),
            eq(
              outbox.subjectKey,
              sql`'escalation_run:' || ${escalationRun.id}`,
            ),
            eq(outbox.deliveryStatus, "pending"),
          ),
        ),
    ),
  );

  const message = "Escalation run stalled without a pending step job";
  let failed = 0;

  for (;;) {
    const batch = await db
      .select({ id: escalationRun.id, workspaceId: escalationRun.workspaceId })
      .from(escalationRun)
      .where(stalePredicate)
      .orderBy(asc(escalationRun.id))
      .limit(batchSize)
      .all();

    if (batch.length === 0) break;

    await withTransaction(dbOnlyContext(db), async (tx) => {
      const updated = await tx
        .update(escalationRun)
        .set({
          status: "failed",
          lastError: message,
          nextStepAt: null,
          updatedAt: now,
        })
        .where(
          and(
            inArray(
              escalationRun.id,
              batch.map((r) => r.id),
            ),
            stalePredicate,
          ),
        )
        .returning({
          id: escalationRun.id,
          workspaceId: escalationRun.workspaceId,
        });

      if (updated.length > 0) {
        await tx.insert(escalationRunEvent).values(
          updated.map((row) => ({
            runId: row.id,
            workspaceId: row.workspaceId,
            stepSeq: null,
            nodeId: null,
            type: "failed" as const,
            summary: message,
            metadata: { reason: "stale_run_sweep" },
            createdAt: now,
          })),
        );
        for (const row of updated) {
          await cancel(tx, { subjectKey: escalationRunSubjectKey(row.id) });
        }
        failed += updated.length;
      }
    });

    if (batch.length < batchSize) break;
  }

  return { failed };
}
