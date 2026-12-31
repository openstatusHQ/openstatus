import { getLogger } from "@logtape/logtape";
import { withBusyRetry } from "@openstatus/services";
import { sweepDrafts } from "@openstatus/services/draft";

const logger = getLogger(["workflow"]);

/**
 * Discards drafts nobody published before they expired, and deletes settled
 * drafts past their retention. A retry starts over.
 */
export async function handleDraftSweepCron() {
  const { expired, deleted } = await withBusyRetry(() => sweepDrafts());
  logger.info("Draft sweep", { expired, deleted });
  return { expired, deleted };
}
