import { getLogger } from "@logtape/logtape";
import { withBusyRetry } from "@openstatus/services";
import { failStaleEscalationRuns } from "@openstatus/services/escalation";

const logger = getLogger(["workflow"]);

/** Safety-net sweep that fails running escalations left past deadline + grace with no pending step job. */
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
