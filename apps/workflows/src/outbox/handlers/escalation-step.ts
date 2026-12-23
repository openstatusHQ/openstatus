import { getLogger } from "@logtape/logtape";
import {
  type EvaluationContext,
  type ScheduleResolver,
  type TriggerSourceContext,
  advanceRun,
  stubScheduleResolver,
} from "@openstatus/escalation";
import type {
  ClaimedRow,
  DeadEntry,
  DeliveryOutcome,
  Handler,
  Outbox,
} from "@openstatus/outbox";
import {
  type CommitStepTransitionResult,
  type EscalationRunForStep,
  type EscalationStepPayload,
  commitEscalationStepTransition,
  escalationStep,
  loadEscalationRunForStep,
  markEscalationRunFailed,
} from "@openstatus/services/escalation";
import * as Sentry from "@sentry/node";

const logger = getLogger(["workflow", "outbox", "escalation-step"]);

export const ESCALATION_STEP_HANDLER_TIMEOUT_MS = 30_000;

export type EscalationStepOutbox = Pick<
  Outbox<"escalations" | "escalation_deliveries">,
  "handle" | "wake"
>;

export type EscalationStepHandlerDeps = {
  loadRun: (args: { runId: number }) => Promise<EscalationRunForStep | null>;
  commit: (
    args: Parameters<typeof commitEscalationStepTransition>[0],
  ) => Promise<CommitStepTransitionResult>;
  markFailed: (args: { runId: number; error: string }) => Promise<boolean>;
  scheduleResolver: ScheduleResolver;
  now: () => Date;
  reportDead: (entries: DeadEntry<EscalationStepPayload>[]) => void;
};

function reportStepDead(entries: DeadEntry<EscalationStepPayload>[]): void {
  for (const { row, payload, error } of entries) {
    logger.error("Escalation step dead-lettered", {
      outbox_id: row.id,
      subject_key: row.subjectKey,
      workspace_id: row.workspaceId,
      run_id: payload?.runId,
      expected_step_seq: payload?.expectedStepSeq,
      attempts: row.attempts,
      error_message: error,
    });
    Sentry.captureException(
      new Error(`Escalation step dead-lettered for ${row.subjectKey}`),
      {
        extra: {
          outbox_id: row.id,
          run_id: payload?.runId,
          expected_step_seq: payload?.expectedStepSeq,
          workspace_id: row.workspaceId,
          attempts: row.attempts,
          final_error: error,
        },
      },
    );
  }
}

export const defaultEscalationStepHandlerDeps: EscalationStepHandlerDeps = {
  loadRun: loadEscalationRunForStep,
  commit: commitEscalationStepTransition,
  markFailed: markEscalationRunFailed,
  scheduleResolver: stubScheduleResolver,
  now: () => new Date(),
  reportDead: reportStepDead,
};

function parseTriggerSource(raw: unknown): TriggerSourceContext | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const src = raw as Record<string, unknown>;
  if (
    typeof src.id !== "number" ||
    typeof src.kind !== "string" ||
    typeof src.name !== "string" ||
    typeof src.dedupKey !== "string"
  ) {
    return null;
  }
  return {
    id: src.id,
    kind: src.kind,
    name: src.name,
    dedupKey: src.dedupKey,
    url: typeof src.url === "string" ? src.url : null,
    triggerId: typeof src.triggerId === "string" ? src.triggerId : null,
  };
}

function buildEvaluationContext(
  run: EscalationRunForStep,
  now: Date,
): EvaluationContext {
  const payload = run.triggerPayload;
  const triggerTitle =
    typeof payload.title === "string" ? payload.title : run.title;
  const triggerSummary =
    payload.summary === null || typeof payload.summary === "string"
      ? payload.summary
      : run.summary;
  const triggerSeverity =
    typeof payload.severity === "string" ? payload.severity : run.severity;
  const triggerAttributes =
    payload.attributes &&
    typeof payload.attributes === "object" &&
    !Array.isArray(payload.attributes)
      ? (payload.attributes as Record<string, unknown>)
      : {};
  const source = parseTriggerSource(payload.source);
  const triggeredAt =
    typeof payload.triggeredAt === "string"
      ? payload.triggeredAt
      : run.createdAt.toISOString();

  return {
    trigger: {
      title: triggerTitle,
      summary: triggerSummary,
      severity: triggerSeverity,
      attributes: triggerAttributes,
      ...(source ? { source } : {}),
      triggeredAt,
    },
    liveState: {
      severity: run.severity,
      liveAttributes: run.liveAttributes,
    },
    runStartedAt: run.createdAt.toISOString(),
    now,
  };
}

export function createEscalationStepHandler(
  outbox: Pick<EscalationStepOutbox, "wake">,
  deps: EscalationStepHandlerDeps = defaultEscalationStepHandlerDeps,
  timeoutMs: number = ESCALATION_STEP_HANDLER_TIMEOUT_MS,
): Handler<EscalationStepPayload, Map<number, EscalationRunForStep | null>> {
  return {
    timeoutMs,
    async load(rows: ClaimedRow<EscalationStepPayload>[]) {
      const runIds = [...new Set(rows.map((r) => r.payload.runId))];
      const loaded = new Map<number, EscalationRunForStep | null>();
      await Promise.all(
        runIds.map(async (runId) => {
          loaded.set(runId, await deps.loadRun({ runId }));
        }),
      );
      return loaded;
    },
    async deliver(row, loaded): Promise<DeliveryOutcome> {
      const { runId, expectedStepSeq } = row.payload;
      const run = loaded.get(runId) ?? null;

      if (!run) return { status: "skipped", reason: "run-missing" };
      if (run.status !== "running") {
        return { status: "skipped", reason: "run-not-running" };
      }
      if (run.stepSeq !== expectedStepSeq) {
        return { status: "skipped", reason: "stale-step-seq" };
      }

      const now = deps.now();
      const evalCtx = buildEvaluationContext(run, now);

      // Structural/safety failures return `{ outcome: "failed", trace }`;
      // thrown `ScheduleResolutionError` propagates so the outbox retries.
      const result = await advanceRun(
        run.definitionSnapshot,
        run.state,
        evalCtx,
        { scheduleResolver: deps.scheduleResolver },
      );

      const committed = await deps.commit({
        runId: run.id,
        workspaceId: run.workspaceId,
        pathName: run.pathName,
        expectedStepSeq,
        runTitle: evalCtx.trigger.title,
        runSummary: evalCtx.trigger.summary ?? null,
        runSeverity: run.severity,
        triggeredAt: evalCtx.trigger.triggeredAt,
        result,
        now,
      });

      if (!committed.applied) {
        return { status: "skipped", reason: "cas-conflict" };
      }
      if (committed.enqueuedDeliveries > 0) {
        outbox.wake("escalation_deliveries");
      }
      return { status: "delivered" };
    },
    async onDead(entries) {
      await Promise.all(
        entries.map(async ({ payload, error }) => {
          if (!payload) return;
          try {
            await deps.markFailed({
              runId: payload.runId,
              error: error || "Escalation step exhausted retries",
            });
          } catch (failure) {
            logger.error("Failed to mark dead escalation run failed", {
              run_id: payload.runId,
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

export function attachEscalationStepHandler(
  outbox: EscalationStepOutbox,
  deps: EscalationStepHandlerDeps = defaultEscalationStepHandlerDeps,
): void {
  outbox.handle(escalationStep, createEscalationStepHandler(outbox, deps));
}
