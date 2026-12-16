import { getLogger } from "@logtape/logtape";
import {
  billingRecipients,
  sendMemberRemoved,
  sendPlanTrimmed,
} from "@openstatus/emails";
import {
  listExpiredDowngradeGraces,
  listWorkspaceOwners,
  trimExpiredDowngrade,
} from "@openstatus/services/workspace";
import * as Sentry from "@sentry/node";

const logger = getLogger(["workflow", "downgrade-trim"]);

/**
 * One transaction per workspace that claims its grace row, so both machines can
 * run this at once and one failing workspace does not hold up the rest.
 */
export async function runDowngradeTrimTick(now: Date = new Date()) {
  const workspaceIds = await listExpiredDowngradeGraces({ now });
  let trimmed = 0;
  let failed = 0;
  for (const workspaceId of workspaceIds) {
    try {
      const result = await trimExpiredDowngrade({
        input: { workspaceId, now },
      });
      if (!result) continue;
      trimmed += 1;
      await notify(result);
    } catch (error) {
      failed += 1;
      logger.error("Downgrade trim failed", {
        workspace_id: workspaceId,
        error_message: error instanceof Error ? error.message : String(error),
      });
      Sentry.captureException(error);
    }
  }
  return { expired: workspaceIds.length, trimmed, failed };
}

// After commit, so a mail failure must not count as a failed trim.
async function notify(
  result: NonNullable<Awaited<ReturnType<typeof trimExpiredDowngrade>>>,
) {
  const { workspace, trimmed, previousPlan, trimAt } = result;
  const key = `downgrade-trim:${workspace.id}:${trimAt.getTime()}`;
  try {
    const owners = billingRecipients(
      (await listWorkspaceOwners({ input: { workspaceId: workspace.id } })).map(
        (o) => o.email,
      ),
    );
    const results = await Promise.allSettled([
      sendPlanTrimmed({
        to: owners,
        idempotencyKey: `${key}:plan-trimmed`,
        workspaceSlug: workspace.slug,
        previousPlan,
        loss: { ...trimmed, membersRemoved: trimmed.membersRemovedCount },
      }),
      sendMemberRemoved({
        to: trimmed.membersRemoved,
        idempotencyKey: `${key}:member-removed`,
        workspaceName: workspace.name || workspace.slug,
        reason: "downgrade",
        owners,
      }),
    ]);
    for (const r of results) if (r.status === "rejected") throw r.reason;
  } catch (error) {
    logger.error("Downgrade trim emails failed", {
      workspace_id: workspace.id,
      error_message: error instanceof Error ? error.message : String(error),
    });
    Sentry.captureException(error);
  }
}
