/** @jsxRuntime automatic @jsxImportSource react */

import { render } from "react-email";

import { plural } from "../emails/_components/format";
import { type PlanLoss, hasTrim } from "../emails/_components/plan-loss";
import CancellationScheduledEmail, {
  CANCELLATION_SCHEDULED_SUBJECT,
} from "../emails/cancellation-scheduled";
import MemberAccessEndingEmail, {
  type MemberAccessEndingProps,
  memberAccessEndingSubject,
} from "../emails/member-access-ending";
import MemberRemovedEmail, {
  type MemberRemovedProps,
  memberRemovedSubject,
} from "../emails/member-removed";
import OwnershipTransferredEmail, {
  type OwnershipTransferredProps,
  ownershipTransferredSubject,
} from "../emails/ownership-transferred";
import PlanDowngradedEmail, {
  type PlanDowngradedProps,
  planDowngradedSubject,
} from "../emails/plan-downgraded";
import PlanEndingSoonEmail, {
  type PlanEndingSoonProps,
  planEndingSoonSubject,
} from "../emails/plan-ending-soon";
import PlanRestoredEmail, {
  type PlanRestoredProps,
  planRestoredSubject,
} from "../emails/plan-restored";
import PlanTrimmedEmail, {
  type PlanTrimmedProps,
  planTrimmedSubject,
} from "../emails/plan-trimmed";
import TrialEndingEmail, {
  type TrialEndingProps,
  trialEndingSubject,
} from "../emails/trial-ending";
import { env } from "./env";
import { sendBatchEmailHtml, sendEmail } from "./send";

const RAW_FROM =
  env.EMAIL_FROM ?? "Thibault from openstatus <thibault@openstatus.dev>";
// Signed hybrid: personal name on the account subdomain, replies to a real inbox.
const SIGNED_FROM =
  env.EMAIL_FROM ?? "Thibault from openstatus <thibault@mail.openstatus.dev>";
const SIGNED_REPLY_TO = "thibault@openstatus.dev";
const SYSTEM_FROM =
  env.EMAIL_FROM ?? "openstatus <notifications@mail.openstatus.dev>";
const SUPPORT_EMAIL = "ping@openstatus.dev";

const DAY_MS = 86_400_000;
export const REMINDER_LEAD_DAYS = 3;
const RESEND_MAX_SCHEDULE_DAYS = 30;
const RESEND_BATCH_SIZE = 100;
const RESEND_MAX_RECIPIENTS = 50;

/** `stripe:<event.id>:<template>` — a Stripe redelivery reuses the event id. */
export function stripeIdempotencyKey(eventId: string, template: string) {
  return `stripe:${eventId}:${template}`;
}

/** Workspace owners + Stripe customer email, deduped case-insensitively. */
export function billingRecipients(
  owners: Array<string | null | undefined>,
  customerEmail?: string | null,
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of [...owners, customerEmail]) {
    const email = raw?.trim();
    if (!email) continue;
    const key = email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(email);
  }
  return result;
}

/** Loss lines for the raw cancellation email, split like the rows. */
export function planLossLines(loss: PlanLoss): {
  paused: string[];
  trimmed: string[];
} {
  const paused: string[] = [];
  const trimmed: string[] = [];
  if (loss.monitorsDeactivated > 0) {
    const n = loss.monitorsDeactivated;
    paused.push(`${plural(n, "monitor")} ${n === 1 ? "gets" : "get"} paused`);
  }
  if (loss.customDomains.length > 0) {
    const many = loss.customDomains.length > 1;
    paused.push(
      `the custom domain${many ? "s" : ""} ${loss.customDomains.join(", ")} ${
        many ? "are" : "is"
      } disconnected`,
    );
  }
  if (loss.sso) paused.push("SAML SSO turns off");
  if (loss.pagesDeleted.length > 0) {
    const n = loss.pagesDeleted.length;
    trimmed.push(
      `${plural(n, "status page")} ${n === 1 ? "gets" : "get"} deleted (${loss.pagesDeleted.join(", ")})`,
    );
  }
  if (loss.membersRemoved > 0) {
    const n = loss.membersRemoved;
    trimmed.push(`${plural(n, "member")} ${n === 1 ? "loses" : "lose"} access`);
  }
  if (loss.invitationsDeleted > 0) {
    const n = loss.invitationsDeleted;
    trimmed.push(
      `${plural(n, "pending invitation")} ${n === 1 ? "gets" : "get"} deleted`,
    );
  }
  if (loss.notificationsDeleted > 0) {
    const n = loss.notificationsDeleted;
    trimmed.push(
      `${plural(n, "notification channel")} ${n === 1 ? "gets" : "get"} removed`,
    );
  }
  return { paused, trimmed };
}

/**
 * When to send the "plan ends in 3 days" reminder, or null when it cannot be
 * scheduled: already inside the lead window, or beyond Resend's 30-day limit.
 */
export function reminderScheduledAt(endsAt: Date, now = new Date()) {
  const at = new Date(endsAt.getTime() - REMINDER_LEAD_DAYS * DAY_MS);
  if (at.getTime() <= now.getTime()) return null;
  if (at.getTime() - now.getTime() > RESEND_MAX_SCHEDULE_DAYS * DAY_MS) {
    return null;
  }
  return at;
}

export async function sendPlanDowngraded(
  req: PlanDowngradedProps & { to: string[]; eventId: string },
) {
  if (req.to.length === 0) return;
  const { to, eventId, ...props } = req;
  return sendEmail(
    {
      from: SIGNED_FROM,
      reply_to: SIGNED_REPLY_TO,
      to,
      subject: planDowngradedSubject(props),
      react: <PlanDowngradedEmail {...props} />,
    },
    { idempotencyKey: stripeIdempotencyKey(eventId, "plan-downgraded") },
  );
}

export async function sendPlanRestored(
  req: PlanRestoredProps & { to: string[]; eventId: string },
) {
  if (req.to.length === 0) return;
  const { to, eventId, ...props } = req;
  return sendEmail(
    {
      from: SIGNED_FROM,
      reply_to: SIGNED_REPLY_TO,
      to,
      subject: planRestoredSubject(props),
      react: <PlanRestoredEmail {...props} />,
    },
    { idempotencyKey: stripeIdempotencyKey(eventId, "plan-restored") },
  );
}

export async function sendPlanTrimmed(
  req: PlanTrimmedProps & { to: string[]; idempotencyKey: string },
) {
  if (req.to.length === 0 || !hasTrim(req.loss)) return;
  const { to, idempotencyKey, ...props } = req;
  return sendEmail(
    {
      from: SIGNED_FROM,
      reply_to: SIGNED_REPLY_TO,
      to,
      subject: planTrimmedSubject(props),
      react: <PlanTrimmedEmail {...props} />,
    },
    { idempotencyKey },
  );
}

export async function sendMemberRemoved(
  req: MemberRemovedProps & { to: string[]; idempotencyKey?: string },
) {
  if (req.to.length === 0) return;
  const { to, idempotencyKey, ...props } = req;
  const html = await render(<MemberRemovedEmail {...props} />);
  // Resend's batch API takes at most 100 emails.
  for (let i = 0; i < to.length; i += RESEND_BATCH_SIZE) {
    await sendBatchEmailHtml(
      to.slice(i, i + RESEND_BATCH_SIZE).map((email) => ({
        from: SYSTEM_FROM,
        reply_to: SUPPORT_EMAIL,
        to: email,
        subject: memberRemovedSubject(props),
        html,
      })),
      {
        idempotencyKey: idempotencyKey
          ? `${idempotencyKey}:${i / RESEND_BATCH_SIZE}`
          : undefined,
      },
    );
  }
}

/**
 * Tells both people about an ownership transfer, one mail each. `newOwner` and
 * `formerOwner` are what the mails show; `to` is where they go, and a person
 * without an address is skipped. The key gets a `:new` / `:former` suffix so a
 * retry cannot send either twice.
 */
export async function sendOwnershipTransferred(
  req: Omit<OwnershipTransferredProps, "recipient"> & {
    to: { new: string | null; former: string | null };
    idempotencyKey: string;
  },
) {
  const { to, idempotencyKey, ...props } = req;
  for (const recipient of ["new", "former"] as const) {
    const email = to[recipient];
    if (!email) continue;
    const p = { ...props, recipient };
    await sendEmail(
      {
        from: SYSTEM_FROM,
        reply_to: SUPPORT_EMAIL,
        to: [email],
        subject: ownershipTransferredSubject(p),
        react: <OwnershipTransferredEmail {...p} />,
      },
      { idempotencyKey: `${idempotencyKey}:${recipient}` },
    );
  }
}

/**
 * Never scheduled: a resubscribe would have to find and cancel it. Members share
 * one email per 50, as they already see each other in the workspace.
 */
export async function sendMemberAccessEnding(
  req: MemberAccessEndingProps & { to: string[]; eventId: string },
): Promise<void> {
  const { to, eventId, ...props } = req;
  // Chunk keys must name the same members on a redelivery.
  const recipients = [...to].sort();
  for (let i = 0; i < recipients.length; i += RESEND_MAX_RECIPIENTS) {
    await sendEmail(
      {
        from: SYSTEM_FROM,
        reply_to: SUPPORT_EMAIL,
        to: recipients.slice(i, i + RESEND_MAX_RECIPIENTS),
        subject: memberAccessEndingSubject(props),
        react: <MemberAccessEndingEmail {...props} />,
      },
      {
        idempotencyKey: `${stripeIdempotencyKey(eventId, "member-access-ending")}:${i / RESEND_MAX_RECIPIENTS}`,
      },
    );
  }
}

export async function sendCancellationScheduled(req: {
  to: string[];
  eventId: string;
  plan: string;
  endsAt: Date;
  trimAt: Date;
  loss: PlanLoss;
}) {
  if (req.to.length === 0) return;
  return sendEmail(
    {
      from: RAW_FROM,
      to: req.to,
      subject: CANCELLATION_SCHEDULED_SUBJECT,
      react: (
        <CancellationScheduledEmail
          plan={req.plan}
          endsAt={req.endsAt}
          trimAt={req.trimAt}
          {...planLossLines(req.loss)}
        />
      ),
    },
    {
      idempotencyKey: stripeIdempotencyKey(
        req.eventId,
        "cancellation-scheduled",
      ),
    },
  );
}

/** Returns the Resend id to cancel on resume, or undefined if not scheduled. */
export async function schedulePlanEndingSoon(
  req: PlanEndingSoonProps & { to: string[]; eventId: string; now?: Date },
) {
  if (req.to.length === 0) return;
  const { to, eventId, now, ...props } = req;
  const scheduledAt = reminderScheduledAt(props.endsAt, now);
  if (!scheduledAt) return;
  return sendEmail(
    {
      from: SYSTEM_FROM,
      reply_to: SUPPORT_EMAIL,
      to,
      subject: planEndingSoonSubject(props),
      react: <PlanEndingSoonEmail {...props} />,
    },
    {
      idempotencyKey: stripeIdempotencyKey(eventId, "plan-ending-soon"),
      scheduledAt: scheduledAt.toISOString(),
    },
  );
}

export async function sendTrialEnding(
  req: TrialEndingProps & { to: string[]; eventId: string },
) {
  if (req.to.length === 0) return;
  const { to, eventId, ...props } = req;
  return sendEmail(
    {
      from: SYSTEM_FROM,
      reply_to: SUPPORT_EMAIL,
      to,
      subject: trialEndingSubject(props),
      react: <TrialEndingEmail {...props} />,
    },
    {
      idempotencyKey: stripeIdempotencyKey(eventId, "trial-ending"),
      throwOnError: true,
    },
  );
}
