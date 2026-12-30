import { getLogger } from "@logtape/logtape";
import { withBusyRetry } from "@openstatus/services";
import { failStaleDeliveries, pruneEvents } from "@openstatus/services/webhook";

const logger = getLogger(["workflow"]);

// A busy retry starts the walk over, so the count is the last attempt's only:
// rows an earlier attempt removed are gone but not counted.
async function countingAttempts<T>(
  fn: () => Promise<T>,
): Promise<T & { attempts: number }> {
  let attempts = 0;
  const result = await withBusyRetry(() => {
    attempts += 1;
    return fn();
  });
  return { ...result, attempts };
}

/**
 * Retention of webhook events: events past `EVENT_RETENTION_DAYS` go, and
 * their deliveries with them. A retry starts over, which deletes nothing twice.
 */
export async function handleWebhookEventRetentionCron() {
  const { deleted, attempts } = await countingAttempts(() => pruneEvents());
  logger.info("Webhook event retention", {
    events_deleted_last_attempt: deleted,
    attempts,
  });
  return { eventsDeleted: deleted };
}

/**
 * Fails deliveries the outbox dead-lettered but whose hook did not settle
 * them, so none shows `pending` past its deadline for long. Idempotent.
 */
export async function handleWebhookStaleDeliveriesCron() {
  const { failed, attempts } = await countingAttempts(() =>
    failStaleDeliveries(),
  );
  if (failed > 0) {
    logger.warn("Stale webhook deliveries failed", {
      deliveries_failed_last_attempt: failed,
      attempts,
    });
  }
  return { deliveriesFailed: failed };
}
