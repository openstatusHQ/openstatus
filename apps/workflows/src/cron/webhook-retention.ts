import { getLogger } from "@logtape/logtape";
import { withBusyRetry } from "@openstatus/services";
import { pruneEvents } from "@openstatus/services/webhook";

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
