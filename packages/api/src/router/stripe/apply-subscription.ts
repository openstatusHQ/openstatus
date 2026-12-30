import { sendPlanRestored } from "@openstatus/emails";
import type { ServiceContext } from "@openstatus/services";
import {
  type DowngradeRestore,
  restoreDowngradedWorkspace,
  updateWorkspacePlan,
} from "@openstatus/services/workspace";
import type Stripe from "stripe";

import {
  customerIdOf,
  getBillingRecipients,
  getCurrentPeriodEnd,
  syncedLimits,
  trialEndsAtOf,
} from "./shared";
import type { buildLimitsFromSubscription } from "./utils";

/**
 * Write a live subscription to the workspace and undo a downgrade still in its
 * grace period, custom domains included. Throws when a write failed, so that
 * Stripe redelivers; the email runs after commit, best-effort.
 */
export async function applySubscription(args: {
  ctx: ServiceContext;
  subscription: Stripe.Subscription;
  built: NonNullable<ReturnType<typeof buildLimitsFromSubscription>>;
  eventId: string;
  reason?: string;
}): Promise<void> {
  const { subscription, built, eventId, reason } = args;
  const periodEnd = getCurrentPeriodEnd(subscription);
  const limits = syncedLimits(subscription, built);
  await updateWorkspacePlan({
    ctx: args.ctx,
    input: {
      plan: built.plan,
      subscriptionId: subscription.id,
      endsAt: periodEnd,
      paidUntil: periodEnd,
      trialEndsAt: trialEndsAtOf(subscription),
      limits,
      reason,
    },
  });

  const restored = await restoreDowngradedWorkspace({
    ctx: args.ctx,
    input: { restoreLimits: limits === undefined },
  });
  if (!restored) return;

  const ctx: ServiceContext = { ...args.ctx, workspace: restored.workspace };
  try {
    await sendPlanRestored({
      to: await getBillingRecipients(
        ctx.workspace.id,
        customerIdOf(subscription),
      ),
      eventId,
      workspaceSlug: ctx.workspace.slug,
      plan: built.plan,
      monitorsResumed: restored.monitorsResumed,
      customDomains: restored.customDomains.map((d) => d.domain),
      sso: restored.ssoRestored,
      leftToDo: leftToDo(restored),
    });
  } catch (err) {
    console.error("Failed to send plan-restored email:", err);
  }
}

function leftToDo(restored: DowngradeRestore) {
  const lines: string[] = [];
  const paused = restored.monitorsLeftPaused;
  if (paused > 0) {
    lines.push(
      `${paused} monitor${paused === 1 ? " stays" : "s stay"} paused, as the new plan does not hold more.`,
    );
  }
  if (restored.customDomainsTaken.length > 0) {
    lines.push(
      `We could not reconnect ${restored.customDomainsTaken.join(", ")}: another status page uses it now.`,
    );
  }
  if (restored.customDomainsInvalid.length > 0) {
    lines.push(
      `We could not reconnect ${restored.customDomainsInvalid.join(", ")}: set the custom domain again in the status page settings.`,
    );
  }
  if (restored.customDomainsSkipped.length > 0) {
    lines.push(
      `${restored.customDomainsSkipped.join(", ")} stays disconnected, as the new plan has no custom domains.`,
    );
  }
  if (restored.ssoSkipped) {
    lines.push("SAML SSO stays off until you add it to the new plan.");
  }
  return lines;
}
