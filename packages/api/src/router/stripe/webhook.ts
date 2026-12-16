import { type EventProps, Events, setupAnalytics } from "@openstatus/analytics";
import {
  billingRecipients,
  cancelScheduledEmail,
  scheduleMemberAccessEnding,
  schedulePlanEndingSoon,
  sendCancellationScheduled,
  sendMemberRemoved,
  sendPlanDowngraded,
  sendTrialEnding,
  stripeIdempotencyKey,
} from "@openstatus/emails";
import type { ServiceContext } from "@openstatus/services";
import {
  type DowngradeTrim,
  downgradeWorkspaceToFree,
  getWorkspaceByStripeId,
  listWorkspaceOwners,
  markWorkspaceTrialed,
  previewWorkspaceDowngrade,
  updateWorkspacePlan,
} from "@openstatus/services/workspace";
import { TRPCError } from "@trpc/server";
import type Stripe from "stripe";
import { z } from "zod";

import { removeSenderDomain } from "../../lib/resend-domains";
import { removeDomainFromVercelIfUnused } from "../../lib/vercel";
import { createTRPCRouter, publicProcedure } from "../../trpc";
import {
  buildFromSubscriptionOrThrow,
  cancelSupersededSubscriptions,
  customerIdOf,
  getCurrentPeriodEnd,
  getCurrentSubscription,
  hasPaymentMethod,
  isNewerSubscription,
  listLiveSubscriptions,
  stripe,
  syncedLimits,
  trialEndsAtOf,
} from "./shared";
import { billingProps, planChangeDirection, previousPlanOf } from "./utils";

const webhookProcedure = publicProcedure.input(
  z.object({
    // From type Stripe.Event
    event: z.object({
      id: z.string(),
      account: z.string().nullish(),
      created: z.number(),
      data: z.object({
        object: z.record(z.string(), z.any()),
        previous_attributes: z.record(z.string(), z.any()).optional(),
      }),
      type: z.string(),
    }),
  }),
);

// Stripe subscription metadata key holding the Resend id of the scheduled
// "plan ends in 3 days" reminder, so a resume can cancel it without a schema
// change.
const REMINDER_METADATA_KEY = "reminder_email_id";
// Comma-separated: one scheduled email per 50 members.
const MEMBER_REMINDER_METADATA_KEY = "member_reminder_email_ids";
// Stripe caps a metadata value at 500 chars: 13 Resend ids (36 chars + comma).
// Past that the warning goes out now, as an untracked schedule could not be
// cancelled on resume.
const MAX_SCHEDULED_MEMBERS = 13 * 50;

/**
 * Cancels the scheduled owner and member reminders and clears the ids that
 * were cancelled; a failed cancel keeps its id so a retry can still cancel it.
 */
async function cancelReminders(
  subscriptionId: string,
  metadata: Record<string, string | undefined>,
) {
  const cleared: Record<string, string> = {};
  const reminderId = metadata[REMINDER_METADATA_KEY];
  if (reminderId && (await cancelScheduledEmail(reminderId))) {
    cleared[REMINDER_METADATA_KEY] = "";
  }
  const memberIds =
    metadata[MEMBER_REMINDER_METADATA_KEY]?.split(",").filter(Boolean) ?? [];
  const kept: string[] = [];
  for (const id of memberIds) {
    if (!(await cancelScheduledEmail(id))) kept.push(id);
  }
  if (kept.length < memberIds.length) {
    cleared[MEMBER_REMINDER_METADATA_KEY] = kept.join(",");
  }
  if (Object.keys(cleared).length > 0) {
    await stripe.subscriptions.update(subscriptionId, { metadata: cleared });
  }
}

// Stripe cancels a trial without a card at `trial_end`, but its cycle
// processing can lag behind that timestamp by a little.
const TRIAL_END_SLACK_S = 60 * 60;

async function endedDuringTrial(
  subscription: Stripe.Subscription,
  eventCreated: number,
) {
  if (!subscription.trial_end) return false;
  const endedAt =
    subscription.ended_at ?? subscription.canceled_at ?? eventCreated;
  if (endedAt <= subscription.trial_end) return true;
  // Inside the slack, a trial with a card converted to paid before it was
  // cancelled: that is churn, not a trial running out.
  return (
    endedAt <= subscription.trial_end + TRIAL_END_SLACK_S &&
    !(await hasPaymentMethod(subscription))
  );
}

async function getOwnerEmails(workspaceId: number) {
  const owners = await listWorkspaceOwners({ input: { workspaceId } });
  return owners.map((owner) => owner.email);
}

async function getBillingRecipients(workspaceId: number, customerId: string) {
  const owners = await getOwnerEmails(workspaceId);
  const customer = await stripe.customers.retrieve(customerId);
  return {
    to: billingRecipients(owners, customer.deleted ? null : customer.email),
    owners: billingRecipients(owners),
  };
}

function toPlanLoss(
  trim: DowngradeTrim,
  customDomains: string[],
  sso: boolean,
) {
  return {
    monitorsDeactivated: trim.monitorsDeactivated,
    pagesDeleted: trim.pagesDeleted,
    keptPageTitle: trim.keptPageTitle,
    notificationsDeleted: trim.notificationsDeleted,
    invitationsDeleted: trim.invitationsDeleted,
    // the count, not the notifiable emails: members without one still left
    membersRemoved: trim.membersRemovedCount,
    customDomains,
    sso,
  };
}

type StripeWorkspace = NonNullable<
  Awaited<ReturnType<typeof getWorkspaceByStripeId>>
>;

// Never throws: runs after DB writes and emails, so a failure here would make
// Stripe redeliver the event and resend them.
async function trackForWorkspaceOwner(args: {
  ws: StripeWorkspace;
  event: EventProps;
  props?: Record<string, unknown>;
}) {
  try {
    const owners = await listWorkspaceOwners({
      input: { workspaceId: args.ws.id },
    });
    // Owners come back unordered: with several, picking one would attribute
    // billing to an arbitrary profile, so only the workspace group gets it.
    const owner = owners.length === 1 ? owners[0] : undefined;
    const analytics = await setupAnalytics({
      userId: owner ? `usr_${owner.id}` : undefined,
      email: owner?.email ?? undefined,
      workspaceId: String(args.ws.id),
      workspaceName: args.ws.name || args.ws.slug,
      plan: args.ws.plan ?? undefined,
      source: "stripe",
    });
    await analytics.track({ ...args.props, ...args.event });
  } catch (err) {
    console.error(`Failed to track ${args.event.name}:`, err);
  }
}

async function sendCancellationEmails(args: {
  ws: StripeWorkspace;
  customerId: string;
  current: Stripe.Subscription;
  plan: string;
  eventId: string;
}) {
  const { ws, customerId, current, plan, eventId } = args;
  const endsAt = getCurrentPeriodEnd(current);
  const { to, owners } = await getBillingRecipients(ws.id, customerId);
  const preview = await previewWorkspaceDowngrade({
    ctx: {
      workspace: ws,
      actor: { type: "system", job: "stripe-subscription-updated" },
    },
  });
  const loss = toPlanLoss(preview, preview.customDomains, preview.ssoEnabled);

  // Independent: a failed confirmation must not suppress the reminder.
  try {
    await sendCancellationScheduled({ to, eventId, plan, endsAt, loss });
  } catch (err) {
    console.error("Failed to send cancellation confirmation:", err);
  }

  const reminderId = await schedulePlanEndingSoon({
    to,
    eventId,
    workspaceSlug: ws.slug,
    plan,
    endsAt,
    loss,
  });
  let memberIds: string[] = [];
  try {
    memberIds = await scheduleMemberAccessEnding({
      to: preview.membersRemoved,
      eventId,
      workspaceName: ws.name || ws.slug,
      plan,
      endsAt,
      reason: "cancellation",
      owners,
      schedule: preview.membersRemoved.length <= MAX_SCHEDULED_MEMBERS,
    });
  } catch (err) {
    console.error("Failed to schedule member-access-ending emails:", err);
  }

  const metadata: Record<string, string> = {};
  if (reminderId) metadata[REMINDER_METADATA_KEY] = reminderId;
  if (memberIds.length > 0) {
    metadata[MEMBER_REMINDER_METADATA_KEY] = memberIds.join(",");
  }
  if (Object.keys(metadata).length === 0) return;

  const updated = await stripe.subscriptions.update(current.id, { metadata });
  // A resume handled while we were scheduling found no id to cancel. The
  // update response is the state after our write, so undo the reminders here.
  if (!updated.cancel_at_period_end) {
    await cancelReminders(current.id, metadata);
  }
}

async function attachSetupPaymentMethod(session: Stripe.Checkout.Session) {
  if (typeof session.setup_intent !== "string" || !session.customer) return;
  const customerId =
    typeof session.customer === "string"
      ? session.customer
      : session.customer.id;

  const setupIntent = await stripe.setupIntents.retrieve(session.setup_intent);
  const paymentMethod =
    typeof setupIntent.payment_method === "string"
      ? setupIntent.payment_method
      : setupIntent.payment_method?.id;
  if (!paymentMethod) return;

  await stripe.customers.update(customerId, {
    invoice_settings: { default_payment_method: paymentMethod },
  });

  const subscriptionId =
    setupIntent.metadata?.subscriptionId ||
    (await getCurrentSubscription(customerId)).current?.id;
  if (!subscriptionId) return;

  const subscription = await stripe.subscriptions.retrieve(subscriptionId);
  if (customerIdOf(subscription) !== customerId) return;

  await stripe.subscriptions.update(subscriptionId, {
    default_payment_method: paymentMethod,
  });

  // The card now carries the billing address the setup session required, and
  // Stripe Tax falls back to it. Just try: Stripe rejects a location it cannot
  // place, and that must not undo the card we already attached.
  if (!subscription.automatic_tax?.enabled) {
    try {
      await stripe.subscriptions.update(subscriptionId, {
        automatic_tax: { enabled: true },
      });
    } catch (err) {
      console.error(
        `Failed to enable automatic tax on ${subscriptionId}:`,
        err,
      );
    }
  }
  return subscription;
}

// Never mount this on an app router: the procedures trust `event`, and only
// the signature-verifying HTTP route may call them.
export const webhookRouter = createTRPCRouter({
  customerSubscriptionUpdated: webhookProcedure.mutation(async (opts) => {
    const eventSubscription = opts.input.event.data
      .object as Stripe.Subscription;

    const customerId =
      typeof eventSubscription.customer === "string"
        ? eventSubscription.customer
        : eventSubscription.customer.id;

    // Deliberately built from Stripe's live state rather than from
    // `event.data.object`: Stripe guarantees neither delivery order nor
    // exactly-once delivery, so a late or duplicated event would otherwise
    // replay an outdated item set — re-enabling an addon the customer just
    // removed, or dropping one they just bought. Re-reading makes every
    // delivery converge on the same result. It also keeps
    // `current_period_end` trustworthy, which the raw payload is not: it is
    // serialised with the API version pinned on the Stripe *endpoint*, and
    // newer versions moved that field onto the subscription items.
    const { live, current } = await getCurrentSubscription(customerId);

    // Nothing live left — `customer.subscription.deleted` owns the downgrade.
    if (!current) {
      return;
    }

    const ws = await getWorkspaceByStripeId({
      input: { stripeId: customerId },
    });
    if (!ws) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Workspace not found",
      });
    }

    const oldPlan = ws.plan;

    const built = buildFromSubscriptionOrThrow(current);

    // Subscription has no recognized plan item (e.g. a standalone addon sub);
    // nothing to sync here, unlike sessionCompleted which always has a plan.
    // Bail before cancelling anything: if the newest subscription is not one
    // we can classify, the plan may well be carried by an older one, and
    // retiring that would leave the workspace paying for nothing.
    if (!built) {
      return;
    }

    // The workspace follows the newest active subscription; anything older is
    // a leftover from a plan change that went through checkout. Cancelling by
    // age rather than by "whichever subscription this event named" is what
    // stops a stale event from retiring the subscription the customer is
    // actually on.
    await cancelSupersededSubscriptions(live, current);

    // No `reason` metadata: `customer.subscription.updated` fires on trivial
    // changes too, so let the audit no-op-skip drop rows where nothing
    // tracked changed. The `stripe-subscription-updated` actor id still
    // identifies the source on the rows that do land.
    await updateWorkspacePlan({
      ctx: {
        workspace: ws,
        actor: { type: "system", job: "stripe-subscription-updated" },
      },
      input: {
        plan: built.plan,
        subscriptionId: current.id,
        endsAt: getCurrentPeriodEnd(current),
        paidUntil: getCurrentPeriodEnd(current),
        trialEndsAt: trialEndsAtOf(current),
        limits: syncedLimits(current, built),
      },
    });

    // Best-effort: the one place the raw event is read instead of live state.
    // The mail is keyed by event id, so a replay cannot re-send, and our own
    // metadata write below fires an update whose `previous_attributes` holds
    // only `metadata`, so it is ignored here.
    const wasCancelling =
      opts.input.event.data.previous_attributes?.cancel_at_period_end;
    const isCancelling = current.cancel_at_period_end;
    // The event must carry a real flip, and live state must agree with it: a
    // late cancel event after a resume (or the reverse) is stale and ignored.
    if (
      eventSubscription.id === current.id &&
      typeof wasCancelling === "boolean" &&
      wasCancelling !== eventSubscription.cancel_at_period_end &&
      eventSubscription.cancel_at_period_end === isCancelling
    ) {
      try {
        if (isCancelling) {
          await sendCancellationEmails({
            ws,
            customerId,
            current,
            plan: built.plan,
            eventId: opts.input.event.id,
          });
        } else {
          await cancelReminders(current.id, current.metadata ?? {});
        }
      } catch (err) {
        console.error("Failed to handle cancellation emails:", err);
      }
    }

    const isCurrentEvent = eventSubscription.id === current.id;
    const wasTrialing =
      opts.input.event.data.previous_attributes?.status === "trialing";
    if (isCurrentEvent && wasTrialing && current.status === "active") {
      const props = { toPlan: built.plan, ...billingProps(current) };
      await trackForWorkspaceOwner({
        ws: { ...ws, plan: built.plan },
        event: Events.ConvertTrial,
        props,
      });
      await trackForWorkspaceOwner({
        ws: { ...ws, plan: built.plan },
        event: Events.StartSubscription,
        props: { via: "trial", ...props },
      });
    }

    // The plan this event moved away from, when it says so. An in-place plan
    // change has already written the new plan to the workspace by the time
    // its webhook lands, so comparing against the row alone would see no
    // change and the upgrade would never be counted.
    const fromPlan =
      (isCurrentEvent
        ? previousPlanOf(opts.input.event.data.previous_attributes)
        : undefined) ?? oldPlan;
    const newPlan = built.plan;
    const direction = planChangeDirection(fromPlan, newPlan);
    if (direction) {
      await trackForWorkspaceOwner({
        ws: { ...ws, plan: newPlan },
        event:
          direction === "upgrade"
            ? Events.UpgradeWorkspace
            : Events.DowngradeWorkspace,
        props: { fromPlan, toPlan: newPlan, ...billingProps(current) },
      });
    }
  }),
  sessionCompleted: webhookProcedure.mutation(async (opts) => {
    const session = opts.input.event.data.object as Stripe.Checkout.Session;
    if (session.mode === "setup") {
      const subscription = await attachSetupPaymentMethod(session);
      if (!subscription) return;
      const ws = await getWorkspaceByStripeId({
        input: { stripeId: customerIdOf(subscription) },
      });
      if (!ws) return;
      await trackForWorkspaceOwner({
        ws,
        event: Events.AddTrialPaymentMethod,
        props: {
          subscriptionStatus: subscription.status,
          trialDaysLeft: subscription.trial_end
            ? Math.max(
                0,
                Math.ceil(
                  (subscription.trial_end * 1000 - Date.now()) / 86_400_000,
                ),
              )
            : undefined,
        },
      });
      return;
    }
    if (typeof session.subscription !== "string") {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Missing or invalid subscription id",
      });
    }
    const subscription = await stripe.subscriptions.retrieve(
      session.subscription,
    );
    const customerId =
      typeof subscription.customer === "string"
        ? subscription.customer
        : subscription.customer.id;

    const ws = await getWorkspaceByStripeId({
      input: { stripeId: customerId },
    });
    if (!ws) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Workspace not found",
      });
    }

    // A replayed or late `checkout.session.completed` can name a subscription
    // that a newer one has already superseded. Writing it would move the
    // workspace back to the older plan while the newer subscription keeps
    // billing, so leave the workspace to that subscription's own events.
    const { live, current } = await getCurrentSubscription(customerId);

    if (current && isNewerSubscription(current, subscription)) {
      return;
    }

    const built = buildFromSubscriptionOrThrow(subscription);
    if (!built) {
      console.error("Invalid plan");
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Invalid plan",
      });
    }

    // Checkout always opens a new subscription, so anything else still active
    // predates it and would keep billing. Retire it here instead of waiting
    // for an unrelated `customer.subscription.updated` to come along.
    await cancelSupersededSubscriptions(live, subscription);

    // Not the live status: a late delivery can land after the trial ended.
    const isTrial = subscription.metadata.source === "trial_opt_in";
    const wsCtx: ServiceContext = {
      workspace: ws,
      actor: { type: "system", job: "stripe-session-completed" },
    };

    await updateWorkspacePlan({
      ctx: wsCtx,
      input: {
        plan: built.plan,
        subscriptionId: subscription.id,
        endsAt: getCurrentPeriodEnd(subscription),
        paidUntil: getCurrentPeriodEnd(subscription),
        trialEndsAt: trialEndsAtOf(subscription),
        limits: syncedLimits(subscription, built),
        reason: isTrial ? "trial_started" : "checkout_session_completed",
      },
    });

    if (isTrial) {
      // Stamped on completion, not when the Checkout opens, so an abandoned
      // page does not burn the trial.
      await stripe.customers.update(customerId, {
        metadata: { trialed: "true" },
      });
      const firstMark = await markWorkspaceTrialed({ ctx: wsCtx });
      // A redelivered event must not count the trial twice.
      if (firstMark) {
        await trackForWorkspaceOwner({
          ws: { ...ws, plan: built.plan },
          event: Events.StartTrial,
          props: {
            surface: subscription.metadata.surface,
            intent: subscription.metadata.intent,
            trialEndsAt: trialEndsAtOf(subscription)?.toISOString(),
            ...billingProps(subscription),
          },
        });
      }
      return;
    }

    const props = {
      fromPlan: ws.plan,
      toPlan: built.plan,
      ...billingProps(subscription),
    };
    await trackForWorkspaceOwner({
      ws: { ...ws, plan: built.plan },
      event: Events.UpgradeWorkspace,
      props,
    });
    await trackForWorkspaceOwner({
      ws: { ...ws, plan: built.plan },
      event: Events.StartSubscription,
      props: { via: "checkout", ...props },
    });
  }),
  customerSubscriptionTrialWillEnd: webhookProcedure.mutation(async (opts) => {
    const subscription = opts.input.event.data.object as Stripe.Subscription;
    const customerId = customerIdOf(subscription);
    // Stripe also fires this when a trial is cut short with `trial_end: now`,
    // which is how a mid-trial upgrade starts billing — no reminder then.
    if (
      !subscription.trial_end ||
      subscription.status !== "trialing" ||
      subscription.trial_end <= opts.input.event.created
    ) {
      return;
    }

    const ws = await getWorkspaceByStripeId({
      input: { stripeId: customerId },
    });
    if (!ws) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Workspace not found",
      });
    }

    // Stripe fires this once per trial, so a failure must reach Stripe as a
    // non-2xx to be redelivered; the idempotency key dedupes the retry.
    const withCard = await hasPaymentMethod(subscription);
    const preview = withCard
      ? undefined
      : await previewWorkspaceDowngrade({
          ctx: {
            workspace: ws,
            actor: { type: "system", job: "stripe-trial-will-end" },
          },
        }).catch((err) => {
          // The reminder matters more than the loss lines.
          console.error("Failed to preview trial downgrade:", err);
          return undefined;
        });
    const { to, owners } = await getBillingRecipients(ws.id, customerId);
    const trialEnd = new Date(subscription.trial_end * 1000);
    const plan = ws.plan ?? "starter";
    await sendTrialEnding({
      to,
      eventId: opts.input.event.id,
      workspaceSlug: ws.slug,
      trialEnd,
      plan,
      hasPaymentMethod: withCard,
      loss: preview
        ? toPlanLoss(preview, preview.customDomains, preview.ssoEnabled)
        : undefined,
    });

    // Best-effort: a failed member warning must not fail the webhook. Sent
    // now, never scheduled: nothing stores the id to cancel it later.
    if (preview) {
      try {
        await scheduleMemberAccessEnding({
          to: preview.membersRemoved,
          eventId: opts.input.event.id,
          workspaceName: ws.name || ws.slug,
          plan,
          endsAt: trialEnd,
          reason: "trial",
          owners,
          schedule: false,
        });
      } catch (err) {
        console.error("Failed to send member-access-ending emails:", err);
      }
    }

    await trackForWorkspaceOwner({
      ws,
      event: Events.NotifyTrialEnding,
      props: { hasPaymentMethod: withCard },
    });
  }),
  customerSubscriptionDeleted: webhookProcedure.mutation(async (opts) => {
    const subscription = opts.input.event.data.object as Stripe.Subscription;
    const customerId =
      typeof subscription.customer === "string"
        ? subscription.customer
        : subscription.customer.id;

    // Only the customer's *last* subscription going away is a downgrade. This
    // event also fires for a subscription we retired ourselves as superseded,
    // and for one Stripe cancelled after dunning while another still stands —
    // in both cases the customer is still subscribed and the cascade below
    // would be destructive.
    const live = await listLiveSubscriptions(customerId);

    if (live.length > 0) {
      return;
    }

    const ws = await getWorkspaceByStripeId({
      input: { stripeId: customerId },
    });

    if (!ws) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Workspace not found",
      });
    }

    // Already downgraded, e.g. a trial cancelled by an account deletion.
    if (ws.plan === "free" && !ws.subscriptionId) {
      return;
    }

    // System actor — no user is attributable to an involuntary Stripe
    // cancellation. The service verb runs the whole trim in one audited
    // transaction; a failed audit insert rolls the downgrade back and the
    // webhook returns non-2xx so Stripe retries.
    const ctx: ServiceContext = {
      workspace: ws,
      actor: { type: "system", job: "stripe-subscription-deleted" },
    };

    // A trial that ran out without a card, or was cancelled mid-trial, is
    // not a paying customer churning — keep the audit trail honest. Read
    // off the subscription rather than `ws.trialEndsAt`: a delayed
    // trial-to-active webhook leaves that marker stale on a paying customer.
    const reason = (await endedDuringTrial(
      subscription,
      opts.input.event.created,
    ))
      ? subscription.cancellation_details?.reason === "cancellation_requested"
        ? "trial_cancelled"
        : "trial_ended"
      : "subscription_deleted";

    const { customDomains, senderDomainResendIds, ssoDisabled, trimmed } =
      await downgradeWorkspaceToFree({ ctx, input: { reason } });

    // Best-effort after commit: owners must know what the cascade removed, and
    // removed members that they lost access, but a mail failure must not fail
    // the webhook into Stripe retries — nor one mail suppress the other.
    const eventId = opts.input.event.id;
    let owners: Array<string | null> = [];
    try {
      owners = await getOwnerEmails(ws.id);
      const customer = await stripe.customers.retrieve(customerId);
      await sendPlanDowngraded({
        to: billingRecipients(owners, customer.deleted ? null : customer.email),
        eventId,
        workspaceSlug: ws.slug,
        previousPlan: ws.plan ?? "paid",
        loss: toPlanLoss(trimmed, customDomains, ssoDisabled),
        reason,
      });
    } catch (err) {
      console.error("Failed to send plan-downgraded email:", err);
    }
    try {
      await sendMemberRemoved({
        to: trimmed.membersRemoved,
        idempotencyKey: stripeIdempotencyKey(eventId, "member-removed"),
        workspaceName: ws.name || ws.slug,
        reason: "downgrade",
        owners: billingRecipients(owners),
      });
    } catch (err) {
      console.error("Failed to send member-removed emails:", err);
    }

    // Free plan has no custom-domain feature — release each domain on Vercel
    // unless another workspace's page still holds it. Best-effort after
    // commit: a Vercel error must not fail the webhook into Stripe retries.
    for (const domain of customDomains) {
      try {
        await removeDomainFromVercelIfUnused(domain);
      } catch (err) {
        console.error("Failed to release domain from Vercel:", {
          domain,
          error: err,
        });
      }
    }

    for (const id of senderDomainResendIds) {
      await removeSenderDomain(id);
    }

    await trackForWorkspaceOwner({
      ws: { ...ws, plan: "free" },
      event:
        reason === "subscription_deleted"
          ? Events.DowngradeWorkspace
          : Events.ExpireTrial,
      props: { fromPlan: ws.plan, toPlan: "free", reason },
    });
    if (reason === "subscription_deleted") {
      await trackForWorkspaceOwner({
        ws: { ...ws, plan: "free" },
        event: Events.EndSubscription,
        props: {
          fromPlan: ws.plan,
          cancellationReason: subscription.cancellation_details?.reason,
          ...billingProps(subscription),
        },
      });
    }
  }),
});
