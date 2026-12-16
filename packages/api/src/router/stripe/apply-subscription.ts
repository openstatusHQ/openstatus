import { sendPlanRestored } from "@openstatus/emails";
import type { ServiceContext } from "@openstatus/services";
import {
  assertCustomDomainAvailable,
  updatePageCustomDomain,
} from "@openstatus/services/page";
import {
  type DowngradeRestore,
  restoreDowngradedWorkspace,
  updateWorkspacePlan,
} from "@openstatus/services/workspace";
import type Stripe from "stripe";

import {
  addDomainToVercel,
  removeDomainFromVercelIfUnused,
} from "../../lib/vercel";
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
 * grace period. Throws when a write failed, so that Stripe redelivers; domains
 * and the email run after commit, best-effort.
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
  const reconnected: string[] = [];
  const failed: string[] = [];
  for (const { pageId, domain } of restored.customDomains) {
    const ok = await reconnectDomain({ ctx, pageId, domain });
    (ok ? reconnected : failed).push(domain);
  }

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
      customDomains: reconnected,
      sso: restored.ssoRestored,
      leftToDo: leftToDo(restored, failed),
    });
  } catch (err) {
    console.error("Failed to send plan-restored email:", err);
  }
}

async function reconnectDomain(args: {
  ctx: ServiceContext;
  pageId: number;
  domain: string;
}): Promise<boolean> {
  const { ctx, pageId, domain } = args;
  let added = false;
  try {
    // Someone else may have taken it while it was released.
    await assertCustomDomainAvailable({
      customDomain: domain,
      excludePageId: pageId,
    });
    await addDomainToVercel(domain);
    added = true;
    await updatePageCustomDomain({
      ctx,
      input: { id: pageId, customDomain: domain },
    });
    return true;
  } catch (err) {
    console.error("Failed to reconnect custom domain:", { domain, error: err });
    if (added) {
      await removeDomainFromVercelIfUnused(domain).catch((error) =>
        console.error("Failed to release domain from Vercel:", {
          domain,
          error,
        }),
      );
    }
    return false;
  }
}

function leftToDo(restored: DowngradeRestore, failedDomains: string[]) {
  const lines: string[] = [];
  const paused = restored.monitorsLeftPaused;
  if (paused > 0) {
    lines.push(
      `${paused} monitor${paused === 1 ? " stays" : "s stay"} paused, as the new plan does not hold more.`,
    );
  }
  if (failedDomains.length > 0) {
    lines.push(
      `We could not reconnect ${failedDomains.join(", ")}: add it again in the status page settings.`,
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
