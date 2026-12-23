import { getLogger } from "@logtape/logtape";
import { withBusyRetry } from "@openstatus/services";
import { sweepAlerts } from "@openstatus/services/alert";

const logger = getLogger(["workflow"]);

/** Expires stale alerts and applies event retention. A retry starts over. */
export async function handleAlertSweepCron() {
  const { expired, deleted, trimmed } = await withBusyRetry(() =>
    sweepAlerts(),
  );
  logger.info("Alert sweep", { expired, deleted, trimmed });
  return { expired, deleted, trimmed };
}
