import { getLogger } from "@logtape/logtape";
import type { DeadEntry, Handler, Outbox } from "@openstatus/outbox";
import {
  markAlertEventFailed,
  processAlertEvent,
} from "@openstatus/services/alert";
import {
  type AlertEventProcessPayload,
  alertEventProcess,
} from "@openstatus/services/alert/kinds";
import * as Sentry from "@sentry/node";

const otelLogger = getLogger(["workflow-otel"]);
const logger = getLogger(["workflow", "outbox", "alert-event"]);

export type AlertEventOutbox = Pick<
  Outbox<"ingest" | "escalations">,
  "handle" | "wake"
>;

export type AlertEventHandlerDeps = {
  process: typeof processAlertEvent;
  markFailed: typeof markAlertEventFailed;
  reportDead: (entries: DeadEntry<unknown>[]) => void;
};

/** One Sentry event per workspace per call. Ids only, never a body. */
export function reportAlertEventDeadToSentry(
  entries: DeadEntry<unknown>[],
): void {
  const groups = new Map<number | null, DeadEntry<unknown>[]>();
  for (const entry of entries) {
    const { row, error } = entry;
    logger.error("Alert event dead-lettered", {
      outbox_id: row.id,
      subject_key: row.subjectKey,
      workspace_id: row.workspaceId,
      attempts: row.attempts,
      error_message: error,
    });
    const group = groups.get(row.workspaceId) ?? [];
    group.push(entry);
    groups.set(row.workspaceId, group);
  }
  for (const [workspaceId, dead] of groups) {
    const sample = dead.slice(0, 5);
    Sentry.captureException(
      new Error(`Alert event dead-lettered: ${alertEventProcess.kind}`),
      {
        tags: {
          kind: alertEventProcess.kind,
          workspace_id: workspaceId === null ? "none" : String(workspaceId),
        },
        extra: {
          count: dead.length,
          sample_outbox_ids: sample.map(({ row }) => row.id),
          sample_final_errors: sample.map(({ error }) => error),
        },
      },
    );
  }
}

export const defaultAlertEventHandlerDeps: AlertEventHandlerDeps = {
  process: processAlertEvent,
  markFailed: markAlertEventFailed,
  reportDead: reportAlertEventDeadToSentry,
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Maps one received event and applies its alerts. A failed event settles too:
 * its body will not map on a retry, and it can be replayed. A throw retries.
 */
export function createAlertEventHandler(
  outbox: Pick<AlertEventOutbox, "wake">,
  deps: AlertEventHandlerDeps = defaultAlertEventHandlerDeps,
): Handler<AlertEventProcessPayload> {
  return {
    // one event applies up to 100 alerts on one transaction
    timeoutMs: 30_000,
    async deliver(row) {
      const { eventId } = row.payload;
      const processed = await deps.process({ eventId });
      if (!processed) {
        return { status: "skipped", reason: "event_not_found" };
      }
      otelLogger.info("Alert event processed", {
        event_id: eventId,
        workspace_id: row.workspaceId,
        status: processed.status,
        ...processed.result,
      });
      if ((processed.escalationsStarted ?? 0) > 0) {
        outbox.wake("escalations");
      }
      return { status: "delivered" };
    },
    // It kept throwing until the deadline: fail it, so it shows and can be replayed.
    async onDead(entries) {
      deps.reportDead(entries);
      for (const { row, payload } of entries) {
        if (!payload) continue;
        try {
          await deps.markFailed({
            eventId: payload.eventId,
            error: "Processing failed repeatedly.",
          });
        } catch (error) {
          logger.error("Failed to mark a dead alert event failed", {
            outbox_id: row.id,
            workspace_id: row.workspaceId,
            event_id: payload.eventId,
            error_message: errorMessage(error),
          });
        }
      }
    },
  };
}

export function attachAlertEventHandler(
  outbox: AlertEventOutbox,
  deps: AlertEventHandlerDeps = defaultAlertEventHandlerDeps,
): void {
  outbox.handle(alertEventProcess, createAlertEventHandler(outbox, deps));
}
