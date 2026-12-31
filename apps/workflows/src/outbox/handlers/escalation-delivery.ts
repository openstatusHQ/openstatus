import { getLogger } from "@logtape/logtape";
import type { EscalationNotificationContext } from "@openstatus/notification-base";
import type {
  ClaimedRow,
  DeadEntry,
  DeliveryOutcome,
  Handler,
} from "@openstatus/outbox";
import {
  type EscalationDeliveryBatch,
  type EscalationDeliveryPayload,
  escalationDelivery,
  findExistingEscalationRunIds,
  loadEscalationDeliveryBatch,
  recordEscalationDeliveryOutcome,
} from "@openstatus/services/escalation";
import * as Sentry from "@sentry/node";
import { Cause, Duration, Effect, Exit } from "effect";
import { ZodError } from "zod";

import { escalationProviderToFunction } from "./escalation-channels";
import {
  type EscalationStepHandlerDeps,
  type EscalationStepOutbox,
  attachEscalationStepHandler,
  defaultEscalationStepHandlerDeps,
} from "./escalation-step";

const logger = getLogger(["workflow", "outbox", "escalation-delivery"]);

export const NOTIFICATION_TIMEOUT_MS = 15_000;

const HALTED_STATUSES = new Set([
  "acknowledged",
  "resolved",
  "canceled",
  "failed",
]);

export class PermanentDeliveryError extends Error {
  constructor(
    message: string,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = "PermanentDeliveryError";
  }
}

export class TransientDeliveryError extends Error {
  constructor(
    message: string,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = "TransientDeliveryError";
  }
}

const PERMANENT_HTTP_STATUSES = new Set([400, 401, 403, 404, 410, 422]);
const PERMANENT_HTTP_STATUS_REGEX =
  /(?:HTTP\s+|:\s*|\()(400|401|403|404|410|422)\b/;

export function classifyDeliveryError(
  error: unknown,
): PermanentDeliveryError | TransientDeliveryError {
  if (error instanceof PermanentDeliveryError) return error;
  if (error instanceof TransientDeliveryError) return error;
  if (error instanceof ZodError || error instanceof SyntaxError) {
    return new PermanentDeliveryError(error.message, error);
  }
  if (error && typeof error === "object") {
    const status =
      "statusCode" in error && typeof error.statusCode === "number"
        ? error.statusCode
        : "status" in error && typeof error.status === "number"
          ? error.status
          : undefined;
    const message =
      "message" in error && typeof error.message === "string" && error.message
        ? error.message
        : error instanceof Error
          ? error.name
          : "Delivery error";
    if (status !== undefined) {
      return PERMANENT_HTTP_STATUSES.has(status)
        ? new PermanentDeliveryError(message, error)
        : new TransientDeliveryError(message, error);
    }
    if (PERMANENT_HTTP_STATUS_REGEX.test(message)) {
      return new PermanentDeliveryError(message, error);
    }
    return new TransientDeliveryError(message, error);
  }
  const message = String(error);
  if (PERMANENT_HTTP_STATUS_REGEX.test(message)) {
    return new PermanentDeliveryError(message, error);
  }
  return new TransientDeliveryError(message, error);
}

export type EscalationDeliveryHandlerDeps = {
  loadBatch: (args: {
    runIds: number[];
    notificationIds: number[];
    workspaceIds: number[];
  }) => Promise<EscalationDeliveryBatch>;
  send: (ctx: EscalationNotificationContext) => Promise<void>;
  recordOutcome: (
    args: Parameters<typeof recordEscalationDeliveryOutcome>[0],
  ) => Promise<void>;
  existingRunIds: (runIds: number[]) => Promise<Set<number>>;
  reportDead: (entries: DeadEntry<EscalationDeliveryPayload>[]) => void;
};

function reportDeliveryDead(
  entries: DeadEntry<EscalationDeliveryPayload>[],
): void {
  for (const { row, payload, error } of entries) {
    logger.error("Escalation delivery dead-lettered", {
      outbox_id: row.id,
      subject_key: row.subjectKey,
      workspace_id: row.workspaceId,
      run_id: payload?.runId,
      node_id: payload?.nodeId,
      attempts: row.attempts,
      error_message: error,
    });
    Sentry.captureException(
      new Error(`Escalation delivery dead-lettered for ${row.subjectKey}`),
      {
        extra: {
          outbox_id: row.id,
          run_id: payload?.runId,
          node_id: payload?.nodeId,
          workspace_id: row.workspaceId,
          attempts: row.attempts,
          final_error: error,
        },
      },
    );
  }
}

export const defaultEscalationDeliveryHandlerDeps: EscalationDeliveryHandlerDeps =
  {
    loadBatch: loadEscalationDeliveryBatch,
    send: (ctx) => escalationProviderToFunction[ctx.notification.provider](ctx),
    recordOutcome: recordEscalationDeliveryOutcome,
    existingRunIds: (runIds) => findExistingEscalationRunIds({ runIds }),
    reportDead: reportDeliveryDead,
  };

export function createEscalationDeliveryHandler(
  deps: EscalationDeliveryHandlerDeps = defaultEscalationDeliveryHandlerDeps,
  timeoutMs: number = NOTIFICATION_TIMEOUT_MS,
): Handler<EscalationDeliveryPayload, EscalationDeliveryBatch> {
  return {
    timeoutMs: timeoutMs + 5_000,
    async load(rows: ClaimedRow<EscalationDeliveryPayload>[]) {
      const runIds = rows.map((r) => r.payload.runId);
      const workspaceIds = rows.map((r) => r.payload.workspaceId);
      const notificationIds = rows
        .map((r) =>
          r.payload.target.type === "channel"
            ? r.payload.target.notificationId
            : null,
        )
        .filter((id): id is number => id !== null);
      return deps.loadBatch({ runIds, notificationIds, workspaceIds });
    },
    async deliver(row, loaded): Promise<DeliveryOutcome> {
      const { payload } = row;
      const run = loaded.runs.get(payload.runId);

      // Run deleted (e.g. workspace hard-deleted mid-flight): skip directly
      // without inserting into escalation_run_event (would violate FK).
      if (!run) {
        return { status: "skipped", reason: "run-missing" };
      }

      // Only skip on explicit halt states — allow `completed` so a final
      // notify immediately before `end` (no trailing wait) always delivers.
      if (HALTED_STATUSES.has(run.status)) {
        await deps.recordOutcome({
          runId: payload.runId,
          workspaceId: payload.workspaceId,
          stepSeq: payload.stepSeq,
          nodeId: payload.nodeId,
          type: "delivery_skipped",
          summary: `Skipped delivery: run is ${run.status}`,
          metadata: { reason: "run-halted", status: run.status },
        });
        return { status: "skipped", reason: "run-halted" };
      }

      if (payload.target.type !== "channel") {
        await deps.recordOutcome({
          runId: payload.runId,
          workspaceId: payload.workspaceId,
          stepSeq: payload.stepSeq,
          nodeId: payload.nodeId,
          type: "delivery_skipped",
          summary: `Skipped unsupported target type "${payload.target.type}" (deferred in v1)`,
          metadata: {
            reason: "target-type-not-supported-in-v1",
            targetType: payload.target.type,
            // Per-target link for the `pagedUserId` run filter.
            ...(payload.target.type === "user"
              ? { userId: payload.target.userId }
              : {}),
          },
        });
        return { status: "skipped", reason: "target-type-not-supported-in-v1" };
      }

      const channel = loaded.notifications.get(payload.target.notificationId);
      // SQLite rowid-reuse guard: notification must exist AND belong to this workspace.
      if (!channel || channel.workspaceId !== payload.workspaceId) {
        await deps.recordOutcome({
          runId: payload.runId,
          workspaceId: payload.workspaceId,
          stepSeq: payload.stepSeq,
          nodeId: payload.nodeId,
          type: "delivery_skipped",
          summary: `Skipped delivery: notification #${payload.target.notificationId} missing or wrong workspace`,
          metadata: {
            reason: "notification-missing-or-wrong-workspace",
            notificationId: payload.target.notificationId,
          },
        });
        return {
          status: "skipped",
          reason: "notification-missing-or-wrong-workspace",
        };
      }

      if (
        channel.provider === "sms" &&
        loaded.smsBlocked.get(payload.workspaceId) === true
      ) {
        await deps.recordOutcome({
          runId: payload.runId,
          workspaceId: payload.workspaceId,
          stepSeq: payload.stepSeq,
          nodeId: payload.nodeId,
          type: "delivery_skipped",
          summary: "Skipped SMS delivery: workspace quota exceeded",
          metadata: {
            reason: "sms-quota-exceeded",
            notificationId: channel.id,
          },
        });
        return { status: "skipped", reason: "sms-quota-exceeded" };
      }

      const sendCtx: EscalationNotificationContext = {
        notification: channel,
        runId: payload.runId,
        nodeId: payload.nodeId,
        pathName: payload.pathName,
        stepLabel: payload.stepLabel,
        title: payload.title,
        summary: payload.summary,
        message: payload.message,
        severity: payload.severity,
        urgency: payload.urgency,
        triggeredAt: payload.triggeredAt,
      };

      // ADR-0002: Effect strictly bounds the I/O timeout and classifies error;
      // no Effect.retry loop here so we never race the outbox lease.
      const exit = await Effect.runPromiseExit(
        Effect.tryPromise({
          try: () => deps.send(sendCtx),
          catch: classifyDeliveryError,
        }).pipe(
          Effect.timeoutOrElse({
            duration: Duration.millis(timeoutMs),
            orElse: () =>
              Effect.fail(
                new TransientDeliveryError(
                  `Notification send timed out after ${timeoutMs}ms`,
                ),
              ),
          }),
        ),
      );

      if (Exit.isFailure(exit)) {
        const err = Cause.squash(exit.cause);
        if (err instanceof PermanentDeliveryError) {
          return { status: "dead", error: err.message };
        }
        throw err instanceof TransientDeliveryError
          ? err
          : new TransientDeliveryError(
              err instanceof Error ? err.message : String(err),
              err,
            );
      }

      await deps.recordOutcome({
        runId: payload.runId,
        workspaceId: payload.workspaceId,
        stepSeq: payload.stepSeq,
        nodeId: payload.nodeId,
        type: "delivery_succeeded",
        summary: `Delivered via ${channel.provider} (${channel.name})`,
        metadata: { notificationId: channel.id, provider: channel.provider },
      });
      return { status: "delivered" };
    },
    async onDead(entries) {
      const candidateRunIds = entries
        .map((e) => e.payload?.runId ?? null)
        .filter((id): id is number => id !== null);
      const existing = await deps.existingRunIds(candidateRunIds);

      await Promise.all(
        entries.map(async ({ payload, error }) => {
          if (!payload || !existing.has(payload.runId)) return;
          try {
            await deps.recordOutcome({
              runId: payload.runId,
              workspaceId: payload.workspaceId,
              stepSeq: payload.stepSeq,
              nodeId: payload.nodeId,
              type: "delivery_failed",
              summary: `Delivery failed: ${error}`,
              metadata: {
                target: payload.target,
                error,
              },
            });
          } catch (failure) {
            logger.error("Failed to record delivery_failed event", {
              run_id: payload.runId,
              node_id: payload.nodeId,
              error_message:
                failure instanceof Error ? failure.message : String(failure),
            });
            Sentry.captureException(failure);
          }
        }),
      );

      deps.reportDead(entries);
    },
  };
}

export type EscalationOutbox = EscalationStepOutbox;

export function attachEscalationHandlers(
  outbox: EscalationOutbox,
  deps?: {
    step?: EscalationStepHandlerDeps;
    delivery?: EscalationDeliveryHandlerDeps;
    deliveryTimeoutMs?: number;
  },
): void {
  const stepDeps = deps?.step ?? defaultEscalationStepHandlerDeps;
  const deliveryDeps = deps?.delivery ?? defaultEscalationDeliveryHandlerDeps;

  outbox.handle(
    escalationDelivery,
    createEscalationDeliveryHandler(deliveryDeps, deps?.deliveryTimeoutMs),
  );
  attachEscalationStepHandler(outbox, stepDeps);
}
