import { getLogger } from "@logtape/logtape";
import { withBusyRetry } from "@openstatus/services";
import { failStaleDeliveries, pruneEvents } from "@openstatus/services/webhook";

const logger = getLogger(["workflow"]);

/**
 * Retention of webhook events: events past `EVENT_RETENTION_DAYS` go, and
 * their deliveries with them. A retry starts over, which deletes nothing twice.
 */
export async function handleWebhookEventRetentionCron() {
  const { deleted } = await withBusyRetry(() => pruneEvents());
  logger.info("Webhook event retention", { events_deleted: deleted });
  return { eventsDeleted: deleted };
}

/**
 * Fails deliveries the outbox dead-lettered but whose hook did not settle
 * them, so none shows `pending` past its deadline for long. Idempotent.
 */
export async function handleWebhookStaleDeliveriesCron() {
  const { failed } = await withBusyRetry(() => failStaleDeliveries());
  if (failed > 0) {
    logger.warn("Stale webhook deliveries failed", {
      deliveries_failed: failed,
    });
  }
  return { deliveriesFailed: failed };
}
