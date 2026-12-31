import { getLogger } from "@logtape/logtape";
import * as Sentry from "@sentry/node";
import { Cause, Effect, Fiber, Schedule } from "effect";

import { runSentryCron } from "../lib/sentry";
import { handleAlertSweepCron } from "./alert-sweep";
import { runDowngradeTrimTick } from "./downgrade-trim";
import { handleDraftSweepCron } from "./draft-sweep";
import { handleEscalationStaleRunsCron } from "./escalation-stale";
import { handleHeartbeatSweepCron } from "./heartbeat-sweep";
import { runIncidentRemindersTick } from "./incident-reminders";
import { runOAuthPruneTick } from "./oauth-prune";
import {
  handleGenericOutboxDrainCron,
  handleGenericOutboxRetentionCron,
  handleOutboxDrainCron,
  handleOutboxRetentionCron,
} from "./outbox";
import { handleStatusDriftCron } from "./status-drift";
import { runUptimeFreezeTick } from "./uptime-freeze";
import {
  handleWebhookEventRetentionCron,
  handleWebhookStaleDeliveriesCron,
} from "./webhook-retention";

const logger = getLogger(["workflow"]);
const otelLogger = getLogger(["workflow-otel"]);

// Scheduled tasks bypass the request middleware, so this is their only line in Axiom.
function emitTaskEvent(
  task: ScheduledTask,
  startedAt: number,
  outcome: "success" | "error",
  fields: Record<string, unknown>,
) {
  otelLogger.info("scheduled_task", {
    task: task.name,
    outcome,
    duration_ms: Date.now() - startedAt,
    ...fields,
  });
}

// arrays (freeze failures, reminder recipients) become a count and a sample
function boundedResult(result: unknown): unknown {
  if (Array.isArray(result)) return { count: result.length };
  if (!result || typeof result !== "object") return result;
  return Object.fromEntries(
    Object.entries(result).map(([key, value]) => [
      key,
      Array.isArray(value)
        ? { count: value.length, first: value.slice(0, 5) }
        : value,
    ]),
  );
}

export type ScheduledTask = {
  name: string;
  expression: string;
  run: () => Promise<unknown>;
  /**
   * Abandons a hung run so the next tick still starts. The run's promise keeps
   * going detached, so the task must tolerate overlapping with itself.
   */
  timeoutMs?: number;
  /**
   * Reports each run as a Sentry cron check-in under the task name, so a task
   * that stops running on every machine raises a missed check-in.
   */
  checkIn?: boolean;
};

/**
 * Internal maintenance only, so it runs in-process rather than needing a
 * schedule added outside this repo. Every task is safe to run on both machines
 * at once: the outbox claim is atomic, drift repair is guarded by the same
 * compare-and-swap as a live check, retention deletes and the stale-delivery
 * reconciliation are idempotent, each incident reminder window is claimed in
 * Redis before it is sent, a downgrade trim claims its grace row by deleting
 * it, the alert sweep resolves an alert only while it is firing, and the
 * uptime freeze writes one write-once row per monitor and month.
 */
export const SCHEDULED_TASKS: ScheduledTask[] = [
  {
    name: "outbox-drain",
    expression: "* * * * *",
    run: handleOutboxDrainCron,
  },
  {
    // Separate from the `notification_outbox` task, so neither delays the other.
    name: "generic-outbox-drain",
    expression: "* * * * *",
    run: handleGenericOutboxDrainCron,
  },
  {
    name: "heartbeat-sweep",
    expression: "* * * * *",
    run: () => handleHeartbeatSweepCron(),
    // A stalled sweep means heartbeat monitors silently stop alerting.
    timeoutMs: 50_000,
    checkIn: true,
  },
  {
    name: "status-drift",
    expression: "*/5 * * * *",
    run: handleStatusDriftCron,
  },
  {
    name: "outbox-retention",
    expression: "17 3 * * *",
    run: handleOutboxRetentionCron,
  },
  {
    name: "generic-outbox-retention",
    expression: "23 3 * * *",
    run: handleGenericOutboxRetentionCron,
  },
  {
    // A dead letter whose hook did not run leaves its delivery pending.
    name: "webhook-stale-deliveries",
    expression: "*/15 * * * *",
    run: handleWebhookStaleDeliveriesCron,
  },
  {
    name: "webhook-event-retention",
    expression: "35 3 * * *",
    run: handleWebhookEventRetentionCron,
  },
  {
    // A dead letter or crash leaves a running escalation without a pending step row.
    name: "escalation-stale-runs",
    expression: "*/15 * * * *",
    run: handleEscalationStaleRunsCron,
  },
  {
    name: "oauth-prune",
    expression: "41 3 * * *",
    run: runOAuthPruneTick,
  },
  {
    name: "incident-reminders",
    expression: "*/10 * * * *",
    run: runIncidentRemindersTick,
  },
  {
    name: "alert-sweep",
    expression: "*/5 * * * *",
    run: handleAlertSweepCron,
  },
  {
    // An expired draft is refused at publish already; this settles the row.
    name: "draft-sweep",
    expression: "*/15 * * * *",
    run: handleDraftSweepCron,
  },
  {
    name: "downgrade-trim",
    expression: "52 * * * *",
    run: () => runDowngradeTrimTick(),
  },
  {
    name: "uptime-freeze-daily",
    expression: "29 4 * * *",
    run: () => runUptimeFreezeTick(),
    // A month not frozen within 45 days of its start is lost for good.
    timeoutMs: 30 * 60_000,
    checkIn: true,
  },
];

type RunningTask = Fiber.Fiber<unknown, unknown>;

let running: RunningTask[] = [];

// Interrupting a fiber does not cancel the promise `Effect.tryPromise` is
// waiting on, so the task keeps running detached. Track it so shutdown can wait
// for, e.g., a claimed incident reminder window to actually be sent.
const inFlight = new Set<Promise<unknown>>();

function track(task: ScheduledTask): Promise<unknown> {
  const promise = task.run().finally(() => {
    inFlight.delete(promise);
  });
  inFlight.add(promise);
  return promise;
}

function startCheckIn(task: ScheduledTask) {
  if (!task.checkIn) return undefined;
  return runSentryCron(task.name, {
    schedule: { type: "crontab", value: task.expression },
    checkinMargin: 2,
    maxRuntime: Math.max(1, Math.ceil((task.timeoutMs ?? 60_000) / 60_000)),
  });
}

export function scheduleTask(
  task: ScheduledTask,
  options?: {
    startCheckInFn?: typeof startCheckIn;
    schedule?: Schedule.Schedule<unknown, unknown>;
  },
): RunningTask {
  const attempt = Effect.tryPromise({
    try: () => track(task),
    catch: (error) =>
      error instanceof Error ? error : new Error(String(error)),
  });

  const bounded =
    task.timeoutMs === undefined
      ? attempt
      : attempt.pipe(
          Effect.timeout(task.timeoutMs),
          Effect.mapError((error) =>
            Cause.isTimeoutError(error)
              ? new Error(`Timed out after ${task.timeoutMs}ms`)
              : error,
          ),
        );

  const checkInStarter = options?.startCheckInFn ?? startCheckIn;

  const body = Effect.suspend(() => {
    // A throw here would be a defect that `Effect.catch` skips, ending the
    // schedule for good, so a Sentry failure only costs this run's check-in.
    let checkIn: ReturnType<typeof checkInStarter>;
    try {
      checkIn = checkInStarter(task);
    } catch (error) {
      logger.error("Scheduled task check-in start failed", {
        task: task.name,
        error_message: error instanceof Error ? error.message : String(error),
      });
      checkIn = undefined;
    }
    const startedAt = Date.now();
    return bounded.pipe(
      Effect.tap((result) =>
        Effect.tryPromise({
          try: async () => {
            // check-in first: if it throws, the catch below emits the only event
            await checkIn?.cronCompleted();
            emitTaskEvent(task, startedAt, "success", {
              result: boundedResult(result),
            });
          },
          catch: (error) =>
            error instanceof Error ? error : new Error(String(error)),
        }),
      ),
      Effect.catch((error) =>
        Effect.tryPromise({
          try: async () => {
            emitTaskEvent(task, startedAt, "error", {
              error_message: error.message,
            });
            logger.error("Scheduled task failed", {
              task: task.name,
              error_message: error.message,
            });
            Sentry.captureException(error);
            await checkIn?.cronFailed();
          },
          catch: (checkInError) =>
            checkInError instanceof Error
              ? checkInError
              : new Error(String(checkInError)),
        }).pipe(
          Effect.catch((checkInError) =>
            Effect.sync(() => {
              logger.error("Scheduled task error handler failed", {
                task: task.name,
                error_message: checkInError.message,
              });
            }),
          ),
        ),
      ),
    );
  });

  return Effect.runFork(
    Effect.schedule(
      body,
      options?.schedule ?? Schedule.cron(task.expression),
    ).pipe(
      Effect.catchCause((cause) =>
        Cause.hasInterruptsOnly(cause)
          ? Effect.failCause(cause)
          : Effect.sync(() => {
              const message = Cause.pretty(cause);
              logger.error("Scheduled task stopped", {
                task: task.name,
                error_message: message,
              });
              Sentry.captureException(
                new Error(`Scheduled task ${task.name} stopped: ${message}`),
              );
            }),
      ),
    ),
  );
}

export function startScheduler(): void {
  if (running.length > 0) return;
  running = SCHEDULED_TASKS.map((task) => scheduleTask(task));
  logger.info("Started in-process scheduler", {
    tasks: SCHEDULED_TASKS.map((task) => `${task.name}@${task.expression}`),
  });
}

export async function stopScheduler(): Promise<void> {
  const fibers = running;
  running = [];
  await Effect.runPromise(
    Effect.forEach(fibers, (fiber) => Fiber.interrupt(fiber), {
      concurrency: "unbounded",
      discard: true,
    }),
  );
}

/**
 * Resolves once every scheduled task already started has settled, or after
 * `graceMs`. Call after `stopScheduler` so no new run can start meanwhile.
 */
export async function drainScheduledTasks(graceMs: number): Promise<void> {
  if (inFlight.size === 0) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const grace = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, graceMs);
  });
  await Promise.race([
    Promise.allSettled(inFlight).then(() => undefined),
    grace,
  ]);
  if (timer !== undefined) clearTimeout(timer);
}
