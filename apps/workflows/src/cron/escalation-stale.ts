import { getLogger } from "@logtape/logtape";
import { withBusyRetry } from "@openstatus/services";
import { failStaleEscalationRuns } from "@openstatus/services/escalation";

const logger = getLogger(["workflow"]);

/**
 * Fails escalation runs left `running` past their step deadline + grace window
 * with no pending `escalation.step` row in the outbox (safety net for crashes
 * or missed `onDead` hooks). Idempotent.
 */
export async function handleEscalationStaleRunsCron() {
  let attempts = 0;
  const result = await withBusyRetry(() => {
    attempts += 1;
    return failStaleEscalationRuns();
  });
  if (result.failed > 0) {
    logger.warn("Stale escalation runs failed", {
      runs_failed_last_attempt: result.failed,
      attempts,
    });
  }
  return { runsFailed: result.failed };
}
