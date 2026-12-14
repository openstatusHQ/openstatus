import { getLogger } from "@logtape/logtape";
import { withBusyRetry } from "@openstatus/services";
import {
  listOutboxRowsWithoutTrigger,
  listTriggersWithoutOutboxRow,
  pruneNotificationOutbox,
} from "@openstatus/services/notification";
import * as Sentry from "@sentry/node";

import { drainUntilEmpty, sweepExpiredOutbox } from "../checker/outbox";
import { type WorkflowsOutbox, getOutbox } from "../outbox";

const logger = getLogger(["workflow"]);

const OUTBOX_RETENTION_DAYS = 45;
const DECISION_RETENTION_DAYS = 90;
const SHADOW_WINDOW_MS = 15 * 60 * 1000;

export async function handleOutboxDrainCron() {
  const summary = await drainUntilEmpty();
  const expired = await sweepExpiredOutbox();
  if (
    summary.claimed > 0 ||
    expired.deadLettered > 0 ||
    expired.discarded > 0
  ) {
    logger.info("Outbox safety-net drain", { ...summary, ...expired });
  }
  return { ...summary, ...expired };
}

/**
 * The generic outbox's safety net, a scheduled task of its own so a burst on
 * either outbox cannot hold up the other. The sweep runs first: the drain
 * joins each lane's running loop and lasts as long as the backlog does.
 */
export async function handleGenericOutboxDrainCron() {
  return runGeneric(async (outbox) => {
    const expired = await outbox.sweepExpired();
    const summary = await outbox.drain();
    return { ...summary, ...expired };
  });
}

/** Retention of the generic outbox, beside the monitor outbox's own. */
export async function handleGenericOutboxRetentionCron() {
  return runGeneric((outbox) => outbox.runRetention());
}

/**
 * Only `serve.ts` builds the instance; a test or script that runs these tasks
 * has none. A failure is the scheduler's to report, like any other task's.
 */
async function runGeneric<T>(
  run: (outbox: WorkflowsOutbox) => Promise<T>,
): Promise<T | null> {
  const outbox = getOutbox();
  if (!outbox) {
    logger.warn("Generic outbox task ran without an instance");
    return null;
  }
  return run(outbox);
}

export async function handleOutboxRetentionCron() {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const outboxCutoff = nowSeconds - OUTBOX_RETENTION_DAYS * 24 * 60 * 60;
  const decisionCutoff = nowSeconds - DECISION_RETENTION_DAYS * 24 * 60 * 60;

  const { outboxDeleted, decisionsDeleted } = await withBusyRetry(() =>
    pruneNotificationOutbox({ outboxCutoff, decisionCutoff }),
  );

  logger.info("Outbox retention", {
    outbox_deleted: outboxDeleted,
    decisions_deleted: decisionsDeleted,
  });

  return { outboxDeleted, decisionsDeleted };
}

/**
 * Shadow gate: while the inline sender still delivers, every outbox row must
 * have a matching notification_trigger and vice versa. A mismatch means the SQL
 * quorum and the TypeScript quorum disagree on real data.
 */
export async function handleOutboxShadowCron() {
  const since = Date.now() - SHADOW_WINDOW_MS;

  const missingTrigger = await withBusyRetry(() =>
    listOutboxRowsWithoutTrigger({ since }),
  );
  const missingOutbox = await withBusyRetry(() =>
    listTriggersWithoutOutboxRow({ since }),
  );

  const result = {
    missingTrigger: missingTrigger.length,
    missingOutbox: missingOutbox.length,
  };

  if (missingTrigger.length > 0 || missingOutbox.length > 0) {
    logger.error("Outbox shadow mismatch", {
      ...result,
      sample_missing_trigger: missingTrigger.slice(0, 5),
      sample_missing_outbox: missingOutbox.slice(0, 5),
    });
    Sentry.captureMessage(
      `Outbox shadow mismatch: ${missingTrigger.length} outbox rows without a trigger, ${missingOutbox.length} triggers without an outbox row`,
      "error",
    );
  }

  return result;
}
