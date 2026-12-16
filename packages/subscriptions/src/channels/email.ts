import { EmailClient, type PageUpdateBatchResult } from "@openstatus/emails";
import { z } from "zod";

import type { PageUpdate, Subscription } from "../types";

let emailClient: EmailClient | null = null;

function getEmailClient(): EmailClient {
  if (!emailClient) {
    if (!process.env.RESEND_API_KEY) {
      throw new Error(
        "RESEND_API_KEY environment variable is required for email notifications",
      );
    }
    emailClient = new EmailClient({
      apiKey: process.env.RESEND_API_KEY,
    });
  }
  return emailClient;
}

export async function validateEmailConfig(config: unknown) {
  const email = z.email().safeParse(config);
  return { valid: email.success, error: email.error?.message };
}

// Stable per entity update so Resend dedupes the email retry path.
function idempotencyKeyFor(pageUpdate: PageUpdate): string {
  if (pageUpdate.updateId == null) {
    return `page-update:${pageUpdate.id}:${pageUpdate.status}`;
  }
  return pageUpdate.status === "maintenance"
    ? `maintenance-update:${pageUpdate.updateId}`
    : `status-report-update:${pageUpdate.updateId}`;
}

// FNV-1a, Edge-safe (no node:crypto). Resend 409s when a key is reused within
// 24h with a different body (e.g. the subscriber list changed between two
// dispatches of the same update), so the key must vary with the payload while
// staying identical across retries of the same send.
function fingerprint(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function hasEmailAndToken(
  sub: Subscription,
): sub is Subscription & { email: string; token: string } {
  return (
    sub.email !== undefined &&
    sub.email !== null &&
    sub.token !== undefined &&
    sub.token !== null
  );
}

export async function sendEmailVerification(
  subscription: Subscription,
  verifyUrl: string,
) {
  if (!subscription.email) {
    throw new Error("Email is required for email channel");
  }

  const client = getEmailClient();
  await client.sendPageSubscription({
    to: subscription.email,
    link: verifyUrl,
    page: subscription.pageName,
    senderDomain: subscription.senderDomain,
  });
}

export async function sendEmailNotifications(
  subscriptions: Subscription[],
  pageUpdate: PageUpdate,
) {
  if (subscriptions.length === 0) return;

  const validSubscriptions = subscriptions.filter(hasEmailAndToken);
  if (validSubscriptions.length === 0) return;

  const firstSub = validSubscriptions[0];
  const payloadHash = pageUpdateEmailFingerprint(
    validSubscriptions,
    pageUpdate,
  );

  const client = getEmailClient();
  await client.sendPageUpdate({
    ...pageUpdateEmailContent(firstSub, pageUpdate),
    subscribers: validSubscriptions.map((sub) => ({
      email: sub.email,
      token: sub.token,
    })),
    idempotencyKey: `${idempotencyKeyFor(pageUpdate)}:${payloadHash}`,
  });
}

/**
 * A fingerprint of what one batch call renders and to whom: the recipients'
 * addresses and tokens, the page and the update's content. Subscribers
 * without an email or token are left out, as they are not sent to.
 */
export function pageUpdateEmailFingerprint(
  subscriptions: Subscription[],
  pageUpdate: PageUpdate,
): string {
  const valid = subscriptions.filter(hasEmailAndToken);
  const first = valid[0];
  return fingerprint(
    JSON.stringify([
      valid.map((sub) => [sub.email, sub.token]),
      first?.pageName ?? null,
      first?.pageSlug ?? null,
      first?.customDomain ?? null,
      first?.senderDomain ?? null,
      pageUpdate.title,
      pageUpdate.status,
      pageUpdate.message,
      pageUpdate.date,
      // the maintenance window is rendered instead of `date`
      pageUpdate.startsAt ?? null,
      pageUpdate.endsAt ?? null,
      pageUpdate.pageComponents,
      pageUpdate.componentsWithImpact?.map((c) => c.impact),
    ]),
  );
}

// What every recipient of one update shares; the page fields come from any
// one subscriber, since they all subscribe to the update's page.
function pageUpdateEmailContent(page: Subscription, pageUpdate: PageUpdate) {
  return {
    pageTitle: page.pageName,
    pageSlug: page.pageSlug,
    customDomain: page.customDomain,
    senderDomain: page.senderDomain,
    reportTitle: pageUpdate.title,
    status: pageUpdate.status,
    message: pageUpdate.message,
    date: pageUpdate.date,
    // the template formats the maintenance window as its own row
    startsAt: pageUpdate.startsAt,
    endsAt: pageUpdate.endsAt,
    pageComponents: pageUpdate.pageComponents,
    componentImpacts: pageUpdate.componentsWithImpact,
  };
}

/**
 * One Resend batch call for exactly these subscribers of one update, for the
 * outbox: no chunking, no in-process retry, the caller's idempotency key.
 * Subscribers without an email or token are not sent to.
 */
export async function sendEmailBatchDelivery(args: {
  subscriptions: Subscription[];
  pageUpdate: PageUpdate;
  idempotencyKey: string;
  signal?: AbortSignal;
}): Promise<PageUpdateBatchResult> {
  const valid = args.subscriptions.filter(hasEmailAndToken);
  if (valid.length === 0) return { ok: true };
  return getEmailClient().sendPageUpdateBatch({
    ...pageUpdateEmailContent(valid[0], args.pageUpdate),
    subscribers: valid.map((sub) => ({ email: sub.email, token: sub.token })),
    idempotencyKey: args.idempotencyKey,
    signal: args.signal,
  });
}
